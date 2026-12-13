import asyncio
import base64
import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.lib.config import get_settings
from app.lib.db import SessionLocal
from app.models import Project, SupabaseConnection

API = "https://api.supabase.com"


# --- Encrypt tokens at rest ---
def encrypt(text: str) -> str:
    return Fernet(get_settings().encryption_key).encrypt(text.encode()).decode()


def decrypt(text: str) -> str:
    return Fernet(get_settings().encryption_key).decrypt(text.encode()).decode()


# --- OAuth (with PKCE) ---
def new_pkce() -> tuple[str, str]:
    """Returns (verifier, challenge). The verifier stays with us; the challenge goes to Supabase."""
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode()).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    return verifier, challenge


def authorize_url(state: str, challenge: str) -> str:
    s = get_settings()
    params = {
        "client_id": s.supabase_client_id,
        "redirect_uri": s.supabase_redirect_uri,
        "response_type": "code",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    return f"{API}/v1/oauth/authorize?{urlencode(params)}"


async def _token_request(data: dict) -> dict:
    s = get_settings()
    async with httpx.AsyncClient(timeout=30) as client:  # default 5s is too tight for slow networks
        res = await client.post(
            f"{API}/v1/oauth/token",
            data=data,  # form-encoded
            auth=(s.supabase_client_id, s.supabase_client_secret),
            headers={"Accept": "application/json"},
        )
        res.raise_for_status()
        return res.json()


async def _save_tokens(user_id: uuid.UUID, tokens: dict) -> None:
    async with SessionLocal() as db:
        conn = await db.scalar(select(SupabaseConnection).where(SupabaseConnection.user_id == user_id))
        if not conn:
            conn = SupabaseConnection(user_id=user_id)
            db.add(conn)
        conn.access_token = encrypt(tokens["access_token"])
        if tokens.get("refresh_token"):
            conn.refresh_token = encrypt(tokens["refresh_token"])
        conn.expires_at = datetime.now(timezone.utc) + timedelta(seconds=tokens.get("expires_in", 3600))
        await db.commit()


async def exchange_code(user_id: uuid.UUID, code: str, verifier: str) -> None:
    tokens = await _token_request({
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": get_settings().supabase_redirect_uri,
        "code_verifier": verifier,
    })
    await _save_tokens(user_id, tokens)


async def get_access_token(user_id: uuid.UUID) -> str | None:
    """Valid access token for this user, refreshed if needed. None if not connected."""
    async with SessionLocal() as db:
        conn = await db.scalar(select(SupabaseConnection).where(SupabaseConnection.user_id == user_id))
    if not conn:
        return None
    if conn.expires_at > datetime.now(timezone.utc) + timedelta(minutes=1):
        return decrypt(conn.access_token)
    tokens = await _token_request({
        "grant_type": "refresh_token",
        "refresh_token": decrypt(conn.refresh_token),
    })
    await _save_tokens(user_id, tokens)
    return tokens["access_token"]


# --- Management API ---
async def _api(token: str, method: str, path: str, **kwargs):
    async with httpx.AsyncClient(base_url=API, timeout=60) as client:
        res = await client.request(method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs)
        res.raise_for_status()
        return res.json() if res.content else None


async def create_supabase_project(token: str, name: str) -> dict:
    """Create a Supabase project in the user's first org and wait until it's ready (1–3 min)."""
    orgs = await _api(token, "GET", "/v1/organizations")
    if not orgs:
        raise RuntimeError("No Supabase organization found")

    project = await _api(token, "POST", "/v1/projects", json={
        "name": name,
        "organization_slug": orgs[0]["slug"],
        "db_pass": secrets.token_urlsafe(24),  # required, but we never need it again
        "region_selection": {"type": "specific", "code": get_settings().supabase_region},
    })
    ref = project["ref"]

    for _ in range(60):  # wait up to ~5 minutes
        p = await _api(token, "GET", f"/v1/projects/{ref}")
        if p["status"] == "ACTIVE_HEALTHY":
            break
        await asyncio.sleep(5)
    else:
        raise RuntimeError("Supabase project did not become ready in time")

    keys = await _api(token, "GET", f"/v1/projects/{ref}/api-keys")
    key = next(k["api_key"] for k in keys if k.get("type") == "publishable" or k["name"] == "anon")
    return {"ref": ref, "url": f"https://{ref}.supabase.co", "key": key}


async def run_migration(token: str, ref: str, name: str, sql: str) -> None:
    await _api(token, "POST", f"/v1/projects/{ref}/database/migrations", json={"name": name, "query": sql})

async def enable_email_auth(token: str, ref: str) -> None:
    """Email + password login, no confirmation email (Supabase's built-in mailer is heavily rate-limited)."""
    await _api(token, "PATCH", f"/v1/projects/{ref}/config/auth", json={
        "external_email_enabled": True,
        "mailer_autoconfirm": True,
    })


async def sync_auth_urls(project_id: uuid.UUID) -> None:
    """Let auth redirects go to the current preview and the published site (exact URLs, no wildcards).
    Called after setup_auth, a new sandbox, and a publish. Never raises: login works without it."""
    try:
        async with SessionLocal() as db:
            p = await db.get(Project, project_id)
        if not (p and p.auth_enabled and p.supabase_ref):
            return
        urls = [u.rstrip("/") for u in (p.published_url, p.preview_url) if u]
        token = await get_access_token(p.user_id)
        if not token or not urls:
            return
        await _api(token, "PATCH", f"/v1/projects/{p.supabase_ref}/config/auth", json={
            "site_url": urls[0],                                # published site wins, else preview
            "uri_allow_list": ",".join(f"{u}/**" for u in urls),
        })
    except Exception:
        import logging
        logging.getLogger(__name__).exception("Syncing auth redirect URLs failed")