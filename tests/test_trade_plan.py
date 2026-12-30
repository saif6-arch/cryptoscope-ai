import numpy as np
import pandas as pd

from app.analysis_engine import analyze, build_trade_plan, invalidate_trade_plan_for_live_price


def sample_frame(length=140):
    x = np.arange(length, dtype=float)
    close = np.linspace(100.0, 160.0, length) + 4.0 * np.sin(x * 0.35)
    close[-1] = 160.0
    return pd.DataFrame({
        "open_time": np.arange(length, dtype=np.int64) * 3_600_000,
        "open": close - 0.2,
        "high": close + 1.0,
        "low": close - 1.0,
        "close": close,
        "volume": np.full(length, 1500.0),
    })


def test_trade_plan_exposes_real_market_basis_and_calculated_risk_reward():
    frame = sample_frame()
    indicators = {
        "price": 160.0,
        "atr14": 2.0,
        "ema20": 158.0,
        "ema50": 150.0,
        "ema200": 140.0,
        "volume_ratio": 1.2,
    }

    plan = build_trade_plan(indicators, frame, "spot", "1h")

    assert plan["status"] == "watchlist_candidate"
    assert plan["last_close"] == 160.0
    assert plan["swing_low"] is None
    assert plan["swing_high"] is None
    assert plan["atr"] == 2.0
    assert plan["risk_distance"] > 0
    assert plan["support"] < plan["entry_low"] < plan["entry_high"] < plan["resistance"]
    assert plan["stop_loss"] < plan["entry_low"]
    assert plan["entry_high"] < plan["last_close"]
    assert abs(plan["entry"] - indicators["ema20"]) < 1e-7
    assert abs(plan["risk_distance"] - (plan["entry"] - plan["stop_loss"])) < 1e-7
    assert plan["stop_loss"] < plan["support"] < plan["entry"] < plan["resistance"] < plan["take_profit_1"] < plan["take_profit_2"]
    assert plan["risk_reward_1"] == round(abs(plan["take_profit_1"] - plan["entry"]) / plan["risk_distance"], 3)
    assert plan["risk_reward_2"] == round(abs(plan["take_profit_2"] - plan["entry"]) / plan["risk_distance"], 3)
    assert 0 <= plan["confidence"] <= 100
    assert plan["entry"] is not None
    assert plan["stop_loss"] is not None
    assert plan["take_profit_1"] is not None
    assert plan["take_profit_2"] is not None
    assert plan["activation_conditions"]
    assert set(plan["activation_checks"]) == {"trend_alignment","rsi","volume","adx","completed_candle","entry_zone"}
    assert plan["activation_missing"]
    assert plan["status"] == "watchlist_candidate"
    assert "not a recommendation" in plan["disclaimer"].lower()


def test_trade_plan_explains_missing_data_and_activation_requirements():
    plan = build_trade_plan({"price": None, "atr14": None}, None, "spot", "1h")

    assert plan["status"] == "insufficient_data"
    assert plan["entry"] is None
    assert plan["activation_conditions"]
    assert plan["last_close"] is None



def test_completed_close_beyond_stop_expires_plan_and_preserves_reference_levels():
    plan = {
        "status": "watchlist_candidate", "direction": "Bullish", "atr": 2.0,
        "entry_low": 98.0, "entry_high": 102.0, "stop_loss": 95.0,
        "support": 97.0, "resistance": 110.0, "entry": 100.0,
        "take_profit_1": 107.5, "take_profit_2": 112.5,
        "risk_reward_1": 1.5, "risk_reward_2": 2.5,
    }
    expired = invalidate_trade_plan_for_live_price(plan, 94.0)
    assert expired["status"] == "expired_setup"
    assert expired["stop_loss_broken_on_close"] is True
    for key in ("stop_loss", "take_profit_1", "take_profit_2", "support", "resistance", "entry_low", "entry_high", "risk_reward_1", "risk_reward_2"):
        assert expired[key] == plan[key]


def test_completed_close_outside_entry_but_above_stop_does_not_expire_plan():
    plan = {
        "status": "watchlist_candidate", "direction": "Bullish", "atr": 2.0,
        "entry_low": 98.0, "entry_high": 102.0, "stop_loss": 95.0,
        "support": 97.0, "resistance": 110.0, "entry": 100.0,
        "take_profit_1": 107.5, "take_profit_2": 112.5,
        "risk_reward_1": 1.5, "risk_reward_2": 2.5,
    }
    # Being outside the entry area alone is not an invalidation while the close holds above the stop.
    far_but_safe = invalidate_trade_plan_for_live_price(plan, 96.0)
    assert far_but_safe["status"] == "watchlist_candidate"
    assert far_but_safe["stop_loss"] == plan["stop_loss"]


def test_live_price_inside_entry_zone_keeps_trade_plan_valid():
    plan = {
        "status": "watchlist_candidate", "direction": "Bullish", "atr": 2.0,
        "entry_low": 98.0, "entry_high": 102.0, "stop_loss": 95.0,
    }
    assert invalidate_trade_plan_for_live_price(plan, 100.0)["status"] == "watchlist_candidate"


def test_analysis_rsi_explanation_matches_trade_plan_activation_bands():
    frame = sample_frame()
    indicators = {
        "price": 160.0, "atr14": 2.0, "ema20": 158.0, "ema50": 150.0,
        "ema200": 140.0, "rsi14": 61.0, "adx14": 24.0,
        "macd": 1.0, "macd_signal": 0.5, "volume_ratio": 1.2,
    }
    result = analyze(indicators, frame, "BTCUSDT", "1h", "spot")
    assert any("48–68 bullish and 32–52 bearish" in reason for reason in result["reasons"])


def test_bearish_trade_plan_keeps_entry_band_inside_support_and_resistance():
    length = 140
    x = np.arange(length, dtype=float)
    close = np.linspace(160.0, 100.0, length) + 4.0 * np.sin(x * 0.35)
    close[-5:] = [102.0, 100.0, 98.0, 99.0, 100.0]
    frame = pd.DataFrame({
        "open_time": np.arange(length, dtype=np.int64) * 3_600_000,
        "open": close + 0.2,
        "high": close + 1.0,
        "low": close - 1.0,
        "close": close,
        "volume": np.full(length, 1500.0),
    })
    indicators = {
        "price": 100.0, "atr14": 2.0, "ema20": 102.0, "ema50": 110.0,
        "ema200": 130.0, "volume_ratio": 1.2,
    }
    plan = build_trade_plan(indicators, frame, "futures", "1h")
    assert plan["direction"] == "Bearish"
    assert plan["support"] < plan["entry_low"] < plan["entry_high"] < plan["resistance"]
    assert plan["stop_loss"] > plan["resistance"] > plan["entry"] > plan["support"] > plan["take_profit_1"] > plan["take_profit_2"]
    assert plan["take_profit_2"] < plan["take_profit_1"] < plan["entry_low"]


def test_trade_plan_clamps_remote_swing_levels_and_keeps_bullish_geometry_ordered():
    frame = sample_frame()
    frame.loc[0, "low"] = 0.01
    frame.loc[0, "high"] = 999999.0
    indicators = {
        "price": 160.0, "atr14": 2.0, "ema20": 158.0, "ema50": 150.0,
        "ema200": 140.0, "rsi14": 61.0, "adx14": 24.0,
        "volume_ratio": 1.2,
    }
    plan = build_trade_plan(indicators, frame, "spot", "1h")
    assert plan["support"] >= 160.0 - 4.0
    assert plan["resistance"] <= 160.0 + 4.0
    assert plan["stop_loss"] < plan["entry_low"] < plan["entry_high"]
    assert plan["entry_high"] < plan["take_profit_1"] < plan["take_profit_2"]
    assert plan["support"] < plan["entry_low"] < plan["entry_high"] < plan["resistance"]


def test_trade_plan_does_not_activate_when_rsi_is_outside_directional_band():
    frame = sample_frame()
    indicators = {
        "price": 160.0, "atr14": 2.0, "ema20": 158.0, "ema50": 150.0,
        "ema200": 140.0, "rsi14": 75.0, "adx14": 28.0,
        "volume_ratio": 1.4,
    }
    plan = build_trade_plan(indicators, frame, "spot", "1h")
    assert plan["status"] == "watchlist_candidate"
    assert plan["activation_checks"]["rsi"] is False
    assert "rsi" in plan["activation_missing"]



def test_trade_plan_blocks_direction_when_price_conflicts_with_ema200():
    frame = sample_frame()
    bullish_short_emas_but_below_ema200 = {
        "price": 160.0, "atr14": 2.0, "ema20": 150.0, "ema50": 140.0,
        "ema200": 170.0, "rsi14": 61.0, "adx14": 24.0, "volume_ratio": 1.2,
    }
    plan = build_trade_plan(bullish_short_emas_but_below_ema200, frame, "spot", "1h")
    assert plan["status"] == "no_setup"
    assert plan["direction"] == "Neutral"
    assert plan["take_profit_1"] is None
    assert plan["take_profit_2"] is None

    bearish_short_emas_but_above_ema200 = {
        "price": 160.0, "atr14": 2.0, "ema20": 170.0, "ema50": 180.0,
        "ema200": 150.0, "rsi14": 39.0, "adx14": 24.0, "volume_ratio": 1.2,
    }
    plan = build_trade_plan(bearish_short_emas_but_above_ema200, frame, "futures", "1h")
    assert plan["status"] == "no_setup"
    assert plan["direction"] == "Neutral"
    assert plan["take_profit_1"] is None
    assert plan["take_profit_2"] is None


def test_trade_plan_blocks_compressed_low_adx_range_as_no_trade_zone():
    frame = sample_frame()
    indicators = {
        "price": 160.0, "atr14": 2.0, "ema20": 160.10, "ema50": 160.00,
        "ema200": 159.90, "rsi14": 51.0, "adx14": 10.0, "volume_ratio": 0.9,
    }
    plan = build_trade_plan(indicators, frame, "spot", "1h")
    assert plan["status"] == "no_trade_zone"
    assert plan["market_state"] == "range"
    assert plan["entry"] is None
    assert plan["stop_loss"] is None
    assert plan["take_profit_1"] is None
    assert "low_adx_range" in plan["reason_codes"]


def test_trade_plan_reason_fingerprint_is_deterministic_and_explainable():
    frame = sample_frame()
    indicators = {
        "price": 160.0, "atr14": 2.0, "ema20": 158.0, "ema50": 150.0,
        "ema200": 140.0, "rsi14": 61.0, "adx14": 24.0, "volume_ratio": 1.2,
    }
    first = build_trade_plan(indicators, frame, "spot", "1h")
    second = build_trade_plan(indicators, frame, "spot", "1h")
    assert first["reason_fingerprint"] == second["reason_fingerprint"]
    assert first["reason_codes"] == second["reason_codes"]
    assert first["reason_trace"]
    assert first["liquidity_clusters"]["support_swings"] >= 1
    assert first["liquidity_clusters"]["resistance_swings"] >= 1


def test_no_trade_zone_exposes_only_atr_based_conditional_watch_scenarios():
    frame = sample_frame()
    indicators = {
        "price": 160.0, "atr14": 2.0, "ema20": 160.10, "ema50": 160.00,
        "ema200": 159.90, "rsi14": 51.0, "adx14": 10.0, "volume_ratio": 0.9,
    }
    plan = build_trade_plan(indicators, frame, "spot", "1h")
    assert plan["status"] == "no_trade_zone"
    assert plan["entry"] is None and plan["stop_loss"] is None
    assert plan["take_profit_1"] is None and plan["take_profit_2"] is None
    scenarios = plan["conditional_scenarios"]
    bullish = scenarios["bullish_breakout"]
    bearish = scenarios["bearish_breakdown"]
    assert bullish["activation"] == round(plan["resistance"] + 0.2, 8)
    assert bullish["invalidation"] == round(plan["resistance"] - 1.0, 8)
    assert bullish["take_profit_1"] == round(bullish["activation"] + 2.0, 8)
    assert bullish["take_profit_2"] == round(bullish["activation"] + 4.0, 8)
    assert bearish["activation"] == round(plan["support"] - 0.2, 8)
    assert bearish["invalidation"] == round(plan["support"] + 1.0, 8)
    assert bearish["take_profit_1"] == round(bearish["activation"] - 2.0, 8)
    assert bearish["take_profit_2"] == round(bearish["activation"] - 4.0, 8)
    assert "execution_levels_blocked" in plan["reason_codes"]
