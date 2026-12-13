"""The agent loop for one chat reply. Yields UI events as dicts; knows nothing about HTTP."""
import logging
import uuid

from langchain_core.messages import AIMessage, AIMessageChunk, HumanMessage, ToolMessage

from app.lib.agent import build_agent
from app.lib.background import run_in_background
from app.lib.db import SessionLocal
from app.lib.memory import load_memories, memory_context, remember_in_background
from app.lib.sandbox import APP_DIR, preview_url
from app.lib.summary import maybe_summarize
from app.lib.workspace import ensure_workspace, read_notes, save_workspace
from app.models import Message

logger = logging.getLogger(__name__)

FILE_TOOLS = ("write_file", "edit_file")  # their arguments are streamed to the Code tab


def text_of(chunk: AIMessageChunk) -> str:
    if isinstance(chunk.content, str):
        return chunk.content
    return "".join(
        b.get("text", "") for b in chunk.content if isinstance(b, dict) and b.get("type") == "text"
    )


def _short(path: str | None) -> str:
    """'/home/user/app/app/page.tsx' -> 'app/page.tsx'"""
    return (path or "").removeprefix(APP_DIR + "/") or "a file"


def describe(name: str, args: dict | None) -> str:
    """Human-friendly label for a tool call."""
    args = args or {}
    path = _short(args.get("file_path") or args.get("path"))
    match name:
        case "write_todos":       return "Planning"
        case "ls" | "glob":       return "Exploring files"
        case "grep":              return "Searching the code"
        case "read_file":         return f"Reading {path}"
        case "write_file":        return f"Creating {path}"
        case "edit_file":         return f"Editing {path}"
        case "execute":           return f"Running `{(args.get('command') or 'a command')[:60]}`"
        case "create_database":   return "Creating the Supabase database"
        case "run_sql_migration": return f"Running migration {args.get('name', '')}".strip()
        case _:                   return f"Running {name}"


def _text(msg: AIMessage) -> str:
    if isinstance(msg.content, str):
        return msg.content
    return "".join(b.get("text", "") for b in msg.content if isinstance(b, dict) and b.get("type") == "text")


def _replay(messages: list) -> tuple[list[dict], str]:
    """Rebuild the UI (text, steps, plan) from a checkpoint: everything after the last user message."""
    start = max((i for i, m in enumerate(messages) if isinstance(m, HumanMessage)), default=-1) + 1
    events: list[dict] = []
    reply = ""
    for msg in messages[start:]:
        if not isinstance(msg, AIMessage):
            continue
        text = _text(msg)
        if text:
            if not text.endswith("\n"):
                text += "\n\n"  # same separator live streaming adds after each message
            reply += text
            events.append({"type": "token", "text": text})
        for call in msg.tool_calls:
            if call["name"] == "write_todos":
                events.append({"type": "plan", "todos": call["args"].get("todos", [])})
            events.append({"type": "step", "text": describe(call["name"], call["args"])})
    return events, reply


async def run_agent(
    project_id: uuid.UUID, history: list[dict], user_id: uuid.UUID, summary: str | None, result: dict,
    run_id: uuid.UUID, resumed: bool = False,
):
    """The agent's thinking + tool calls. This is the only part Stop cancels.
    `result` gets the sandbox and the reply so far, for finish_run() to save afterwards.

    Checkpointed per run: on a resumed attempt it continues from the last finished step."""
    reply = ""
    try:
        # 1. Sandbox with the latest saved code
        yield {"type": "status", "text": "Loading project…"}
        sandbox = await ensure_workspace(project_id)
        result["sandbox"] = sandbox
        yield {"type": "preview", "url": preview_url(sandbox)}
        yield {"type": "status", "text": "Thinking…"}

        agent = build_agent(sandbox, project_id, user_id, run_id)
        config = {
            "configurable": {"thread_id": str(run_id)},  # one checkpoint thread per run
            "run_name": "chat",
            "tags": [f"project:{project_id}"],
            "metadata": {"project_id": str(project_id), "user_id": str(user_id), "run_id": str(run_id)},
        }

        # 2a. Resumed attempt with a checkpoint → show what was already done, continue from there
        saved = (await agent.aget_state(config)) if resumed else None
        if saved and saved.values.get("messages"):
            events, reply = _replay(saved.values["messages"])
            for event in events:
                yield event
            if not saved.next:
                return  # the agent had already finished; only saving was left
            yield {"type": "status", "text": "Continuing where it left off…"}
            agent_input = None  # None = continue the saved thread
        else:
            # 2b. Fresh start (or it died before its first step was saved)
            memories = await load_memories(user_id)
            notes = await read_notes(sandbox)
            context = memory_context(memories, notes, summary)
            if resumed:
                note = ("Your previous attempt at this request was cut off by a server restart. "
                        "Some files may already be changed: check the current code first and don't redo finished work.")
                context = f"{context}\n\n{note}" if context else note
            msgs = list(history)
            if context:  # attach to the newest user message only; older turns stay identical → cache hits
                last = msgs[-1]
                msgs[-1] = {"role": "user", "content": f"<context>\n{context}\n</context>\n\n{last['content']}"}
            agent_input = {"messages": msgs}

        # 3. Run the agent: "messages" = live text, "updates" = finished steps with full tool args
        live_tools: dict[int, str] = {}              # content-block index → file tool whose args are streaming
        file_calls: dict[str, tuple[str, str]] = {}  # tool_call_id → (tool, path), until the tool has run
        async for mode, data in agent.astream(
            agent_input,
            stream_mode=["messages", "updates"],
            config=config,
            durability="sync",  # write each checkpoint before the next step starts (crash-safe)
        ):
            if mode == "messages":
                chunk, _meta = data
                if not isinstance(chunk, AIMessageChunk):
                    continue
                # The tool name arrives first; its args are still streaming
                for call in chunk.tool_call_chunks:
                    index = call.get("index")
                    if call.get("name"):
                        yield {"type": "status", "text": "Writing code…" if call["name"] in FILE_TOOLS else f"{describe(call['name'], None)}…"}
                        if call["name"] in FILE_TOOLS:
                            live_tools[index] = call["name"]
                            yield {"type": "file_start", "index": index, "tool": call["name"]}
                        else:
                            live_tools.pop(index, None)
                    # Partial JSON of the file tool's args (file_path, content / new_string) for live code
                    if call.get("args") and index in live_tools:
                        yield {"type": "file_delta", "index": index, "args": call["args"]}
                text = text_of(chunk)
                if text:
                    reply += text
                    yield {"type": "token", "text": text}

            else:  # "updates": a node finished. Pull out the full tool calls
                for update in data.values():
                    new_msgs = update.get("messages") if isinstance(update, dict) else None
                    if not isinstance(new_msgs, list):
                        continue
                    for msg in new_msgs:
                        # A file tool has run → the file on disk is updated
                        if isinstance(msg, ToolMessage) and msg.tool_call_id in file_calls:
                            tool, path = file_calls.pop(msg.tool_call_id)
                            yield {"type": "file_done", "tool": tool, "path": path}
                            continue
                        if not isinstance(msg, AIMessage):
                            continue
                        if msg.content and reply and not reply.endswith("\n"):
                            reply += "\n\n"  # separate text written before/after tool calls
                            yield {"type": "token", "text": "\n\n"}
                        live_tools.clear()  # this model call finished streaming
                        for call in msg.tool_calls:
                            if call["name"] in FILE_TOOLS and call.get("id"):
                                path = (call["args"].get("file_path") or "").removeprefix(APP_DIR + "/")
                                file_calls[call["id"]] = (call["name"], path)
                            if call["name"] == "write_todos":
                                yield {"type": "plan", "todos": call["args"].get("todos", [])}
                            label = describe(call["name"], call["args"])
                            yield {"type": "step", "text": label}
                            yield {"type": "status", "text": f"{label}…"}

    except Exception as e:
        logger.exception("Agent failed")
        result["error"] = f"{type(e).__name__}: {e}"[:500]  # the runner marks the run "failed"
        yield {"type": "error", "message": "Agent failed"}
    finally:
        result["reply"] = reply  # also runs when Stop cancels us mid-stream


async def finish_run(project_id: uuid.UUID, history: list[dict], user_id: uuid.UUID, result: dict):
    """Save the work. Always runs after run_agent (done, failed or stopped) and is never cancelled."""
    reply = result.get("reply", "")
    sandbox = result.get("sandbox")

    # Save the code to R2, even after an error or Stop, so partial work isn't lost
    if sandbox:
        try:
            yield {"type": "status", "text": "Saving…"}
            await save_workspace(project_id, sandbox, history[-1]["content"])
        except Exception:
            logger.exception("Saving workspace failed")
            yield {"type": "error", "message": "Could not save your files"}

    async with SessionLocal() as db:
        db.add(Message(project_id=project_id, role="assistant", content=reply or "(no reply)"))
        await db.commit()

    # Learn user preferences in the background (doesn't slow the reply)
    if reply:
        remember_in_background(user_id, history[-5:] + [{"role": "assistant", "content": reply}])
        run_in_background(maybe_summarize(project_id))  # fold old messages if the window is full

    yield {"type": "status", "text": ""}
