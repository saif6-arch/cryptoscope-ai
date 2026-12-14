import numpy as np
import pandas as pd

from app.analysis_engine import analyze
from app.indicators import calculate


def _frame():
    close = pd.Series(np.linspace(100.0, 160.0, 260))
    return pd.DataFrame({
        "open_time": np.arange(260) * 3_600_000,
        "open": close,
        "high": close + 1.0,
        "low": close - 1.0,
        "close": close,
        "volume": 1000.0,
    })


def test_intelligence_layer_is_explainable_and_bounded():
    frame = _frame()
    result = analyze(calculate(frame), frame, "TESTUSDT", "1h", "spot")
    quality = result["signal_quality"]
    assert 0 <= quality["agreement_percent"] <= 100
    assert quality["components_evaluated"] == 5
    assert quality["label"] in {"High alignment", "Moderate alignment", "Mixed signals"}
    assert result["regime_analysis"]["regime"] in {
        "High volatility", "Trending", "Range-bound / weak trend", "Transitional"
    }
    assert result["risk_metrics"]["reference_reward_to_risk"] == 1.33
    assert "not personalized" in result["risk_metrics"]["method"]


def test_intelligence_layer_does_not_change_technical_score():
    frame = _frame()
    result = analyze(calculate(frame), frame, "TESTUSDT", "1h", "spot")
    components = result["score_breakdown"]["components"]
    weights = result["score_breakdown"]["weights"]
    expected = int(round(sum(components[key] * weights[key] for key in weights)))
    assert result["score"] == expected
    assert weights == {
        "trend": 0.35, "momentum": 0.25, "volume": 0.15,
        "volatility": 0.10, "structure": 0.15,
    }
