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


def test_analysis_payload_is_explainable_and_bounded():
    frame = sample_frame()
    indicators = calculate(frame)
    result = analyze(indicators, frame, "TESTUSDT", "1h", "spot")
    assert 0 <= result["score"] <= 100
    assert result["bias"] == "Bullish"
    assert len(result["candles"]) == 180
    assert result["reasons"]
    assert "not a probability" in result["explanation"]


def test_futures_risk_warning_is_explicit():
    frame = sample_frame()
    result = analyze(calculate(frame), frame, "TESTUSDT", "1h", "futures")
    assert "leverage/liquidation not modeled" in result["risk"]
