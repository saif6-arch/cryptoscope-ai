"""SQLite for local/tests and PostgreSQL when DATABASE_URL is configured."""
from __future__ import annotations
import os, sqlite3, threading
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

ROOT_DIR=Path(__file__).resolve().parent.parent
_SCHEMA=(
"""CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL)""",
"""CREATE TABLE IF NOT EXISTS subscriptions (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, plan TEXT NOT NULL CHECK (plan IN ('free','pro','premium')), status TEXT NOT NULL CHECK (status IN ('active','past_due','canceled','expired')), current_period_end TEXT, updated_at TEXT NOT NULL)""",
"""CREATE TABLE IF NOT EXISTS auth_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL)""",
"CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id)",
"CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at)",
"""CREATE TABLE IF NOT EXISTS user_mfa (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, encrypted_secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_counter BIGINT, updated_at TEXT NOT NULL)""",
"""CREATE TABLE IF NOT EXISTS exchange_connections (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, exchange TEXT NOT NULL, environment TEXT NOT NULL, encrypted_api_key TEXT NOT NULL, encrypted_secret TEXT NOT NULL, api_key_hint TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(user_id, exchange, environment))""",
"""CREATE TABLE IF NOT EXISTS exchange_order_audit (client_order_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, exchange TEXT NOT NULL, environment TEXT NOT NULL, symbol TEXT NOT NULL, side TEXT NOT NULL, order_type TEXT NOT NULL, quantity TEXT NOT NULL, price TEXT, exchange_order_id TEXT NOT NULL, status TEXT NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL)""",
"CREATE INDEX IF NOT EXISTS idx_exchange_order_audit_user_created ON exchange_order_audit(user_id, created_at)",

"""CREATE TABLE IF NOT EXISTS exchange_order_intents (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL, client_order_id TEXT NOT NULL UNIQUE, symbol TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','accepted','rejected','unknown')), response_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(user_id, idempotency_key))""",
"CREATE INDEX IF NOT EXISTS idx_exchange_order_intents_user_created ON exchange_order_intents(user_id, created_at)",

"""CREATE TABLE IF NOT EXISTS exchange_order_rate_limits (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, window_started_at BIGINT NOT NULL, request_count INTEGER NOT NULL)""",
"""CREATE TABLE IF NOT EXISTS account_data (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, namespace TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(user_id, namespace))""",
"""CREATE TABLE IF NOT EXISTS opportunity_signals (signal_key TEXT PRIMARY KEY, symbol TEXT NOT NULL, exchange TEXT NOT NULL, market TEXT NOT NULL, interval TEXT NOT NULL, strategy TEXT NOT NULL, created_at TEXT NOT NULL, signal_candle_close_time BIGINT NOT NULL, entry_price DOUBLE PRECISION NOT NULL, stop_price DOUBLE PRECISION NOT NULL, target_price DOUBLE PRECISION NOT NULL, risk_reward DOUBLE PRECISION NOT NULL, status TEXT NOT NULL, last_price DOUBLE PRECISION NOT NULL, outcome TEXT, closed_at BIGINT, exit_price DOUBLE PRECISION, exit_reason TEXT)""",
"CREATE INDEX IF NOT EXISTS idx_opportunity_signals_status_created ON opportunity_signals(status, created_at)",
)
try:
    import psycopg
    from psycopg.rows import dict_row
    INTEGRITY_ERRORS=(sqlite3.IntegrityError,psycopg.IntegrityError)
except ImportError:
    psycopg=None
    dict_row=None
    INTEGRITY_ERRORS=(sqlite3.IntegrityError,)
_lock=threading.Lock()
_initialized=set()

def _target():
    url=os.getenv("DATABASE_URL","").strip()
    if url.startswith("postgres://"):
        return "postgresql://"+url[len("postgres://"):]
    return url or str(Path(os.getenv("CRYPTOSCOPE_DB_PATH",str(ROOT_DIR/"data"/"cryptoscope.sqlite3"))))

def is_postgres_url(value:str)->bool:
    return value.startswith(("postgres://","postgresql://"))

class _PostgresConnection:
    def __init__(self, connection): self.connection=connection
    def execute(self, statement, parameters=()):
        return self.connection.execute(statement.replace("?","%s"),parameters)

@contextmanager
def database()->Iterator[object]:
    target=_target()
    if is_postgres_url(target):
        if psycopg is None: raise RuntimeError("Install psycopg[binary] to use PostgreSQL")
        connection=psycopg.connect(target,connect_timeout=10,row_factory=dict_row)
        try:
            with connection.transaction(): yield _PostgresConnection(connection)
        finally: connection.close()
    else:
        path=Path(target); path.parent.mkdir(parents=True,exist_ok=True)
        connection=sqlite3.connect(path,timeout=10); connection.row_factory=sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        try:
            with connection: yield connection
        finally: connection.close()

def initialize_database():
    target=_target()
    if target in _initialized: return
    with _lock:
        if target in _initialized: return
        with database() as connection:
            for statement in _SCHEMA: connection.execute(statement)
            # Upgrade databases created before TOTP replay protection was added.
            if is_postgres_url(target):
                connection.execute("ALTER TABLE user_mfa ADD COLUMN IF NOT EXISTS last_counter BIGINT")
            else:
                columns = {row["name"] for row in connection.execute("PRAGMA table_info(user_mfa)").fetchall()}
                if "last_counter" not in columns:
                    connection.execute("ALTER TABLE user_mfa ADD COLUMN last_counter BIGINT")
        _initialized.add(target)
