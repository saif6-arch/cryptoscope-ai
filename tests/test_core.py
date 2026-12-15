import numpy as np
import pandas as pd

from app.analysis_engine import analyze
from app.indicators import calculate, ema, rsi


def sample_frame(length=260):
    close = pd.Series(np.linspace(100, 160, length))
    return pd.DataFrame({
        "open_time": np.arange(length) * 3_600_000,
        "open": close,
        "high": close + 1,
        "low": close - 1,
        "close": close,
        "volume": 1_000.0,
    })


def test_ema_constant_series():
    assert abs(ema(pd.Series([10.0] * 60), 20).iloc[-1] - 10) < 1e-8


def test_rsi_rising_series():
    assert rsi(pd.Series(np.arange(1.0, 80.0))).iloc[-1] > 95


def test_rsi_falling_series():
    assert rsi(pd.Series(np.arange(80.0, 1.0, -1))).iloc[-1] < 5


def test_calculate_returns_expected_indicators():
    indicators = calculate(sample_frame())
    assert indicators["price"] > 0
    assert indicators["ema200"] is not None
    assert 0 <= indicators["rsi14"] <= 100
    assert indicators["atr14"] > 0
    assert indicators["adx14"] is None or 0 <= indicators["adx14"] <= 100
    assert indicators["bb_upper"] >= indicators["bb_lower"]
    assert indicators["stochastic_k"] is None or 0 <= indicators["stochastic_k"] <= 100


def test_analysis_payload_is_explainable_and_bounded():
    frame = sample_frame()
    indicators = calculate(frame)
    result = analyze(indicators, frame, "TESTUSDT", "1h", "spot")
    assert 0 <= result["score"] <= 100
    assert result["bias"] == "Bullish"
    assert len(result["candles"]) == len(frame)
    assert result["reasons"]
    assert set(result["score_breakdown"]["components"]) == {"trend", "momentum", "volume", "volatility", "structure"}
    assert set(result["market_context"]) == {"atr_percent", "range_position", "trend_strength", "range_high", "range_low"}
    assert 0 <= result["market_context"]["range_position"] <= 100
    assert "not a probability" in result["explanation"]


def test_futures_risk_warning_is_explicit():
    frame = sample_frame()
    result = analyze(calculate(frame), frame, "TESTUSDT", "1h", "futures")
    assert "leverage/liquidation not modeled" in result["risk"]
