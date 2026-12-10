"""The worker process: runs chat replies and publishes, separately from the API.

Start:   uv run python -m app.worker
Reload:  uv run watchfiles --sigint-timeout 40 "python -m app.worker" app   (dev only; time to save)

Run as many workers as you like (on one machine or many): Postgres SKIP LOCKED makes sure
each run is claimed by exactly one. Restarting a worker hands its runs to the others.
"""
import asyncio
import logging
import signal
import uuid
from pathlib import Path

from dotenv import load_dotenv

# LangSmith reads its settings from os.environ, so load .env before the agent code is imported
load_dotenv(Path(__file__).resolve().parents[1] / ".env")

from app.lib import background  # noqa: E402
from app.lib.checkpoint import close_checkpointer, open_checkpointer  # noqa: E402
from app.lib.queue import CANCEL_CHANNEL, NEW_CHANNEL  # noqa: E402
from app.lib.redis import get_redis  # noqa: E402
from app.lib.runner import (  # noqa: E402
    WORKER_ID, active_count, cancel_run, claim_next, recovery_loop, release_runs, start_run,
)

logger = logging.getLogger("app.worker")

CONCURRENCY = 4    # runs at once per worker (each one is mostly waiting on the LLM and the sandbox)
POLL_EVERY = 1.0   # seconds; the Redis doorbell usually wakes us sooner


async def listen(wake: asyncio.Event) -> None:
    """Redis pub/sub: 'new run' → wake the claim loop; 'cancel X' → stop X if it's ours."""
    while True:
        pubsub = get_redis().pubsub()
        try:
            await pubsub.subscribe(NEW_CHANNEL, CANCEL_CHANNEL)
            while True:
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=5)
                if not msg:
                    continue
                if msg["channel"] == NEW_CHANNEL:
                    wake.set()
                elif msg["channel"] == CANCEL_CHANNEL:
                    cancel_run(uuid.UUID(msg["data"]))
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Redis listener failed, reconnecting")  # polling + heartbeat cover the gap
            await asyncio.sleep(2)
        finally:
            await pubsub.aclose()


async def claim_loop(stop: asyncio.Event, wake: asyncio.Event) -> None:
    while not stop.is_set():
        if active_count() < CONCURRENCY:
            try:
                run = await claim_next()
            except Exception:
                logger.exception("Claim failed")
                run = None
            if run:
                logger.info("Claimed %s run %s (attempt %s)", run.kind, run.id, run.attempts)
                start_run(run)
                continue  # maybe there's more work
        # Idle or full: wait for the doorbell, a poll tick, or shutdown
        wake.clear()
        stopping = asyncio.create_task(stop.wait())
        ringing = asyncio.create_task(wake.wait())
        await asyncio.wait({stopping, ringing}, timeout=POLL_EVERY, return_when=asyncio.FIRST_COMPLETED)
        stopping.cancel()
        ringing.cancel()


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    stop, wake = asyncio.Event(), asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)  # Ctrl+C / docker stop → graceful shutdown

    await open_checkpointer()  # agent state is saved per step, so a resumed run continues
    logger.info("Worker %s started (concurrency %s)", WORKER_ID, CONCURRENCY)
    helpers = [asyncio.create_task(listen(wake)), asyncio.create_task(recovery_loop())]
    await claim_loop(stop, wake)

    # Graceful shutdown: no new claims; hand running runs back; let memory/summary jobs finish
    logger.info("Shutting down: handing back %s run(s)", active_count())
    await release_runs()
    for task in helpers:
        task.cancel()
    if background._tasks:
        await asyncio.wait(list(background._tasks), timeout=10)
    await close_checkpointer()
    logger.info("Worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
