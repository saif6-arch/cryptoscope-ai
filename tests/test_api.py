import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from app import main

client = TestClient(main.app)


def raw_klines(count=260):
    close = np.linspace(100, 160, count)
    return [
        [i * 3_600_000, str(value - 0.5), str(value + 1), str(value - 1), str(value), "1000",
         i * 3_600_000 + 3_599_999, "100000", 10, "500", "50000", "0"]
        for i, value in enumerate(close)
    ]


def test_health_endpoint():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_home_works_independent_of_current_directory():
    response = client.get("/")
    assert response.status_code == 200
    assert "CryptoScope AI" in response.text


def test_analyze_endpoint(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get("/api/analyze", params={"symbol": "btcusdt", "interval": "1h"})
    assert response.status_code == 200
    assert response.json()["symbol"] == "BTCUSDT"
    assert len(response.json()["candles"]) == 180


def test_invalid_symbol_is_rejected_before_provider_call():
    response = client.get("/api/analyze", params={"symbol": "BTC/USDT"})
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid symbol"


def test_unsupported_interval_is_rejected():
    response = client.get("/api/analyze", params={"interval": "2d"})
    assert response.status_code == 400


def test_invalid_market_is_rejected():
    response = client.get("/api/analyze", params={"market": "margin"})
    assert response.status_code == 400


def test_invalid_candle_payload_is_rejected():
    try:
        main.candles_to_frame([[1, 2, 3]])
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 502
    else:
        raise AssertionError("Invalid candle data should be rejected")


def test_scan_endpoint_returns_sorted_results(monkeypatch):
    async def fake_scan_one(symbol, interval, market):
        scores = {"BTCUSDT": 60, "ETHUSDT": 90, "BNBUSDT": 75}
        return {
            "symbol": symbol,
            "bias": "bullish",
            "score": scores[symbol],
            "risk": "medium",
        }

    monkeypatch.setattr(main, "scan_one", fake_scan_one)

    response = client.get("/api/scan", params={"limit": 3})

    assert response.status_code == 200
    data = response.json()
    assert data["requested"] == 3
    assert data["successful"] == 3
    assert data["failed"] == 0
    assert [item["score"] for item in data["items"]] == [90, 75, 60]


def test_scan_endpoint_continues_when_symbol_fails(monkeypatch):
    async def fake_scan_one(symbol, interval, market):
        if symbol == "BTCUSDT":
            raise main.MarketDataError("Temporary provider error")
        return {
            "symbol": symbol,
            "bias": "bullish",
            "score": 75,
            "risk": "medium",
        }

    monkeypatch.setattr(main, "scan_one", fake_scan_one)

    response = client.get("/api/scan", params={"limit": 3})

    assert response.status_code == 200
    data = response.json()
    assert data["requested"] == 3
    assert data["successful"] == 2
    assert data["failed"] == 1
    assert len(data["items"]) == 2


def test_bybit_rejects_unsupported_intervals():
    for interval in ("8h", "3d"):
        try:
            main.validate_request("BTCUSDT", interval, "spot", "bybit")
        except main.HTTPException as exc:
            assert exc.status_code == 400
            assert exc.detail == "Unsupported Bybit interval"
        else:
            assert False, f"Bybit should reject {interval}"
def test_okx_rejects_unsupported_interval():
    try:
        main.validate_request("BTCUSDT", "8h", "spot", "okx")
    except main.HTTPException as exc:
        assert exc.status_code == 400
        assert exc.detail == "Unsupported OKX interval"
    else:
        assert False, "OKX should reject 8h"
