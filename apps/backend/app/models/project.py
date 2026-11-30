import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column

from app.lib.db import Base


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str]
    sandbox_id: Mapped[str | None]
    preview_url: Mapped[str | None]

    supabase_ref: Mapped[str | None]
    supabase_url: Mapped[str | None]
    supabase_key: Mapped[str | None]  # publishable key

    head_sha: Mapped[str | None]  # latest saved commit; its bundle is in R2

    chat_summary: Mapped[str | None]  # summary of older messages no longer sent to the model
    summarized_count: Mapped[int] = mapped_column(default=0, server_default="0")  # how many messages it covers
    
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())