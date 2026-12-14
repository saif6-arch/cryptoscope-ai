"""Cookie-based account authentication and Free-plan provisioning.

SQLite is a development foundation; production requires durable database storage
and operational controls before real customer accounts are enabled.
"""
from __future__ import annotations
import hashlib, hmac, os, re, secrets, sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated
from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
SESSION_COOKIE = "cs_session"
SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
PASSWORD_ITERATIONS = 600_000
EMAIL_PATTERN = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$")
router = APIRouter(prefix="/api/auth", tags=["authentication"])

class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)

def _database_path() -> Path:
    return Path(os.getenv("CRYPTOSCOPE_DB_PATH", str(ROOT_DIR / "data" / "cryptoscope.sqlite3")))

def _connect() -> sqlite3.Connection:
    path = _database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection

@contextmanager
def _database():
    connection = _connect()
    try:
        with connection:
            yield connection
    finally:
        connection.close()

def _initialize_database() -> None:
    with _database() as connection:
        connection.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
            password_hash TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS subscriptions (
            user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            plan TEXT NOT NULL CHECK (plan IN ('free', 'pro', 'premium')),
            status TEXT NOT NULL CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
            current_period_end TEXT, updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS auth_sessions (
            token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);
        """)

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
    configured = os.getenv("CRYPTOSCOPE_ALLOWED_ORIGINS", "https://saif6-arch.github.io")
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
    with _database() as connection:
        row = connection.execute("""
            SELECT users.id, users.email, subscriptions.plan, subscriptions.status,
                   subscriptions.current_period_end, auth_sessions.expires_at
            FROM auth_sessions
            JOIN users ON users.id = auth_sessions.user_id
            JOIN subscriptions ON subscriptions.user_id = users.id
            WHERE auth_sessions.token_hash = ?
        """, (token_hash,)).fetchone()
        if row is None:
            raise HTTPException(status_code=401, detail="Authentication required")
        if row["expires_at"] <= _utc_now().isoformat():
            connection.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash,))
            raise HTTPException(status_code=401, detail="Session expired")
        return dict(row)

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
    except sqlite3.IntegrityError as exc:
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
