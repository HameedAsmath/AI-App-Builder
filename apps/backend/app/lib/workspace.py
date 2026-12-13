"""Keeps a project's sandbox in sync with its saved code in R2 (the source of truth)."""
import asyncio
import uuid

from e2b import CommandExitException, Sandbox
from sqlalchemy import select, update

from app.lib.db import SessionLocal
from app.lib.redis import get_redis
from app.lib.sandbox import APP_DIR, get_sandbox, preview_url
from app.lib.storage import get_bundle, put_bundle
from app.models import Project, ProjectVersion
from app.lib.supabase import sync_auth_urls


BUNDLE = "/tmp/repo.bundle"
GIT = "git -c user.name=Loveable -c user.email=agent@loveable.local"


# --- Small blocking helpers (run in threads) ---

def _sh(sb: Sandbox, cmd: str, timeout: int = 120) -> str:
    return sb.commands.run(cmd, cwd=APP_DIR, timeout=timeout).stdout.strip()


def _head(sb: Sandbox) -> str | None:
    try:
        return _sh(sb, "git rev-parse HEAD")
    except CommandExitException:
        return None  # no repo or no commits yet


def _ensure_repo(sb: Sandbox) -> None:
    """Make sure the app folder is a git repo with at least one commit."""
    if _head(sb) is None:
        _sh(sb, f"git init -q -b main && {GIT} add -A && {GIT} commit -q -m 'Initial Next.js app'")


def _restore(sb: Sandbox, bundle: bytes, sha: str, env: str | None) -> None:
    """Replace the sandbox's code with the saved version. node_modules and .next are kept (git ignores them)."""
    sb.files.write(BUNDLE, bundle)
    _sh(sb, f"rm -rf .git && git init -q -b main"
            f" && git fetch -q {BUNDLE} '+refs/heads/*:refs/remotes/saved/*'"
            f" && git reset -q --hard {sha} && git clean -fdq")
    _sh(sb, "npm install --no-audit --no-fund", timeout=600)  # fast if nothing changed
    if env:
        sb.files.write(f"{APP_DIR}/.env.local", env)


def _is_ahead_of(sb: Sandbox, saved_sha: str) -> bool:
    """True if the sandbox has the saved commit plus newer, not-yet-uploaded commits."""
    try:
        _sh(sb, f"git merge-base --is-ancestor {saved_sha} HEAD")
        return True
    except CommandExitException:
        return False  # saved commit unknown here (fresh sandbox) or history diverged


def _commit_and_bundle(sb: Sandbox, message: str, saved_sha: str | None) -> tuple[str, bytes] | None:
    """Commit all changes and pack the repo into one file. None if there's nothing new to save.

    "New" also covers a commit that's already made but was never uploaded: a save interrupted
    between `git commit` and the upload (worker restart) leaves a clean tree with a newer HEAD."""
    _ensure_repo(sb)
    if _sh(sb, "git status --porcelain"):
        msg_file = "/home/user/.loveable_commit_msg"   # our own file, not shared /tmp
        sb.files.write(msg_file, message)              # via file: no quoting problems
        _sh(sb, f"{GIT} add -A && {GIT} commit -q -F {msg_file} && rm -f {msg_file}")
    sha = _sh(sb, "git rev-parse HEAD")
    if sha == saved_sha:
        return None                                    # already saved
    if saved_sha is None and _sh(sb, "git rev-list --count HEAD") == "1":
        return None                                    # still the untouched starter app
    _sh(sb, f"git bundle create -q {BUNDLE} --all")
    return sha, bytes(sb.files.read(BUNDLE, format="bytes"))


def _env_for(project: Project) -> str | None:
    if not project.supabase_url:
        return None
    return (f"NEXT_PUBLIC_SUPABASE_URL={project.supabase_url}\n"
            f"NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY={project.supabase_key}\n")


# --- Public API ---

LOCK_TTL = 900  # seconds; a lock whose process died frees itself after this (npm install can take ~10 min)


async def ensure_workspace(project_id: uuid.UUID) -> Sandbox:
    """Return a running sandbox whose code matches the latest saved version."""
    # One connect/restore per project at a time, across the API and every worker (a Redis lock)
    async with get_redis().lock(f"lock:workspace:{project_id}", timeout=LOCK_TTL, blocking_timeout=LOCK_TTL):
        async with SessionLocal() as db:
            project = await db.get(Project, project_id)

        sb = await get_sandbox(project.sandbox_id)

        if project.head_sha:
            head = await asyncio.to_thread(_head, sb)
            if head != project.head_sha and not (
                # Ahead = an interrupted save's commit: keep it (the next save uploads it), don't wipe it
                head and await asyncio.to_thread(_is_ahead_of, sb, project.head_sha)
            ):  # new or out-of-sync sandbox
                bundle = await asyncio.to_thread(get_bundle, project_id)
                if bundle is None:
                    # Never continue on the starter app: the next save would overwrite the real history
                    raise RuntimeError(
                        f"Saved code for project {project_id} (commit {project.head_sha}) not found in R2"
                    )
                await asyncio.to_thread(_restore, sb, bundle, project.head_sha, _env_for(project))
        else:
            await asyncio.to_thread(_ensure_repo, sb)

        if sb.sandbox_id != project.sandbox_id:  # remember the new sandbox
            async with SessionLocal() as db:
                await db.execute(
                    update(Project).where(Project.id == project_id)
                    .values(sandbox_id=sb.sandbox_id, preview_url=preview_url(sb))
                )
                await db.commit()
                if project.auth_enabled:
                    await sync_auth_urls(project_id)   # new preview URL
        return sb


async def save_workspace(project_id: uuid.UUID, sb: Sandbox, message: str) -> str | None:
    """Commit the agent's changes and save them to R2. Returns the new commit sha."""
    async with SessionLocal() as db:
        saved_sha = await db.scalar(select(Project.head_sha).where(Project.id == project_id))
    result = await asyncio.to_thread(_commit_and_bundle, sb, message[:200], saved_sha)
    if not result:
        return None
    sha, bundle = result

    await asyncio.to_thread(put_bundle, project_id, bundle)  # 1. upload first…
    async with SessionLocal() as db:                         # 2. …then move the pointer
        await db.execute(update(Project).where(Project.id == project_id).values(head_sha=sha))
        db.add(ProjectVersion(project_id=project_id, sha=sha, message=message[:200]))
        await db.commit()
    return sha

NOTES = f"{APP_DIR}/.loveable/notes.md"


async def read_notes(sb: Sandbox) -> str:
    """Project memory, stored in the repo so it's versioned and restored with the code."""
    def _read() -> str:
        try:
            return sb.files.read(NOTES)
        except Exception:
            return ""  # no notes yet
    return (await asyncio.to_thread(_read))[:8000]