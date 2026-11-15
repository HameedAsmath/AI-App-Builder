import secrets

from fastapi import APIRouter, Cookie, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lib.auth import get_current_user
from app.lib.config import get_settings
from app.lib.db import get_session
from app.lib.supabase import authorize_url, exchange_code, new_pkce
from app.models import SupabaseConnection, User

router = APIRouter(prefix="/supabase", tags=["supabase"])
OAUTH_COOKIE = "sb_oauth"


@router.get("/connect")
async def connect(next: str = "/projects", user: User = Depends(get_current_user)) -> RedirectResponse:
    # Only allow paths on our own site; blocks redirects to evil.com (an "open redirect")
    if not next.startswith("/") or next.startswith("//"):
        next = "/projects"

    state = secrets.token_urlsafe(24)
    verifier, challenge = new_pkce()
    res = RedirectResponse(authorize_url(state, challenge))
    res.set_cookie(
        OAUTH_COOKIE, f"{state}.{verifier}.{next}", httponly=True, samesite="lax", max_age=600,
        secure=get_settings().environment == "production",
    )
    return res


@router.get("/callback")
async def callback(
    code: str | None = None,
    state: str | None = None,
    sb_oauth: str | None = Cookie(default=None),
    user: User = Depends(get_current_user),
) -> RedirectResponse:
    parts = sb_oauth.split(".", 2) if sb_oauth else []
    if len(parts) != 3:
        raise HTTPException(400, "OAuth session expired, try again")
    expected_state, verifier, next = parts

    # The user clicked "Cancel" on Supabase → no code, just go back
    if not code or not state:
        return RedirectResponse(f"{next}?supabase=cancelled")
    if not secrets.compare_digest(state, expected_state):
        raise HTTPException(400, "Invalid OAuth state")

    await exchange_code(user.id, code, verifier)
    res = RedirectResponse(f"{next}?supabase=connected")
    res.delete_cookie(OAUTH_COOKIE)
    return res


@router.get("/status")
async def status(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_session)) -> dict[str, bool]:
    conn = await db.scalar(select(SupabaseConnection).where(SupabaseConnection.user_id == user.id))
    return {"connected": conn is not None}