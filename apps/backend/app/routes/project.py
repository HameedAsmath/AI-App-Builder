import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.db import get_session
from app.models import Message, Project, User

from app.lib.sandbox import preview_url
from app.lib.workspace import ensure_workspace
from app.lib.sandbox import is_alive



router = APIRouter(prefix="/projects", tags=["projects"])

@router.post("/{project_id}/sandbox")
async def wake_sandbox(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> dict[str, str]:
    """Called when a project is opened: reconnect, or restore the code into a new sandbox."""
    await get_own_project(project_id, user, db)
    sb = await ensure_workspace(project_id)
    return {"preview_url": preview_url(sb)}


@router.get("/{project_id}/sandbox")
async def sandbox_status(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> dict[str, bool]:
    """Is the project's sandbox still running? The page polls this to detect expiry."""
    project = await get_own_project(project_id, user, db)
    return {"alive": await is_alive(project.sandbox_id)}


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class ProjectOut(BaseModel):
    id: uuid.UUID
    name: str
    preview_url: str | None
    published_url: str | None
    auth_enabled: bool
    has_database: bool
    has_changes: bool  # saved code differs from what is live
    last_message: str | None = None
    created_at: datetime
    updated_at: datetime


def to_out(p: Project, last_message: str | None = None, last_at: datetime | None = None) -> ProjectOut:
    return ProjectOut(
        id=p.id, name=p.name, preview_url=p.preview_url, published_url=p.published_url,
        auth_enabled=p.auth_enabled, has_database=bool(p.supabase_ref),
        has_changes=bool(p.head_sha) and p.head_sha != p.published_sha,
        last_message=last_message[:120] if last_message else None,
        created_at=p.created_at, updated_at=last_at or p.created_at,
    )


# Load a project only if it belongs to this user; otherwise 404
async def get_own_project(project_id: uuid.UUID, user: User, db: AsyncSession) -> Project:
    project = await db.scalar(
        select(Project).where(Project.id == project_id, Project.user_id == user.id)
    )
    if not project:
        raise HTTPException(404, "Project not found")
    return project


@router.get("")
async def list_projects(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> list[ProjectOut]:
    # Latest message per project in one query (no N+1)
    latest = (
        select(
            Message.project_id, Message.content, Message.created_at,
            func.row_number().over(partition_by=Message.project_id, order_by=Message.created_at.desc()).label("rn"),
        )
        .join(Project, Project.id == Message.project_id)
        .where(Project.user_id == user.id)
        .subquery()
    )
    updated = func.coalesce(latest.c.created_at, Project.created_at)
    rows = await db.execute(
        select(Project, latest.c.content, latest.c.created_at)
        .outerjoin(latest, and_(latest.c.project_id == Project.id, latest.c.rn == 1))
        .where(Project.user_id == user.id)
        .order_by(updated.desc())
    )
    return [to_out(p, content, last_at) for p, content, last_at in rows]


@router.post("", status_code=201)
async def create_project(
    body: ProjectCreate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> ProjectOut:
    project = Project(user_id=user.id, name=body.name)
    db.add(project)
    await db.commit()
    await db.refresh(project)  # reload to get created_at from the DB
    return to_out(project)


@router.get("/{project_id}")
async def get_project(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> ProjectOut:
    return to_out(await get_own_project(project_id, user, db))


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> None:
    project = await get_own_project(project_id, user, db)
    await db.delete(project)
    await db.commit()