import math

from app.backtest_engine import run_strategy_backtest


def candles_from_closes(closes):
    rows=[]
    for i, close in enumerate(closes):
        rows.append({
            "open_time": i * 3_600_000,
            "close_time": (i + 1) * 3_600_000 - 1,
            "open": close * 0.999,
            "high": close * 1.01,
            "low": close * 0.99,
            "close": close,
        })
    return rows


def test_strategy_backtest_metrics_reconcile_with_trade_ledger():
    closes=[100 + i * 0.3 + math.sin(i / 3) * 5 for i in range(80)]
    result=run_strategy_backtest(candles_from_closes(closes), fast_period=3, slow_period=8)
    wins=[t for t in result["trades"] if t["net_pnl"] > 0]
    losses=[t for t in result["trades"] if t["net_pnl"] < 0]
    assert result["trade_count"] == len(result["trades"])
    assert result["win_rate_percent"] == (len(wins) / len(result["trades"]) * 100 if result["trades"] else None)
    if losses:
        assert math.isclose(result["profit_factor"], sum(t["net_pnl"] for t in wins) / -sum(t["net_pnl"] for t in losses))
    assert math.isclose(result["final_equity"], result["initial_capital"] + sum(t["net_pnl"] for t in result["trades"]))
    assert result["equity_curve"] and "buy_and_hold_equity" in result["equity_curve"][-1]
    assert result["drawdown_curve"]


def test_rsi_and_macd_ema200_strategies_return_full_kpi_contract():
    closes=[100 + i * 0.02 + math.sin(i / 5) * 8 for i in range(260)]
    rows=candles_from_closes(closes)
    for strategy in ("rsi_reversal", "macd_ema200"):
        result=run_strategy_backtest(rows, strategy=strategy, direction="both")
        assert result["strategy"] == strategy
        assert "sharpe_ratio_approx" in result
        assert "max_consecutive_wins" in result
        assert "max_consecutive_losses" in result
        assert result["direction"] == "both"


def test_stop_loss_and_take_profit_are_exposed_in_parameters():
    rows=candles_from_closes([100 + i * 0.1 for i in range(80)])
    result=run_strategy_backtest(rows, fast_period=3, slow_period=8, stop_loss_percent=2, take_profit_percent=4)
    assert result["parameters"]["stop_loss_percent"] == 2
    assert result["parameters"]["take_profit_percent"] == 4
