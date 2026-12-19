from cryptography.fernet import Fernet
from datetime import datetime, timedelta, timezone
import hashlib
import sqlite3
import sqlite3
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from app import main, auth

@pytest.fixture
def auth_client(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("CRYPTOSCOPE_DB_PATH", str(tmp_path / "auth.sqlite3"))
    monkeypatch.setenv("CRYPTOSCOPE_ALLOWED_ORIGINS", "https://testserver")
    monkeypatch.setenv("CRYPTOSCOPE_MFA_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("CRYPTOSCOPE_COOKIE_SECURE", "true")
    monkeypatch.setenv("CRYPTOSCOPE_COOKIE_SAMESITE", "none")
    client = TestClient(main.app, base_url="https://testserver")
    clock = [1_000_000]
    client._test_totp_clock = clock
    monkeypatch.setattr(auth, "_totp_counter_now", lambda: clock[0])
    return client

def _next_totp_code(client, secret):
    client._test_totp_clock[0] += 1
    return auth._totp_code(secret)


def _headers():
    return {"Origin": "https://testserver"}

def test_register_creates_free_account_and_secure_session(auth_client):
    response = auth_client.post("/api/auth/register",
        json={"email": "Trader@Example.com", "password": "correct-horse-battery"}, headers=_headers())
    assert response.status_code == 201
    assert response.json()["email"] == "trader@example.com"
    assert response.json()["plan"] == "free"
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=none" in cookie
    assert auth_client.get("/api/auth/me").json()["subscription"]["plan"] == "free"

def test_duplicate_email_is_rejected_case_insensitively(auth_client):
    payload = {"email": "same@example.com", "password": "correct-horse-battery"}
    assert auth_client.post("/api/auth/register", json=payload, headers=_headers()).status_code == 201
    duplicate = auth_client.post("/api/auth/register",
        json={"email": "SAME@example.com", "password": "another-secure-password"}, headers=_headers())
    assert duplicate.status_code == 409

def test_login_and_logout_revoke_session(auth_client):
    payload = {"email": "login@example.com", "password": "correct-horse-battery"}
    auth_client.post("/api/auth/register", json=payload, headers=_headers())
    auth_client.post("/api/auth/logout", headers=_headers())
    login = auth_client.post("/api/auth/login", json=payload, headers=_headers())
    assert login.status_code == 200
    assert auth_client.get("/api/auth/me").status_code == 200
    assert auth_client.post("/api/auth/logout", headers=_headers()).status_code == 204
    assert auth_client.get("/api/auth/me").status_code == 401

def test_bad_password_and_unknown_email_share_generic_error(auth_client):
    response = auth_client.post("/api/auth/login",
        json={"email": "missing@example.com", "password": "correct-horse-battery"}, headers=_headers())
    assert response.status_code == 401
    assert response.json()["detail"] == "Email or password is incorrect"

def test_weak_password_and_invalid_email_are_rejected(auth_client):
    weak = auth_client.post("/api/auth/register",
        json={"email": "valid@example.com", "password": "short"}, headers=_headers())
    invalid = auth_client.post("/api/auth/register",
        json={"email": "not-an-email", "password": "correct-horse-battery"}, headers=_headers())
    assert weak.status_code == 422 and invalid.status_code == 422

def test_mutating_auth_routes_reject_untrusted_origin(auth_client):
    response = auth_client.post("/api/auth/register",
        json={"email": "blocked@example.com", "password": "correct-horse-battery"},
        headers={"Origin": "https://evil.example"})
    assert response.status_code == 403

def test_database_stores_password_hash_not_plaintext(auth_client, tmp_path, monkeypatch):
    db_path = tmp_path / "auth.sqlite3"
    monkeypatch.setenv("CRYPTOSCOPE_DB_PATH", str(db_path))
    password = "correct-horse-battery"
    auth_client.post("/api/auth/register",
        json={"email": "hash@example.com", "password": password}, headers=_headers())
    with sqlite3.connect(db_path) as connection:
        stored = connection.execute("SELECT password_hash FROM users WHERE email = ?",
                                     ("hash@example.com",)).fetchone()[0]
    assert password not in stored and stored.startswith("pbkdf2_sha256$")

def test_expired_session_is_deleted_from_database(auth_client, tmp_path):
    payload = {"email": "expired@example.com", "password": "correct-horse-battery"}
    assert auth_client.post("/api/auth/register", json=payload, headers=_headers()).status_code == 201
    raw_token = auth_client.cookies.get("cs_session")
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    db_path = tmp_path / "auth.sqlite3"
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?",
            ("2000-01-01T00:00:00+00:00", token_hash),
        )
    assert auth_client.get("/api/auth/me").status_code == 401
    with sqlite3.connect(db_path) as connection:
        remaining = connection.execute(
            "SELECT COUNT(*) FROM auth_sessions WHERE token_hash = ?", (token_hash,)
        ).fetchone()[0]
    assert remaining == 0

def test_google_sign_in_is_disabled_without_provider_configuration(auth_client, monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    monkeypatch.delenv("GOOGLE_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("GOOGLE_REDIRECT_URI", raising=False)
    monkeypatch.delenv("CRYPTOSCOPE_SESSION_SECRET", raising=False)
    response = auth_client.get("/api/auth/google/start")
    assert response.status_code == 503

def test_database_backend_detects_postgres_urls():
    from app.database import is_postgres_url
    assert is_postgres_url("postgresql://user:pass@localhost/db")
    assert is_postgres_url("postgres://user:pass@localhost/db")
    assert not is_postgres_url("sqlite:///tmp/test.db")



def test_totp_mfa_setup_enable_and_step_up_lockout(auth_client):
    created = auth_client.post("/api/auth/register",
        json={"email": "mfa@example.com", "password": "correct-horse-battery"}, headers=_headers())
    assert created.status_code == 201
    assert auth_client.get("/api/auth/mfa/status").json()["enabled"] is False

    setup = auth_client.post("/api/auth/mfa/setup", headers=_headers())
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert setup.json()["otpauth_uri"].startswith("otpauth://totp/")
    code = _next_totp_code(auth_client, secret)
    enabled = auth_client.post("/api/auth/mfa/enable", json={"code": code}, headers=_headers())
    assert enabled.status_code == 200
    assert auth_client.get("/api/auth/mfa/status").json()["enabled"] is True

    from app.auth import require_mfa_for_user
    user_id = auth_client.get("/api/auth/me").json()["id"]
    require_mfa_for_user(user_id, _next_totp_code(auth_client, secret))
    import time
    current = auth_client._test_totp_clock[0]
    valid_codes = {auth._totp_code(secret, (current + shift) * 30) for shift in (-1, 0, 1)}
    invalid_code = next(f"{number:06d}" for number in range(1000000) if f"{number:06d}" not in valid_codes)
    for _ in range(5):
        with pytest.raises(HTTPException) as invalid:
            require_mfa_for_user(user_id, invalid_code)
        assert invalid.value.status_code == 401
    with pytest.raises(HTTPException) as locked:
        require_mfa_for_user(user_id, _next_totp_code(auth_client, secret))
    assert locked.value.status_code == 429


def test_totp_step_up_rejects_replay_of_same_time_step(auth_client):
    created = auth_client.post("/api/auth/register",
        json={"email": "replay@example.com", "password": "correct-horse-battery"}, headers=_headers())
    assert created.status_code == 201
    from app.auth import require_mfa_for_user
    setup = auth_client.post("/api/auth/mfa/setup", headers=_headers())
    secret = setup.json()["secret"]
    code = _next_totp_code(auth_client, secret)
    enabled = auth_client.post("/api/auth/mfa/enable", json={"code": code}, headers=_headers())
    assert enabled.status_code == 200
    user_id = auth_client.get("/api/auth/me").json()["id"]
    step_up_code = _next_totp_code(auth_client, secret)
    require_mfa_for_user(user_id, step_up_code)
    with pytest.raises(HTTPException) as replay:
        require_mfa_for_user(user_id, step_up_code)
    assert replay.value.status_code == 401

def test_public_plan_catalog_and_authenticated_entitlements(auth_client):
    catalog = auth_client.get("/api/auth/plans")
    assert catalog.status_code == 200
    assert set(catalog.json()["plans"]) == {"free", "pro", "premium"}
    assert auth_client.get("/api/auth/entitlements").status_code == 401

    registered = auth_client.post(
        "/api/auth/register",
        json={"email": "plans@example.com", "password": "correct-horse-battery"},
        headers=_headers(),
    )
    assert registered.status_code == 201
    entitlements = auth_client.get("/api/auth/entitlements")
    assert entitlements.status_code == 200
    assert entitlements.json()["plan"] == "free"
    assert entitlements.json()["features"]["basic_analysis"] is True
    assert entitlements.json()["features"]["multi_timeframe"] is False




def _activate_pro_plan(tmp_path, client, email):
    registered = client.post(
        "/api/auth/register",
        json={"email": email, "password": "correct-horse-battery"},
        headers=_headers(),
    )
    assert registered.status_code == 201
    user_id = client.get("/api/auth/me").json()["id"]
    expiry = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    with sqlite3.connect(tmp_path / "auth.sqlite3") as connection:
        connection.execute(
            "UPDATE subscriptions SET plan = 'pro', status = 'active', current_period_end = ? WHERE user_id = ?",
            (expiry, user_id),
        )


def _paid_feature_test_klines(count=260):
    import numpy as np

    close = np.linspace(100, 160, count)
    return [
        [i * 3_600_000, str(value - 0.5), str(value + 1), str(value - 1), str(value), "1000",
         i * 3_600_000 + 3_599_999, "100000", 10, "500", "50000", "0"]
        for i, value in enumerate(close)
    ]


def test_free_plan_cannot_access_multi_timeframe_endpoint(auth_client, monkeypatch):
    calls = []
    async def fake_klines(*args, **kwargs):
        calls.append(args)
        return _paid_feature_test_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    registered = auth_client.post(
        "/api/auth/register",
        json={"email": "free-mtf@example.com", "password": "correct-horse-battery"},
        headers=_headers(),
    )
    assert registered.status_code == 201
    response = auth_client.get("/api/multi-timeframe")
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "feature_not_in_plan"
    assert response.json()["detail"]["feature"] == "multi_timeframe"
    assert calls == []


def test_pro_plan_can_access_multi_timeframe_and_market_regime(auth_client, tmp_path, monkeypatch):
    async def fake_klines(*args, **kwargs):
        return _paid_feature_test_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    _activate_pro_plan(tmp_path, auth_client, "pro-advanced@example.com")

    multi = auth_client.get("/api/multi-timeframe")
    assert multi.status_code == 200
    assert multi.json()["expected_count"] == 3
    assert multi.json()["available_count"] == 3

    analysis = auth_client.get("/api/analyze", params={"symbol": "BTCUSDT", "interval": "1h"})
    assert analysis.status_code == 200
    assert "market_regime" in analysis.json()
    assert "disclaimer" in analysis.json()["market_regime"]


def test_free_plan_analysis_omits_paid_market_regime(auth_client, monkeypatch):
    async def fake_klines(*args, **kwargs):
        return _paid_feature_test_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    registered = auth_client.post(
        "/api/auth/register",
        json={"email": "free-regime@example.com", "password": "correct-horse-battery"},
        headers=_headers(),
    )
    assert registered.status_code == 201
    response = auth_client.get("/api/analyze", params={"symbol": "BTCUSDT", "interval": "1h"})
    assert response.status_code == 200
    assert "market_regime" not in response.json()



def test_free_plan_cannot_request_advanced_signal_context(auth_client, monkeypatch):
    calls = []

    async def unexpected_provider_call(*args, **kwargs):
        calls.append((args, kwargs))
        return _paid_feature_test_klines()

    monkeypatch.setattr(main, "klines", unexpected_provider_call)
    monkeypatch.setattr(main, "derivatives_snapshot", unexpected_provider_call)
    monkeypatch.setattr(main, "order_book", unexpected_provider_call)

    registered = auth_client.post(
        "/api/auth/register",
        json={"email": "free-context@example.com", "password": "correct-horse-battery"},
        headers=_headers(),
    )
    assert registered.status_code == 201

    analyze = auth_client.get(
        "/api/analyze",
        params={"symbol": "BTCUSDT", "interval": "1h", "include_context": "true"},
    )
    assert analyze.status_code == 403
    assert analyze.json()["detail"]["code"] == "feature_not_in_plan"
    assert analyze.json()["detail"]["feature"] == "advanced_signal_context"

    unified = auth_client.get("/api/unified-intelligence")
    assert unified.status_code == 403
    assert unified.json()["detail"]["code"] == "feature_not_in_plan"
    assert unified.json()["detail"]["feature"] == "advanced_signal_context"
    assert calls == []


def test_anonymous_cannot_request_advanced_signal_context(auth_client, monkeypatch):
    calls = []

    async def unexpected_provider_call(*args, **kwargs):
        calls.append((args, kwargs))
        return _paid_feature_test_klines()

    monkeypatch.setattr(main, "klines", unexpected_provider_call)
    response = auth_client.get(
        "/api/analyze",
        params={"symbol": "BTCUSDT", "interval": "1h", "include_context": "true"},
    )
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "feature_not_in_plan"
    assert calls == []
