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
        score = strategy.get("score")
        if score is not None:
            assert 0 <= score <= 100
        else:
            assert strategy["status"] == "not_ready"
            assert strategy["components"] == {}


def test_timeframe_fit_is_independent_per_strategy():
    frame = sample_frame()
    result = evaluate_strategies(
        calculate(frame), frame, "1h", "spot"
    )["strategies"]

    assert result["scalping"]["timeframe_fit"] is False
    assert result["intraday"]["timeframe_fit"] is True
    assert result["swing"]["timeframe_fit"] is False
    for key in ("scalping", "swing"):
        assert result[key]["score"] is None
        assert result[key]["components"] == {}
        assert result[key]["score_weights"] == {}
        assert any("Timeframe" in blocker for blocker in result[key]["blockers"])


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



def test_strategy_direction_uses_price_and_full_ema_alignment():
    frame = sample_frame()
    indicators = calculate(frame)
    indicators.update({"price": 160.0, "ema20": 150.0, "ema50": 140.0, "ema200": 130.0})
    result = evaluate_strategies(indicators, frame, "1h", "spot")["strategies"]["intraday"]
    assert result["direction"] == "Bullish"
    assert result["direction_source"] == "price_ema20_ema50_ema200"

    indicators.update({"price": 160.0, "ema20": 170.0, "ema50": 180.0, "ema200": 190.0})
    result = evaluate_strategies(indicators, frame, "1h", "spot")["strategies"]["intraday"]
    assert result["direction"] == "Bearish"
    assert result["direction_source"] == "price_ema20_ema50_ema200"


def test_strategy_direction_is_neutral_when_price_conflicts_with_ema200():
    frame = sample_frame()
    indicators = calculate(frame)
    # Short EMAs are bullish, but price is below EMA200: no bullish direction.
    indicators.update({"price": 160.0, "ema20": 150.0, "ema50": 140.0, "ema200": 170.0})
    result = evaluate_strategies(indicators, frame, "1h", "spot")["strategies"]["intraday"]
    assert result["direction"] == "Neutral"

    # Short EMAs are bearish, but price is above EMA200: no bearish direction.
    indicators.update({"price": 160.0, "ema20": 170.0, "ema50": 180.0, "ema200": 150.0})
    result = evaluate_strategies(indicators, frame, "1h", "spot")["strategies"]["intraday"]
    assert result["direction"] == "Neutral"


def test_profile_candle_failure_is_reported_not_silently_ignored():
    frame = sample_frame()
    indicators = calculate(frame)
    result = evaluate_strategies(indicators, frame.drop(columns=["high"]), "1h", "spot")["strategies"]["intraday"]
    assert "profile_candle_calculation" in result["missing_inputs"]
    assert any("Profile-specific candle calculations were unavailable" in item for item in result["warnings"])
