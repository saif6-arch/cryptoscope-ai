import numpy as np
import pandas as pd

from app.analysis_engine import build_trade_plan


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
