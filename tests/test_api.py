import asyncio

import numpy as np
import pandas as pd
from pathlib import Path
from fastapi.testclient import TestClient

from app import main, market_data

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


def test_build_version_reports_commit_from_standard_environment(monkeypatch):
    names = (
        "CRYPTOSCOPE_BUILD_COMMIT",
        "GIT_COMMIT",
        "SOURCE_COMMIT",
        "SOURCE_VERSION",
        "COMMIT_SHA",
        "GITHUB_SHA",
    )
    for name in names:
        monkeypatch.delenv(name, raising=False)

    monkeypatch.setenv("SOURCE_COMMIT", "source-commit-sha")
    response = client.get("/api/build/version")
    assert response.status_code == 200
    assert response.json()["commit"] == "source-commit-sha"

    monkeypatch.setenv("CRYPTOSCOPE_BUILD_COMMIT", "explicit-build-sha")
    response = client.get("/api/build/version")
    assert response.json()["commit"] == "explicit-build-sha"


def test_build_version_prefers_sftp_marker_over_stale_environment(monkeypatch, tmp_path):
    marker = tmp_path / "app" / "build_commit.txt"
    marker.parent.mkdir(parents=True)
    marker.write_text("a" * 40, encoding="utf-8")
    monkeypatch.setattr(main, "ROOT_DIR", tmp_path)
    monkeypatch.setenv("GIT_COMMIT", "b" * 40)
    response = client.get("/api/build/version")
    assert response.status_code == 200
    assert response.json()["commit"] == "a" * 40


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
    assert len(response.json()["candles"]) == 260


def test_analyze_primary_upstream_timeout_returns_fast_explicit_error(monkeypatch):
    async def slow_klines(*args, **kwargs):
        await asyncio.sleep(0.1)
        return raw_klines()

    monkeypatch.setattr(main, "klines", slow_klines)
    monkeypatch.setattr(main, "ANALYSIS_CANDLE_TIMEOUT_SECONDS", 0.01)
    started = main.time.monotonic()
    response = client.get(
        "/api/analyze",
        params={"symbol": "BTCUSDT", "interval": "1h", "include_strategy": "false"},
    )
    elapsed = main.time.monotonic() - started

    assert response.status_code == 503
    assert elapsed < 0.5
    payload = response.json()
    assert payload["code"] == "analysis_upstream_timeout"
    assert payload["freshness"]["status"] == "error"
    assert payload["freshness"]["stale"] is True
    assert "binance spot candle upstream exceeded" in payload["freshness"]["reason"].lower()
    assert payload["freshness"]["upstream"] == "binance:spot:candles"
    assert "key_levels" not in payload
    assert "support" not in payload


def test_analyze_strategy_upstream_timeout_is_degraded_not_a_hang(monkeypatch):
    async def slow_strategy_klines(*args, **kwargs):
        if len(args) > 2 and args[2] == 300:
            await asyncio.sleep(0.1)
        return raw_klines()

    monkeypatch.setattr(main, "klines", slow_strategy_klines)
    monkeypatch.setattr(main, "ANALYSIS_STRATEGY_TIMEOUT_SECONDS", 0.01)
    response = client.get(
        "/api/analyze",
        params={"symbol": "BTCUSDT", "interval": "1h"},
    )

    assert response.status_code == 200
    strategy = response.json()["strategy_analysis"]
    assert strategy["freshness"]["status"] == "error"
    assert all(item["freshness"]["status"] == "error" for item in strategy["strategies"].values())
    assert all("exceeded the 0.01s strategy upstream budget" in item["freshness"]["reason"] for item in strategy["strategies"].values())


def test_market_universe_uses_recent_cached_provider_snapshot_on_network_error(monkeypatch):
    class FailingClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return False

        async def get(self, *args, **kwargs):
            raise market_data.httpx.ConnectError("temporary provider outage")

    market_data._cache.clear()
    key = ("binance:spot:/api/v3/exchangeInfo", ())
    cached_payload = {"symbols": [{"symbol": "BTCUSDT"}]}
    market_data._cache[key] = (market_data.time.monotonic() - 30, cached_payload)
    monkeypatch.setattr(market_data.httpx, "AsyncClient", lambda **kwargs: FailingClient())

    async def request_snapshot():
        return await market_data._get(
            "/api/v3/exchangeInfo", {}, "spot", stale_if_error=True
        )

    try:
        assert asyncio.run(request_snapshot()) == cached_payload
    finally:
        market_data._cache.clear()


def test_live_ticker_endpoint_returns_source_and_timestamp(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    async def fake_market_instruments(market, exchange):
        assert (market, exchange) == ("spot", "binance")
        return [{"symbol":"BTCUSDT","price":65000.5,"change24h":1.25,"tickerAsOf":now_ms,"tickerAvailable":True}]

    main._BINANCE_LAST_PRICE_CACHE.clear()
    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/ticker", params={"symbol": "btcusdt", "exchange": "binance"})
    assert response.status_code == 200
    data = response.json()
    assert data["symbol"] == "BTCUSDT"
    assert data["price"] == 65000.5
    assert data["change24h"] == 1.25
    assert data["source"] == "BINANCE public spot ticker"
    assert data["exchange"] == "binance"
    assert data["connection_status"] == "live"
    assert data["asOf"] > 0


def test_markets_endpoint_keeps_successful_symbols_when_one_ticker_fails(monkeypatch):
    async def fake_ticker(symbol, market, exchange="binance"):
        if symbol == "ETHUSDT":
            raise market_data.MarketDataError("temporary provider outage")
        return {"lastPrice": "100", "priceChangePercent": "1.5", "quoteVolume": "250000"}

    async def fake_market_instruments(market, exchange="binance"):
        now_ms = int(main.time.time() * 1000)
        return [
            {"symbol": symbol, "price": 100.0, "change24h": 1.5, "volume": 250000.0,
             "tickerAsOf": now_ms, "tickerAvailable": True}
            for symbol in ("BTCUSDT", "SOLUSDT")
        ]

    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get(
        "/api/markets",
        params={"symbols": "BTCUSDT,ETHUSDT,SOLUSDT", "market": "spot", "exchange": "binance"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["requested"] == 3
    assert [item["symbol"] for item in data["items"]] == ["BTCUSDT", "SOLUSDT"]
    assert data["unavailable"] == ["ETHUSDT"]



def test_markets_uses_one_bybit_fallback_snapshot_for_all_requested_cards(monkeypatch):
    calls = []
    now_ms = int(main.time.time() * 1000)
    async def fake_market_instruments(market, exchange):
        calls.append(exchange)
        if exchange == "binance":
            raise market_data.MarketDataError("Binance unavailable")
        return [
            {"symbol":symbol,"price":price,"change24h":change,"volume":1000.0,
             "tickerAsOf":now_ms,"tickerAvailable":True}
            for symbol,price,change in (("BTCUSDT",64000.0,1.0),("ETHUSDT",3200.0,-0.5))
        ]
    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/markets", params={
        "symbols":"BTCUSDT,ETHUSDT","market":"spot","exchange":"binance",
    })
    assert response.status_code == 200
    data = response.json()
    assert calls == ["binance", "bybit"]
    assert data["requested_exchange"] == "binance"
    assert data["exchange"] == "bybit"
    assert data["source_fallback"] == "binance_unavailable"
    assert data["connection_status"] == "fallback"
    assert data["as_of"] == now_ms
    assert [item["price"] for item in data["items"]] == [64000.0, 3200.0]

def test_live_ticker_endpoint_rejects_provider_failure(monkeypatch):
    async def failing_market_instruments(*args, **kwargs):
        raise market_data.MarketDataError("provider unavailable")

    main._BINANCE_LAST_PRICE_CACHE.clear()
    monkeypatch.setattr(main, "market_instruments", failing_market_instruments)
    response = client.get("/api/ticker", params={"symbol": "BTCUSDT"})
    assert response.status_code == 502
    assert "unavailable" in response.json()["detail"].lower()



def test_live_ticker_falls_back_from_binance_to_bybit_using_one_bulk_snapshot(monkeypatch):
    calls = []
    now_ms = int(main.time.time() * 1000)
    async def fake_market_instruments(market, exchange):
        calls.append(exchange)
        if exchange == "binance":
            raise market_data.MarketDataError("Binance unavailable")
        return [{"symbol":"BTCUSDT","price":64000.0,"change24h":-0.5,
                 "tickerAsOf":now_ms,"tickerAvailable":True}]
    main._BINANCE_LAST_PRICE_CACHE.clear()
    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/ticker", params={"symbol":"BTCUSDT"})
    assert response.status_code == 200
    data = response.json()
    assert calls == ["binance", "bybit"]
    assert data["requested_exchange"] == "binance"
    assert data["exchange"] == "bybit"
    assert data["source_fallback"] == "binance_unavailable"
    assert data["connection_status"] == "fallback"
    assert data["price"] == 64000.0


def test_live_ticker_uses_last_verified_binance_price_when_all_feeds_fail(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    main._BINANCE_LAST_PRICE_CACHE.clear()
    main._BINANCE_LAST_PRICE_CACHE[("spot", "BTCUSDT")] = (
        main.time.monotonic(),
        {"symbol":"BTCUSDT","price":65000.0,"change24h":0.8,"exchange":"binance",
         "requested_exchange":"binance","market":"spot","source":"BINANCE public spot ticker",
         "asOf":(now_ms-30000)/1000,"as_of_ms":now_ms-30000,"received_at":now_ms-30000,
         "age_seconds":30.0,"connection_status":"live","stale":False,"cache_used":False,
         "source_fallback":None},
    )
    async def fail_market_instruments(*args, **kwargs):
        raise market_data.MarketDataError("all providers unavailable")
    monkeypatch.setattr(main, "market_instruments", fail_market_instruments)
    response = client.get("/api/ticker", params={"symbol":"BTCUSDT"})
    assert response.status_code == 200
    data = response.json()
    assert data["price"] == 65000.0
    assert data["exchange"] == "binance"
    assert data["connection_status"] == "stale"
    assert data["stale"] is True and data["cache_used"] is True
    assert 30 <= data["age_seconds"] < 40
    main._BINANCE_LAST_PRICE_CACHE.clear()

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
        return {"symbol": symbol, "bias": "bullish", "score": scores[symbol], "risk": "medium"}

    async def fake_universe(market, exchange):
        return [{"symbol": symbol, "volume": volume} for symbol, volume in [("BTCUSDT", 300), ("ETHUSDT", 200), ("BNBUSDT", 100)]]

    monkeypatch.setattr(main, "market_instruments", fake_universe)
    monkeypatch.setattr(main, "scan_one", fake_scan_one)
    response = client.get("/api/scan", params={"limit": 3})
    assert response.status_code == 200
    data = response.json()
    assert data["requested"] == 3
    assert data["successful"] == 3
    assert data["failed"] == 0
    assert data["universeSource"] == "live_24h_quote_volume"
    assert [item["score"] for item in data["items"]] == [90, 75, 60]


def test_scan_endpoint_continues_when_symbol_fails(monkeypatch):
    async def fake_scan_one(symbol, interval, market):
        if symbol == "BTCUSDT":
            raise main.MarketDataError("Temporary provider error")
        return {"symbol": symbol, "bias": "bullish", "score": 75, "risk": "medium"}

    async def fake_universe(market, exchange):
        return [{"symbol": symbol, "volume": volume} for symbol, volume in [("BTCUSDT", 300), ("ETHUSDT", 200), ("BNBUSDT", 100)]]

    monkeypatch.setattr(main, "market_instruments", fake_universe)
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


def test_market_intelligence_endpoint_calculates_breadth(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    async def fake_universe(market, exchange):
        return [
            {"symbol": "BTCUSDT", "price": 100.0, "change24h": 2.0, "volume": 100.0, "tickerAsOf": now_ms, "tickerAvailable": True},
            {"symbol": "ETHUSDT", "price": 50.0, "change24h": -1.0, "volume": 50.0, "tickerAsOf": now_ms, "tickerAvailable": True},
            {"symbol": "SOLUSDT", "price": 25.0, "change24h": 0.0, "volume": 25.0, "tickerAsOf": now_ms, "tickerAvailable": True},
        ]

    monkeypatch.setattr(main, "market_instruments", fake_universe)
    response = client.get("/api/market-intelligence", params={"exchange": "BINANCE"})
    assert response.status_code == 200
    data = response.json()
    assert (data["advancing"], data["declining"], data["unchanged"]) == (1, 1, 1)
    assert data["totalQuoteVolume24h"] == 175.0
    assert data["leaders"][0]["symbol"] == "BTCUSDT"


def test_market_intelligence_uses_background_fallback_only_when_binance_tickers_are_unusable(monkeypatch):
    calls = []
    now_ms = int(main.time.time() * 1000)
    async def fake_universe(market, exchange):
        calls.append(exchange)
        if exchange == "binance":
            return [{"symbol": "BTCUSDT", "change24h": 0.0, "volume": 0.0, "tickerAvailable": False}]
        return [{"symbol": "BTCUSDT", "price": 100.0, "change24h": 1.5, "volume": 500.0, "tickerAsOf": now_ms, "tickerAvailable": True}]

    monkeypatch.setattr(main, "market_instruments", fake_universe)
    response = client.get("/api/market-intelligence", params={"exchange": "okx"})
    assert response.status_code == 200
    data = response.json()
    assert calls == ["binance", "bybit"]
    assert data["requested_exchange"] == "binance"
    assert data["exchange"] == "bybit"
    assert data["source_fallback"] == "binance_unavailable_or_without_usable_tickers"
    assert data["universeSize"] == 1
    assert data["missingTickerCount"] == 0


def test_market_intelligence_keeps_partial_primary_universe_without_fallback(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    async def fake_universe(market, exchange):
        return [
            {"symbol": "BTCUSDT", "price": 100.0, "change24h": 2.0, "volume": 100.0, "tickerAsOf": now_ms, "tickerAvailable": True},
            {"symbol": "ETHUSDT", "price": 0.0, "change24h": 0.0, "volume": 0.0, "tickerAvailable": False},
        ]

    monkeypatch.setattr(main, "market_instruments", fake_universe)
    response = client.get("/api/market-intelligence", params={"exchange": "okx"})
    assert response.status_code == 200
    data = response.json()
    assert data["exchange"] == "binance"
    assert data["requested_exchange"] == "binance"
    assert data["source_fallback"] is None
    assert data["universeSize"] == 1
    assert data["discoveredUniverseSize"] == 2
    assert data["missingTickerCount"] == 1
    assert data["partial"] is True


def test_derivatives_endpoint_returns_provider_snapshot(monkeypatch):
    async def fake_snapshot(symbol, exchange):
        return {"symbol": symbol, "exchange": exchange, "fundingRate": 0.0001, "openInterest": 123.0, "available": True}

    monkeypatch.setattr(main, "derivatives_snapshot", fake_snapshot)
    response = client.get("/api/derivatives", params={"symbol": "ethusdt", "exchange": "bybit"})
    assert response.status_code == 200
    assert response.json()["symbol"] == "ETHUSDT"
    assert response.json()["openInterest"] == 123.0


def test_order_book_endpoint_returns_normalized_snapshot(monkeypatch):
    async def fake_book(symbol, market, exchange, limit):
        return {"symbol": symbol, "market": market, "exchange": exchange, "bids": [], "asks": [], "imbalance": 0.2}

    monkeypatch.setattr(main, "order_book", fake_book)
    response = client.get("/api/order-book", params={"symbol": "BTCUSDT", "market": "futures", "exchange": "okx"})
    assert response.status_code == 200
    assert response.json()["imbalance"] == 0.2


def test_derivatives_endpoint_rejects_invalid_symbol():
    response = client.get("/api/derivatives", params={"symbol": "BTC/USDT"})
    assert response.status_code == 400



def test_futures_analysis_adds_confluence_without_breaking_on_context_failure(monkeypatch):
    monkeypatch.setattr(
        main,
        "_request_entitlements",
        lambda _session: {"plan": "pro", "features": {"advanced_signal_context": True}},
    )

    async def fake_klines(*args, **kwargs):
        return raw_klines()

    async def failed_derivatives(*args, **kwargs):
        raise main.MarketDataError("temporary derivatives outage")

    async def fake_book(*args, **kwargs):
        return {"depthUnit": "USDT", "imbalance": 0.4, "bidDepthQuote": 1000, "askDepthQuote": 400}

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "derivatives_snapshot", failed_derivatives)
    monkeypatch.setattr(main, "order_book", fake_book)
    response = client.get("/api/analyze", params={"symbol": "BTCUSDT", "interval": "1h", "market": "futures", "include_context": "true"})
    assert response.status_code == 200
    data = response.json()
    assert data["confluence"]["coverage"] == "multi_factor"
    assert data["market_context_data"]["errors"]["derivatives"] == "temporary derivatives outage"
    assert data["market_context_data"]["derivatives"] is None



def test_free_plan_cannot_request_advanced_signal_context(monkeypatch):
    requested = {"called": False}

    async def fake_klines(*args, **kwargs):
        requested["called"] = True
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get(
        "/api/analyze",
        params={"symbol": "BTCUSDT", "interval": "1h", "include_context": "true"},
    )
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "feature_not_in_plan"
    assert response.json()["detail"]["feature"] == "advanced_signal_context"
    assert requested["called"] is False


def test_free_plan_cannot_access_unified_intelligence(monkeypatch):
    requested = {"called": False}

    async def fake_klines(*args, **kwargs):
        requested["called"] = True
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get("/api/unified-intelligence")
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "feature_not_in_plan"
    assert requested["called"] is False


def test_pro_plan_can_access_unified_intelligence(monkeypatch):
    monkeypatch.setattr(
        main,
        "_request_entitlements",
        lambda _session: {"plan": "pro", "features": {"advanced_signal_context": True}},
    )

    async def fake_klines(*args, **kwargs):
        return raw_klines()

    async def fake_derivatives(*args, **kwargs):
        return {"openInterest": 123.0}

    async def fake_book(*args, **kwargs):
        return {"imbalance": 0.2}

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "derivatives_snapshot", fake_derivatives)
    monkeypatch.setattr(main, "order_book", fake_book)
    response = client.get("/api/unified-intelligence")
    assert response.status_code == 200


def test_all_exchange_timeframes_are_validated_for_both_markets():
    expected = {
        "binance": {
            "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h",
            "6h", "8h", "12h", "1d", "3d", "1w", "1M",
        },
        "bybit": {
            "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h",
            "6h", "12h", "1d", "1w", "1M",
        },
        "okx": {
            "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h",
            "6h", "12h", "1d", "3d", "1w", "1M",
        },
    }

    for exchange, supported in expected.items():
        for market in ("spot", "futures"):
            for interval in supported:
                assert main.validate_request(
                    "BTCUSDT", interval, market, exchange
                ) == "BTCUSDT"


def test_unsupported_exchange_timeframes_are_rejected():
    unsupported = {
        "bybit": ("8h", "3d"),
        "okx": ("8h",),
    }

    for exchange, intervals in unsupported.items():
        for market in ("spot", "futures"):
            for interval in intervals:
                try:
                    main.validate_request("BTCUSDT", interval, market, exchange)
                except main.HTTPException as exc:
                    assert exc.status_code == 400
                else:
                    raise AssertionError(
                        f"{exchange} should reject {interval} on {market}"
                    )


def test_provider_interval_maps_match_supported_timeframes():
    assert set(market_data._BYBIT_INTERVALS) == {
        interval for interval in main.INTERVALS
        if interval not in {"8h", "3d"}
    }
    assert set(market_data._OKX_INTERVALS) == (
        main.INTERVALS - {"8h"}
    )


def test_binance_supports_all_declared_timeframes():
    for market in ("spot", "futures"):
        for interval in main.INTERVALS:
            assert main.validate_request(
                "BTCUSDT", interval, market, "binance"
            ) == "BTCUSDT"


def test_analyze_endpoint_returns_all_strategy_profiles(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)

    response = client.get(
        "/api/analyze",
        params={"symbol": "BTCUSDT", "interval": "1h"},
    )

    assert response.status_code == 200
    data = response.json()
    strategy_data = data["strategy_analysis"]

    assert strategy_data["symbol"] == "BTCUSDT"
    assert set(strategy_data["strategies"]) == {
        "scalping", "intraday", "swing"
    }
    assert strategy_data["disclaimer"]


def test_analyze_endpoint_can_select_one_strategy(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)

    response = client.get(
        "/api/analyze",
        params={
            "symbol": "BTCUSDT",
            "interval": "1h",
            "strategy": "intraday",
        },
    )

    assert response.status_code == 200
    data = response.json()
    strategy_data = data["strategy_analysis"]

    assert strategy_data["selected"] == "intraday"
    assert "result" in strategy_data
    assert strategy_data["result"]["name"] == "Intraday"
    assert "strategies" not in strategy_data


def test_analyze_endpoint_rejects_unknown_strategy():
    response = client.get(
        "/api/analyze",
        params={"strategy": "unknown"},
    )

    assert response.status_code == 422


def test_analyze_endpoint_includes_explainable_trade_plan(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()
    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get("/api/analyze", params={"symbol":"BTCUSDT","interval":"1h","market":"spot"})
    assert response.status_code == 200
    plan = response.json()["trade_plan"]
    assert plan["market"] == "spot" and plan["interval"] == "1h"
    assert plan["status"] in {"active_signal","watchlist_candidate","entry_zone","wait_for_entry","no_setup","insufficient_data"}
    if plan["status"] in {"entry_zone","wait_for_entry"}:
        assert plan["entry"] is not None and plan["stop_loss"] is not None
        assert plan["take_profit_1"] is not None and plan["take_profit_2"] is not None
        assert plan["risk_reward_1"] == 1.5



def test_opportunity_radar_includes_strategy_readiness(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    now_ms = int(main.time.time() * 1000)
    async def fake_universe(market, exchange, force_refresh=False):
        if exchange == "okx":
            return [{"symbol": "BTCUSDT", "baseAsset": "BTC", "price": 0.0, "change24h": 0.0, "volume": 0.0, "tickerAvailable": False}]
        return [
            {"symbol": "BTCUSDT", "baseAsset": "BTC", "price": 64000.0, "change24h": 1.0, "volume": 2_000_000.0, "tickerAsOf": now_ms, "tickerAvailable": True},
            {"symbol": "ETHUSDT", "baseAsset": "ETH", "price": 3200.0, "change24h": 0.5, "volume": 1_500_000.0, "tickerAsOf": now_ms, "tickerAvailable": True},
            {"symbol": "USDCUSDT", "baseAsset": "USDC", "price": 1.0, "change24h": 0.0, "volume": 9_000_000.0, "tickerAsOf": now_ms, "tickerAvailable": True},
        ]

    derivatives_calls = []
    async def fake_derivatives(*args, **kwargs):
        derivatives_calls.append(args)
        return {"available": True, "fundingRate": 0.0001}

    async def fake_book(*args, **kwargs):
        return {"depthNormalization": "price_times_base_quantity"}

    def fake_unified(*args, **kwargs):
        return {
            "technical_score": 72,
            "technical_bias": "Bullish",
            "overall_assessment": "Bullish",
            "directional_alignment_percent": 80,
            "data_quality": "good",
            "available_modules": 3,
            "modules_expected": 3,
            "evidence": [],
            "conflicts": [],
            "risk_assessment": {"level": "moderate", "flags": []},
            "method": "test",
        }

    def fake_strategies(*args, **kwargs):
        return {
            "strategies": {
                "intraday": {
                    "strategy": "intraday",
                    "status": "watchlist_candidate",
                    "direction": "Bullish",
                    "score": 78,
                    "timeframe_fit": True,
                    "blockers": [],
                    "warnings": [],
                },
                "swing": {
                    "strategy": "swing",
                    "status": "not_ready",
                    "direction": "Neutral",
                    "score": 50,
                    "timeframe_fit": False,
                    "blockers": ["Timeframe mismatch"],
                    "warnings": [],
                },
            }
        }

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "market_instruments", fake_universe)
    monkeypatch.setattr(main, "derivatives_snapshot", fake_derivatives)
    monkeypatch.setattr(main, "order_book", fake_book)
    monkeypatch.setattr(main, "build_unified_intelligence", fake_unified)
    monkeypatch.setattr(main, "evaluate_strategies", fake_strategies)

    response = client.get(
        "/api/opportunity-radar",
        params={"interval": "1h", "market": "spot", "exchange": "okx", "limit": 2, "min_volume": 1_000_000},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["successful"] == 2
    assert data["requested_exchange"] == "binance"
    assert data["exchange"] == "binance"
    assert data["source_fallback"] is None
    assert {item["symbol"] for item in data["items"]} == {"BTCUSDT", "ETHUSDT"}
    assert derivatives_calls == []
    assert all(item["funding_rate"] is None for item in data["items"])
    assert all(item["funding_status"] == "not_applicable" for item in data["items"])
    assert all(item["quality_score"] is not None for item in data["items"])
    assert all("ema20_distance_pct" in item and "support_distance_pct" in item for item in data["items"])
    assert data["items"][0]["opportunity_status"] == "candidate"
    assert data["items"][0]["strategy"] == "intraday"
    assert data["items"][0]["strategy_score"] == 78
    assert data["items"][0]["strategy_candidates"][0]["status"] == "watchlist_candidate"

def test_free_plan_backtest_candle_limit_is_enforced_before_market_fetch(monkeypatch):
    requested = {"called": False}

    async def fake_klines(*args, **kwargs):
        requested["called"] = True
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get("/api/backtest", params={"limit": 501})
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "plan_limit_exceeded"
    assert response.json()["detail"]["limit"] == 500
    assert requested["called"] is False


def test_backtest_uses_binance_primary_and_reports_source(monkeypatch):
    requested = {}

    async def fake_klines(symbol, interval, limit, market, exchange="binance"):
        requested["exchange"] = exchange
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get(
        "/api/backtest",
        params={"symbol": "BTCUSDT", "interval": "1h", "limit": 260, "exchange": "okx"},
    )
    assert response.status_code == 200
    assert requested["exchange"] == "binance"
    assert response.json()["exchange"] == "binance"
    assert response.json()["data_source"] == "Binance public spot klines"


def test_confirmed_non_binance_candles_receive_close_times():
    rows = [[0, "100", "102", "99", "101", "10", None, "1000", None, None, None, None]]
    normalized = main._with_confirmed_candle_close_times(rows, "1h", "bybit")
    assert normalized[0][6] == 3_599_999


def test_monthly_non_binance_candle_close_time_uses_calendar_month():
    rows = [[0, "100", "102", "99", "101", "10", None, "1000", None, None, None, None]]
    normalized = main._with_confirmed_candle_close_times(rows, "1M", "okx")
    assert normalized[0][6] == 2_678_399_999

def test_backtest_rejects_unknown_exchange():
    response = client.get("/api/backtest", params={"exchange": "unknown"})
    assert response.status_code == 400
    assert response.json()["detail"] == "Unsupported exchange"

def test_opportunity_scan_uses_binance_primary(monkeypatch, tmp_path):
    requested = {}

    async def fake_klines(symbol, interval, limit, market, exchange="binance"):
        requested["exchange"] = exchange
        return raw_klines()

    monkeypatch.setenv("CRYPTOSCOPE_DB_PATH", str(tmp_path / "opportunities.sqlite3"))
    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.post(
        "/api/opportunities/scan",
        params={"symbols": "BTCUSDT", "interval": "1h", "exchange": "okx"},
    )
    assert response.status_code == 200
    assert requested["exchange"] == "binance"
    assert response.json()["exchange"] == "binance"
    assert response.json()["market"] == "spot"
    assert isinstance(response.json()["failures"], list)



def test_analyze_includes_market_regime_for_eligible_plan(monkeypatch):
    monkeypatch.setattr(
        main,
        "_request_entitlements",
        lambda _session: {"plan": "pro", "features": {"market_regime": True}},
    )

    async def fake_klines(*args, **kwargs):
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get("/api/analyze", params={"symbol": "BTCUSDT", "interval": "1h"})
    assert response.status_code == 200
    regime = response.json()["market_regime"]
    assert regime["regime"] in {
        "bullish_trend", "bearish_trend", "ranging", "high_volatility",
        "transition", "insufficient_data",
    }
    assert "reasons" in regime
    assert "disclaimer" in regime


def test_multi_timeframe_endpoint_returns_completed_venue_alignment(monkeypatch):
    monkeypatch.setattr(main, "_require_feature", lambda *_args, **_kwargs: None)

    async def fake_klines(*args, **kwargs):
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get(
        "/api/multi-timeframe",
        params={"symbol": "btcusdt", "market": "spot", "exchange": "binance"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["symbol"] == "BTCUSDT"
    assert data["expected_count"] == 3
    assert set(data["timeframes"]) == {"1h", "4h", "1d"}
    assert data["alignment"] in {
        "aligned_bullish", "aligned_bearish", "conflicted", "neutral", "partial", "unavailable",
    }



def test_static_assets_are_gzip_compressed_when_supported():
    response = client.get("/static/style.css", headers={"Accept-Encoding": "gzip"})
    assert response.status_code == 200
    assert response.headers.get("content-encoding") == "gzip"


def test_analyze_can_skip_noncritical_strategy_computation(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    def unexpected_strategy_call(*args, **kwargs):
        raise AssertionError("non-critical strategy calculation should be deferred")

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "evaluate_strategies", unexpected_strategy_call)
    response = client.get(
        "/api/analyze",
        params={"symbol": "BTCUSDT", "interval": "1h", "limit": 500, "include_strategy": "false"},
    )
    assert response.status_code == 200
    assert "candles" in response.json()
    assert "strategy_analysis" not in response.json()


def test_candle_history_endpoint_returns_older_completed_candles(monkeypatch):
    async def fake_klines_before(symbol, interval, limit, market, exchange, before_ms):
        assert (symbol, interval, limit, market, exchange) == ("BTCUSDT", "1h", 500, "spot", "binance")
        assert before_ms == 10**15
        return raw_klines()

    monkeypatch.setattr(main, "klines_before", fake_klines_before)
    response = client.get("/api/candle-history", params={
        "symbol": "BTCUSDT", "interval": "1h", "market": "spot", "exchange": "okx", "before": 10**15,
    })
    assert response.status_code == 200
    payload = response.json()
    assert payload["exchange"] == "binance"
    assert len(payload["candles"]) == 260
    assert payload["candles"][0]["time"] == 0
    assert payload["candles"][-1]["close"] > 0
    assert payload["has_more"] is False


def test_strategy_analysis_endpoint_uses_independent_profile_timeframes(monkeypatch):
    requested = []

    async def fake_klines(symbol, interval, limit, market):
        requested.append(interval)
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "market_data_freshness", lambda frame, interval: {
        "status": "fresh", "stale": False, "reason": None,
        "age_seconds": 1, "max_age_seconds": 90, "as_of": int(frame["close_time"].iloc[-1]),
    })
    response = client.get(
        "/api/strategy-analysis",
        params={"symbol": "BTCUSDT", "interval": "1h", "limit": 500, "exchange": "binance"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["symbol"] == "BTCUSDT"
    assert payload["timeframe_mode"] == "independent_strategy_timeframes"
    assert payload["strategy_timeframes"] == {"scalping": "5m", "intraday": "1h", "swing": "4h"}
    assert set(requested) == {"5m", "1h", "4h"}
    for key, timeframe in payload["strategy_timeframes"].items():
        item = payload["strategies"][key]
        assert item["timeframe"] == timeframe
        assert item["timeframe_fit"] is True
        assert item["freshness"]["stale"] is False
        assert item["candle_count"] == 260


def test_live_evidence_endpoint_returns_funding_okx_direction_and_quote_depth(monkeypatch):
    async def fake_klines(symbol, interval, limit, market, exchange="binance"):
        assert (symbol, interval, limit, market, exchange) == ("BTCUSDT", "1h", 300, "spot", "binance")
        return raw_klines()
    async def fake_funding(symbol):
        return {"symbol": symbol, "exchange": "okx", "fundingRate": 0.0002, "nextFundingTime": 1900000000000, "available": True}
    async def fake_book(symbol, market, exchange, limit):
        assert (symbol, market, exchange, limit) == ("BTCUSDT", "spot", "okx", 20)
        return {"bestBid": 99.0, "bestAsk": 101.0, "bidDepthQuoteNormalized": 6000.0, "askDepthQuoteNormalized": 4000.0, "bidDepthQuote": 6000.0, "askDepthQuote": 4000.0, "depthUnit": "USDT"}
    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "funding_snapshot", fake_funding)
    monkeypatch.setattr(main, "order_book", fake_book)
    response = client.get("/api/live-evidence", params={"symbol": "BTCUSDT", "market": "spot"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["funding"]["fundingRate"] == 0.0002
    assert payload["funding"]["context"] == "neutral"
    assert payload["direction"]["exchange"] == "binance"
    assert payload["direction"]["trend"] == "bullish"
    assert payload["direction"]["timeframe"] == "1h"
    assert payload["direction"]["source"] == "BINANCE public spot completed candles"
    assert payload["order_book"]["bidDepthUSDT"] == 6000.0
    assert payload["order_book"]["askDepthUSDT"] == 4000.0
    assert payload["order_book"]["imbalancePercent"] == 20.0
    assert payload["order_book"]["spreadPercent"] > 0


def test_spot_evidence_intelligence_includes_perpetual_funding(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()
    async def failed_derivatives(*args, **kwargs):
        raise main.MarketDataError("temporary open-interest outage")
    async def fake_funding(symbol):
        return {"symbol":symbol,"exchange":"okx","fundingRate":0.0003,"nextFundingTime":1900000000000,"available":True}
    async def fake_book(*args, **kwargs):
        return {"exchange":"okx","depthNormalization":"price_times_base_quantity","bidDepthQuoteNormalized":1200.0,"askDepthQuoteNormalized":800.0,"imbalance":0.2,"depthUnit":"USDT"}
    monkeypatch.setattr(main,"klines",fake_klines)
    monkeypatch.setattr(main,"derivatives_snapshot",failed_derivatives)
    monkeypatch.setattr(main,"funding_snapshot",fake_funding)
    monkeypatch.setattr(main,"order_book",fake_book)
    response=client.get("/api/evidence-intelligence",params={"symbol":"BTCUSDT","interval":"1h","market":"spot","exchange":"okx"})
    assert response.status_code==200
    payload=response.json()
    funding=next(item for item in payload["unified"]["evidence"] if item["module"]=="funding")
    assert funding["status"]=="context_only"
    assert funding["funding_rate"]==0.0003



def test_opportunity_radar_returns_filter_diagnostics_for_discovered_but_illiquid_pairs(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    async def fake_universe(market, exchange, force_refresh=False):
        return [
            {"symbol": f"COIN{index:03d}USDT", "baseAsset": f"COIN{index:03d}", "price": 1.0,
             "change24h": 0.0, "volume": 25_000.0, "tickerAsOf": now_ms, "tickerAvailable": True}
            for index in range(541)
        ]

    monkeypatch.setattr(main, "market_instruments", fake_universe)
    response = client.get(
        "/api/opportunity-radar",
        params={"exchange": "binance", "market": "spot", "interval": "1h", "min_volume": 1_000_000},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["discovered_universe_size"] == 541
    assert data["usable_universe_size"] == 541
    assert data["eligible_universe_size"] == 0
    assert data["min_volume"] == 1_000_000
    assert data["empty_reason"] == "no_pairs_above_min_volume"
    assert data["items"] == [] and data["failures"] == []


def test_live_evidence_keeps_okx_funding_and_reports_primary_candle_gap(monkeypatch):
    calls = []
    async def fake_funding(symbol):
        return {"symbol": symbol, "exchange": "okx", "fundingRate": 0.0002, "nextFundingTime": 1900000000000, "available": True}
    async def unavailable_candle_klines(*args, **kwargs):
        calls.append(kwargs.get("exchange", "binance"))
        raise main.MarketDataError("Instrument ID does not exist")
    monkeypatch.setattr(main, "funding_snapshot", fake_funding)
    monkeypatch.setattr(main, "klines", unavailable_candle_klines)
    response = client.get("/api/live-evidence", params={"symbol": "ABCUSDT", "market": "spot", "kind": "funding"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["funding"]["exchange"] == "okx"
    assert payload["direction"]["exchange"] == "binance"
    assert payload["direction"]["trend"] == "unavailable"
    assert calls == ["binance", "bybit", "okx"]
    assert "Instrument ID does not exist" in payload["direction"]["reason"]


def test_analysis_page_serves_direct_nocache_html_without_query_cache_busting():
    response = client.get("/analysis", follow_redirects=False)
    assert response.status_code == 200
    assert response.headers["cache-control"].startswith("no-store")
    assert "max-age=0" in response.headers["cache-control"]
    assert "/static/app.js" in response.text
    assert "/static/app.js?v=" not in response.text

def test_unhandled_service_exception_is_reported_as_retryable_503():
    from starlette.requests import Request
    scope={"type":"http","asgi":{"version":"3.0"},"http_version":"1.1","method":"GET","scheme":"https","path":"/api/test-unexpected-failure","raw_path":b"/api/test-unexpected-failure","query_string":b"","headers":[],"client":("127.0.0.1",12345),"server":("testserver",443)}
    response=asyncio.run(main.handle_unexpected_exception(Request(scope),RuntimeError("synthetic test failure")))
    assert response.status_code==503
    assert response.headers["retry-after"]=="2"
    assert response.headers["x-request-id"]
    assert b'"code":"service_unavailable"' in response.body



def test_key_levels_are_bound_to_symbol_timeframe_and_latest_completed_candle(monkeypatch):
    # Align just after a 4h boundary so the older completed fixture candle
    # remains inside the production 1.5x freshness window deterministically.
    fixed_now_ms = (int(main.time.time() * 1000) // 14_400_000) * 14_400_000 + 30_000
    monkeypatch.setattr(main.time, "time", lambda: fixed_now_ms / 1000.0)
    interval_ms = {"1h": 3_600_000, "4h": 14_400_000}
    calls = []

    async def fake_klines(symbol, interval, limit, market, exchange="binance"):
        calls.append((symbol, interval, exchange))
        step = interval_ms[interval]
        base = 100.0 if symbol == "BTCUSDT" else 250.0
        rows = []
        for index in range(260):
            close = base + index * (0.2 if symbol == "BTCUSDT" else 0.5)
            # Generate a realistic recent completed-candle window; epoch-zero
            # fixtures are intentionally stale under the production freshness gate.
            latest_open = (int(main.time.time() * 1000) // step - 1) * step
            # Keep the 4h fixture one completed candle older than the 1h
            # fixture so the test verifies timeframe-specific cache identity.
            if interval == "4h":
                latest_open -= step
            opened = latest_open - (259 - index) * step
            rows.append([
                opened, str(close - 0.4), str(close + 1.0), str(close - 1.0),
                str(close), "1000", opened + step - 1, "100000", 10, "500", "50000", "0",
            ])
        return rows

    monkeypatch.setattr(main, "klines", fake_klines)
    requests = [
        ("BTCUSDT", "1h"),
        ("ETHUSDT", "1h"),
        ("BTCUSDT", "4h"),
    ]
    payloads = []
    for symbol, interval in requests:
        response = client.get("/api/analyze", params={
            "symbol": symbol, "interval": interval, "market": "spot",
            "exchange": "binance", "include_strategy": "false",
        })
        assert response.status_code == 200
        payloads.append(response.json())

    assert calls == [(symbol, interval, "binance") for symbol, interval in requests]
    for (symbol, interval), payload in zip(requests, payloads):
        levels = payload["key_levels"]
        assert levels["symbol"] == symbol
        assert levels["timeframe"] == interval
        assert levels["stale"] is False
        assert levels["candle_close_time"] == payload["candle_close_time"]
        assert payload["candle_open_time"] == payload["candles"][-1]["time"] * 1000
        assert levels["as_of"] == payload["candle_close_time"]
        assert levels["as_of_iso"].endswith("+00:00")
        assert levels["source"] == "BINANCE public spot completed candles"
        assert levels["support"] == payload["support"]
        assert levels["resistance"] == payload["resistance"]

    assert payloads[0]["key_levels"]["support"] != payloads[1]["key_levels"]["support"]
    assert payloads[0]["key_levels"]["candle_close_time"] != payloads[2]["key_levels"]["candle_close_time"]
    assert payloads[0]["key_levels"]["ascending_reference"] != payloads[1]["key_levels"]["ascending_reference"]



def test_analyze_candle_fetch_failure_returns_error_without_stale_levels_and_ui_blocks_old_values(monkeypatch):
    async def failing_klines(*args, **kwargs):
        raise main.MarketDataError("temporary candle provider outage")

    monkeypatch.setattr(main, "klines", failing_klines)
    response = client.get(
        "/api/analyze",
        params={
            "symbol": "BTCUSDT", "interval": "1h", "market": "spot",
            "exchange": "binance", "include_strategy": "false",
        },
    )

    # The API contract is an explicit 502, never a cached/stale report payload.
    assert response.status_code == 502
    payload = response.json()
    assert "detail" in payload
    assert "key_levels" not in payload
    assert "support" not in payload
    assert "resistance" not in payload

    # The browser must show the Arabic stale-report indicator and clear every
    # previously rendered level rather than leaving values from the old symbol.
    analysis_js = (Path(__file__).resolve().parents[1] / "static/js/pages/analysis.js").read_text()
    assert "تقرير غير محدث · تعذر جلب شموع حديثة" in analysis_js
    assert 'byId("levels")?.querySelectorAll("dd").forEach(value => { value.textContent = "—"; });' in analysis_js
    assert 'levelsMismatch ? null : keyLevels.support' in analysis_js
    assert 'levelsMismatch ? null : keyLevels.resistance' in analysis_js
    assert "reportedClose !== expectedClose" in analysis_js
    assert "chartLatestOpen !== reportedOpen" in analysis_js



def test_trade_plan_live_quote_is_separate_from_completed_close_and_entry_zone():
    base = {
        "status": "active_signal",
        "direction": "Bullish",
        "entry_low": 100.0,
        "entry_high": 105.0,
        "stop_loss": 95.0,
        "confidence": 85,
        "activation_checks": {"trend_alignment": True, "entry_zone": True},
        "activation_missing": [],
        "activation_values": {"entry_zone": True},
        "completed_close": 102.0,
    }
    waiting = main.apply_live_price_to_trade_plan(base, live_price=110.0, completed_close=102.0)
    assert waiting["status"] == "wait_for_entry"
    assert waiting["setup_status"] == "active_signal"
    assert waiting["entry_zone_status"] == "above"
    assert waiting["live_price"] == 110.0
    assert waiting["confidence"] is None
    assert waiting["setup_confidence"] == 85
    assert waiting["activation_checks"]["entry_zone"] is False
    assert waiting["activation_missing"] == ["entry_zone"]
    assert waiting["activation_values"]["entry_zone"] is False

    inside = main.apply_live_price_to_trade_plan(base, live_price=103.0, completed_close=102.0)
    assert inside["status"] == "active_signal"
    assert inside["entry_zone_status"] == "inside"



def test_trade_plan_endpoint_uses_live_quote_for_entry_zone_status(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    async def fake_ticker(*args, **kwargs):
        return {"lastPrice": 110.0, "as_of": main.time.time(), "priceChangePercent": 0.0}

    def fake_freshness(frame, interval):
        return {"status": "fresh", "stale": False, "reason": None,
                "age_seconds": 1.0, "max_age_seconds": 5400, "as_of": int(frame.close_time.iloc[-1])}

    def fake_plan(*args, **kwargs):
        return {
            "status": "active_signal", "direction": "Bullish",
            "last_close": 102.0, "atr": 5.0,
            "support": 98.0, "entry_low": 100.0, "entry": 102.0,
            "entry_high": 104.0, "resistance": 108.0,
            "stop_loss": 95.0, "take_profit_1": 112.0, "take_profit_2": 117.0,
            "risk_reward_1": 1.5, "risk_reward_2": 2.5,
        }

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "ticker", fake_ticker)
    monkeypatch.setattr(main, "market_data_freshness", fake_freshness)
    monkeypatch.setattr(main, "build_trade_plan", fake_plan)
    response = client.get(
        "/api/trade-plan",
        params={"symbol": "BTCUSDT", "interval": "1h", "market": "spot", "exchange": "okx"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["candle_freshness"]["stale"] is False
    assert payload["ttl_seconds"] == 20
    assert payload["max_age_seconds"] == 90
    assert payload["candle_close_time"] == payload["candle_as_of"]
    assert payload["plan"]["live_price"] == 110.0
    assert payload["plan"]["last_close"] == 102.0
    assert payload["plan"]["entry_zone_status"] == "above"
    assert payload["plan"]["setup_status"] == "active_signal"
    assert payload["plan"]["status"] == "wait_for_entry"



def test_trade_plan_endpoint_blocks_stale_completed_candles(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    async def fake_ticker(*args, **kwargs):
        now = main.time.time()
        return {"lastPrice": 100.0, "as_of": now, "priceChangePercent": 0.0}

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "ticker", fake_ticker)
    response = client.get(
        "/api/trade-plan",
        params={"symbol": "BTCUSDT", "interval": "1h", "market": "spot", "exchange": "okx"},
    )
    assert response.status_code == 502
    assert "completed candles are stale" in response.json()["detail"]
    assert "plan" not in response.json()



def test_trade_plan_forces_binance_and_never_uses_client_selected_bybit(monkeypatch):
    calls = []
    async def fake_klines(symbol, interval, limit, market, exchange="binance"):
        calls.append(("candles", exchange))
        return raw_klines()
    async def fake_ticker(symbol, market, exchange="binance"):
        calls.append(("ticker", exchange))
        return {"lastPrice": 100.0, "priceChangePercent": 1.0, "as_of": int(main.time.time() * 1000)}
    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "ticker", fake_ticker)
    response = client.get(
        "/api/trade-plan",
        params={"symbol": "BTCUSDT", "interval": "1h", "market": "spot", "exchange": "bybit"},
    )
    assert response.status_code == 502
    assert [provider for kind, provider in calls if kind == "candles"] == ["binance", "bybit", "okx"]
    assert response.json()["detail"].startswith("All trade-plan data sources are unavailable: Binance:")

    analysis_js = (Path(__file__).resolve().parents[1] / "static/js/pages/analysis.js").read_text()
    assert 'source.dataset.exchange = tradePlanSourceExchange;' in analysis_js
    assert 'updated.dataset.exchange = tradePlanSourceExchange;' in analysis_js
    assert 'tradePlanSourceLabel = supportedExchange' in analysis_js


def test_market_data_freshness_rejects_old_completed_candles():
    now_ms = 1_800_000_000_000
    frame = pd.DataFrame({"close_time": [now_ms - 7_200_000]})
    result = main.market_data_freshness(frame, "1h", now_ms=now_ms)
    assert result["stale"] is True
    assert result["status"] == "stale"
    assert result["age_seconds"] == 7200


def test_market_data_freshness_accepts_recent_completed_candles():
    now_ms = 1_800_000_000_000
    frame = pd.DataFrame({"close_time": [now_ms - 60_000]})
    result = main.market_data_freshness(frame, "1h", now_ms=now_ms)
    assert result["stale"] is False
    assert result["status"] == "fresh"


def test_analyze_hides_key_levels_when_latest_candle_is_stale(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get("/api/analyze", params={"symbol": "BTCUSDT", "interval": "1h"})
    assert response.status_code == 200
    data = response.json()
    assert data["market_data_freshness"]["stale"] is True
    assert data["key_levels"]["stale"] is True
    assert data["key_levels"]["support"] is None
    assert data["key_levels"]["resistance"] is None


def test_strategy_analysis_blocks_scores_when_latest_candle_is_stale(monkeypatch):
    async def fake_klines(*args, **kwargs):
        return raw_klines()

    monkeypatch.setattr(main, "klines", fake_klines)
    response = client.get("/api/strategy-analysis", params={"symbol": "BTCUSDT", "interval": "1h"})
    assert response.status_code == 200
    data = response.json()
    assert data["freshness"]["stale"] is True
    assert all(item["status"] == "stale_data" and item["score"] is None
               for item in data["strategies"].values())



def test_news_endpoint_exposes_ttl_and_marks_partial_upstream_failure_stale(monkeypatch):
    main._NEWS_CACHE.update({"items": [], "expires": 0, "updated_at": None})
    def feed(source, url):
        if source == main._NEWS_FEEDS[0][0]:
            return [{"title":"Verified headline","summary":"Publisher summary","url":"https://example.com/news/1",
                     "source":source,"publishedAt":int(main.time.time())}]
        raise RuntimeError("publisher timeout")
    monkeypatch.setattr(main, "_read_news_feed", feed)
    response = client.get("/api/news", params={"limit": 10, "lang": "en"})
    assert response.status_code == 200
    data = response.json()
    assert data["ttl_seconds"] == 300
    assert data["stale"] is True and data["partial"] is True
    assert data["source"].startswith("publisher RSS:")
    assert data["as_of"] > 0
    assert data["reason"] and data["unavailableSources"]


def test_market_tools_universe_filters_unverified_tickers_without_leaking_values(monkeypatch):
    now_ms=int(main.time.time()*1000)
    async def fake_market_instruments(market,exchange,force_refresh=False):
        assert force_refresh is True
        return [
            {"symbol":"BTCUSDT","baseAsset":"BTC","price":100,"change24h":1,"volume":1000,"tickerAvailable":True,"tickerAsOf":now_ms},
            {"symbol":"OLDUSDT","baseAsset":"OLD","price":999,"change24h":99,"volume":9999,"tickerAvailable":True,"tickerAsOf":now_ms-600_000},
        ]
    monkeypatch.setattr(main,"market_instruments",fake_market_instruments)
    response=client.get("/api/market-tools/universe",params={"exchange":"binance","market":"spot","kind":"major"})
    assert response.status_code==200
    data=response.json()
    assert data["stale"] is True and data["unavailable_count"]==1
    assert [item["symbol"] for item in data["items"]]==["BTCUSDT"]
    assert data["items"][0]["stale"] is False
    assert data["items"][0]["source"]=="BINANCE public spot 24h ticker"

def test_market_tools_universe_accepts_recent_provider_timestamp_lag(monkeypatch):
    now_ms = int(main.time.time() * 1000)
    async def fake_market_instruments(market, exchange, force_refresh=False):
        return [
            {"symbol":"FRESH120USDT","baseAsset":"FRESH120","price":0.0000000123456,
             "change24h":0.35,"volume":1000,"tickerAvailable":True,"tickerAsOf":now_ms-120_000},
            {"symbol":"STALE600USDT","baseAsset":"STALE600","price":1.0,
             "change24h":1.0,"volume":900,"tickerAvailable":True,"tickerAsOf":now_ms-600_000},
        ]
    monkeypatch.setattr(main, "market_instruments", fake_market_instruments)
    response = client.get("/api/market-tools/universe", params={"exchange":"binance","market":"spot","kind":"major"})
    assert response.status_code == 200
    data = response.json()
    assert [item["symbol"] for item in data["items"]] == ["FRESH120USDT"]
    assert data["items"][0]["price"] == 0.0000000123456
    assert data["items"][0]["as_of"] == now_ms-120_000
    assert data["unavailable_count"] == 1


def test_market_tools_major_and_altcoin_universes_are_disjoint(monkeypatch):
    now_ms=int(main.time.time()*1000)
    symbols=["BTCUSDT","ETHUSDT"]+[f"COIN{i:02d}USDT" for i in range(1,24)]
    async def fake_market_instruments(market,exchange,force_refresh=False):
        assert force_refresh is True
        return [
            {"symbol":symbol,"baseAsset":symbol.removesuffix("USDT"),"price":100,
             "change24h":1,"volume":1000-index,"tickerAvailable":True,"tickerAsOf":now_ms}
            for index,symbol in enumerate(symbols)
        ]
    monkeypatch.setattr(main,"market_instruments",fake_market_instruments)
    major=client.get("/api/market-tools/universe",params={"exchange":"binance","market":"spot","kind":"major"})
    altcoins=client.get("/api/market-tools/universe",params={"exchange":"binance","market":"spot","kind":"altcoin"})
    assert major.status_code==200 and altcoins.status_code==200
    major_data,altcoin_data=major.json(),altcoins.json()
    major_symbols={item["symbol"] for item in major_data["items"]}
    altcoin_symbols={item["symbol"] for item in altcoin_data["items"]}
    assert len(major_symbols)==20
    assert major_symbols.isdisjoint(altcoin_symbols)
    assert not ({"BTCUSDT","ETHUSDT"} & altcoin_symbols)
    assert len(major_symbols | altcoin_symbols)==len(symbols)
    assert "Top 20" in major_data["universe_definition"]
    assert "outside the top 20" in altcoin_data["universe_definition"]



def test_market_tools_universe_failure_is_explicit_and_never_uses_stale_cache(monkeypatch):
    async def fail_market_instruments(market,exchange,force_refresh=False):
        assert force_refresh is True
        raise main.MarketDataError("venue unavailable")
    monkeypatch.setattr(main,"market_instruments",fail_market_instruments)
    response=client.get("/api/market-tools/universe",params={"exchange":"bybit"})
    assert response.status_code==503
    data=response.json()
    assert data["stale"] is True and data["items"]==[]
    assert data["source"]=="BINANCE public 24h ticker"


def test_strict_live_price_tries_binance_then_background_fallbacks(monkeypatch):
    calls=[]
    async def fail_market_instruments(market,exchange):
        calls.append(exchange)
        raise main.MarketDataError("Bybit bulk ticker unavailable")
    async def fake_klines(*args,**kwargs):
        return []
    monkeypatch.setattr(main,"market_instruments",fail_market_instruments)
    monkeypatch.setattr(main,"klines",fake_klines)
    monkeypatch.setattr(main,"completed_candles_frame",lambda *args,**kwargs: main.pd.DataFrame({"close_time":[int(main.time.time()*1000)-1000]}))
    monkeypatch.setattr(main,"market_data_freshness",lambda *args,**kwargs: {"status":"fresh","stale":False})
    response=client.get("/api/live-price",params={"symbol":"BTCUSDT","market":"spot","exchange":"bybit"})
    assert response.status_code==503 and calls==["binance", "bybit", "okx"]
    detail=response.json()["detail"]
    assert detail["stale"] is True and detail["requested_exchange"]=="binance"
    assert detail["candle_close_time"] is None


def test_risk_calculator_rejects_stop_on_wrong_side_of_verified_live_price(monkeypatch):
    async def fake_snapshot(symbol,market,exchange,module="risk-calculator"):
        return {"symbol":symbol,"market":market,"exchange":exchange,"timeframe":"1m",
            "candle_close_time":123456789,"price":100.0,"source":"BINANCE public spot ticker + completed 1m candles",
            "as_of":123456789,"received_at":123456789,"age_seconds":1,"stale":False,
            "freshness":{"status":"fresh","stale":False,"as_of":123456789}}
    monkeypatch.setattr(main,"_strict_live_price_snapshot",fake_snapshot)
    response=client.post("/api/risk/calculate",json={"symbol":"BTCUSDT","market":"spot","exchange":"binance",
        "direction":"long","account_balance":1000,"risk_percent":1,"stop_price":100})
    assert response.status_code==422



def test_risk_calculator_rejects_unverified_futures_sizing_and_spot_shorts(monkeypatch):
    async def unexpected_snapshot(*args, **kwargs):
        raise AssertionError("Unsupported position types must be rejected before requesting a price")
    monkeypatch.setattr(main,"_strict_live_price_snapshot",unexpected_snapshot)
    base={"symbol":"BTCUSDT","exchange":"binance","account_balance":1000,"risk_percent":1,"stop_price":90}
    futures=client.post("/api/risk/calculate",json={**base,"market":"futures","direction":"long"})
    short=client.post("/api/risk/calculate",json={**base,"market":"spot","direction":"short"})
    assert futures.status_code==422 and short.status_code==422



def test_strict_live_price_cache_is_scoped_by_module_symbol_timeframe_and_candle_close(monkeypatch):
    now_ms=int(main.time.time()*1000)
    main._MARKET_TOOLS_CACHE.clear()
    quote_calls=[]
    async def fake_klines(*args,**kwargs):
        return []
    async def fake_bulk_quote(symbol,market,exchange):
        quote_calls.append((symbol,market,exchange))
        return {"lastPrice":"100","closeTime":now_ms}
    monkeypatch.setattr(main,"klines",fake_klines)
    monkeypatch.setattr(main,"_bulk_market_quote",fake_bulk_quote)
    monkeypatch.setattr(main,"completed_candles_frame",lambda *args,**kwargs: main.pd.DataFrame({"close_time":[now_ms-1000]}))
    monkeypatch.setattr(main,"market_data_freshness",lambda *args,**kwargs: {"status":"fresh","stale":False})
    first=asyncio.run(main._strict_live_price_snapshot("BTCUSDT","spot","binance",module="paper-trading"))
    second=asyncio.run(main._strict_live_price_snapshot("BTCUSDT","spot","binance",module="paper-trading"))
    assert first["cache_used"] is False
    assert second["cache_used"] is True
    assert quote_calls==[("BTCUSDT","spot","binance")]
    assert ("paper-trading","BTCUSDT","1m",now_ms-1000,"binance","spot") in main._MARKET_TOOLS_CACHE

def test_trade_plan_returns_candle_derived_support_resistance_without_directional_setup():
    closes = 100 + np.sin(np.arange(60) * np.pi / 4)
    frame = pd.DataFrame({
        "open": closes - 0.1,
        "high": closes + 1.0,
        "low": closes - 1.0,
        "close": closes,
        "volume": np.full(60, 1000.0),
    })
    indicators = {
        "price": 100.0, "atr14": 2.0,
        "ema20": 100.0, "ema50": 100.0, "ema200": 100.0,
        "rsi14": 50.0, "adx14": 12.0, "volume_ratio": 1.0,
    }

    plan = main.build_trade_plan(indicators, frame, "spot", "1h")

    assert plan["status"] == "no_setup"
    assert plan["direction"] == "Neutral"
    assert plan["support"] is not None and 0 < plan["support"] < 100
    assert plan["resistance"] is not None and plan["resistance"] > 100
    assert plan["swing_low"] == plan["support"]
    assert plan["swing_high"] == plan["resistance"]
    assert plan["entry_low"] is None
    assert plan["entry_high"] is None
    assert plan["stop_loss"] is None
    assert plan["take_profit_1"] is None
    assert plan["take_profit_2"] is None


def test_trade_plan_does_not_label_an_above_price_window_low_as_support():
    closes = 110 + np.sin(np.arange(60) * np.pi / 4)
    frame = pd.DataFrame({
        "open": closes - 0.1,
        "high": closes + 1.0,
        "low": closes - 1.0,
        "close": closes,
        "volume": np.full(60, 1000.0),
    })
    indicators = {
        "price": 100.0, "atr14": 2.0,
        "ema20": 100.0, "ema50": 100.0, "ema200": 100.0,
        "rsi14": 50.0, "adx14": 12.0, "volume_ratio": 1.0,
    }

    plan = main.build_trade_plan(indicators, frame, "spot", "1h")

    assert plan["status"] == "no_setup"
    assert plan["support"] is None
    assert plan["swing_low"] is None
    assert plan["resistance"] is not None and plan["resistance"] > 100
    assert plan["entry"] is None
    assert plan["stop_loss"] is None


def test_trade_plan_with_missing_confirmed_structure_blocks_execution_without_crashing():
    closes = np.linspace(60.0, 100.0, 60)
    frame = pd.DataFrame({
        "open": closes - 0.2,
        "high": closes + 0.5,
        "low": closes - 0.5,
        "close": closes,
        "volume": np.full(60, 1000.0),
    })
    indicators = {
        "price": 100.0, "atr14": 1.5,
        "ema20": 98.0, "ema50": 95.0, "ema200": 90.0,
        "rsi14": 60.0, "adx14": 25.0, "volume_ratio": 1.2,
    }

    plan = main.build_trade_plan(indicators, frame, "spot", "1h")

    assert plan["status"] == "no_setup"
    assert plan["direction"] == "Bullish"
    assert plan["support"] is None
    assert plan["resistance"] is None
    assert plan["entry"] is None
    assert plan["stop_loss"] is None
    assert plan["take_profit_1"] is None
    assert plan["take_profit_2"] is None
