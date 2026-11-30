import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.db import get_session
from app.models import User, UserMemory

router = APIRouter(prefix="/memories", tags=["memories"])


class MemoryOut(BaseModel):
    id: uuid.UUID
    content: str

#just to see users memory and deleting it
@router.get("")
async def list_memories(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)) -> list[MemoryOut]:
    rows = await db.scalars(select(UserMemory).where(UserMemory.user_id == user.id).order_by(UserMemory.updated_at.desc()))
    return [MemoryOut(id=r.id, content=r.content) for r in rows]


@router.delete("/{memory_id}", status_code=204)
async def delete_memory(memory_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)) -> None:
    row = await db.get(UserMemory, memory_id)
    if not row or row.user_id != user.id:
        raise HTTPException(404, "Memory not found")
    await db.delete(row)
    await db.commit()