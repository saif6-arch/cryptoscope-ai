"""Cookie-based account authentication and Free-plan provisioning.

SQLite is a development foundation; production requires durable database storage
and operational controls before real customer accounts are enabled.
"""
from __future__ import annotations
import base64, hashlib, hmac, os, re, secrets, struct
from datetime import datetime, timedelta, timezone
from typing import Annotated
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field
from .database import database as _database, initialize_database as _initialize_database, INTEGRITY_ERRORS
from .entitlements import plan_catalog, resolve_entitlements

SESSION_COOKIE = "cs_session"
SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
PASSWORD_ITERATIONS = 600_000
EMAIL_PATTERN = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$")
router = APIRouter(prefix="/api/auth", tags=["authentication"])

class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)

def _utc_now() -> datetime:
    return datetime.now(timezone.utc)

def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PASSWORD_ITERATIONS)
    return f"pbkdf2_sha256\u0024{PASSWORD_ITERATIONS}\u0024{salt.hex()}\u0024{digest.hex()}"

def _verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, iterations, salt_hex, digest_hex = encoded.split("\u0024", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), int(iterations))
        return hmac.compare_digest(actual.hex(), digest_hex)
    except (ValueError, TypeError):
        return False

DUMMY_PASSWORD_HASH = _hash_password("constant-time-placeholder-password")

def _allowed_origins() -> set[str]:
    configured = os.getenv("CRYPTOSCOPE_ALLOWED_ORIGINS", "https://saif6-arch.github.io,https://cryptoscope-ai.enzonic.dev")
    return {item.strip().rstrip("/") for item in configured.split(",") if item.strip()}

def _require_allowed_origin(origin: str | None = Header(default=None, alias="Origin")) -> None:
    if not origin or origin.rstrip("/") not in _allowed_origins():
        raise HTTPException(status_code=403, detail="Request origin is not allowed")

def _issue_session(user_id: str, response: Response) -> None:
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    now = _utc_now()
    expires = now + timedelta(seconds=SESSION_TTL_SECONDS)
    _initialize_database()
    with _database() as connection:
        connection.execute(
            "INSERT INTO auth_sessions(token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            (token_hash, user_id, expires.isoformat(), now.isoformat()),
        )
    response.set_cookie(
        key=SESSION_COOKIE, value=raw_token, max_age=SESSION_TTL_SECONDS,
        httponly=True, secure=os.getenv("CRYPTOSCOPE_COOKIE_SECURE", "true").lower() == "true",
        samesite=os.getenv("CRYPTOSCOPE_COOKIE_SAMESITE", "none").lower(), path="/",
    )

def _current_user(cs_session: Annotated[str | None, Cookie()] = None) -> dict:
    if not cs_session:
        raise HTTPException(status_code=401, detail="Authentication required")
    token_hash = hashlib.sha256(cs_session.encode()).hexdigest()
    _initialize_database()
    expired = False
    with _database() as connection:
        row = connection.execute("""
            SELECT users.id, users.email, subscriptions.plan, subscriptions.status,
                   subscriptions.current_period_end, auth_sessions.expires_at
            FROM auth_sessions
            JOIN users ON users.id = auth_sessions.user_id
            JOIN subscriptions ON subscriptions.user_id = users.id
            WHERE auth_sessions.token_hash = ?
        """, (token_hash,)).fetchone()
        if row is not None and row["expires_at"] <= _utc_now().isoformat():
            connection.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash,))
            expired = True
    if row is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    if expired:
        raise HTTPException(status_code=401, detail="Session expired")
    return dict(row)

def _mfa_cipher() -> Fernet:
    key = os.getenv("CRYPTOSCOPE_MFA_ENCRYPTION_KEY", "").strip()
    if not key: raise HTTPException(status_code=503, detail="MFA encryption key is not configured")
    try: return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as exc: raise HTTPException(status_code=503, detail="MFA encryption key is invalid") from exc

def _totp_counter_now() -> int:
    return int(datetime.now(timezone.utc).timestamp()) // 30


def _totp_code(secret: str, at: int | None = None) -> str:
    counter = int(at // 30) if at is not None else _totp_counter_now()
    key = base64.b32decode(secret.upper() + "=" * ((8 - len(secret) % 8) % 8))
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1000000
    return f"{number:06d}"

def _matching_totp_counter(secret: str, code: str | None) -> int | None:
    if not code or not re.fullmatch(r"\d{6}", code): return None
    current = _totp_counter_now()
    for counter in (current - 1, current, current + 1):
        expected = _totp_code(secret, counter * 30)
        if hmac.compare_digest(expected, code):
            return counter
    return None

def _verify_totp(secret: str, code: str | None) -> bool:
    return _matching_totp_counter(secret, code) is not None

def require_mfa_for_user(user_id: str, code: str | None) -> None:
    _initialize_database()
    invalid_code = False
    with _database() as connection:
        row = connection.execute("SELECT encrypted_secret, enabled, failed_attempts, locked_until, last_counter FROM user_mfa WHERE user_id = ?", (user_id,)).fetchone()
        if row is None or not row["enabled"]:
            raise HTTPException(status_code=403, detail="Enable authenticator MFA before connecting or placing Testnet orders")
        now = _utc_now()
        if row["locked_until"] and row["locked_until"] > now.isoformat():
            raise HTTPException(status_code=429, detail="MFA is temporarily locked; try again later")
        try:
            secret = _mfa_cipher().decrypt(row["encrypted_secret"].encode()).decode()
        except (InvalidToken, UnicodeDecodeError) as exc:
            raise HTTPException(status_code=503, detail="MFA secret cannot be decrypted") from exc
        matched_counter = _matching_totp_counter(secret, code)
        if matched_counter is None or (row["last_counter"] is not None and matched_counter <= int(row["last_counter"])):
            attempts = int(row["failed_attempts"]) + 1
            locked_until = (now + timedelta(minutes=15)).isoformat() if attempts >= 5 else row["locked_until"]
            connection.execute("UPDATE user_mfa SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE user_id = ?", (attempts, locked_until, now.isoformat(), user_id))
            invalid_code = True
        else:
            connection.execute("UPDATE user_mfa SET failed_attempts = 0, locked_until = NULL, last_counter = ?, updated_at = ? WHERE user_id = ?", (matched_counter, now.isoformat(), user_id))
    if invalid_code:
        raise HTTPException(status_code=401, detail="Authenticator code is invalid")

class MfaCode(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(pattern=r"^\d{6}$")

@router.get("/mfa/status")
def mfa_status(user: Annotated[dict, Depends(_current_user)]):
    _initialize_database()
    with _database() as connection: row = connection.execute("SELECT enabled FROM user_mfa WHERE user_id = ?", (user["id"],)).fetchone()
    return {"enabled": bool(row and row["enabled"]), "method": "totp"}

@router.post("/mfa/setup")
def mfa_setup(user: Annotated[dict, Depends(_current_user)], _origin: Annotated[None, Depends(_require_allowed_origin)]):
    secret = base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")
    now = _utc_now().isoformat()
    encrypted = _mfa_cipher().encrypt(secret.encode()).decode()
    _initialize_database()
    with _database() as connection:
        existing = connection.execute("SELECT enabled FROM user_mfa WHERE user_id = ?", (user["id"],)).fetchone()
        if existing is not None and existing["enabled"]:
            raise HTTPException(status_code=409, detail="MFA is already enabled. Disable it with the current authenticator code before enrolling a new device.")
        connection.execute("INSERT INTO user_mfa(user_id, encrypted_secret, enabled, failed_attempts, locked_until, last_counter, updated_at) VALUES (?, ?, 0, 0, NULL, NULL, ?) ON CONFLICT(user_id) DO UPDATE SET encrypted_secret = excluded.encrypted_secret, enabled = 0, failed_attempts = 0, locked_until = NULL, last_counter = NULL, updated_at = excluded.updated_at", (user["id"], encrypted, now))
    label = "CryptoScope AI:" + user["email"]
    uri = "otpauth://totp/" + label + "?secret=" + secret + "&issuer=CryptoScope%20AI&algorithm=SHA1&digits=6&period=30"
    return {"secret": secret, "otpauth_uri": uri, "message": "Add this secret to an authenticator app, then confirm with its six-digit code. The secret is shown only during setup."}

@router.post("/mfa/enable")
def mfa_enable(body: MfaCode, user: Annotated[dict, Depends(_current_user)], _origin: Annotated[None, Depends(_require_allowed_origin)]):
    _initialize_database()
    invalid_code = False
    with _database() as connection:
        row = connection.execute("SELECT encrypted_secret, enabled, failed_attempts, locked_until, last_counter FROM user_mfa WHERE user_id = ?", (user["id"],)).fetchone()
        if row is None:
            raise HTTPException(status_code=409, detail="Start MFA setup first")
        if row["enabled"]:
            raise HTTPException(status_code=409, detail="MFA is already enabled")
        now = _utc_now()
        if row["locked_until"] and row["locked_until"] > now.isoformat():
            raise HTTPException(status_code=429, detail="MFA enrollment is temporarily locked; try again later")
        try:
            secret = _mfa_cipher().decrypt(row["encrypted_secret"].encode()).decode()
        except (InvalidToken, UnicodeDecodeError) as exc:
            raise HTTPException(status_code=503, detail="MFA secret cannot be decrypted") from exc
        matched_counter = _matching_totp_counter(secret, body.code)
        if matched_counter is None or (row["last_counter"] is not None and matched_counter <= int(row["last_counter"])):
            attempts = int(row["failed_attempts"]) + 1
            locked_until = (now + timedelta(minutes=15)).isoformat() if attempts >= 5 else row["locked_until"]
            connection.execute("UPDATE user_mfa SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE user_id = ?", (attempts, locked_until, now.isoformat(), user["id"]))
            invalid_code = True
        else:
            connection.execute("UPDATE user_mfa SET enabled = 1, failed_attempts = 0, locked_until = NULL, last_counter = ?, updated_at = ? WHERE user_id = ?", (matched_counter, now.isoformat(), user["id"]))
    if invalid_code:
        raise HTTPException(status_code=400, detail="Authenticator code is invalid")
    return {"enabled": True, "method": "totp"}

@router.post("/mfa/disable", status_code=status.HTTP_204_NO_CONTENT)
def mfa_disable(body: MfaCode, user: Annotated[dict, Depends(_current_user)], _origin: Annotated[None, Depends(_require_allowed_origin)]):
    require_mfa_for_user(user["id"], body.code)
    with _database() as connection: connection.execute("DELETE FROM user_mfa WHERE user_id = ?", (user["id"],))
    return None

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(credentials: Credentials, response: Response,
             _origin: Annotated[None, Depends(_require_allowed_origin)]):
    email = credentials.email.strip().lower()
    if not EMAIL_PATTERN.fullmatch(email):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    user_id, now = secrets.token_urlsafe(18), _utc_now().isoformat()
    password_hash = _hash_password(credentials.password)
    _initialize_database()
    try:
        with _database() as connection:
            connection.execute("INSERT INTO users(id, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
                               (user_id, email, password_hash, now))
            connection.execute(
                "INSERT INTO subscriptions(user_id, plan, status, current_period_end, updated_at) VALUES (?, 'free', 'active', NULL, ?)",
                (user_id, now))
    except INTEGRITY_ERRORS as exc:
        raise HTTPException(status_code=409, detail="An account with this email already exists") from exc
    _issue_session(user_id, response)
    return {"id": user_id, "email": email, "plan": "free", "status": "active"}

@router.post("/login")
def login(credentials: Credentials, response: Response,
          _origin: Annotated[None, Depends(_require_allowed_origin)]):
    email = credentials.email.strip().lower()
    _initialize_database()
    with _database() as connection:
        row = connection.execute("SELECT id, email, password_hash FROM users WHERE email = ?", (email,)).fetchone()
    stored_hash = row["password_hash"] if row is not None else DUMMY_PASSWORD_HASH
    password_valid = _verify_password(credentials.password, stored_hash)
    if row is None or not password_valid:
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    _issue_session(row["id"], response)
    return {"id": row["id"], "email": row["email"]}

@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(response: Response, _origin: Annotated[None, Depends(_require_allowed_origin)],
           cs_session: Annotated[str | None, Cookie()] = None):
    if cs_session:
        token_hash = hashlib.sha256(cs_session.encode()).hexdigest()
        _initialize_database()
        with _database() as connection:
            connection.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash,))
    response.delete_cookie(
        key=SESSION_COOKIE, path="/", secure=os.getenv("CRYPTOSCOPE_COOKIE_SECURE", "true").lower() == "true",
        httponly=True, samesite=os.getenv("CRYPTOSCOPE_COOKIE_SAMESITE", "none").lower(),
    )
    return None

@router.get("/me")
def me(user: Annotated[dict, Depends(_current_user)]):
    return {"id": user["id"], "email": user["email"],
            "subscription": {"plan": user["plan"], "status": user["status"],
                             "current_period_end": user["current_period_end"]}}

@router.get("/plans")
def plans():
    """Public, read-only plan catalog; it does not activate or sell subscriptions."""
    return {"plans": plan_catalog()}


@router.get("/entitlements")
def entitlements(user: Annotated[dict, Depends(_current_user)]):
    """Return the authenticated user's server-resolved feature access and limits."""
    return resolve_entitlements(
        user["plan"],
        user["status"],
        user["current_period_end"],
    )
