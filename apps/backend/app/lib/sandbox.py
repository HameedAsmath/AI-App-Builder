import asyncio

from e2b import Sandbox
from e2b.exceptions import SandboxNotFoundException


from app.lib.config import get_settings

APP_DIR = "/home/user/app"
PORT = 3000
LIFETIME = 60 * 60  # sandbox stays alive 1 hour after last use
TEMPLATE = "loveable-nextjs"


def _create() -> Sandbox:
    """New sandbox from our template: Next.js is installed and `next dev` is already running."""
    return Sandbox.create(template=TEMPLATE, api_key=get_settings().e2b_api_key, timeout=LIFETIME, network={"allow_public_traffic": True})


def _connect(sandbox_id: str) -> Sandbox | None:
    """Reconnect to an existing sandbox, or None if it has expired."""
    try:
        sb = Sandbox.connect(sandbox_id, api_key=get_settings().e2b_api_key)
        sb.set_timeout(LIFETIME)  # extend its life
        return sb
    except Exception:
        return None


async def get_sandbox(sandbox_id: str | None) -> Sandbox:
    # The E2B client used here is blocking, so run it in a thread to keep FastAPI responsive
    if sandbox_id:
        sb = await asyncio.to_thread(_connect, sandbox_id)
        if sb:
            return sb
    return await asyncio.to_thread(_create)


def preview_url(sb: Sandbox) -> str:
    return f"https://{sb.get_host(PORT)}"


def _is_alive(sandbox_id: str) -> bool:
    try:
        info = Sandbox.get_info(sandbox_id, api_key=get_settings().e2b_api_key)
        return info.state == "running"
    except SandboxNotFoundException:
        return False  # expired or killed


async def is_alive(sandbox_id: str | None) -> bool:
    """Cheap check: does this sandbox still exist? Does NOT extend its lifetime."""
    if not sandbox_id:
        return False
    return await asyncio.to_thread(_is_alive, sandbox_id)