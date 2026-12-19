"""Conservative, long-only spot EMA-crossover backtest.

Signals are evaluated on completed candle closes and filled at the next candle open.
Fees and adverse slippage are charged on both entry and exit. This is a historical
simulation, not a forecast or a guarantee of future performance.
"""
from __future__ import annotations

import math


def _finite(value: object, name: str) -> float:
    number = float(value)
    if not math.isfinite(number):
        raise ValueError(f"{name} must be finite")
    return number


def run_ema_backtest(
    candles,
    *,
    initial_capital: float = 1000.0,
    fast_period: int = 20,
    slow_period: int = 50,
    fee_rate: float = 0.001,
    slippage_rate: float = 0.0005,
) -> dict:
    """Run a one-position spot EMA crossover simulation over chronological candles."""
    capital = _finite(initial_capital, "initial_capital")
    fee = _finite(fee_rate, "fee_rate")
    slippage = _finite(slippage_rate, "slippage_rate")
    if capital <= 0:
        raise ValueError("initial_capital must be positive")
    if not (0 <= fee < 0.05 and 0 <= slippage < 0.05):
        raise ValueError("fee_rate and slippage_rate must be between 0 and 0.05")
    if not isinstance(fast_period, int) or not isinstance(slow_period, int):
        raise ValueError("EMA periods must be integers")
    if fast_period < 2 or slow_period <= fast_period or slow_period > 500:
        raise ValueError("Require 2 <= fast_period < slow_period <= 500")
    if candles is None or len(candles) <= slow_period + 2:
        raise ValueError("Not enough candles for the selected EMA periods")

    rows = []
    for item in candles:
        row = {
            "open": _finite(item["open"], "open"),
            "high": _finite(item["high"], "high"),
            "low": _finite(item["low"], "low"),
            "close": _finite(item["close"], "close"),
            "open_time": int(item["open_time"]),
            "close_time": int(item["close_time"]) if item.get("close_time") is not None else None,
        }
        if min(row["open"], row["high"], row["low"], row["close"]) <= 0:
            raise ValueError("Candle prices must be positive")
        if row["high"] < row["low"]:
            raise ValueError("Candle high cannot be below low")
        rows.append(row)
    if any(rows[i]["open_time"] >= rows[i + 1]["open_time"] for i in range(len(rows) - 1)):
        raise ValueError("Candles must be strictly chronological without duplicates")

    closes = [row["close"] for row in rows]

    def ema(period: int) -> list[float]:
        alpha = 2.0 / (period + 1)
        seed = sum(closes[:period]) / period
        values = [float("nan")] * (period - 1) + [seed]
        previous = seed
        for close in closes[period:]:
            previous = alpha * close + (1 - alpha) * previous
            values.append(previous)
        return values

    fast = ema(fast_period)
    slow = ema(slow_period)
    cash = capital
    quantity = 0.0
    entry = None
    trades = []
    equity_curve = []
    peak = capital
    max_drawdown = 0.0

    def buy(index: int, price: float) -> None:
        nonlocal cash, quantity, entry
        fill = price * (1 + slippage)
        quantity = (cash * (1 - fee)) / fill
        entry = {"time": rows[index]["open_time"], "price": fill, "capital": cash}
        cash = 0.0

    def sell(index: int, price: float, reason: str) -> None:
        nonlocal cash, quantity, entry
        fill = price * (1 - slippage)
        proceeds = quantity * fill * (1 - fee)
        pnl = proceeds - entry["capital"]
        trades.append({
            "entry_time": entry["time"],
            "exit_time": rows[index]["close_time"] if reason == "end_of_test" and rows[index]["close_time"] is not None else rows[index]["open_time"],
            "entry_price": round(entry["price"], 10),
            "exit_price": round(fill, 10),
            "net_pnl": round(pnl, 8),
            "return_percent": round(pnl / entry["capital"] * 100, 4),
            "duration_hours": round(max(0, (int(rows[index]["close_time"] if reason == "end_of_test" and rows[index]["close_time"] is not None else rows[index]["open_time"]) - int(entry["time"])) / 3_600_000), 4),
            "exit_reason": reason,
        })
        cash = proceeds
        quantity = 0.0
        entry = None

    # A cross is known only at candle i close; execute at candle i+1 open.
    for i in range(1, len(rows) - 1):
        crossed_up = fast[i - 1] <= slow[i - 1] and fast[i] > slow[i]
        crossed_down = fast[i - 1] >= slow[i - 1] and fast[i] < slow[i]
        if entry is None and crossed_up:
            buy(i + 1, rows[i + 1]["open"])
        elif entry is not None and crossed_down:
            sell(i + 1, rows[i + 1]["open"], "opposite_ema_cross")

        marked = cash if entry is None else quantity * rows[i]["close"] * (1 - slippage) * (1 - fee)
        peak = max(peak, marked)
        if peak > 0:
            max_drawdown = max(max_drawdown, (peak - marked) / peak)
        equity_curve.append({"time": rows[i]["open_time"], "equity": round(marked, 8)})

    # Close any remaining position at the final completed candle close.
    if entry is not None:
        sell(len(rows) - 1, rows[-1]["close"], "end_of_test")

    final_equity = cash
    peak = max(peak, final_equity)
    max_drawdown = max(max_drawdown, (peak - final_equity) / peak if peak else 0.0)
    wins = sum(1 for trade in trades if trade["net_pnl"] > 0)
    gross_profit = sum(trade["net_pnl"] for trade in trades if trade["net_pnl"] > 0)
    gross_loss = -sum(trade["net_pnl"] for trade in trades if trade["net_pnl"] < 0)

    winning_trades = [trade for trade in trades if trade["net_pnl"] > 0]
    losing_trades = [trade for trade in trades if trade["net_pnl"] < 0]
    average_win = sum(trade["net_pnl"] for trade in winning_trades) / len(winning_trades) if winning_trades else None
    average_loss = sum(trade["net_pnl"] for trade in losing_trades) / len(losing_trades) if losing_trades else None
    expectancy = sum(trade["net_pnl"] for trade in trades) / len(trades) if trades else None
    average_duration = sum(trade["duration_hours"] for trade in trades) / len(trades) if trades else None
    total_period_ms = max(0, (rows[-1]["close_time"] if rows[-1]["close_time"] is not None else rows[-1]["open_time"]) - rows[0]["open_time"])
    invested_ms = sum(
        max(0, (trade["exit_time"] - trade["entry_time"]))
        for trade in trades
    )
    exposure_percent = min(100.0, invested_ms / total_period_ms * 100) if total_period_ms else None
    current_win_streak = current_loss_streak = max_win_streak = max_loss_streak = 0
    for trade in trades:
        if trade["net_pnl"] > 0:
            current_win_streak += 1
            current_loss_streak = 0
            max_win_streak = max(max_win_streak, current_win_streak)
        elif trade["net_pnl"] < 0:
            current_loss_streak += 1
            current_win_streak = 0
            max_loss_streak = max(max_loss_streak, current_loss_streak)
        else:
            current_win_streak = current_loss_streak = 0

    # Buy-and-hold is a comparable long-only benchmark with the same cost model.
    benchmark_buy = rows[0]["open"] * (1 + slippage)
    benchmark_qty = capital * (1 - fee) / benchmark_buy
    benchmark_final = benchmark_qty * rows[-1]["close"] * (1 - slippage) * (1 - fee)

    return {
        "strategy": "ema_crossover",
        "parameters": {
            "fast_period": fast_period,
            "slow_period": slow_period,
            "fee_rate": fee,
            "slippage_rate": slippage,
            "fill_rule": "signal_on_completed_close_fill_next_open",
            "position_rule": "one_long_position_no_leverage",
        },
        "initial_capital": round(capital, 8),
        "final_equity": round(final_equity, 8),
        "net_return_percent": round((final_equity / capital - 1) * 100, 4),
        "buy_and_hold_final_equity": round(benchmark_final, 8),
        "buy_and_hold_return_percent": round((benchmark_final / capital - 1) * 100, 4),
        "max_drawdown_percent": round(max_drawdown * 100, 4),
        "trade_count": len(trades),
        "win_rate_percent": round(wins / len(trades) * 100, 4) if trades else None,
        "profit_factor": round(gross_profit / gross_loss, 4) if gross_loss else (None if not gross_profit else "infinite"),
        "average_win": round(average_win, 8) if average_win is not None else None,
        "average_loss": round(average_loss, 8) if average_loss is not None else None,
        "expectancy_per_trade": round(expectancy, 8) if expectancy is not None else None,
        "payoff_ratio": round(average_win / abs(average_loss), 4) if average_win is not None and average_loss not in (None, 0) else None,
        "average_holding_hours": round(average_duration, 4) if average_duration is not None else None,
        "market_exposure_percent": round(exposure_percent, 2) if exposure_percent is not None else None,
        "best_trade_percent": max((trade["return_percent"] for trade in trades), default=None),
        "worst_trade_percent": min((trade["return_percent"] for trade in trades), default=None),
        "max_consecutive_wins": max_win_streak,
        "max_consecutive_losses": max_loss_streak,
        "benchmark_outperformance_percent": round((final_equity / capital - benchmark_final / capital) * 100, 4),
        "total_fees_and_slippage_included": True,
        "trades": trades,
        "equity_curve": equity_curve,
        "disclaimer": "Historical simulation only. Results depend on the selected period and assumptions; they do not predict or guarantee future returns.",
    }
