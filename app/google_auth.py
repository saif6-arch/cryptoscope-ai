"""Google OpenID Connect sign-in; disabled until provider settings are supplied."""
from __future__ import annotations

import os
import secrets
from urllib.parse import urlencode

from authlib.integrations.starlette_client import OAuth
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse

from .auth import _hash_password, _initialize_database, _database, _issue_session, _utc_now
from .database import INTEGRITY_ERRORS

router = APIRouter(prefix="/api/auth/google", tags=["authentication"])
GOOGLE_METADATA_URL = "https://accounts.google.com/.well-known/openid-configuration"


def _google_client():
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET")
    redirect_uri = os.getenv("GOOGLE_REDIRECT_URI")
    session_secret = os.getenv("CRYPTOSCOPE_SESSION_SECRET")
    if not client_id or not client_secret or not redirect_uri or not session_secret:
        raise HTTPException(status_code=503, detail="Google sign-in is not configured")
    oauth = OAuth()
    oauth.register(
        name="google",
        client_id=client_id,
        client_secret=client_secret,
        server_metadata_url=GOOGLE_METADATA_URL,
        client_kwargs={"scope": "openid email profile"},
    )
    return oauth.google, redirect_uri


def _frontend_url() -> str:
    return os.getenv("CRYPTOSCOPE_FRONTEND_URL", "https://saif6-arch.github.io").rstrip("/")


@router.get("/start")
async def google_start(request: Request):
    google, redirect_uri = _google_client()
    return await google.authorize_redirect(request, redirect_uri)


@router.get("/callback")
async def google_callback(request: Request):
    google, _ = _google_client()
    try:
        token = await google.authorize_access_token(request)
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Google sign-in could not be completed") from exc

    userinfo = token.get("userinfo") or {}
    email = str(userinfo.get("email") or "").strip().lower()
    if not email or userinfo.get("email_verified") is not True:
        raise HTTPException(status_code=403, detail="Google account must have a verified email")

    _initialize_database()
    with _database() as connection:
        row = connection.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if row is None:
            user_id = secrets.token_urlsafe(18)
            now = _utc_now().isoformat()
            # OAuth-only accounts get a random password that the user never receives.
            password_hash = _hash_password(secrets.token_urlsafe(48))
            try:
                connection.execute(
                    "INSERT INTO users(id, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
                    (user_id, email, password_hash, now),
                )
                connection.execute(
                    "INSERT INTO subscriptions(user_id, plan, status, current_period_end, updated_at) "
                    "VALUES (?, 'free', 'active', NULL, ?)",
                    (user_id, now),
                )
            except INTEGRITY_ERRORS:
                row = connection.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
                if row is None:
                    raise HTTPException(status_code=409, detail="Unable to create the account")
                user_id = row["id"]
        else:
            user_id = row["id"]

    response = RedirectResponse(
        url=f"{_frontend_url()}/?{urlencode({'auth': 'google_success'})}"
    )
    _issue_session(user_id, response)
    return response
