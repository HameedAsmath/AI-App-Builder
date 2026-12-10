import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.db import get_session
from app.lib.queue import create_run
from app.models import Message, User
from app.routes.project import get_own_project

router = APIRouter(prefix="/projects/{project_id}", tags=["chat"])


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


@router.post("/chat", status_code=202)
async def chat(
    project_id: uuid.UUID,
    body: ChatBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, str]:
    """Queue a run and return at once. A worker runs it; the browser reads /runs/{run_id}/events."""
    await get_own_project(project_id, user, db)
    run = await create_run(  # 409 if a reply or a publish is already running for this project
        db, project_id, user.id, "chat", {"message": body.message},
        extra=[Message(project_id=project_id, role="user", content=body.message)],
    )
    return {"run_id": str(run.id)}