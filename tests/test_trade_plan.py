import numpy as np
import pandas as pd

from app.analysis_engine import build_trade_plan, invalidate_trade_plan_for_live_price


def sample_frame(length=140):
    close = np.linspace(100.0, 160.0, length)
    return pd.DataFrame({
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
    assert plan["swing_low"] == plan["support"]
    assert plan["swing_high"] == plan["resistance"]
    assert plan["atr"] == 2.0
    assert plan["risk_distance"] > 0
    assert plan["risk_reward_1"] == 1.5
    assert plan["risk_reward_2"] == 2.5
    assert 0 <= plan["confidence"] <= 100
    assert plan["entry"] is not None
    assert plan["stop_loss"] is not None
    assert plan["take_profit_1"] is not None
    assert plan["take_profit_2"] is not None
    assert plan["activation_conditions"]
    assert "not a recommendation" in plan["disclaimer"].lower()


def test_trade_plan_explains_missing_data_and_activation_requirements():
    plan = build_trade_plan({"price": None, "atr14": None}, None, "spot", "1h")

    assert plan["status"] == "insufficient_data"
    assert plan["entry"] is None
    assert plan["activation_conditions"]
    assert plan["last_close"] is None



def test_live_price_expires_trade_plan_and_clears_stale_levels():
    plan = {
        "status": "watchlist_candidate", "direction": "Bullish", "atr": 2.0,
        "entry_low": 98.0, "entry_high": 102.0, "stop_loss": 95.0,
        "support": 97.0, "resistance": 110.0, "entry": 100.0,
        "take_profit_1": 107.5, "take_profit_2": 112.5,
    }
    expired = invalidate_trade_plan_for_live_price(plan, 94.0)
    assert expired["status"] == "expired_setup"
    assert expired["stop_loss"] is None
    assert expired["take_profit_1"] is None
    assert expired["support"] is None


def test_live_price_keeps_trade_plan_valid_inside_entry_zone():
    plan = {
        "status": "watchlist_candidate", "direction": "Bullish", "atr": 2.0,
        "entry_low": 98.0, "entry_high": 102.0, "stop_loss": 95.0,
    }
    assert invalidate_trade_plan_for_live_price(plan, 100.0)["status"] == "watchlist_candidate"
