import asyncio

from fastapi.testclient import TestClient

from app import main, market_data


client = TestClient(main.app)


def pair(symbol="BTCUSDT", ticker_available=True):
    return {
        "symbol": symbol,
        "baseAsset": symbol[:-4],
        "price": 65000.0 if ticker_available else 0.0,
        "change24h": 1.2 if ticker_available else 0.0,
        "volume": 1000000.0 if ticker_available else 0.0,
        "tickerAvailable": ticker_available,
    }


def test_market_universe_always_starts_with_binance(monkeypatch):
    calls = []

    async def fake_market_instruments(market, exchange):
        calls.append(exchange)
        return [pair()]

    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/market-universe", params={"exchange": "bybit"})

    assert response.status_code == 200
    assert calls == ["binance"]
    payload = response.json()
    assert payload["exchange"] == "binance"
    assert payload["requested_exchange"] == "binance"
    assert payload["source_fallback"] is None


def test_market_universe_falls_back_from_binance_and_reports_actual_source(monkeypatch):
    calls = []

    async def fake_market_instruments(market, exchange):
        calls.append(exchange)
        if exchange in {"binance", "bybit"}:
            raise market_data.MarketDataError(f"{exchange} instruments endpoint unavailable")
        return [pair("ETHUSDT")]

    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/market-universe", params={"exchange": "bybit", "market": "spot"})

    assert response.status_code == 200
    payload = response.json()
    assert calls == ["binance", "bybit", "okx"]
    assert payload["exchange"] == "okx"
    assert payload["requested_exchange"] == "binance"
    assert payload["source_fallback"] == "binance_unavailable"
    assert payload["items"][0]["symbol"] == "ETHUSDT"


def test_market_universe_treats_empty_binance_universe_as_failure(monkeypatch):
    calls = []

    async def fake_market_instruments(market, exchange):
        calls.append(exchange)
        if exchange in {"binance", "bybit"}:
            return []
        return [pair("ETHUSDT")]

    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/market-universe", params={"exchange": "bybit", "market": "spot"})

    assert response.status_code == 200
    payload = response.json()
    assert calls == ["binance", "bybit", "okx"]
    assert payload["exchange"] == "okx"
    assert payload["requested_exchange"] == "binance"
    assert payload["source_fallback"] == "binance_unavailable"
    assert payload["items"][0]["symbol"] == "ETHUSDT"

def test_market_universe_returns_502_with_request_id_when_all_sources_fail(monkeypatch):
    async def failing_market_instruments(market, exchange):
        raise market_data.MarketDataError(f"{exchange} unavailable")

    monkeypatch.setattr(main, "market_instruments", failing_market_instruments)
    response = client.get("/api/market-universe", params={"exchange": "binance"})

    assert response.status_code == 502
    payload = response.json()
    assert payload["detail"]["code"] == "market_data_unavailable"
    assert payload["detail"]["request_id"]
    assert response.headers["x-request-id"] == payload["detail"]["request_id"]


def test_market_universe_rejects_invalid_exchange_without_fallback(monkeypatch):
    calls = []

    async def fake_market_instruments(market, exchange):
        calls.append(exchange)
        return [pair()]

    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/market-universe", params={"exchange": "unknown"})

    assert response.status_code == 400
    assert calls == []


def test_market_universe_preserves_pairs_when_ticker_feed_is_unavailable(monkeypatch):
    async def fake_market_instruments(market, exchange):
        return [pair("BTCUSDT", ticker_available=False)]

    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/market-universe", params={"exchange": "binance"})

    assert response.status_code == 200
    item = response.json()["items"][0]
    assert item["symbol"] == "BTCUSDT"
    assert item["tickerAvailable"] is False
    assert item["price"] == 0.0
