import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.lib.db import Base


class Run(Base):
    """One agent job (e.g. answering a chat message). In Postgres so it survives crashes."""
    __tablename__ = "runs"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(default="chat")          # chat | publish
    status: Mapped[str] = mapped_column(default="queued")      # queued | running | done | failed | cancelled | interrupted
    input: Mapped[dict] = mapped_column(JSONB, default=dict)   # {"message": "..."}
    attempts: Mapped[int] = mapped_column(default=0, server_default="0")
    cancel_requested: Mapped[bool] = mapped_column(default=False, server_default="false")
    worker_id: Mapped[str | None]                              # which process is running it
    error: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    started_at: Mapped[datetime | None]
    heartbeat_at: Mapped[datetime | None]                      # "still alive" timestamp
    finished_at: Mapped[datetime | None]

    __table_args__ = (
        # Postgres allows only ONE queued/running run per project (replaces the in-memory run_locks)
        Index(
            "uq_runs_one_active_per_project", "project_id", unique=True,
            postgresql_where=text("status IN ('queued', 'running')"),
        ),
    )