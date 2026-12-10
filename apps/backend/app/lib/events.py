"""Run events live in one Redis Stream per run: replayable, shared, auto-expiring."""
import json
import uuid

from app.lib.redis import get_redis

TTL = 24 * 60 * 60  # keep a finished run's events for 24h (for replay after a refresh)


def stream_key(run_id: uuid.UUID) -> str:
    return f"run:{run_id}:events"


async def emit(run_id: uuid.UUID, event: dict) -> None:
    """Append one event; Redis gives it a time-ordered id (used as the SSE id)."""
    await get_redis().xadd(stream_key(run_id), {"data": json.dumps(event)}, maxlen=50_000, approximate=True)


async def close_stream(run_id: uuid.UUID) -> None:
    """Last event of every run; then let Redis delete the stream after TTL."""
    await emit(run_id, {"type": "done"})
    await get_redis().expire(stream_key(run_id), TTL)