import json
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.db import SessionLocal, get_session
from app.lib.events import close_stream, emit, stream_key
from app.lib.queue import ACTIVE, request_cancel
from app.lib.redis import get_redis
from app.models import Message, Project, Run, User
from app.routes.project import get_own_project

router = APIRouter(tags=["runs"])


async def _own_run(run_id: uuid.UUID, user: User, db: AsyncSession) -> Run:
    run = await db.scalar(
        select(Run).join(Project, Project.id == Run.project_id)
        .where(Run.id == run_id, Project.user_id == user.id)
    )
    if not run:
        raise HTTPException(404, "Run not found")
    return run


@router.get("/runs/{run_id}/events")
async def run_events(
    run_id: uuid.UUID,
    last_event_id: str | None = Header(default=None),  # sent automatically by EventSource on reconnect
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_session),
) -> StreamingResponse:
    """Replay every event after Last-Event-ID, then stream new ones live."""
    await _own_run(run_id, user, db)

    async def stream():
        last = last_event_id or "0"
        while True:
            result = await get_redis().xread({stream_key(run_id): last}, block=10_000, count=200)
            if not result:
                # Nothing for 10s: if the run is over and its stream expired, stop; else keep alive
                async with SessionLocal() as s:
                    status = await s.scalar(select(Run.status).where(Run.id == run_id))
                if status not in ACTIVE:
                    yield f"data: {json.dumps({'type': 'done'})}\n\n"
                    return
                yield ": ping\n\n"
                continue
            for entry_id, fields in result[0][1]:
                last = entry_id
                yield f"id: {entry_id}\ndata: {fields['data']}\n\n"
                if json.loads(fields["data"]).get("type") == "done":
                    return

    return StreamingResponse(stream(), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
    })


@router.get("/projects/{project_id}/runs/active")
async def active_run(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> dict[str, str | None]:
    """Used on page load: is a chat reply running that the chat should re-attach to? (publish has its own poll)"""
    await get_own_project(project_id, user, db)
    run_id = await db.scalar(
        select(Run.id).where(Run.project_id == project_id, Run.kind == "chat", Run.status.in_(ACTIVE))
    )
    return {"run_id": str(run_id) if run_id else None}


@router.post("/runs/{run_id}/cancel", status_code=202)
async def stop_run(
    run_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> dict[str, str]:
    run = await _own_run(run_id, user, db)  # 404 unless it's this user's run
    if run.status not in ACTIVE:
        return {"status": run.status}

    # Not started / waiting to resume → cancel it right here (only if nobody claimed it meanwhile)
    cancelled = await db.scalar(
        update(Run).where(Run.id == run_id, Run.status == "queued")
        .values(status="cancelled", cancel_requested=True, finished_at=func.now())
        .returning(Run.id)
    )
    if cancelled:
        if run.kind == "chat":  # keep the chat history a proper user → assistant pair
            db.add(Message(project_id=run.project_id, role="assistant", content="(Stopped before it started.)"))
        await db.commit()
        await emit(run_id, {"type": "error", "message": "Stopped"})
        await close_stream(run_id)
        return {"status": "cancelled"}

    run.cancel_requested = True  # fallback: the worker's heartbeat reads this within 10s
    await db.commit()
    await request_cancel(run_id)  # normal path: the owning worker hears it on Redis at once
    return {"status": "cancelling"}