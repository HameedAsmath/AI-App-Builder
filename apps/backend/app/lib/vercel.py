"""Tiny Vercel REST client: project, env vars, file upload, deployment, status, build logs."""
import asyncio
import hashlib

import httpx

from app.lib.config import get_settings

API = "https://api.vercel.com"


class VercelError(Exception):
    pass


def _params() -> dict:
    team = get_settings().vercel_team_id
    return {"teamId": team} if team else {}


def _headers(extra: dict | None = None) -> dict:
    return {"Authorization": f"Bearer {get_settings().vercel_token}", **(extra or {})}


async def _call(method: str, path: str, **kwargs) -> dict:
    """One API call; raises VercelError with Vercel's message on failure."""
    async with httpx.AsyncClient(base_url=API, timeout=60) as client:
        r = await client.request(method, path, params={**_params(), **kwargs.pop("params", {})},
                                 headers=_headers(kwargs.pop("headers", None)), **kwargs)
    if r.status_code >= 400:
        try:
            msg = r.json().get("error", {}).get("message", r.text)
        except ValueError:
            msg = r.text
        raise VercelError(f"Vercel {method} {path} → {r.status_code}: {msg}")
    return r.json() if r.content else {}


# --- Project ---

async def create_project(name: str) -> str:
    """Create a Next.js project with public production URL. Returns the project id."""
    data = await _call("POST", "/v11/projects", json={"name": name, "framework": "nextjs"})
    # New projects protect deployments behind Vercel login by default → turn it off (it's a public site)
    await _call("PATCH", f"/v9/projects/{data['id']}", json={"ssoProtection": None})
    return data["id"]


async def set_env(project_id: str, env: dict[str, str]) -> None:
    """Create or overwrite env vars for production builds."""
    if not env:
        return
    await _call("POST", f"/v10/projects/{project_id}/env", params={"upsert": "true"}, json=[
        {"key": k, "value": v, "type": "plain", "target": ["production"]} for k, v in env.items()
    ])


# --- Files + deployment ---

async def _upload(path: str, content: bytes, sem: asyncio.Semaphore) -> dict:
    """Upload one file by its SHA-1 (Vercel skips files it already has)."""
    sha = hashlib.sha1(content).hexdigest()
    async with sem:
        await _call("POST", "/v2/files", content=content, headers={
            "Content-Type": "application/octet-stream",
            "x-vercel-digest": sha,
        })
    return {"file": path, "sha": sha, "size": len(content)}


async def create_deployment(name: str, project_id: str, files: dict[str, bytes]) -> dict:
    """Upload files, then start a production build. Returns {id, url, readyState}."""
    sem = asyncio.Semaphore(8)  # 8 uploads at a time
    manifest = await asyncio.gather(*(_upload(p, c, sem) for p, c in files.items()))
    return await _call("POST", "/v13/deployments", json={
        "name": name,
        "project": project_id,
        "target": "production",
        "files": manifest,
        "projectSettings": {"framework": "nextjs"},
    })


async def get_deployment(deployment_id: str) -> dict:
    """readyState: QUEUED | INITIALIZING | BUILDING | READY | ERROR | CANCELED"""
    return await _call("GET", f"/v13/deployments/{deployment_id}")


async def wait_until_done(deployment_id: str, timeout: int = 600) -> dict:
    """Poll every 5s until READY / ERROR / CANCELED."""
    for _ in range(timeout // 5):
        d = await get_deployment(deployment_id)
        if d["readyState"] in ("READY", "ERROR", "CANCELED"):
            return d
        await asyncio.sleep(5)
    raise VercelError("Deployment timed out")


async def build_logs(deployment_id: str, last: int = 80) -> str:
    """Last lines of the Vercel build output (used to let the agent fix the error)."""
    async with httpx.AsyncClient(base_url=API, timeout=60) as client:
        r = await client.get(f"/v3/deployments/{deployment_id}/events",
                             params={**_params(), "builds": 1, "limit": -1}, headers=_headers())
    try:
        events = r.json()
    except ValueError:
        return r.text[-4000:]
    lines = [e.get("payload", {}).get("text") or e.get("text", "") for e in events if isinstance(e, dict)]
    return "\n".join(l for l in lines if l)[-8000:] if lines else ""


def public_url(deployment: dict) -> str:
    """Stable production URL (alias like lov-xxxx.vercel.app), not the per-deploy URL."""
    aliases = deployment.get("alias") or []
    return f"https://{aliases[0] if aliases else deployment['url']}"