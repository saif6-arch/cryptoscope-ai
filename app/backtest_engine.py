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


def run_strategy_backtest(
    candles, *, initial_capital=1000.0, strategy="ema_crossover",
    fast_period=20, slow_period=50, fee_rate=0.001, slippage_rate=0.0005,
    stop_loss_percent=0.0, take_profit_percent=0.0, direction="long",
):
    """Multi-model candle-close backtest. Stops/targets use conservative intrabar fills."""
    capital = _finite(initial_capital, "initial_capital")
    fee, slip = _finite(fee_rate, "fee_rate"), _finite(slippage_rate, "slippage_rate")
    stop, target = _finite(stop_loss_percent, "stop_loss_percent"), _finite(take_profit_percent, "take_profit_percent")
    if capital <= 0 or not (0 <= fee <= .05 and 0 <= slip <= .05):
        raise ValueError("Invalid capital, fee, or slippage")
    if not (0 <= stop <= 100 and 0 <= target <= 100):
        raise ValueError("Stop loss and take profit must be between 0 and 100")
    if direction not in ("long", "both") or strategy not in ("ema_crossover", "rsi_reversal", "macd_ema200"):
        raise ValueError("Unsupported strategy or direction")
    if len(candles) < max(slow_period, 205 if strategy == "macd_ema200" else 30) + 3:
        raise ValueError("Not enough completed candles for the selected strategy")
    rows = []
    for item in candles:
        row = {k: _finite(item[k], k) for k in ("open", "high", "low", "close")}
        row["open_time"] = int(item["open_time"])
        row["close_time"] = int(item["close_time"]) if item.get("close_time") is not None else row["open_time"]
        if min(row["open"], row["high"], row["low"], row["close"]) <= 0 or row["high"] < row["low"]:
            raise ValueError("Invalid candle prices")
        rows.append(row)
    if any(rows[i]["open_time"] >= rows[i+1]["open_time"] for i in range(len(rows)-1)):
        raise ValueError("Candles must be strictly chronological")
    closes = [r["close"] for r in rows]
    def ema(period):
        alpha=2/(period+1); out=[None]*(period-1); prev=sum(closes[:period])/period; out.append(prev)
        for value in closes[period:]:
            prev=alpha*value+(1-alpha)*prev; out.append(prev)
        return out
    def rsi(period=14):
        out=[None]*period; gains=[]; losses=[]
        for i in range(1,len(closes)):
            delta=closes[i]-closes[i-1]; gains.append(max(delta,0)); losses.append(max(-delta,0))
            if i==period:
                ag=sum(gains[-period:])/period; al=sum(losses[-period:])/period
            elif i>period:
                ag=(ag*(period-1)+gains[-1])/period; al=(al*(period-1)+losses[-1])/period
            if i>=period: out.append(100 if al==0 else 100-100/(1+ag/al))
        return out[:len(closes)]
    fast=ema(fast_period); slow=ema(slow_period); long_ema=ema(200)
    rsi_values=rsi()
    e12=ema(12); e26=ema(26)
    macd=[None if e12[i] is None or e26[i] is None else e12[i]-e26[i] for i in range(len(rows))]
    signal_values=[None]*len(rows); valid=[]
    for i,v in enumerate(macd):
        if v is not None:
            valid.append(v)
            if len(valid)>=9:
                signal_values[i]=sum(valid[:9])/9 if len(valid)==9 else signal_values[next(j for j in range(i-1,-1,-1) if signal_values[j] is not None)] + (v-signal_values[next(j for j in range(i-1,-1,-1) if signal_values[j] is not None)])*.2
    cash=capital; qty=0.0; side=None; entry=None; trades=[]; curve=[]; drawdowns=[]; peak=capital
    def open_position(i, position_side, price):
        nonlocal cash,qty,entry,side
        fill=price*(1+slip if position_side=="long" else 1-slip)
        qty=cash*(1-fee)/fill; entry={"time":rows[i]["open_time"],"price":fill,"cash":cash,"side":position_side}; cash=0.0
        side=position_side
    def close_position(i, price, reason, close_time=None):
        nonlocal cash,qty,side,entry
        s=entry["side"]; fill=price*(1-slip if s=="long" else 1+slip)
        proceeds=qty*fill*(1-fee) if s=="long" else qty*(2*entry["price"]-fill)*(1-fee)
        pnl=proceeds-entry["cash"]
        end_time=close_time if close_time is not None else rows[i]["open_time"]
        trades.append({"entry_time":entry["time"],"exit_time":end_time,"entry_price":entry["price"],"exit_price":fill,"net_pnl":pnl,"return_percent":pnl/entry["cash"]*100,"duration_hours":max(0,end_time-entry["time"])/3600000,"side":s,"exit_reason":reason})
        cash=proceeds; qty=0.0; side=None; entry=None
    for i in range(1,len(rows)-1):
        row=rows[i]
        long_signal=short_signal=exit_long=exit_short=False
        if strategy=="ema_crossover":
            long_signal=fast[i-1] is not None and slow[i-1] is not None and fast[i-1]<=slow[i-1] and fast[i]>slow[i]
            short_signal=fast[i-1] is not None and slow[i-1] is not None and fast[i-1]>=slow[i-1] and fast[i]<slow[i]
            exit_long=short_signal; exit_short=long_signal
        elif strategy=="rsi_reversal":
            long_signal=rsi_values[i-1] is not None and rsi_values[i-1]<30 and rsi_values[i]>=30
            short_signal=rsi_values[i-1] is not None and rsi_values[i-1]>70 and rsi_values[i]<=70
            exit_long=rsi_values[i] is not None and rsi_values[i]>=60
            exit_short=rsi_values[i] is not None and rsi_values[i]<=40
        else:
            long_signal=macd[i-1] is not None and signal_values[i-1] is not None and long_ema[i] is not None and macd[i-1]<=signal_values[i-1] and macd[i]>signal_values[i] and row["close"]>long_ema[i]
            short_signal=macd[i-1] is not None and signal_values[i-1] is not None and long_ema[i] is not None and macd[i-1]>=signal_values[i-1] and macd[i]<signal_values[i] and row["close"]<long_ema[i]
            exit_long=short_signal; exit_short=long_signal
        nxt=rows[i+1]
        if side is not None:
            stop_price=entry["price"]*(1-stop/100 if side=="long" else 1+stop/100) if stop else None
            target_price=entry["price"]*(1+target/100 if side=="long" else 1-target/100) if target else None
            hit_stop=stop_price is not None and (nxt["low"]<=stop_price if side=="long" else nxt["high"]>=stop_price)
            hit_target=target_price is not None and (nxt["high"]>=target_price if side=="long" else nxt["low"]<=target_price)
            if hit_stop or hit_target:
                # If both levels fall inside one candle, assume the adverse stop was hit first.
                close_position(i+1, stop_price if hit_stop else target_price, "stop_loss" if hit_stop else "take_profit")
            elif (side=="long" and exit_long) or (side=="short" and exit_short):
                close_position(i+1,nxt["open"],"signal_reversal")
        elif long_signal:
            open_position(i+1,"long",nxt["open"])
        elif direction=="both" and short_signal:
            open_position(i+1,"short",nxt["open"])
        # Apply stop/target to the entry candle as well as subsequent candles.
        if side is not None and entry is not None and entry["time"] == nxt["open_time"]:
            entry_stop=entry["price"]*(1-stop/100 if side=="long" else 1+stop/100) if stop else None
            entry_target=entry["price"]*(1+target/100 if side=="long" else 1-target/100) if target else None
            entry_stop_hit=entry_stop is not None and (nxt["low"]<=entry_stop if side=="long" else nxt["high"]>=entry_stop)
            entry_target_hit=entry_target is not None and (nxt["high"]>=entry_target if side=="long" else nxt["low"]<=entry_target)
            if entry_stop_hit or entry_target_hit:
                close_position(i+1,entry_stop if entry_stop_hit else entry_target,"stop_loss" if entry_stop_hit else "take_profit")
        mark=cash if side is None else (qty*nxt["close"]*(1-slip)*(1-fee) if side=="long" else qty*(2*entry["price"]-nxt["close"]*(1+slip))*(1-fee))
        peak=max(peak,mark); dd=(peak-mark)/peak*100 if peak else 0
        benchmark_mark=capital*(1-fee)/(rows[0]["open"]*(1+slip))*nxt["close"]*(1-slip)*(1-fee)
        curve.append({"time":nxt["close_time"],"equity":mark,"buy_and_hold_equity":benchmark_mark,"drawdown_percent":dd})
        drawdowns.append({"time":nxt["close_time"],"drawdown_percent":dd})
    if side is not None:
        close_position(len(rows)-1,rows[-1]["close"],"end_of_test",rows[-1]["close_time"])
    final=cash
    # Align the final mark with the actual realized equity.
    if curve:
        curve[-1]["equity"]=final
        peak=max(peak,final); curve[-1]["drawdown_percent"]=(peak-final)/peak*100
        drawdowns[-1]["drawdown_percent"]=curve[-1]["drawdown_percent"]
    else:
        curve=[{"time":rows[-1]["close_time"],"equity":final,"drawdown_percent":0.0}]
        drawdowns=[{"time":rows[-1]["close_time"],"drawdown_percent":0.0}]
    wins=[t for t in trades if t["net_pnl"]>0]; losses=[t for t in trades if t["net_pnl"]<0]
    gp=sum(t["net_pnl"] for t in wins); gl=-sum(t["net_pnl"] for t in losses)
    bh=capital*(1-fee)/(rows[0]["open"]*(1+slip))*rows[-1]["close"]*(1-slip)*(1-fee)
    rets=[t["return_percent"] for t in trades]
    avg=lambda xs: sum(xs)/len(xs) if xs else None
    streak_w=streak_l=max_w=max_l=0
    for t in trades:
        if t["net_pnl"]>0: streak_w+=1; streak_l=0; max_w=max(max_w,streak_w)
        elif t["net_pnl"]<0: streak_l+=1; streak_w=0; max_l=max(max_l,streak_l)
        else: streak_w=streak_l=0
    # Approximate annualized Sharpe from trade returns; descriptive only.
    mean=avg(rets); variance=avg([(x-mean)**2 for x in rets]) if rets and mean is not None else None
    sharpe=(mean/math.sqrt(variance)*math.sqrt(max(1,len(trades)))) if variance and variance>0 else None
    return {
      "strategy":strategy,"direction":direction,"initial_capital":capital,"final_equity":final,
      "net_return_percent":(final/capital-1)*100,"buy_and_hold_final_equity":bh,
      "buy_and_hold_return_percent":(bh/capital-1)*100,"max_drawdown_percent":max((p["drawdown_percent"] for p in drawdowns),default=0),
      "trade_count":len(trades),"win_rate_percent":len(wins)/len(trades)*100 if trades else None,
      "profit_factor":gp/gl if gl else (None if not gp else "infinite"),
      "average_win":avg([t["net_pnl"] for t in wins]),"average_loss":avg([t["net_pnl"] for t in losses]),
      "expectancy_per_trade":avg([t["net_pnl"] for t in trades]),"average_holding_hours":avg([t["duration_hours"] for t in trades]),
      "sharpe_ratio_approx":sharpe,"max_consecutive_wins":max_w,"max_consecutive_losses":max_l,
      "benchmark_outperformance_percent":((final/capital-1)*100)-((bh/capital-1)*100),"trades":trades,"equity_curve":curve,"drawdown_curve":drawdowns,
      "parameters":{"fast_period":fast_period,"slow_period":slow_period,"fee_rate":fee,"slippage_rate":slip,"stop_loss_percent":stop,"take_profit_percent":target},
      "disclaimer":"Historical simulation only; slippage, liquidity, funding and market impact may differ from live execution."
    }
