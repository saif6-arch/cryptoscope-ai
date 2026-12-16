"""Fail-closed Binance Spot Testnet connection and manually confirmed order API.

This adapter is deliberately TESTNET-ONLY. It never implements withdrawals, margin,
futures, or production exchange hosts. Credentials are encrypted at rest and never
returned by the API. A missing encryption key disables credential storage.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .auth import MfaCode, _current_user, _require_allowed_origin, require_mfa_for_user
from .database import database, initialize_database

router = APIRouter(prefix="/api/exchanges/binance", tags=["exchange connections"])
TESTNET_BASE = "https://testnet.binance.vision"
SYMBOL_RE = re.compile(r"^[A-Z0-9]{5,20}$")
API_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{16,128}$")
MAX_ORDER_QUANTITY = Decimal("1000000")
MAX_ORDER_PRICE = Decimal("1000000000")


class ConnectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    api_key: str = Field(min_length=16, max_length=128)
    api_secret: str = Field(min_length=16, max_length=256)
    mfa_code: str = Field(pattern=r"^\d{6}$")


class OrderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=5, max_length=20)
    side: Literal["BUY", "SELL"]
    order_type: Literal["MARKET", "LIMIT"]
    quantity: str = Field(min_length=1, max_length=32)
    price: str | None = Field(default=None, max_length=32)
    confirm: bool
    mfa_code: str = Field(pattern=r"^\d{6}$")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _cipher() -> Fernet:
    key = os.getenv("CRYPTOSCOPE_EXCHANGE_ENCRYPTION_KEY", "").strip()
    if not key:
        raise HTTPException(status_code=503, detail="Exchange connections are disabled: encryption key is not configured")
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as exc:
        raise HTTPException(status_code=503, detail="Exchange encryption key is invalid") from exc


def _signed_request(method: str, path: str, api_key: str, api_secret: str, params: dict | None = None) -> dict:
    values = dict(params or {})
    values["recvWindow"] = 5000
    values["timestamp"] = int(time.time() * 1000)
    query = urllib.parse.urlencode(values)
    signature = hmac.new(api_secret.encode(), query.encode(), hashlib.sha256).hexdigest()
    url = f"{TESTNET_BASE}{path}?{query}&signature={signature}"
    request = urllib.request.Request(url, method=method, headers={"X-MBX-APIKEY": api_key, "Accept": "application/json"})
    if method == "POST":
        request.data = b""
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            raw = response.read(256 * 1024)
            return json.loads(raw.decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # Do not forward provider payloads: they can contain sensitive request details.
        code = 400 if 400 <= exc.code < 500 else 502
        raise HTTPException(status_code=code, detail="Binance Testnet rejected the request") from exc
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502, detail="Exchange response unavailable; verify order status before retrying") from exc


def _connection(user_id: str):
    initialize_database()
    with database() as connection:
        row = connection.execute(
            "SELECT encrypted_api_key, encrypted_secret FROM exchange_connections "
            "WHERE user_id = ? AND exchange = 'binance' AND environment = 'spot_testnet'",
            (user_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Binance Testnet is not connected")
    try:
        cipher = _cipher()
        api_key = cipher.decrypt(row["encrypted_api_key"].encode()).decode()
        secret = cipher.decrypt(row["encrypted_secret"].encode()).decode()
    except (InvalidToken, UnicodeDecodeError) as exc:
        raise HTTPException(status_code=503, detail="Stored exchange credential cannot be decrypted") from exc
    return api_key, secret


def _verify_trade_only_permissions(api_key: str, api_secret: str) -> dict:
    account = _signed_request("GET", "/api/v3/account", api_key, api_secret)
    if not isinstance(account, dict) or not isinstance(account.get("balances"), list):
        raise HTTPException(status_code=502, detail="Binance Testnet returned an invalid account response")
    if account.get("canTrade") is not True:
        raise HTTPException(status_code=403, detail="Binance Testnet API key must have Spot trading permission enabled")
    return account


@router.get("/status")
def connection_status(user: Annotated[dict, Depends(_current_user)]):
    initialize_database()
    with database() as connection:
        row = connection.execute(
            "SELECT api_key_hint, created_at FROM exchange_connections "
            "WHERE user_id = ? AND exchange = 'binance' AND environment = 'spot_testnet'",
            (user["id"],),
        ).fetchone()
    return {
        "exchange": "binance",
        "environment": "spot_testnet",
        "connected": row is not None,
        "api_key_hint": row["api_key_hint"] if row else None,
        "created_at": row["created_at"] if row else None,
        "live_trading_enabled": False,
        "withdrawals_enabled": False,
    }


@router.post("/connect")
def connect(
    body: ConnectRequest,
    user: Annotated[dict, Depends(_current_user)],
    _origin: Annotated[None, Depends(_require_allowed_origin)],
):
    require_mfa_for_user(user["id"], body.mfa_code)
    if not API_KEY_RE.fullmatch(body.api_key) or len(body.api_secret) < 16:
        raise HTTPException(status_code=422, detail="Invalid Binance API credential format")
    cipher = _cipher()
    # Validate credentials against the official Spot Testnet before storing anything.
    _verify_trade_only_permissions(body.api_key, body.api_secret)
    now = _now()
    encrypted_api_key = cipher.encrypt(body.api_key.encode()).decode()
    encrypted = cipher.encrypt(body.api_secret.encode()).decode()
    initialize_database()
    with database() as connection:
        connection.execute(
            "INSERT INTO exchange_connections(user_id, exchange, environment, encrypted_api_key, encrypted_secret, api_key_hint, created_at, updated_at) "
            "VALUES (?, 'binance', 'spot_testnet', ?, ?, ?, ?, ?) "
            "ON CONFLICT(user_id, exchange, environment) DO UPDATE SET "
            "encrypted_api_key = excluded.encrypted_api_key, encrypted_secret = excluded.encrypted_secret, api_key_hint = excluded.api_key_hint, updated_at = excluded.updated_at",
            (user["id"], encrypted_api_key, encrypted, f"••••{body.api_key[-4:]}", now, now),
        )
    return {"connected": True, "exchange": "binance", "environment": "spot_testnet", "withdrawals_enabled": False}


@router.delete("/disconnect", status_code=204)
def disconnect(
    body: MfaCode,
    user: Annotated[dict, Depends(_current_user)],
    _origin: Annotated[None, Depends(_require_allowed_origin)],
 ):
    require_mfa_for_user(user["id"], body.code)
    initialize_database()
    with database() as connection:
        unresolved = connection.execute(
            "SELECT COUNT(*) AS total FROM exchange_order_intents WHERE user_id = ? AND state IN ('pending', 'unknown')",
            (user["id"],),
        ).fetchone()
        if unresolved["total"]:
            raise HTTPException(status_code=409, detail="Resolve pending or uncertain Testnet orders before disconnecting")
        connection.execute(
            "DELETE FROM exchange_connections WHERE user_id = ? AND exchange = 'binance' AND environment = 'spot_testnet'",
            (user["id"],),
        )
    return None


@router.get("/account")
def account(user: Annotated[dict, Depends(_current_user)]):
    api_key, api_secret = _connection(user["id"])
    result = _verify_trade_only_permissions(api_key, api_secret)
    balances = [
        {"asset": item.get("asset"), "free": item.get("free"), "locked": item.get("locked")}
        for item in result["balances"]
        if isinstance(item, dict) and (Decimal(str(item.get("free", "0"))) != 0 or Decimal(str(item.get("locked", "0"))) != 0)
    ]
    return {"exchange": "binance", "environment": "spot_testnet", "balances": balances}


@router.post("/orders")
def place_testnet_order(body: OrderRequest, user: Annotated[dict, Depends(_current_user)], _origin: Annotated[None, Depends(_require_allowed_origin)], idempotency_key: Annotated[str, Header(alias="Idempotency-Key")]):
    require_mfa_for_user(user["id"], body.mfa_code)
    if body.confirm is not True:
        raise HTTPException(status_code=400, detail="Explicit order confirmation is required")
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,64}", idempotency_key):
        raise HTTPException(status_code=422, detail="A valid unique Idempotency-Key header is required")
    symbol = body.symbol.strip().upper()
    if not SYMBOL_RE.fullmatch(symbol):
        raise HTTPException(status_code=422, detail="Invalid trading symbol")
    try:
        quantity = Decimal(body.quantity)
        price = Decimal(body.price) if body.price is not None else None
    except InvalidOperation as exc:
        raise HTTPException(status_code=422, detail="Invalid order quantity or price") from exc
    if not quantity.is_finite() or quantity <= 0 or quantity > MAX_ORDER_QUANTITY:
        raise HTTPException(status_code=422, detail="Order quantity is outside the allowed range")
    if body.order_type == "LIMIT":
        if price is None or not price.is_finite() or price <= 0 or price > MAX_ORDER_PRICE:
            raise HTTPException(status_code=422, detail="A valid positive limit price is required")
    elif body.price is not None:
        raise HTTPException(status_code=422, detail="Market orders must not include a price")
    normalized = {"symbol": symbol, "side": body.side, "order_type": body.order_type, "quantity": format(quantity, "f"), "price": format(price, "f") if price is not None else None}
    request_hash = hashlib.sha256(json.dumps(normalized, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    client_order_id = "cs" + hashlib.sha256("{}:{}".format(user["id"], idempotency_key).encode()).hexdigest()[:24]
    api_key, api_secret = _connection(user["id"])
    _verify_trade_only_permissions(api_key, api_secret)
    now = _now()
    initialize_database()
    window_now = int(time.time())
    with database() as connection:
        existing = connection.execute(
            "SELECT request_hash, state, response_json FROM exchange_order_intents WHERE user_id = ? AND idempotency_key = ?",
            (user["id"], idempotency_key),
        ).fetchone()
        if existing is not None:
            if existing["request_hash"] != request_hash:
                raise HTTPException(status_code=409, detail="Idempotency key was already used for a different order")
            if existing["state"] == "accepted" and existing["response_json"]:
                return json.loads(existing["response_json"])
            raise HTTPException(status_code=409, detail="This order is already processing or uncertain; reconcile it before retrying")
        rate = connection.execute(
            "INSERT INTO exchange_order_rate_limits(user_id, window_started_at, request_count) VALUES (?, ?, 1) "
            "ON CONFLICT(user_id) DO UPDATE SET "
            "request_count = CASE WHEN exchange_order_rate_limits.window_started_at <= ? THEN 1 ELSE exchange_order_rate_limits.request_count + 1 END, "
            "window_started_at = CASE WHEN exchange_order_rate_limits.window_started_at <= ? THEN excluded.window_started_at ELSE exchange_order_rate_limits.window_started_at END "
            "RETURNING request_count",
            (user["id"], window_now, window_now - 60, window_now - 60),
        ).fetchone()
        if rate["request_count"] > 5:
            raise HTTPException(status_code=429, detail="Order rate limit exceeded; wait one minute before submitting another order")
        reservation = connection.execute(
            "INSERT INTO exchange_order_intents(user_id, idempotency_key, request_hash, client_order_id, symbol, state, response_json, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?, ?) ON CONFLICT(user_id, idempotency_key) DO NOTHING",
            (user["id"], idempotency_key, request_hash, client_order_id, symbol, now, now),
        )
        if reservation.rowcount != 1:
            intent = connection.execute(
                "SELECT request_hash, state, response_json FROM exchange_order_intents WHERE user_id = ? AND idempotency_key = ?",
                (user["id"], idempotency_key),
            ).fetchone()
            if intent and intent["request_hash"] == request_hash and intent["state"] == "accepted" and intent["response_json"]:
                return json.loads(intent["response_json"])
            raise HTTPException(status_code=409, detail="This order is already processing or uncertain; reconcile it before retrying")
    params = {"symbol": symbol, "side": body.side, "type": body.order_type, "quantity": format(quantity, "f"), "newClientOrderId": client_order_id}
    if body.order_type == "LIMIT":
        params.update({"timeInForce": "GTC", "price": format(price, "f")})
    try:
        result = _signed_request("POST", "/api/v3/order", api_key, api_secret, params)
    except HTTPException as exc:
        state = "rejected" if exc.status_code < 500 else "unknown"
        with database() as connection:
            connection.execute("UPDATE exchange_order_intents SET state = ?, updated_at = ? WHERE user_id = ? AND idempotency_key = ?", (state, _now(), user["id"], idempotency_key))
        raise
    if not isinstance(result, dict) or "orderId" not in result:
        with database() as connection:
            connection.execute("UPDATE exchange_order_intents SET state = 'unknown', updated_at = ? WHERE user_id = ? AND idempotency_key = ?", (_now(), user["id"], idempotency_key))
        raise HTTPException(status_code=502, detail="Exchange did not confirm order acceptance; verify Testnet order history before retrying")
    response = {"accepted": True, "exchange": "binance", "environment": "spot_testnet", "client_order_id": client_order_id, "exchange_order_id": str(result["orderId"]), "status": result.get("status", "UNKNOWN"), "symbol": result.get("symbol", symbol), "side": result.get("side", body.side), "type": result.get("type", body.order_type), "executed_quantity": result.get("executedQty", "0"), "message": "Testnet order accepted by Binance; this is not a live-money trade."}
    now = _now()
    with database() as connection:
        connection.execute("INSERT INTO exchange_order_audit(user_id, exchange, environment, client_order_id, symbol, side, order_type, quantity, price, exchange_order_id, status, response_json, created_at) VALUES (?, 'binance', 'spot_testnet', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (user["id"], client_order_id, symbol, body.side, body.order_type, format(quantity, "f"), format(price, "f") if price is not None else None, str(result["orderId"]), str(result.get("status", "UNKNOWN")), json.dumps(result, separators=(",", ":")), now))
        connection.execute("UPDATE exchange_order_intents SET state = 'accepted', response_json = ?, updated_at = ? WHERE user_id = ? AND idempotency_key = ?", (json.dumps(response, separators=(",", ":")), now, user["id"], idempotency_key))
    return response


@router.get("/orders/history")
def order_history(user: Annotated[dict, Depends(_current_user)]):
    initialize_database()
    with database() as connection:
        rows = connection.execute(
            "SELECT client_order_id, symbol, side, order_type, quantity, price, exchange_order_id, status, created_at "
            "FROM exchange_order_audit WHERE user_id = ? AND exchange = 'binance' AND environment = 'spot_testnet' "
            "ORDER BY created_at DESC LIMIT 50",
            (user["id"],),
        ).fetchall()
    return {
        "exchange": "binance",
        "environment": "spot_testnet",
        "orders": [
            {
                "client_order_id": row["client_order_id"], "symbol": row["symbol"],
                "side": row["side"], "type": row["order_type"], "quantity": row["quantity"],
                "price": row["price"], "exchange_order_id": row["exchange_order_id"],
                "status": row["status"], "created_at": row["created_at"],
            }
            for row in rows
        ],
    }


@router.get("/orders/{client_order_id}")
def reconcile_testnet_order(
    client_order_id: str,
    user: Annotated[dict, Depends(_current_user)],
):
    if not re.fullmatch(r"cs[a-f0-9]{24}", client_order_id):
        raise HTTPException(status_code=422, detail="Invalid client order ID")
    initialize_database()
    with database() as connection:
        intent = connection.execute(
            "SELECT symbol, state, response_json FROM exchange_order_intents WHERE user_id = ? AND client_order_id = ?",
            (user["id"], client_order_id),
        ).fetchone()
    if intent is None:
        raise HTTPException(status_code=404, detail="Order not found")
    api_key, api_secret = _connection(user["id"])
    result = _signed_request(
        "GET", "/api/v3/order", api_key, api_secret,
        {"symbol": intent["symbol"], "origClientOrderId": client_order_id},
    )
    if not isinstance(result, dict) or "orderId" not in result:
        raise HTTPException(status_code=502, detail="Binance Testnet did not return a verifiable order; do not resubmit it")
    response = {
        "accepted": True, "exchange": "binance", "environment": "spot_testnet",
        "client_order_id": client_order_id, "exchange_order_id": str(result["orderId"]),
        "status": result.get("status", "UNKNOWN"), "symbol": result.get("symbol", intent["symbol"]),
        "side": result.get("side", ""), "type": result.get("type", ""),
        "executed_quantity": result.get("executedQty", "0"),
        "message": "Order status reconciled from Binance Spot Testnet.",
    }
    now = _now()
    with database() as connection:
        connection.execute(
            "UPDATE exchange_order_intents SET state = 'accepted', response_json = ?, updated_at = ? WHERE user_id = ? AND client_order_id = ?",
            (json.dumps(response, separators=(",", ":")), now, user["id"], client_order_id),
        )
        connection.execute(
            "INSERT INTO exchange_order_audit(client_order_id, user_id, exchange, environment, symbol, side, order_type, quantity, price, exchange_order_id, status, response_json, created_at) "
            "SELECT client_order_id, user_id, 'binance', 'spot_testnet', ?, ?, ?, ?, ?, ?, ?, ?, ? FROM exchange_order_intents "
            "WHERE user_id = ? AND client_order_id = ? "
            "ON CONFLICT(client_order_id) DO UPDATE SET status = excluded.status, response_json = excluded.response_json",
            (result.get("symbol", intent["symbol"]), result.get("side", ""), result.get("type", ""),
             str(result.get("origQty", "0")), result.get("price"), str(result["orderId"]),
             str(result.get("status", "UNKNOWN")), json.dumps(result, separators=(",", ":")), now,
             user["id"], client_order_id),
        )
    return response


@router.get("/order-intents/{idempotency_key}")
def reconcile_order_intent(
    idempotency_key: str,
    user: Annotated[dict, Depends(_current_user)],
):
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,64}", idempotency_key):
        raise HTTPException(status_code=422, detail="Invalid idempotency key")
    initialize_database()
    with database() as connection:
        intent = connection.execute(
            "SELECT client_order_id FROM exchange_order_intents WHERE user_id = ? AND idempotency_key = ?",
            (user["id"], idempotency_key),
        ).fetchone()
    if intent is None:
        raise HTTPException(status_code=404, detail="No order request was recorded for this key")
    return reconcile_testnet_order(intent["client_order_id"], user)
