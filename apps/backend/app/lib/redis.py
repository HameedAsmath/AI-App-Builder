"""One shared async Redis client for the whole app."""
from functools import lru_cache

from redis.asyncio import Redis

from app.lib.config import get_settings


@lru_cache
def get_redis() -> Redis:
    # decode_responses=True → returns str instead of bytes
    return Redis.from_url(
        str(get_settings().redis_url),
        decode_responses=True,
        socket_timeout=30,          # must be longer than XREAD BLOCK (10s), or idle streams time out
        socket_connect_timeout=5,   # still fail fast if Redis is down
        health_check_interval=30,   # ping idle pooled connections before reuse
    )