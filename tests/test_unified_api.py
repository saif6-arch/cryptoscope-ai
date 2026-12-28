import numpy as np
from fastapi.testclient import TestClient
from app import main

client = TestClient(main.app)


def _pro_cookies(monkeypatch):
    monkeypatch.setattr(
        main,
        "_current_user",
        lambda _token: {
            "plan": "pro",
            "status": "active",
            "current_period_end": "2099-01-01T00:00:00+00:00",
        },
    )
    return {"cs_session": "test-pro-session"}


def raw_klines(count=260):
    close = np.linspace(100, 160, count)
    return [[i * 3_600_000, str(v - .5), str(v + 1), str(v - 1), str(v), "1000",
             i * 3_600_000 + 3_599_999, "100000", 10, "500", "50000", "0"]
            for i, v in enumerate(close)]


def test_unified_intelligence_requires_advanced_entitlement():
    response = client.get("/api/unified-intelligence")
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "feature_not_in_plan"
    assert response.json()["detail"]["feature"] == "advanced_signal_context"


def test_unified_intelligence_endpoint_combines_optional_sources(monkeypatch):
    async def fake_klines(*args, **kwargs): return raw_klines()
    async def fake_derivatives(symbol, exchange):
        return {"available": True, "fundingRate": .0001, "openInterest": 1000, "openInterestUnit": "contracts"}
    async def fake_book(symbol, market, exchange, limit):
        return {"imbalance": .2, "depthUnit": "USDT", "depthNormalization": "price_times_base_quantity", "spreadBps": 1.5}
    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "derivatives_snapshot", fake_derivatives)
    monkeypatch.setattr(main, "order_book", fake_book)
    response = client.get(
        "/api/unified-intelligence",
        params={"symbol": "BTCUSDT"},
        cookies=_pro_cookies(monkeypatch),
    )
    assert response.status_code == 200
    data = response.json()
    assert data["data_quality"] == "Complete"
    assert data["source_status"] == {"technical": "available", "derivatives": "available", "order_book": "available"}


def test_unified_intelligence_survives_optional_source_failure(monkeypatch):
    async def fake_klines(*args, **kwargs): return raw_klines()
    async def failed(*args, **kwargs): raise main.MarketDataError("temporary source failure")
    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "derivatives_snapshot", failed)
    monkeypatch.setattr(main, "order_book", failed)
    response = client.get(
        "/api/unified-intelligence",
        cookies=_pro_cookies(monkeypatch),
    )
    assert response.status_code == 200
    data = response.json()
    assert data["source_status"]["technical"] == "available"
    assert data["source_status"]["derivatives"] == "unavailable"
    assert data["source_status"]["order_book"] == "unavailable"


def test_opportunity_radar_returns_explainable_ranked_items(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    async def fake_universe(market, exchange, force_refresh=False):
        return [
            {"symbol": "BTCUSDT", "price": 64000.0, "volume": 50_000_000, "change24h": 2.0, "tickerAsOf": now_ms, "tickerAvailable": True},
            {"symbol": "ETHUSDT", "price": 3200.0, "volume": 25_000_000, "change24h": 1.0, "tickerAsOf": now_ms, "tickerAvailable": True},
        ]

    async def fake_klines(*args, **kwargs):
        return raw_klines()

    async def fake_derivatives(symbol, exchange):
        return {"available": True, "fundingRate": 0.0001, "openInterest": 1000, "openInterestUnit": "contracts"}

    async def fake_book(symbol, market, exchange, limit):
        return {"imbalance": 0.2, "depthUnit": "USDT", "depthNormalization": "price_times_base_quantity", "spreadBps": 1.5}

    monkeypatch.setattr(main, "market_instruments", fake_universe)
    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "derivatives_snapshot", fake_derivatives)
    monkeypatch.setattr(main, "order_book", fake_book)
    response = client.get("/api/opportunity-radar", params={"limit": 2})
    assert response.status_code == 200
    data = response.json()
    assert data["successful"] == 2
    assert data["items"][0]["symbol"] in {"BTCUSDT", "ETHUSDT"}
    assert data["items"][0]["data_quality"] == "Complete"
    assert "probability of profit" in data["ranking_warning"]
    assert data["items"][0]["source_status"]["order_book"] == "available"


def test_opportunity_radar_keeps_optional_source_failures_visible(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    async def fake_universe(market, exchange, force_refresh=False):
        return [{"symbol": "BTCUSDT", "price": 64000.0, "volume": 50_000_000, "change24h": 2.0, "tickerAsOf": now_ms, "tickerAvailable": True}]

    async def fake_klines(*args, **kwargs):
        return raw_klines()

    async def failed(*args, **kwargs):
        raise main.MarketDataError("provider temporarily unavailable")

    monkeypatch.setattr(main, "market_instruments", fake_universe)
    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "derivatives_snapshot", failed)
    monkeypatch.setattr(main, "order_book", failed)
    response = client.get("/api/opportunity-radar")
    assert response.status_code == 200
    item = response.json()["items"][0]
    assert item["source_status"]["technical"] == "available"
    assert item["source_status"]["derivatives"] == "unavailable"
    assert item["source_status"]["order_book"] == "unverified_or_unavailable"
    assert item["source_errors"]
