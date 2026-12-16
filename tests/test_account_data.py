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
