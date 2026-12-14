import pandas as pd

from app.analysis_engine import analyze


def _frame(rising=True):
    if rising:
        lows = list(range(100, 160))
        highs = [value + 10 for value in lows]
    else:
        lows = [100] * 60
        highs = [110] * 60
    return pd.DataFrame({
        "open_time": [index * 60_000 for index in range(60)],
        "open": lows,
        "high": highs,
        "low": lows,
        "close": [value + 5 for value in lows],
    })


def _indicators(**overrides):
    values = {
        "price": 150.0,
        "ema20": 140.0,
        "ema50": 130.0,
        "ema200": 120.0,
        "rsi14": 60.0,
        "macd": 2.0,
        "macd_signal": 1.0,
        "volume_ratio": 2.0,
        "adx14": 30.0,
        "atr14": 1.0,
    }
    values.update(overrides)
    return values


def test_volume_and_volatility_do_not_cast_directional_votes():
    baseline = analyze(_indicators(), _frame(), "BTCUSDT", "1h", "spot")
    changed_confirmation_and_risk = analyze(
        _indicators(volume_ratio=0.2, atr14=8.0),
        _frame(),
        "BTCUSDT",
        "1h",
        "spot",
    )

    assert baseline["signal_quality"]["agreement_percent"] == 100
    assert changed_confirmation_and_risk["signal_quality"]["agreement_percent"] == 100
    assert baseline["signal_quality"]["components_evaluated"] == 3
    assert changed_confirmation_and_risk["signal_quality"]["directional_components"] == [
        "trend", "momentum", "structure"
    ]
    assert baseline["score_breakdown"]["components"]["volume"] != (
        changed_confirmation_and_risk["score_breakdown"]["components"]["volume"]
    )
    assert baseline["score_breakdown"]["components"]["volatility"] != (
        changed_confirmation_and_risk["score_breakdown"]["components"]["volatility"]
    )


def test_neutral_directional_components_produce_zero_agreement():
    neutral = _indicators(
        ema20=150.0,
        ema50=150.0,
        ema200=None,
        rsi14=50.0,
        macd=None,
        macd_signal=None,
        volume_ratio=None,
        adx14=None,
        atr14=1.0,
        price=105.0,
    )
    result = analyze(neutral, _frame(rising=False), "BTCUSDT", "1h", "spot")

    assert result["signal_quality"]["agreement_percent"] == 0
    assert result["signal_quality"]["bullish_components"] == 0
    assert result["signal_quality"]["bearish_components"] == 0
    assert result["signal_quality"]["components_evaluated"] == 3
