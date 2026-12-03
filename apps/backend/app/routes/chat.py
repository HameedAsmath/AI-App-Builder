import json
import logging
import uuid
import asyncio

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from langchain_core.messages import AIMessage, AIMessageChunk, ToolMessage
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.agent import build_agent
from app.lib.auth import get_current_user
from app.lib.db import SessionLocal, get_session
from app.lib.sandbox import preview_url

from app.models import Message, User
from app.routes.project import get_own_project
from app.lib.sandbox import APP_DIR
from app.lib.memory import load_memories, memory_context, remember_in_background
from app.lib.workspace import ensure_workspace, read_notes, save_workspace, run_locks
from app.lib.background import run_in_background
from app.lib.summary import HARD_CAP, maybe_summarize
from app.lib.publish import progress

router = APIRouter(prefix="/projects/{project_id}", tags=["chat"])
logger = logging.getLogger(__name__)

FILE_TOOLS = ("write_file", "edit_file")  # their arguments are streamed to the Code tab


class ChatBody(BaseModel):
    message: str = Field(min_length=1, max_length=20_000)


class MessageOut(BaseModel):
    id: uuid.UUID
    role: str
    content: str


@router.get("/messages")
async def list_messages(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> list[MessageOut]:
    await get_own_project(project_id, user, db)
    rows = await db.scalars(
        select(Message).where(Message.project_id == project_id).order_by(Message.created_at)
    )
    return [MessageOut(id=m.id, role=m.role, content=m.content) for m in rows]


@router.post("/chat")
async def chat(
    project_id: uuid.UUID,
    body: ChatBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_session),
) -> StreamingResponse:
    project = await get_own_project(project_id, user, db)

    if run_locks[project_id].locked() or project_id in progress:
        raise HTTPException(409, "Busy: wait for publishing or the current reply to finish")

    # Only messages not yet covered by the summary (normally 20–30), hard-capped
    rows = await db.scalars(
        select(Message).where(Message.project_id == project_id)
        .order_by(Message.created_at).offset(project.summarized_count)
    )
    history = [{"role": m.role, "content": m.content} for m in rows][-HARD_CAP:]

    db.add(Message(project_id=project_id, role="user", content=body.message))
    await db.commit()
    history.append({"role": "user", "content": body.message})
    while history[0]["role"] != "user":  # the model needs the conversation to start with a user turn
        history.pop(0)

    return StreamingResponse(
        with_heartbeat(stream_reply(project.id, history, user.id, project.chat_summary)),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",  # no-transform = don't gzip/buffer
            "X-Accel-Buffering": "no",                   # same, for nginx later in prod
        },
    )


def sse(data: dict) -> str:
    return f"data: {json.dumps(data)}\n\n"


def text_of(chunk: AIMessageChunk) -> str:
    if isinstance(chunk.content, str):
        return chunk.content
    return "".join(
        b.get("text", "") for b in chunk.content if isinstance(b, dict) and b.get("type") == "text"
    )

async def with_heartbeat(events, every: int = 10): # every 10 sec just to ping the browser to make the connection alive
    """Pass events through; send an SSE comment when nothing happened for `every` seconds."""
    queue: asyncio.Queue = asyncio.Queue()

    async def pump():
        try:
            async for event in events:
                await queue.put(event)
        finally:
            await queue.put(None)  # signals the end

    task = asyncio.create_task(pump())
    try:
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=every)
            except asyncio.TimeoutError:
                yield ": ping\n\n"  # comment line; the browser ignores it
                continue
            if event is None:
                break
            yield event
    finally:
        task.cancel()

async def stream_reply(project_id: uuid.UUID, history: list[dict], user_id: uuid.UUID, summary: str | None):
    """Hold the project's run lock for the whole agent run."""
    lock = run_locks[project_id]
    if lock.locked():  # lost a race with another run
        yield sse({"type": "error", "message": "Busy: wait for publishing or the current reply to finish"})
        yield sse({"type": "done"})
        return
    async with lock:
        async for event in _stream_reply(project_id, history, user_id, summary):
            yield event

async def _stream_reply(project_id: uuid.UUID, history: list[dict], user_id: uuid.UUID, summary: str | None):
    reply = ""
    sandbox = None
    try:
        # 1. Sandbox with the latest saved code
        yield sse({"type": "status", "text": "Loading project…"})
        sandbox = await ensure_workspace(project_id)
        yield sse({"type": "preview", "url": preview_url(sandbox)})
        yield sse({"type": "status", "text": "Thinking…"})

        # 2. Run the agent: "messages" = live text, "updates" = finished steps with full tool args
        memories = await load_memories(user_id)
        notes = await read_notes(sandbox)
        context = memory_context(memories, notes, summary)
        agent = build_agent(sandbox, project_id, user_id)
        live_tools: dict[int, str] = {}   # content-block index → file tool whose args are streaming
        file_calls: dict[str, tuple[str, str]] = {}  # tool_call_id → (tool, path), until the tool has run
        msgs = list(history)
        if context:  # attach to the newest user message only; older turns stay identical → cache hits
            last = msgs[-1]
            msgs[-1] = {"role": "user",
                "content": f"<context>\n{context}\n</context>\n\n{last['content']}"}
        async for mode, data in agent.astream(
            {"messages": msgs},
            stream_mode=["messages", "updates"],
            config={
                "run_name": "chat",
                "tags": [f"project:{project_id}"],
                "metadata": {"project_id": str(project_id), "user_id": str(user_id)},
            },
        ):
            if mode == "messages":
                chunk, _meta = data
                if not isinstance(chunk, AIMessageChunk):
                    continue
                # The tool name arrives first; its args are still streaming
                for call in chunk.tool_call_chunks:
                    index = call.get("index")
                    if call.get("name"):
                        yield sse({"type": "status", "text": "Writing code…" if call["name"] in FILE_TOOLS else f"{describe(call['name'], None)}…"})
                        if call["name"] in FILE_TOOLS:
                            live_tools[index] = call["name"]
                            yield sse({"type": "file_start", "index": index, "tool": call["name"]})
                        else:
                            live_tools.pop(index, None)
                    # Partial JSON of the file tool's args (file_path, content / new_string) for live code
                    if call.get("args") and index in live_tools:
                        yield sse({"type": "file_delta", "index": index, "args": call["args"]})
                text = text_of(chunk)
                if text:
                    reply += text
                    yield sse({"type": "token", "text": text})

            else:  # "updates": a node finished. Pull out the full tool calls
                for update in data.values():
                    new_msgs = update.get("messages") if isinstance(update, dict) else None
                    if not isinstance(new_msgs, list):
                        continue
                    for msg in new_msgs:
                        # A file tool has run → the file on disk is updated
                        if isinstance(msg, ToolMessage) and msg.tool_call_id in file_calls:
                            tool, path = file_calls.pop(msg.tool_call_id)
                            yield sse({"type": "file_done", "tool": tool, "path": path})
                            continue
                        if not isinstance(msg, AIMessage):
                            continue
                        if msg.content and reply and not reply.endswith("\n"):
                            reply += "\n\n"  # separate text written before/after tool calls
                            yield sse({"type": "token", "text": "\n\n"})
                        live_tools.clear()  # this model call finished streaming
                        for call in msg.tool_calls:
                            if call["name"] in FILE_TOOLS and call.get("id"):
                                path = (call["args"].get("file_path") or "").removeprefix(APP_DIR + "/")
                                file_calls[call["id"]] = (call["name"], path)
                            if call["name"] == "write_todos":
                                yield sse({"type": "plan", "todos": call["args"].get("todos", [])})
                            label = describe(call["name"], call["args"])
                            yield sse({"type": "step", "text": label}) # “Editing app/page.tsx”.
                            yield sse({"type": "status", "text": f"{label}…"}) # [{content, status}]
    except Exception:
        logger.exception("Agent failed")
        yield sse({"type": "error", "message": "Agent failed"})

    # 3. Save the code to R2, even after an error, so partial work isn't lost
    if sandbox:
        try:
            yield sse({"type": "status", "text": "Saving…"})
            await save_workspace(project_id, sandbox, history[-1]["content"])
        except Exception:
            logger.exception("Saving workspace failed")
            yield sse({"type": "error", "message": "Could not save your files"})

    async with SessionLocal() as db:
        db.add(Message(project_id=project_id, role="assistant", content=reply or "(no reply)"))
        await db.commit()
    
    # Learn user preferences in the background (doesn't slow the reply)
    if reply:
        remember_in_background(user_id, history[-5:] + [{"role": "assistant", "content": reply}])
        run_in_background(maybe_summarize(project_id))  # fold old messages if the window is full

    yield sse({"type": "status", "text": ""})
    yield sse({"type": "done"})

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