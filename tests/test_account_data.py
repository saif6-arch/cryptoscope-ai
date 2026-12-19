import pytest
from fastapi.testclient import TestClient
from app import main


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("CRYPTOSCOPE_DB_PATH", str(tmp_path / "account-data.sqlite3"))
    monkeypatch.setenv("CRYPTOSCOPE_ALLOWED_ORIGINS", "https://testserver")
    monkeypatch.setenv("CRYPTOSCOPE_COOKIE_SECURE", "true")
    monkeypatch.setenv("CRYPTOSCOPE_COOKIE_SAMESITE", "none")
    return TestClient(main.app, base_url="https://testserver")


def _headers():
    return {"Origin": "https://testserver"}


def _register(client, email):
    response = client.post(
        "/api/auth/register",
        json={"email": email, "password": "correct-horse-battery"},
        headers=_headers(),
    )
    assert response.status_code == 201


def test_account_data_is_private_to_each_user(client):
    _register(client, "one@example.com")
    saved = client.put(
        "/api/account/data/alerts",
        json={"payload": [{"id": "alert-1", "symbol": "BTCUSDT"}]},
        headers=_headers(),
    )
    assert saved.status_code == 200
    assert client.get("/api/account/data/alerts").json()["payload"][0]["symbol"] == "BTCUSDT"

    client.post("/api/auth/logout", headers=_headers())
    _register(client, "two@example.com")
    assert client.get("/api/account/data/alerts").json()["payload"] is None


def test_account_data_requires_authentication(client):
    assert client.get("/api/account/data/preferences").status_code == 401


def test_account_data_rejects_unknown_namespace_and_untrusted_origin(client):
    _register(client, "namespace@example.com")
    assert client.get("/api/account/data/internal").status_code == 404
    response = client.put(
        "/api/account/data/preferences",
        json={"payload": {"language": "ar"}},
        headers={"Origin": "https://evil.example"},
    )
    assert response.status_code == 403


def test_account_data_payload_size_is_limited(client):
    _register(client, "large@example.com")
    response = client.put(
        "/api/account/data/preferences",
        json={"payload": {"blob": "x" * (65 * 1024)}},
        headers=_headers(),
    )
    assert response.status_code == 413


def test_account_data_can_be_deleted(client):
    _register(client, "delete@example.com")
    client.put(
        "/api/account/data/portfolio",
        json={"payload": []},
        headers=_headers(),
    )
    deleted = client.delete("/api/account/data/portfolio", headers=_headers())
    assert deleted.status_code == 204
    assert client.get("/api/account/data/portfolio").json()["payload"] is None


def test_account_data_enforces_namespace_payload_shapes(client):
    _register(client, "shape@example.com")
    wrong_alert_shape = client.put(
        "/api/account/data/alerts",
        json={"payload": {"not": "a list"}},
        headers=_headers(),
    )
    wrong_preferences_shape = client.put(
        "/api/account/data/preferences",
        json={"payload": []},
        headers=_headers(),
    )
    assert wrong_alert_shape.status_code == 422
    assert wrong_preferences_shape.status_code == 422

def test_free_plan_enforces_alert_and_portfolio_limits_server_side(client):
    _register(client, "free-limits@example.com")
    too_many_alerts = client.put(
        "/api/account/data/alerts",
        json={"payload": [{"id": f"a-{index}"} for index in range(4)]},
        headers=_headers(),
    )
    too_many_holdings = client.put(
        "/api/account/data/portfolio",
        json={"payload": [{"symbol": f"COIN{index}USDT"} for index in range(11)]},
        headers=_headers(),
    )
    assert too_many_alerts.status_code == 403
    assert too_many_alerts.json()["detail"]["code"] == "plan_limit_exceeded"
    assert too_many_alerts.json()["detail"]["limit"] == 3
    assert too_many_holdings.status_code == 403
    assert too_many_holdings.json()["detail"]["limit"] == 10
    assert client.get("/api/account/data/alerts").json()["payload"] is None


def test_pro_plan_gets_higher_saved_data_limits(client, tmp_path):
    import sqlite3
    from datetime import datetime, timedelta, timezone

    _register(client, "pro-limits@example.com")
    user_id = client.get("/api/auth/me").json()["id"]
    db_path = tmp_path / "account-data.sqlite3"
    expiry = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "UPDATE subscriptions SET plan = 'pro', status = 'active', current_period_end = ? WHERE user_id = ?",
            (expiry, user_id),
        )
    alerts = client.put(
        "/api/account/data/alerts",
        json={"payload": [{"id": f"a-{index}"} for index in range(4)]},
        headers=_headers(),
    )
    holdings = client.put(
        "/api/account/data/portfolio",
        json={"payload": [{"symbol": f"COIN{index}USDT"} for index in range(11)]},
        headers=_headers(),
    )
    assert alerts.status_code == 200
    assert holdings.status_code == 200


def test_free_plan_counts_only_active_alerts_toward_alert_limit(client):
    _register(client, "paused-alerts@example.com")
    payload = [
        {"id": f"paused-{index}", "active": False} for index in range(5)
    ] + [
        {"id": f"active-{index}", "active": True} for index in range(3)
    ]
    response = client.put(
        "/api/account/data/alerts",
        json={"payload": payload},
        headers=_headers(),
    )
    assert response.status_code == 200


def test_free_plan_enforces_watchlist_symbol_limit(client):
    _register(client, "watchlist-limit@example.com")
    too_many = client.put(
        "/api/account/data/watchlist",
        json={"payload": [{"symbol": f"COIN{index}USDT"} for index in range(11)]},
        headers=_headers(),
    )
    allowed = client.put(
        "/api/account/data/watchlist",
        json={"payload": [{"symbol": f"COIN{index}USDT"} for index in range(10)]},
        headers=_headers(),
    )
    assert too_many.status_code == 403
    assert too_many.json()["detail"]["code"] == "plan_limit_exceeded"
    assert too_many.json()["detail"]["limit"] == 10
    assert allowed.status_code == 200


def test_pro_plan_gets_higher_watchlist_limit(client, tmp_path):
    import sqlite3
    from datetime import datetime, timedelta, timezone

    _register(client, "pro-watchlist@example.com")
    user_id = client.get("/api/auth/me").json()["id"]
    db_path = tmp_path / "account-data.sqlite3"
    expiry = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "UPDATE subscriptions SET plan = 'pro', status = 'active', current_period_end = ? WHERE user_id = ?",
            (expiry, user_id),
        )
    response = client.put(
        "/api/account/data/watchlist",
        json={"payload": [{"symbol": f"COIN{index}USDT"} for index in range(11)]},
        headers=_headers(),
    )
    assert response.status_code == 200



def test_watchlist_rejects_invalid_or_duplicate_symbols(client):
    _register(client, "watchlist-validation@example.com")
    invalid = client.put(
        "/api/account/data/watchlist",
        json={"payload": [{"symbol": "BTC/USDT"}]},
        headers=_headers(),
    )
    duplicate = client.put(
        "/api/account/data/watchlist",
        json={"payload": [{"symbol": "BTCUSDT"}, {"symbol": "BTCUSDT"}]},
        headers=_headers(),
    )
    malformed = client.put(
        "/api/account/data/watchlist",
        json={"payload": ["BTCUSDT"]},
        headers=_headers(),
    )
    assert invalid.status_code == 422
    assert duplicate.status_code == 422
    assert malformed.status_code == 422
