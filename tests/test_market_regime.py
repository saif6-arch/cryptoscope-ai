import numpy as np
import pandas as pd

from app.market_regime import classify_market_regime


def make_frame(count=260, trend=0.15, noise=0.2):
    rng = np.random.default_rng(7)
    close = 100 + np.arange(count) * trend + rng.normal(0, noise, count)
    return pd.DataFrame({"close": close, "high": close + 0.5, "low": close - 0.5})


def test_market_regime_requires_sufficient_history():
    result = classify_market_regime(
        {"price":110,"ema20":109,"ema50":108,"ema200":105,"adx14":30,"atr14":1},
        make_frame(100),
    )
    assert result["regime"] == "insufficient_data"
    assert result["volatility_percentile"] is None


def test_market_regime_identifies_aligned_bullish_trend():
    result = classify_market_regime(
        {"price":139,"ema20":137,"ema50":133,"ema200":115,"adx14":32,"atr14":1},
        make_frame(),
    )
    assert result["regime"] in {"bullish_trend","high_volatility"}
    assert result["direction"] == "bullish"
    assert result["trend_strength"] == 32
    assert "disclaimer" in result


def test_market_regime_handles_missing_indicators():
    result = classify_market_regime({}, make_frame())
    assert result["regime"] == "insufficient_data"
    assert result["direction"] == "unknown"


def test_flat_market_is_not_misclassified_as_high_volatility():
    frame = pd.DataFrame({
        "close": np.full(260, 100.0),
        "high": np.full(260, 100.5),
        "low": np.full(260, 99.5),
    })
    result = classify_market_regime(
        {"price":100,"ema20":100,"ema50":100,"ema200":100,"adx14":10,"atr14":1},
        frame,
    )
    assert result["regime"] == "ranging"
    assert result["volatility_percentile"] == 50.0


def test_bullish_transition_explains_weak_adx():
    result = classify_market_regime(
        {"price":139,"ema20":137,"ema50":133,"ema200":115,"adx14":22,"atr14":1},
        make_frame(),
    )
    assert result["regime"] == "transition"
    assert result["direction"] == "bullish"
    assert any("Early bullish alignment" in reason and "below 25" in reason for reason in result["reasons"])
