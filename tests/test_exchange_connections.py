from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
import pytest

from app import main
from app import exchange_connections, auth


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("CRYPTOSCOPE_DB_PATH", str(tmp_path / "exchange.sqlite3"))
    monkeypatch.setenv("CRYPTOSCOPE_ALLOWED_ORIGINS", "https://testserver")
    monkeypatch.setenv("CRYPTOSCOPE_COOKIE_SECURE", "true")
    monkeypatch.setenv("CRYPTOSCOPE_COOKIE_SAMESITE", "none")
    monkeypatch.setenv("CRYPTOSCOPE_EXCHANGE_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("CRYPTOSCOPE_MFA_ENCRYPTION_KEY", Fernet.generate_key().decode())
    client = TestClient(main.app, base_url="https://testserver")
    clock = [1_000_000]
    client._test_totp_clock = clock
    monkeypatch.setattr(auth, "_totp_counter_now", lambda: clock[0])
    return client


def next_mfa_code(client, secret):
    client._test_totp_clock[0] += 1
    return auth._totp_code(secret)


def headers():
    return {"Origin": "https://testserver"}


def register(client):
    response = client.post(
        "/api/auth/register",
        json={"email": "trader@example.com", "password": "correct-horse-battery"},
        headers=headers(),
    )
    assert response.status_code == 201
    setup = client.post("/api/auth/mfa/setup", headers=headers())
    secret = setup.json()["secret"]
    code = next_mfa_code(client, secret)
    enabled = client.post("/api/auth/mfa/enable", json={"code": code}, headers=headers())
    assert enabled.status_code == 200
    client.mfa_secret = secret


def test_connection_encrypts_secret_and_never_returns_it(client, monkeypatch):
    register(client)
    monkeypatch.setattr(exchange_connections, "_signed_request", lambda *args, **kwargs: {"balances": [], "canTrade": True, "canWithdraw": False})
    response = client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    assert response.status_code == 200
    status = client.get("/api/exchanges/binance/status").json()
    assert status["connected"] is True
    assert status["environment"] == "spot_testnet"
    assert status["live_trading_enabled"] is False
    assert "S" * 48 not in str(status)

    from app.database import database
    with database() as connection:
        row = connection.execute(
            "SELECT encrypted_api_key, encrypted_secret FROM exchange_connections WHERE exchange = 'binance'"
        ).fetchone()
    assert row["encrypted_api_key"] != "A" * 32
    assert row["encrypted_secret"] != "S" * 48


def test_connection_fails_closed_without_encryption_key(client, monkeypatch):
    register(client)
    monkeypatch.delenv("CRYPTOSCOPE_EXCHANGE_ENCRYPTION_KEY", raising=False)
    response = client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    assert response.status_code == 503


def test_order_requires_explicit_confirmation_and_uses_testnet(client, monkeypatch):
    register(client)
    calls = []

    def fake_signed_request(method, path, api_key, api_secret, params=None):
        calls.append((method, path, params))
        if path == "/api/v3/account":
            return {"balances": [], "canTrade": True, "canWithdraw": False}
        return {
            "orderId": 12345,
            "status": "NEW",
            "symbol": params["symbol"],
            "side": params["side"],
            "type": params["type"],
            "executedQty": "0",
        }

    monkeypatch.setattr(exchange_connections, "_signed_request", fake_signed_request)
    client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    denied = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": False, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "order-key-00000001"},
    )
    assert denied.status_code == 400
    assert len(calls) == 1

    accepted = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "order-key-00000001"},
    )
    assert accepted.status_code == 200
    assert accepted.json()["environment"] == "spot_testnet"
    assert accepted.json()["exchange_order_id"] == "12345"
    assert calls[-1][0:2] == ("POST", "/api/v3/order")
    history = client.get("/api/exchanges/binance/orders/history")
    assert history.status_code == 200
    assert len(history.json()["orders"]) == 1
    assert history.json()["orders"][0]["exchange_order_id"] == "12345"

    duplicate = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "order-key-00000001"},
    )
    assert duplicate.status_code == 200
    assert duplicate.json()["exchange_order_id"] == accepted.json()["exchange_order_id"]
    assert len([call for call in calls if call[1] == "/api/v3/order"]) == 1

    reused = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "ETHUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "order-key-00000001"},
    )
    assert reused.status_code == 409



def test_order_rejects_invalid_quantity_and_disconnect_removes_key(client, monkeypatch):
    register(client)
    monkeypatch.setattr(exchange_connections, "_signed_request", lambda *args, **kwargs: {"balances": [], "canTrade": True, "canWithdraw": False})
    client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    invalid = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "-1", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "order-key-00000002"},
    )
    assert invalid.status_code == 422
    disconnected = client.request("DELETE", "/api/exchanges/binance/disconnect", json={"code": next_mfa_code(client, client.mfa_secret)}, headers=headers())
    assert disconnected.status_code == 204
    assert client.get("/api/exchanges/binance/status").json()["connected"] is False



def test_connection_rejects_account_without_spot_trading_permission(client, monkeypatch):
    register(client)
    monkeypatch.setattr(
        exchange_connections,
        "_signed_request",
        lambda *args, **kwargs: {"balances": [], "canTrade": False, "canWithdraw": False},
    )
    response = client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    assert response.status_code == 403
    assert client.get("/api/exchanges/binance/status").json()["connected"] is False


def test_order_rate_limit_is_per_user(client, monkeypatch):
    register(client)

    def fake_signed_request(method, path, api_key, api_secret, params=None):
        if path == "/api/v3/account":
            return {"balances": [], "canTrade": True, "canWithdraw": False}
        return {
            "orderId": 12345,
            "status": "NEW",
            "symbol": params["symbol"],
            "side": params["side"],
            "type": params["type"],
            "executedQty": "0",
        }

    monkeypatch.setattr(exchange_connections, "_signed_request", fake_signed_request)
    client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    statuses = []
    for index in range(6):
        response = client.post(
            "/api/exchanges/binance/orders",
            json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
            headers={**headers(), "Idempotency-Key": "rate-limit-key-{:08d}".format(index)},
        )
        statuses.append(response.status_code)
    assert statuses == [200, 200, 200, 200, 200, 429]
    disconnected = client.request("DELETE", "/api/exchanges/binance/disconnect", json={"code": next_mfa_code(client, client.mfa_secret)}, headers=headers())
    assert disconnected.status_code == 204


def test_order_intent_reconciliation_queries_exchange_and_is_user_scoped(client, monkeypatch):
    register(client)
    calls = []

    def fake_signed_request(method, path, api_key, api_secret, params=None):
        calls.append((method, path, params))
        if path == "/api/v3/account":
            return {"balances": [], "canTrade": True, "canWithdraw": False}
        if path == "/api/v3/order":
            return {
                "orderId": 67890, "status": "FILLED", "symbol": params["symbol"],
                "side": "BUY", "type": "MARKET", "origQty": "0.001",
                "executedQty": "0.001", "price": "0",
            }
        raise AssertionError("Unexpected exchange request")

    monkeypatch.setattr(exchange_connections, "_signed_request", fake_signed_request)
    client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    submitted = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "reconcile-order-0001"},
    )
    assert submitted.status_code == 200
    checked = client.get("/api/exchanges/binance/order-intents/reconcile-order-0001")
    assert checked.status_code == 200
    assert checked.json()["status"] == "FILLED"
    assert calls[-1][0:2] == ("GET", "/api/v3/order")
    assert calls[-1][2]["origClientOrderId"] == submitted.json()["client_order_id"]


def test_disconnect_blocked_until_uncertain_order_is_reconciled(client, monkeypatch):
    register(client)

    def uncertain_exchange(method, path, api_key, api_secret, params=None):
        if path == "/api/v3/account":
            return {"balances": [], "canTrade": True, "canWithdraw": False}
        raise exchange_connections.HTTPException(status_code=502, detail="temporary exchange outage")

    monkeypatch.setattr(exchange_connections, "_signed_request", uncertain_exchange)
    client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    submitted = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "uncertain-order-001"},
    )
    assert submitted.status_code == 502
    disconnected = client.request("DELETE", "/api/exchanges/binance/disconnect", json={"code": next_mfa_code(client, client.mfa_secret)}, headers=headers())
    assert disconnected.status_code == 409
    assert client.get("/api/exchanges/binance/status").json()["connected"] is True



def test_sensitive_exchange_responses_are_not_cacheable(client):
    response = client.get("/api/exchanges/binance/status")
    assert response.status_code == 401
    assert response.headers["cache-control"] == "no-store, no-cache, must-revalidate, private"
    assert response.headers["pragma"] == "no-cache"


def test_exchange_credentials_and_orders_are_isolated_between_users(client, monkeypatch):
    register(client)
    other = TestClient(main.app, base_url="https://testserver")
    other._test_totp_clock = client._test_totp_clock
    second = other.post(
        "/api/auth/register",
        json={"email": "second-trader@example.com", "password": "correct-horse-battery"},
        headers=headers(),
    )
    assert second.status_code == 201
    second_setup = other.post("/api/auth/mfa/setup", headers=headers())
    second_code = next_mfa_code(other, second_setup.json()["secret"])
    assert other.post("/api/auth/mfa/enable", json={"code": second_code}, headers=headers()).status_code == 200

    def fake_signed_request(method, path, api_key, api_secret, params=None):
        if path == "/api/v3/account":
            return {"balances": [], "canTrade": True}
        return {
            "orderId": 98765, "status": "NEW", "symbol": params["symbol"],
            "side": params["side"], "type": params["type"], "executedQty": "0",
        }

    monkeypatch.setattr(exchange_connections, "_signed_request", fake_signed_request)
    connected = client.post(
        "/api/exchanges/binance/connect",
        json={"api_key": "A" * 32, "api_secret": "S" * 48, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers=headers(),
    )
    assert connected.status_code == 200
    order = client.post(
        "/api/exchanges/binance/orders",
        json={"symbol": "BTCUSDT", "side": "BUY", "order_type": "MARKET", "quantity": "0.001", "confirm": True, "mfa_code": next_mfa_code(client, client.mfa_secret)},
        headers={**headers(), "Idempotency-Key": "isolation-order-0001"},
    )
    assert order.status_code == 200

    assert other.get("/api/exchanges/binance/status").json()["connected"] is False
    assert other.get("/api/exchanges/binance/orders/history").json()["orders"] == []
    hidden = other.get("/api/exchanges/binance/orders/" + order.json()["client_order_id"])
    assert hidden.status_code == 404
