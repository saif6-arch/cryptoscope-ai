import pytest

from app.opportunity_engine import build_spot_signal, resolve_signal


def _candles(closes, start=0):
    rows = []
    for index, close in enumerate(closes):
        rows.append({
            "open_time": (start + index) * 3_600_000,
            "close_time": (start + index + 1) * 3_600_000 - 1,
            "open": close, "high": close + 1, "low": close - 1, "close": close,
        })
    return rows


def test_only_confirmed_ema_crossover_creates_signal():
    # Smooth downtrend followed by a sharp recovery produces a completed-candle cross.
    closes = [120 - i * 0.5 for i in range(55)] + [95 + i * 2.0 for i in range(13)]
    signal = build_spot_signal(_candles(closes), "TESTUSDT", "1h", "2026-01-01T00:00:00+00:00")
    assert signal is not None
    assert signal["market"] == "spot"
    assert signal["exchange"] == "binance"
    assert signal["entry_price"] == closes[-1]
    assert signal["target_price"] > signal["entry_price"] > signal["stop_price"]
    assert signal["risk_reward"] == 2.0


def test_no_signal_when_no_crossover_or_insufficient_candles():
    assert build_spot_signal(_candles([100.0] * 100), "TESTUSDT", "1h") is None
    assert build_spot_signal(_candles([100.0] * 40), "TESTUSDT", "1h") is None


def test_stop_wins_when_same_completed_candle_hits_stop_and_target():
    signal = {
        "status": "open", "signal_candle_close_time": 100,
        "entry_price": 100.0, "stop_price": 95.0, "target_price": 110.0,
        "last_price": 100.0,
    }
    result = resolve_signal(signal, [{
        "open_time": 101, "close_time": 200, "open": 100.0,
        "high": 111.0, "low": 94.0, "close": 105.0,
    }])
    assert result["status"] == "stopped"
    assert result["outcome"] == "loss"
    assert result["exit_price"] == 95.0


def test_target_hit_closes_as_win_and_old_candles_are_ignored():
    signal = {
        "status": "open", "signal_candle_close_time": 100,
        "entry_price": 100.0, "stop_price": 95.0, "target_price": 110.0,
        "last_price": 100.0,
    }
    result = resolve_signal(signal, [
        {"open_time": 1, "close_time": 50, "open": 100, "high": 120, "low": 90, "close": 100},
        {"open_time": 101, "close_time": 200, "open": 100, "high": 111, "low": 99, "close": 108},
    ])
    assert result["status"] == "target_hit"
    assert result["outcome"] == "win"
    assert result["exit_price"] == 110.0


def test_gap_through_stop_uses_worse_open_fill():
    signal = {
        "status": "open", "signal_candle_close_time": 100,
        "entry_price": 100.0, "stop_price": 95.0, "target_price": 110.0,
        "last_price": 100.0,
    }
    result = resolve_signal(signal, [{
        "open_time": 101, "close_time": 200, "open": 92.0,
        "high": 94.0, "low": 90.0, "close": 91.0,
    }])
    assert result["status"] == "stopped"
    assert result["exit_price"] == 92.0

def test_signal_key_and_exchange_follow_selected_venue():
    closes = [120 - i * 0.5 for i in range(55)] + [95 + i * 2.0 for i in range(13)]
    signal = build_spot_signal(_candles(closes), "TESTUSDT", "1h", exchange="okx")
    assert signal is not None
    assert signal["exchange"] == "okx"
    assert signal["signal_key"].startswith("okx:spot:")
