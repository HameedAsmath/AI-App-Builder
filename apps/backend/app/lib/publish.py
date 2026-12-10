"""Publish a project to Vercel.

Flow: build the saved commit in the sandbox → if it fails, the agent fixes it (max 2 times)
→ upload that exact commit to Vercel → wait for READY → save the live URL.
"""
import asyncio
import io
import logging
import tarfile
import uuid
from collections.abc import Awaitable, Callable

from e2b import CommandExitException, Sandbox
from sqlalchemy import update

from app.lib import vercel
from app.lib.agent import build_agent
from app.lib.db import SessionLocal
from app.lib.sandbox import APP_DIR
from app.lib.workspace import ensure_workspace, save_workspace
from app.models import Deployment, Message, Project
from app.lib.supabase import sync_auth_urls

logger = logging.getLogger(__name__)

MAX_FIXES = 2
BUILD_DIR = "/home/user/build"     # separate folder: `next build` here doesn't disturb the dev server
ARCHIVE = "/home/user/site.tar"

FIX_PROMPT = """Publishing failed because the production build (`next build`) has errors.
Fix the code in /home/user/app so the production build succeeds. Keep the app's behaviour and design the same.
Do not run `npm run build` or `next build` (it would break the live preview).
Check your fix with: cd /home/user/app && npx tsc --noEmit
When done, reply with one short sentence describing what you fixed.

Build output (last lines):
{log}"""


class PublishError(Exception):
    """A failure whose message is safe to show the user."""


# --- Sandbox helpers (blocking → run in threads) ---

def _build(sb: Sandbox) -> tuple[bool, str]:
    """Run `next build` on the saved commit. Returns (ok, last lines of output)."""
    script = (
        f"rm -rf {BUILD_DIR} && mkdir -p {BUILD_DIR}"
        f" && git -C {APP_DIR} archive HEAD | tar -x -C {BUILD_DIR}"            # exactly the saved code
        f" && cp -al {APP_DIR}/node_modules {BUILD_DIR}/node_modules"           # hard links: instant, no copy
        f" && (cp {APP_DIR}/.env.local {BUILD_DIR}/ 2>/dev/null || true)"
        f" && cd {BUILD_DIR} && npm run build 2>&1"
    )
    try:
        sb.commands.run(script, timeout=600)
        return True, ""
    except CommandExitException as e:
        return False, ((e.stdout or "") + (e.stderr or ""))[-8000:]


def _files(sb: Sandbox) -> dict[str, bytes]:
    """The saved commit as {path: bytes}. No node_modules, .next or .env.local (git ignores them)."""
    sb.commands.run(f"git -C {APP_DIR} archive --format=tar -o {ARCHIVE} HEAD", timeout=120)
    data = bytes(sb.files.read(ARCHIVE, format="bytes"))
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        for m in tar.getmembers():
            if m.isfile() and not m.name.startswith(".loveable/"):  # project notes stay private
                files[m.name] = tar.extractfile(m).read()
    return files


# --- DB helpers ---

async def _update_project(project_id: uuid.UUID, **values) -> None:
    async with SessionLocal() as db:
        await db.execute(update(Project).where(Project.id == project_id).values(**values))
        await db.commit()


async def _update_dep(dep_id: uuid.UUID, **values) -> None:
    async with SessionLocal() as db:
        await db.execute(update(Deployment).where(Deployment.id == dep_id).values(**values))
        await db.commit()


# --- Agent fix ---

async def _fix(sb: Sandbox, project_id: uuid.UUID, user_id: uuid.UUID, log: str) -> str | None:
    """Let the coding agent fix the build, save it as a new version. Returns the new commit sha."""
    agent = build_agent(sb, project_id, user_id)
    result = await agent.ainvoke(
        {"messages": [{"role": "user", "content": FIX_PROMPT.format(log=log)}]},
        config={"run_name": "publish-fix", "tags": [f"project:{project_id}"], "recursion_limit": 80},
    )
    summary = result["messages"][-1].text or "Fixed a build error."
    sha = await save_workspace(project_id, sb, "Fix production build")
    async with SessionLocal() as db:  # show it in the chat so the user knows what changed
        db.add(Message(project_id=project_id, role="assistant", content=f"🔧 Before publishing: {summary}"))
        await db.commit()
    return sha


# --- Main job ---

async def publish(project_id: uuid.UUID, user_id: uuid.UUID,
                  report: Callable[[str], Awaitable[None]]) -> bool:
    """Run by the worker as a 'publish' run. Returns True if the site went live.

    Never raises on a normal failure: the error goes to the deployments table, GET /publish shows it.
    `report` sends the progress text ("Building on Vercel…") to the run's event stream."""
    dep_id = None
    try:
        async with SessionLocal() as db:
            project = await db.get(Project, project_id)
            dep = Deployment(project_id=project_id, sha=project.head_sha)
            db.add(dep)
            await db.commit()
            dep_id = dep.id
        sha = project.head_sha

        await report("Loading project…")
        sb = await ensure_workspace(project_id)

        # Vercel project (once) + public env vars (every time, in case Supabase was added later)
        name = f"lov-{project_id.hex[:12]}"
        if not project.vercel_project_id:
            await report("Creating the site…")
            project.vercel_project_id = await vercel.create_project(name)
            await _update_project(project_id, vercel_project_id=project.vercel_project_id)
        if project.supabase_url:
            await vercel.set_env(project.vercel_project_id, {
                "NEXT_PUBLIC_SUPABASE_URL": project.supabase_url,
                "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": project.supabase_key,
            })

        for attempt in range(MAX_FIXES + 1):
            last_try = attempt == MAX_FIXES

            # 1. Build check in the sandbox (fast, free, catches most errors)
            await report("Checking the build…")
            ok, log = await asyncio.to_thread(_build, sb)
            if not ok:
                if last_try:
                    raise PublishError("The app has build errors. Ask in chat to fix the build, then publish again.")
                await report("Fixing build errors…")
                sha = await _fix(sb, project_id, user_id, log) or sha
                continue

            # 2. Upload the exact saved commit and build on Vercel
            await report("Uploading…")
            files = await asyncio.to_thread(_files, sb)
            d = await vercel.create_deployment(name, project.vercel_project_id, files)
            await _update_dep(dep_id, sha=sha, vercel_deployment_id=d["id"])

            await report("Building on Vercel…")
            d = await vercel.wait_until_done(d["id"])
            if d["readyState"] == "READY":
                url = vercel.public_url(d)
                await _update_dep(dep_id, status="ready", url=url)
                await _update_project(project_id, published_url=url, published_sha=sha)
                await sync_auth_urls(project_id)   # login redirects work on the live site
                return True

            # Built in the sandbox but failed on Vercel (rare): same fix loop with Vercel's log
            if last_try:
                raise PublishError("The build failed on Vercel. Ask in chat to fix the build, then publish again.")
            await report("Fixing build errors…")
            log = await vercel.build_logs(d["id"])
            sha = await _fix(sb, project_id, user_id, log) or sha

    except PublishError as e:
        if dep_id:
            await _update_dep(dep_id, status="error", error=str(e))
    except asyncio.CancelledError:
        # Worker shutting down: this attempt is abandoned; the run is requeued and starts a fresh deployment
        if dep_id:
            await _update_dep(dep_id, status="error", error="Interrupted by a server restart")
        raise
    except Exception:
        logger.exception("Publish failed")
        if dep_id:
            await _update_dep(dep_id, status="error", error="Publishing failed. Please try again.")
    return False
