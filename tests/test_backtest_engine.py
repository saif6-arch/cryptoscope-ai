import math

import pytest

from app.backtest_engine import run_ema_backtest


def candles_from_closes(closes):
    return [
        {
            "open_time": i * 3_600_000,
            "open": close,
            "high": close * 1.01,
            "low": close * 0.99,
            "close": close,
        }
        for i, close in enumerate(closes)
    ]


def test_backtest_uses_realized_trades_and_reports_benchmark():
    closes = [100 + i * 0.2 + 8 * math.sin(i / 5) for i in range(240)]
    result = run_ema_backtest(
        candles_from_closes(closes),
        fast_period=3,
        slow_period=10,
        fee_rate=0.001,
        slippage_rate=0.0005,
    )

    assert result["trade_count"] > 0
    assert len(result["trades"]) == result["trade_count"]
    assert result["parameters"]["fill_rule"] == "signal_on_completed_close_fill_next_open"
    assert result["parameters"]["position_rule"] == "one_long_position_no_leverage"
    assert result["total_fees_and_slippage_included"] is True
    assert result["buy_and_hold_final_equity"] > 0
    assert all("net_pnl" in trade and "exit_reason" in trade for trade in result["trades"])


def test_flat_market_has_no_trades_and_no_strategy_return():
    result = run_ema_backtest(
        candles_from_closes([100.0] * 100),
        fast_period=3,
        slow_period=10,
        fee_rate=0,
        slippage_rate=0,
    )
    assert result["trade_count"] == 0
    assert result["final_equity"] == 1000
    assert result["win_rate_percent"] is None


def test_costs_reduce_buy_and_hold_benchmark():
    candles = candles_from_closes([100 + i for i in range(100)])
    free = run_ema_backtest(candles, fast_period=3, slow_period=10, fee_rate=0, slippage_rate=0)
    charged = run_ema_backtest(candles, fast_period=3, slow_period=10, fee_rate=0.002, slippage_rate=0.001)
    assert charged["buy_and_hold_final_equity"] < free["buy_and_hold_final_equity"]


def test_invalid_periods_and_unsorted_candles_are_rejected():
    candles = candles_from_closes([100 + i for i in range(80)])
    with pytest.raises(ValueError):
        run_ema_backtest(candles, fast_period=10, slow_period=10)
    candles[1], candles[2] = candles[2], candles[1]
    with pytest.raises(ValueError, match="chronological"):
        run_ema_backtest(candles, fast_period=3, slow_period=10)
