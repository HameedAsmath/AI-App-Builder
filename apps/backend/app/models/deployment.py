import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column

from app.lib.db import Base


class Deployment(Base):
    """One publish attempt of a project to Vercel."""
    __tablename__ = "deployments"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    sha: Mapped[str]                              # commit being deployed
    vercel_deployment_id: Mapped[str | None]
    status: Mapped[str] = mapped_column(default="building")  # building | ready | error
    url: Mapped[str | None]
    error: Mapped[str | None]                     # short reason shown to the user
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())