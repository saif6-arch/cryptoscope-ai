import numpy as np
import pandas as pd

from app.indicators import calculate
from app.strategy_engine import PROFILES, evaluate_strategies


def sample_frame(length=260):
    close = pd.Series(np.linspace(100.0, 160.0, length))
    return pd.DataFrame({
        "open_time": np.arange(length) * 3_600_000,
        "open": close,
        "high": close + 1,
        "low": close - 1,
        "close": close,
        "volume": 1000.0,
    })


def test_all_three_strategy_profiles_are_returned():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )
    assert set(result["strategies"]) == {
        "scalping", "intraday", "swing"
    }


def test_strategy_scores_are_bounded():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )
    for strategy in result["strategies"].values():
        if "score" in strategy:
            assert 0 <= strategy["score"] <= 100


def test_timeframe_fit_is_independent_per_strategy():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )["strategies"]

    assert result["scalping"]["timeframe_fit"] is False
    assert result["intraday"]["timeframe_fit"] is True
    assert result["swing"]["timeframe_fit"] is False


def test_wrong_timeframe_cannot_become_candidate():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )["strategies"]["scalping"]

    assert result["status"] == "not_ready"
    assert any("Timeframe" in item for item in result["blockers"])


def test_futures_risk_is_explicit():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "futures"
    )
    for strategy in result["strategies"].values():
        assert "Leverage and liquidation risk are not modeled." in strategy["risk"]["flags"]


def test_profiles_have_normalized_weights():
    for profile in PROFILES.values():
        assert abs(sum(profile["weights"].values()) - 1.0) < 1e-9


def test_multitimeframe_is_not_claimed_without_data():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )
    for strategy in result["strategies"].values():
        assert strategy["multi_timeframe_status"] == "not_evaluated"


def test_volume_does_not_change_directional_score():
    low_frame = sample_frame()
    high_frame = sample_frame()
    low_frame.loc[low_frame.index[-21:-1], "volume"] = 2000.0
    low_frame.loc[low_frame.index[-1], "volume"] = 1000.0
    high_frame.loc[high_frame.index[-21:-1], "volume"] = 500.0
    high_frame.loc[high_frame.index[-1], "volume"] = 1000.0

    low = evaluate_strategies(
        calculate(low_frame), low_frame, "1h", "spot"
    )["strategies"]["intraday"]
    high = evaluate_strategies(
        calculate(high_frame), high_frame, "1h", "spot"
    )["strategies"]["intraday"]

    assert low["score"] == high["score"]
    assert low["direction"] == high["direction"]
    assert low["status"] == high["status"] == "watchlist_candidate"
    assert low["blockers"] == high["blockers"] == []
    assert low["warnings"]
    assert high["warnings"] == []


def test_low_volume_is_warning_not_a_hard_directional_blocker():
    frame = sample_frame()
    frame.loc[frame.index[-21:-1], "volume"] = 2000.0
    frame.loc[frame.index[-1], "volume"] = 1000.0

    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )["strategies"]["intraday"]

    assert result["status"] == "watchlist_candidate"
    assert result["blockers"] == []
    assert any("Volume confirmation" in warning for warning in result["warnings"])


def test_volatility_does_not_change_directional_score():
    low_frame = sample_frame()
    high_frame = sample_frame()
    high_frame.loc[high_frame.index[-14:], "high"] = high_frame.loc[high_frame.index[-14:], "close"] + 10.0
    high_frame.loc[high_frame.index[-14:], "low"] = high_frame.loc[high_frame.index[-14:], "close"] - 10.0

    low = evaluate_strategies(
        calculate(low_frame), low_frame, "1h", "spot"
    )["strategies"]["intraday"]
    high = evaluate_strategies(
        calculate(high_frame), high_frame, "1h", "spot"
    )["strategies"]["intraday"]

    assert low["score"] == high["score"]
    assert low["direction"] == high["direction"]
    assert low["status"] == "watchlist_candidate"
    assert high["status"] == "not_ready"



def test_missing_directional_component_blocks_candidate():
    frame = sample_frame()
    indicators = calculate(frame)
    indicators["ema20"] = None

    result = evaluate_strategies(
        indicators, frame, "1h", "spot"
    )["strategies"]["intraday"]

    assert result["status"] == "not_ready"
    assert result["components"]["trend"] is None
    assert any("Directional evidence is incomplete" in item
               for item in result["blockers"])


def test_directional_score_weights_exclude_volume_and_volatility():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )["strategies"]["intraday"]

    assert set(result["score_weights"]) <= {
        "trend", "momentum", "structure"
    }
    assert abs(sum(result["score_weights"].values()) - 1.0) < 1e-9
    assert "volume" not in result["score_basis"]
    assert "volatility" not in result["score_basis"]


def test_strategy_profiles_calculate_independent_volume_and_atr_windows():
    frame = sample_frame()
    frame.loc[frame.index[-31:-21], "volume"] = 3000.0
    frame.loc[frame.index[-21:-11], "volume"] = 2000.0
    frame.loc[frame.index[-11:-1], "volume"] = 1000.0
    frame.loc[frame.index[-31:-25], ["high"]] += 19.0
    frame.loc[frame.index[-31:-25], ["low"]] -= 19.0
    frame.loc[frame.index[-25:-21], ["high"]] += 0.5
    frame.loc[frame.index[-25:-21], ["low"]] -= 0.5
    frame.loc[frame.index[-21:-11], ["high"]] += 1.5
    frame.loc[frame.index[-21:-11], ["low"]] -= 1.5
    frame.loc[frame.index[-11:], ["high"]] += 4.5
    frame.loc[frame.index[-11:], ["low"]] -= 4.5

    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )["strategies"]

    volume_ratios = {
        result[key]["risk"]["volume_ratio"]
        for key in ("scalping", "intraday", "swing")
    }
    atr_values = {
        result[key]["risk"]["atr"]
        for key in ("scalping", "intraday", "swing")
    }
    assert len(volume_ratios) == 3
    assert len(atr_values) == 3
    assert all(result[key]["risk"]["atr"] is not None for key in result)
