import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.background import run_in_background
from app.lib.config import get_settings
from app.lib.db import get_session
from app.lib.publish import progress, publish
from app.lib.workspace import run_locks
from app.models import Deployment, User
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
    if run_locks[project_id].locked() or project_id in progress:
        raise HTTPException(409, "The agent is busy. Try again when it has finished.")

    progress[project_id] = "Starting…"  # set now, so a double click gets 409
    run_in_background(publish(project_id, user.id))
    return {"status": "started"}


@router.get("")
async def publish_status(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> dict:
    """The page polls this every 2s while publishing."""
    project = await get_own_project(project_id, user, db)
    latest = await db.scalar(
        select(Deployment).where(Deployment.project_id == project_id)
        .order_by(Deployment.created_at.desc()).limit(1)
    )
    return {
        "publishing": project_id in progress,
        "progress": progress.get(project_id),
        "published_url": project.published_url,
        "has_changes": bool(project.head_sha) and project.head_sha != project.published_sha,
        "last_error": latest.error if latest and latest.status == "error" else None,
    }