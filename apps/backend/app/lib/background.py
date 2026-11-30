"""Fire-and-forget tasks (memory, summaries) that must not slow down the reply."""
import asyncio
from collections.abc import Coroutine

_tasks: set[asyncio.Task] = set()


def run_in_background(coro: Coroutine) -> None:
    task = asyncio.create_task(coro)
    _tasks.add(task)  # keep a reference so it isn't garbage-collected
    task.add_done_callback(_tasks.discard)