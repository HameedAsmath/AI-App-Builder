"""Read-only access to the app's source files in the sandbox (for the Code tab)."""
import asyncio
import posixpath
import shlex
import uuid

from e2b import Sandbox
from e2b.exceptions import FileNotFoundException
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.db import get_session
from app.lib.sandbox import APP_DIR
from app.lib.workspace import ensure_workspace
from app.models import User
from app.routes.project import get_own_project

router = APIRouter(prefix="/projects/{project_id}/files", tags=["files"])

MAX_BYTES = 500_000
HIDDEN_PREFIXES = (".git/", ".loveable/")

LANGUAGES = {
    "ts": "typescript", "tsx": "typescript", "js": "javascript", "jsx": "javascript",
    "mjs": "javascript", "cjs": "javascript", "json": "json", "css": "css", "md": "markdown",
    "html": "html", "sql": "sql", "yml": "yaml", "yaml": "yaml", "svg": "xml",
}


def _is_hidden(path: str) -> bool:
    name = posixpath.basename(path)
    return path.startswith(HIDDEN_PREFIXES) or name.startswith(".env")


def _safe_path(path: str) -> str:
    """Only relative paths inside the app; never secrets, git internals or project notes."""
    clean = posixpath.normpath(path or "")
    if (not path or path.startswith("/") or clean.startswith("..") or "/../" in f"/{clean}/"
            or clean == "." or _is_hidden(clean)):
        raise HTTPException(400, "Invalid path")
    return clean


def _list_files(sb: Sandbox) -> list[dict]:
    # Tracked + new files, respecting .gitignore (so node_modules, .next and .env.local never show).
    # Tracked files the agent just deleted are still in git's index: stat skips them ("|| true").
    out = sb.commands.run(
        "git ls-files -z --cached --others --exclude-standard | xargs -0 -r stat -c '%s %n' 2>/dev/null || true",
        cwd=APP_DIR, timeout=60,
    ).stdout
    files = []
    for line in out.splitlines():
        size, _, path = line.partition(" ")
        if path and not _is_hidden(path):
            files.append({"path": path, "size": int(size)})
    return sorted(files, key=lambda f: f["path"])


def _read_file(sb: Sandbox, path: str) -> bytes | None:
    """File bytes, or None if it doesn't exist. Raises 413 if too big."""
    full = shlex.quote(f"{APP_DIR}/{path}")
    size = sb.commands.run(f"if [ -f {full} ]; then stat -c %s {full}; fi", timeout=30).stdout.strip()
    if not size:
        return None
    if int(size) > MAX_BYTES:
        raise HTTPException(413, "File is too large to show")
    try:
        return bytes(sb.files.read(f"{APP_DIR}/{path}", format="bytes"))
    except FileNotFoundException:
        return None  # the agent deleted it between the size check and the read


@router.get("")
async def list_files(
    project_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)
) -> list[dict]:
    await get_own_project(project_id, user, db)
    sb = await ensure_workspace(project_id)
    return await asyncio.to_thread(_list_files, sb)


@router.get("/content")
async def file_content(
    project_id: uuid.UUID, path: str,
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session),
) -> dict:
    await get_own_project(project_id, user, db)
    clean = _safe_path(path)
    sb = await ensure_workspace(project_id)
    data = await asyncio.to_thread(_read_file, sb, clean)
    if data is None:
        raise HTTPException(404, "File not found")
    if b"\x00" in data:
        return {"path": clean, "binary": True}
    ext = clean.rsplit(".", 1)[-1].lower() if "." in clean else ""
    return {"path": clean, "content": data.decode("utf-8", errors="replace"),
            "language": LANGUAGES.get(ext, "plaintext")}
