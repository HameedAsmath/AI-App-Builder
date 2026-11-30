"""Rolling summary: fold old chat messages into projects.chat_summary so the prompt stays small."""
import logging
import uuid

from langchain_anthropic import ChatAnthropic
from sqlalchemy import select, update

from app.lib.config import get_settings
from app.lib.db import SessionLocal
from app.models import Message, Project

logger = logging.getLogger(__name__)

WINDOW = 20    # messages always sent as-is
BATCH = 10     # summarise once WINDOW + BATCH messages are unsummarised
HARD_CAP = 40  # never send more than this many messages, even if summarising fails

PROMPT = """You maintain a running summary of a conversation between a user and an AI app builder.
Merge the PREVIOUS SUMMARY with the NEW MESSAGES into one updated summary.
Keep: what the user asked for, decisions made, design choices, features built, open problems,
and anything the user said to remember. Drop: greetings, filler, code.
Max ~500 words, bullet points."""


def _text(content) -> str:
    if isinstance(content, str):
        return content
    return "".join(b.get("text", "") for b in content if isinstance(b, dict))


async def maybe_summarize(project_id: uuid.UUID) -> None:
    try:
        async with SessionLocal() as db:
            project = await db.get(Project, project_id)
            done = project.summarized_count
            rows = list(await db.scalars(
                select(Message).where(Message.project_id == project_id)
                .order_by(Message.created_at).offset(done)
            ))
        if len(rows) <= WINDOW + BATCH:
            return  # not enough new messages yet

        to_fold = rows[: len(rows) - WINDOW]  # everything except the latest WINDOW
        transcript = "\n".join(f"{m.role.upper()}: {m.content[:2000]}" for m in to_fold)

        s = get_settings()
        llm = ChatAnthropic(model=s.memory_model, api_key=s.anthropic_api_key, max_tokens=1500)
        resp = await llm.ainvoke([
            ("system", PROMPT),
            ("human", f"PREVIOUS SUMMARY:\n{project.chat_summary or '(none)'}\n\nNEW MESSAGES:\n{transcript}"),
        ])

        async with SessionLocal() as db:
            # Only apply if nobody else summarised meanwhile (summarized_count unchanged)
            await db.execute(
                update(Project)
                .where(Project.id == project_id, Project.summarized_count == done)
                .values(chat_summary=_text(resp.content).strip(), summarized_count=done + len(to_fold))
            )
            await db.commit()
    except Exception:
        logger.exception("Summarising chat failed")  # never break chat because of this