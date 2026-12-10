"""Agent checkpoints (Level 3 durability) and tool-result dedupe.

Checkpointer: LangGraph saves the agent's state (all messages so far) to Postgres after every
step, keyed by thread_id = run id. If the worker dies, the next attempt continues from the
last finished step instead of starting the reply over.

ToolResultCache: remembers each finished tool call's result in Redis by tool_call_id. If a step
is replayed after a crash, a tool that already ran returns its saved result instead of running
twice (no second database, no second migration).
"""
import json
import logging
import uuid

from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import ToolMessage
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.lib.config import get_settings
from app.lib.redis import get_redis

logger = logging.getLogger(__name__)

TOOL_CACHE_TTL = 24 * 3600  # seconds; a run never takes this long

_pool: AsyncConnectionPool | None = None
_saver: AsyncPostgresSaver | None = None


def _dsn() -> str:
    # Same database as the app; psycopg wants a plain postgresql:// URL (no +asyncpg)
    return str(get_settings().database_url).replace("postgresql+asyncpg://", "postgresql://")


async def open_checkpointer() -> AsyncPostgresSaver:
    """Call once when the worker starts. Creates the checkpoint tables on first use."""
    global _pool, _saver
    _pool = AsyncConnectionPool(
        _dsn(), max_size=10, open=False,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
    )
    await _pool.open()
    _saver = AsyncPostgresSaver(_pool)
    await _saver.setup()  # idempotent
    return _saver


async def close_checkpointer() -> None:
    if _pool:
        await _pool.close()


def get_checkpointer() -> AsyncPostgresSaver | None:
    return _saver  # None outside the worker (e.g. publish fixes run without checkpoints)


async def forget_run(run_id: uuid.UUID) -> None:
    """The run is over: its checkpoints and cached tool results aren't needed any more."""
    try:
        if _saver:
            await _saver.adelete_thread(str(run_id))
        await get_redis().delete(_tools_key(run_id))
    except Exception:
        logger.exception("Could not clean up checkpoints for run %s", run_id)


def _tools_key(run_id: uuid.UUID) -> str:
    return f"run:{run_id}:tools"


class ToolResultCache(AgentMiddleware):
    """Wraps every tool call: run it once, remember the result, replay the result after a crash."""

    def __init__(self, run_id: uuid.UUID):
        super().__init__()
        self.key = _tools_key(run_id)

    async def awrap_tool_call(self, request, handler):
        call = request.tool_call
        call_id = call.get("id")
        redis = get_redis()
        if call_id:
            saved = await redis.hget(self.key, call_id)
            if saved is not None:
                logger.info("Tool %s (%s) already ran, reusing its result", call["name"], call_id)
                return ToolMessage(content=json.loads(saved), tool_call_id=call_id, name=call["name"])

        result = await handler(request)

        # Only plain results can be replayed; state updates (e.g. write_todos) are cheap to redo
        if call_id and isinstance(result, ToolMessage) and result.status != "error":
            await redis.hset(self.key, call_id, json.dumps(result.content))
            await redis.expire(self.key, TOOL_CACHE_TTL)
        return result
