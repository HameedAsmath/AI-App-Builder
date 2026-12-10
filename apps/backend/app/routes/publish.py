import json
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.config import get_settings
from app.lib.db import get_session
from app.lib.events import stream_key
from app.lib.queue import ACTIVE, create_run
from app.lib.redis import get_redis
from app.models import Deployment, Run, User
from app.routes.project import get_own_project

router = APIRouter(prefix="/projects/{project_id}/publish", tags=["publish"])


@router.post("", status_code=202)
async def start_publish(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> dict[str, str]:
    project = await get_own_project(project_id, user, db)
    if not get_settings().vercel_token:
        raise HTTPException(503, "Publishing is not configured")
    if not project.head_sha:
        raise HTTPException(400, "Nothing to publish yet. Build something first.")
    run = await create_run(db, project_id, user.id, "publish", {})  # 409 if busy (a double click too)
    return {"status": "started", "run_id": str(run.id)}


async def _latest_progress(run_id) -> str:
    """The newest status text the worker wrote to the run's event stream."""
    entries = await get_redis().xrevrange(stream_key(run_id), count=5)
    for _, fields in entries:
        event = json.loads(fields["data"])
        if event.get("type") == "status" and event.get("text"):
            return event["text"]
    return "Starting…"  # queued, the worker hasn't picked it up yet


@router.get("")
async def publish_status(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> dict:
    """The page polls this every 2s while publishing."""
    project = await get_own_project(project_id, user, db)
    run_id = await db.scalar(
        select(Run.id).where(Run.project_id == project_id, Run.kind == "publish", Run.status.in_(ACTIVE))
    )
    latest = await db.scalar(
        select(Deployment).where(Deployment.project_id == project_id)
        .order_by(Deployment.created_at.desc()).limit(1)
    )
    return {
        "publishing": run_id is not None,
        "progress": await _latest_progress(run_id) if run_id else None,
        "published_url": project.published_url,
        "has_changes": bool(project.head_sha) and project.head_sha != project.published_sha,
        "last_error": latest.error if latest and latest.status == "error" else None,
    }