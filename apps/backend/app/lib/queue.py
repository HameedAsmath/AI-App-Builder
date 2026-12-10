"""API side of the run queue: put a run in Postgres, then ring the worker's doorbell.

The API never runs agents itself. A separate worker process (app/worker.py) claims and runs them."""
import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.redis import get_redis
from app.models import Run

ACTIVE = ("queued", "running")
NEW_CHANNEL = "runs:new"        # "there's work" → idle workers claim at once instead of waiting for their poll
CANCEL_CHANNEL = "runs:cancel"  # "stop run X" → the worker that owns X cancels it at once

BUSY = {
    "chat": "Busy: wait for the current reply to finish",
    "publish": "Busy: wait for publishing to finish",
}


async def create_run(db: AsyncSession, project_id: uuid.UUID, user_id: uuid.UUID,
                     kind: str, input: dict, extra: list | None = None) -> Run:
    """Insert a queued run (plus any extra rows, e.g. the user's message) in one commit.

    Postgres' unique index allows one queued/running run per project, so a second one → 409."""
    run = Run(project_id=project_id, user_id=user_id, kind=kind, input=input)
    db.add(run)
    for row in extra or []:
        db.add(row)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        busy_kind = await db.scalar(
            select(Run.kind).where(Run.project_id == project_id, Run.status.in_(ACTIVE))
        )
        raise HTTPException(409, BUSY.get(busy_kind, "Busy: try again in a moment"))

    try:
        await get_redis().publish(NEW_CHANNEL, str(run.id))
    except Exception:
        pass  # only a speed-up: workers also poll Postgres every second
    return run


async def request_cancel(run_id: uuid.UUID) -> None:
    """Tell whichever worker owns the run to stop it now (its heartbeat also checks the DB flag)."""
    try:
        await get_redis().publish(CANCEL_CHANNEL, str(run_id))
    except Exception:
        pass  # the heartbeat picks up cancel_requested within 10s
