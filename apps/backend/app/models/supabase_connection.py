import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.lib.db import Base


class SupabaseConnection(Base):
    __tablename__ = "supabase_connections"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    access_token: Mapped[str]  
    refresh_token: Mapped[str]  
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))