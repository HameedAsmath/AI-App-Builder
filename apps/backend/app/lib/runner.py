"""Worker side of the run queue: claim runs from Postgres, run them, stream their events to Redis.

Used only by the worker process (app/worker.py). Each run kind has a handler:
  chat    → the coding agent answers a message
  publish → build + deploy to Vercel
"""
import asyncio
import logging
import os
import socket
import uuid
from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import NamedTuple

from sqlalchemy import func, select, update

from app.lib.agent_run import finish_run, run_agent
from app.lib.checkpoint import forget_run
from app.lib.db import SessionLocal
from app.lib.events import close_stream, emit
from app.lib.publish import publish
from app.lib.summary import HARD_CAP
from app.lib.workspace import save_workspace
from app.models import Message, Project, Run

logger = logging.getLogger(__name__)

WORKER_ID = f"{socket.gethostname()}:{os.getpid()}"  # which process owns a run
HEARTBEAT_EVERY = 10  # seconds between "I'm alive" updates
STALE_AFTER = timedelta(seconds=30)  # no heartbeat this long → the owning process is dead
RECOVER_EVERY = 15  # seconds between recovery sweeps
MAX_ATTEMPTS = 3  # a run that keeps dying is given up on
SHUTDOWN_SAVE_TIMEOUT = 20  # seconds a shutting-down worker spends saving a run's files

_active: dict[uuid.UUID, asyncio.Task] = {}  # run_id → whole run task (kept so it isn't garbage-collected)
_agents: dict[uuid.UUID, asyncio.Task] = {}  # run_id → the agent-only task; Stop cancels just this


class Claimed(NamedTuple):
    id: uuid.UUID
    kind: str
    project_id: uuid.UUID
    user_id: uuid.UUID
    attempts: int
    input: dict


async def _set(run_id: uuid.UUID, **values) -> None:
    async with SessionLocal() as db:
        await db.execute(update(Run).where(Run.id == run_id).values(**values))
        await db.commit()


async def claim_next() -> Claimed | None:
    """Take the oldest queued run, or None if there is nothing to do.

    FOR UPDATE SKIP LOCKED: if another worker is claiming a row right now, skip it instead of
    waiting. So N workers can poll at once and never grab the same run."""
    async with SessionLocal() as db:
        next_id = (
            select(Run.id).where(Run.status == "queued", Run.attempts < MAX_ATTEMPTS)
            .order_by(Run.created_at).limit(1)
            .with_for_update(skip_locked=True)
            .scalar_subquery()
        )
        row = (await db.execute(
            update(Run).where(Run.id == next_id, Run.status == "queued")
            .values(status="running", worker_id=WORKER_ID, heartbeat_at=func.now(),
                    started_at=func.coalesce(Run.started_at, func.now()), attempts=Run.attempts + 1)
            .returning(Run.id, Run.kind, Run.project_id, Run.user_id, Run.attempts, Run.input)
        )).first()
        await db.commit()
    return Claimed(*row) if row else None


async def _heartbeat(run_id: uuid.UUID) -> None:
    """'I'm alive' every few seconds; also picks up a Stop if the Redis message was missed."""
    while True:
        await asyncio.sleep(HEARTBEAT_EVERY)
        try:
            async with SessionLocal() as db:
                cancel = await db.scalar(
                    update(Run).where(Run.id == run_id).values(heartbeat_at=func.now())
                    .returning(Run.cancel_requested)
                )
                await db.commit()
            if cancel:
                cancel_run(run_id)
        except Exception:
            logger.exception("Heartbeat failed for run %s", run_id)


# --- chat ---

async def _history(project: Project) -> list[dict]:
    """Unsummarized messages (incl. the new user message), capped, starting with a user turn."""
    async with SessionLocal() as db:
        rows = await db.scalars(
            select(Message).where(Message.project_id == project.id)
            .order_by(Message.created_at).offset(project.summarized_count)
        )
        history = [{"role": m.role, "content": m.content} for m in rows][-HARD_CAP:]
    while history and history[0]["role"] != "user":
        history.pop(0)
    return history


async def _run_agent_phase(run_id: uuid.UUID, project: Project, user_id: uuid.UUID,
                           history: list[dict], result: dict, resumed: bool) -> bool:
    """Run the agent in its own task and pump its events to Redis. Returns True if the user stopped it.

    Why a separate task: Stop must only interrupt the agent's thinking, never a Redis write
    (a half-done XADD can break the connection) or the save that comes after."""
    queue: asyncio.Queue[dict | None] = asyncio.Queue()

    async def produce() -> None:
        try:
            async for event in run_agent(project.id, history, user_id, project.chat_summary, result, run_id, resumed):
                queue.put_nowait(event)
        finally:
            queue.put_nowait(None)  # end marker, also after a Stop

    agent = asyncio.create_task(produce())
    _agents[run_id] = agent
    try:
        while (event := await queue.get()) is not None:
            await emit(run_id, event)
        await asyncio.wait({agent})  # make sure it has fully finished
    finally:
        _agents.pop(run_id, None)
        if not agent.done():  # the whole run is being cancelled (worker shutdown)
            agent.cancel()
    return agent.cancelled()


async def run_chat(run: Claimed) -> str:
    async with SessionLocal() as db:
        project = await db.get(Project, run.project_id)
    history = await _history(project)
    result: dict = {}  # filled by run_agent: sandbox + reply so far
    try:
        stopped = await _run_agent_phase(run.id, project, run.user_id, history, result, resumed=run.attempts > 1)
    except asyncio.CancelledError:
        # Worker shutting down mid-reply: commit the files changed so far, so the next attempt
        # finds them even if this sandbox is gone. The agent's own progress is in the checkpoint.
        if sandbox := result.get("sandbox"):
            try:
                await asyncio.wait_for(
                    save_workspace(run.project_id, sandbox, f"Work in progress: {history[-1]['content']}"),
                    SHUTDOWN_SAVE_TIMEOUT,
                )
            except Exception:
                logger.exception("Could not save work in progress for run %s", run.id)
        raise
    if stopped:
        await emit(run.id, {"type": "error", "message": "Stopped"})
    # Saving is never cancelled: partial work is kept after Stop or an error
    async for event in finish_run(run.project_id, history, run.user_id, result):
        await emit(run.id, event)
    if stopped:
        return "cancelled"
    if error := result.get("error"):
        await _set(run.id, error=error)  # files were still saved above; this is for finding failures
        return "failed"
    return "done"


# --- publish ---

async def run_publish(run: Claimed) -> str:
    async def report(text: str) -> None:
        await emit(run.id, {"type": "status", "text": text})  # GET /publish shows the latest one

    ok = await publish(run.project_id, run.user_id, report)
    return "done" if ok else "failed"


HANDLERS: dict[str, Callable[[Claimed], Awaitable[str]]] = {
    "chat": run_chat,
    "publish": run_publish,
}


# --- run lifecycle ---

async def execute_run(run: Claimed) -> None:
    beat = asyncio.create_task(_heartbeat(run.id))
    requeued = False
    try:
        if run.attempts > 1:
            await emit(run.id, {"type": "reset"})  # UI drops the half-written reply of the dead attempt
            await emit(run.id, {"type": "status", "text": "Resuming after a server restart…"})
        handler = HANDLERS.get(run.kind)
        if not handler:
            raise ValueError(f"Unknown run kind: {run.kind}")
        status = await handler(run)
        await _set(run.id, status=status, finished_at=func.now())
    except asyncio.CancelledError:
        # This worker is shutting down (deploy/restart): hand the run back so another worker resumes it
        requeued = True
        await _set(run.id, status="queued", worker_id=None)
        await emit(run.id, {"type": "status", "text": "Server restarting… your reply will resume shortly"})
    except Exception as e:
        logger.exception("Run %s failed", run.id)
        await emit(run.id, {"type": "error", "message": "Agent failed"})
        await _set(run.id, status="failed", error=str(e)[:500], finished_at=func.now())
    finally:
        beat.cancel()
        _active.pop(run.id, None)
        if not requeued:
            await close_stream(run.id)  # "done" only when the run is really over
            await forget_run(run.id)    # its checkpoints are only needed to resume


def start_run(run: Claimed) -> asyncio.Task:
    task = asyncio.create_task(execute_run(run))
    _active[run.id] = task
    return task


def active_count() -> int:
    return len(_active)


def cancel_run(run_id: uuid.UUID) -> bool:
    """Stop the agent of a chat run in this process. A no-op once it's saving, or for publish."""
    agent = _agents.get(run_id)
    if agent and not agent.done():
        agent.cancel()
        return True
    return False


async def release_runs(timeout: float = SHUTDOWN_SAVE_TIMEOUT + 10) -> None:
    """Graceful shutdown: cancel this worker's runs so each hands itself back to the queue
    while the DB and Redis still work. Another worker resumes them within a second."""
    tasks = list(_active.values())
    for task in tasks:
        task.cancel()
    if tasks:
        await asyncio.wait(tasks, timeout=timeout)


async def recover_stale_runs() -> None:
    """Runs whose worker died: put them back in the queue (or give up after MAX_ATTEMPTS)."""
    cutoff = func.now() - STALE_AFTER
    async with SessionLocal() as db:
        # 1. 'running' but silent → its worker crashed → back to the queue (any worker claims it)
        await db.execute(
            update(Run).where(Run.status == "running", Run.heartbeat_at < cutoff)
            .values(status="queued", worker_id=None)
        )
        # 2. Died too many times → give up
        gave_up = (await db.execute(
            update(Run).where(Run.status == "queued", Run.attempts >= MAX_ATTEMPTS)
            .values(status="failed", error="Interrupted too many times", finished_at=func.now())
            .returning(Run.id, Run.kind, Run.project_id)
        )).all()
        for _, kind, project_id in gave_up:
            if kind == "chat":  # keep the chat history a proper user → assistant pair
                db.add(Message(project_id=project_id, role="assistant",
                               content="(This reply was interrupted too many times. Please try again.)"))
        await db.commit()

    for run_id, _, _ in gave_up:
        await emit(run_id, {"type": "error", "message": "This was interrupted too many times. Please try again."})
        await close_stream(run_id)
        await forget_run(run_id)


async def recovery_loop() -> None:
    """Every worker runs this; the queries are safe to run from several at once."""
    while True:
        try:
            await recover_stale_runs()
        except Exception:
            logger.exception("Run recovery failed")
        await asyncio.sleep(RECOVER_EVERY)
