import asyncio
import time

import pandas as pd
import pytest
from fastapi import HTTPException

from app import main


def _install_trade_plan_fakes(monkeypatch, *, fail_okx=True, fail_bybit=True, quote_age=1, binance_451=False):
    calls = []
    frame = pd.DataFrame([{
        "open_time": int(time.time() * 1000) - 3_600_000,
        "close_time": int(time.time() * 1000) - 1000,
        "open": 100.0, "high": 102.0, "low": 99.0,
        "close": 101.0, "volume": 1000.0,
    }])

    async def fake_klines(symbol, interval, limit, market, exchange="binance"):
        calls.append(("candles", exchange))
        if exchange == "binance" and binance_451:
            raise main.MarketDataError("Binance klines HTTP 451: provider access restricted")
        if exchange == "bybit" and fail_bybit:
            raise main.MarketDataError("Bybit timeout")
        if exchange == "okx" and fail_okx:
            raise main.MarketDataError("OKX timeout")
        return [["valid"]]

    async def fake_ticker(symbol, market, exchange="binance"):
        calls.append(("ticker", exchange))
        if exchange == "binance" and binance_451:
            raise main.MarketDataError("Binance ticker HTTP 451: provider access restricted")
        if exchange == "bybit" and fail_bybit:
            raise main.MarketDataError("Bybit ticker timeout")
        if exchange == "okx" and fail_okx:
            raise main.MarketDataError("OKX ticker timeout")
        stamp = (time.time() - quote_age) * 1000
        return {"lastPrice": "101", "priceChangePercent": "1.2", "closeTime": stamp}

    monkeypatch.setattr(main, "klines", fake_klines)
    monkeypatch.setattr(main, "ticker", fake_ticker)
    monkeypatch.setattr(main, "completed_candles_frame", lambda raw, interval, exchange: frame.copy())
    monkeypatch.setattr(main, "market_data_freshness", lambda frame, interval: {
        "status": "fresh", "stale": False, "age_seconds": 1,
        "max_age_seconds": 5400, "as_of": int(frame.iloc[-1]["close_time"]),
    })
    monkeypatch.setattr(main, "calculate", lambda frame: {"price": 101.0, "atr14": 1.0})
    monkeypatch.setattr(main, "build_trade_plan", lambda indicators, frame, market, interval: {
        "status": "watchlist_candidate", "direction": "Bullish"
    })
    monkeypatch.setattr(main, "apply_live_price_to_trade_plan", lambda plan, price, close: plan)
    return calls


def test_spot_trade_plan_fails_over_from_okx_to_binance_without_mixing_sources(monkeypatch):
    calls = _install_trade_plan_fakes(monkeypatch, fail_okx=True)
    result = asyncio.run(main._trade_plan_provider_snapshot("BTCUSDT", "1h", "spot", "okx"))

    assert result["source_exchange"] == "binance"
    assert result["fallback"] is True
    assert result["status"] == "fresh"
    assert result["ttl_seconds"] == 20
    assert calls == [
        ("candles", "okx"), ("ticker", "okx"),
        ("candles", "binance"), ("ticker", "binance"),
    ]


def test_spot_trade_plan_prefers_okx_when_primary_is_fresh(monkeypatch):
    calls = _install_trade_plan_fakes(monkeypatch, fail_okx=False)
    result = asyncio.run(main._trade_plan_provider_snapshot("BTCUSDT", "1h", "spot", "okx"))

    assert result["source_exchange"] == "okx"
    assert result["fallback"] is False
    assert result["status"] == "fresh"
    assert calls == [("candles", "okx"), ("ticker", "okx")]


def test_spot_trade_plan_marks_30_to_90_second_quote_as_delayed(monkeypatch):
    _install_trade_plan_fakes(monkeypatch, fail_okx=False, quote_age=45)
    result = asyncio.run(main._trade_plan_provider_snapshot("BTCUSDT", "1h", "spot", "okx"))

    assert result["status"] == "delayed"
    assert 30 <= result["age_seconds"] <= 90
    assert result["source_exchange"] == "okx"


def test_spot_trade_plan_rejects_quote_older_than_90_seconds_after_failover(monkeypatch):
    _install_trade_plan_fakes(monkeypatch, fail_okx=True, quote_age=91)

    with pytest.raises(HTTPException) as error:
        asyncio.run(main._trade_plan_provider_snapshot("BTCUSDT", "1h", "spot", "okx"))

    assert error.value.status_code == 502
    assert "All trade-plan data sources are unavailable" in str(error.value.detail)


@pytest.mark.parametrize("interval", ["1h", "4h"])
def test_binance_http_451_uses_okx_for_a_single_explicit_fallback_snapshot(monkeypatch, interval):
    calls = _install_trade_plan_fakes(monkeypatch, fail_okx=False, binance_451=True)
    result = asyncio.run(main._trade_plan_provider_snapshot("BTCUSDT", interval, "spot", "binance"))
    assert result["source_exchange"] == "okx"
    assert result["requested_exchange"] == "binance"
    assert result["fallback"] is True
    assert "fallback" in result["source"].lower()
    assert result["status"] == "fresh"
    assert calls == [("candles", "binance"), ("ticker", "binance"), ("candles", "bybit"), ("ticker", "bybit"), ("candles", "okx"), ("ticker", "okx")]


def test_invalid_primary_geometry_is_rejected_before_okx_fallback(monkeypatch):
    calls = _install_trade_plan_fakes(monkeypatch, fail_okx=False)
    def invalid_binance_then_valid_okx(indicators, frame, market, interval):
        if calls and calls[-1][1] in {"binance", "bybit"}:
            return {"status": "invalid_data", "direction": "Unknown"}
        return {"status": "watchlist_candidate", "direction": "Bullish"}
    monkeypatch.setattr(main, "build_trade_plan", invalid_binance_then_valid_okx)
    result = asyncio.run(main._trade_plan_provider_snapshot("BTCUSDT", "1h", "spot", "binance"))
    assert result["source_exchange"] == "okx"
    assert result["fallback"] is True



def test_binance_http_451_prefers_bybit_before_okx_when_bybit_is_available(monkeypatch):
    calls = _install_trade_plan_fakes(
        monkeypatch, fail_okx=False, fail_bybit=False, binance_451=True
    )
    result = asyncio.run(main._trade_plan_provider_snapshot("BTCUSDT", "1h", "spot", "binance"))
    assert result["source_exchange"] == "bybit"
    assert result["requested_exchange"] == "binance"
    assert result["fallback"] is True
    assert calls == [
        ("candles", "binance"), ("ticker", "binance"),
        ("candles", "bybit"), ("ticker", "bybit"),
    ]
