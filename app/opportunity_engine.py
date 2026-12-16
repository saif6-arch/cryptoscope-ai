"""Conservative, auditable Spot opportunity signal rules and lifecycle."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


STRATEGY = "ema20_50_atr_spot_v1"


def _number(value: Any, field: str) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid {field}") from exc
    if result <= 0:
        raise ValueError(f"Invalid {field}")
    return result


def build_spot_signal(candles: list[dict], symbol: str, interval: str, created_at: str | None = None, exchange: str = "binance") -> dict | None:
    """Create a signal only on a confirmed bullish EMA crossover candle.

    Caller must pass completed candles only. Entry is the completed candle close;
    stop is 1.5 ATR below entry and target is 3 ATR above entry (2R gross).
    """
    if len(candles) < 60:
        return None
    rows = sorted(candles, key=lambda row: int(row["open_time"]))
    if len({int(row["open_time"]) for row in rows}) != len(rows):
        raise ValueError("Duplicate candle timestamps")
    closes = [_number(row["close"], "close") for row in rows]
    highs = [_number(row["high"], "high") for row in rows]
    lows = [_number(row["low"], "low") for row in rows]
    if any(high < low for high, low in zip(highs, lows)):
        raise ValueError("Invalid candle range")

    def ema(values: list[float], period: int) -> list[float]:
        alpha = 2.0 / (period + 1)
        result = [sum(values[:period]) / period]
        for value in values[period:]:
            result.append(alpha * value + (1 - alpha) * result[-1])
        return [float("nan")] * (period - 1) + result

    fast = ema(closes, 20)
    slow = ema(closes, 50)
    if not (fast[-2] <= slow[-2] and fast[-1] > slow[-1] and closes[-1] > fast[-1]):
        return None

    true_ranges = []
    for index in range(1, len(rows)):
        true_ranges.append(max(
            highs[index] - lows[index],
            abs(highs[index] - closes[index - 1]),
            abs(lows[index] - closes[index - 1]),
        ))
    if len(true_ranges) < 14:
        return None
    atr = sum(true_ranges[-14:]) / 14
    entry = closes[-1]
    if not atr or atr / entry > 0.08:
        return None
    stop = entry - 1.5 * atr
    target = entry + 3.0 * atr
    if stop <= 0:
        return None
    close_time = rows[-1].get("close_time")
    if close_time is None:
        return None
    candle_close_ms = int(close_time)
    timestamp = created_at or datetime.now(timezone.utc).isoformat()
    return {
        "signal_key": f"{exchange}:spot:{symbol}:{interval}:{STRATEGY}:{candle_close_ms}",
        "symbol": symbol,
        "exchange": exchange,
        "market": "spot",
        "interval": interval,
        "strategy": STRATEGY,
        "created_at": timestamp,
        "signal_candle_close_time": candle_close_ms,
        "entry_price": entry,
        "stop_price": stop,
        "target_price": target,
        "risk_reward": 2.0,
        "status": "open",
        "last_price": entry,
        "outcome": None,
        "closed_at": None,
        "exit_price": None,
        "exit_reason": None,
    }


def resolve_signal(signal: dict, candles: list[dict]) -> dict:
    """Resolve closed candles in order; if stop and target hit in one candle, stop wins."""
    result = dict(signal)
    if result.get("status") != "open":
        return result
    last_price = float(result.get("last_price") or result["entry_price"])
    for candle in sorted(candles, key=lambda row: int(row["open_time"])):
        close_time = candle.get("close_time")
        if close_time is None or int(close_time) <= int(result["signal_candle_close_time"]):
            continue
        high = float(candle["high"])
        low = float(candle["low"])
        open_price = float(candle["open"])
        close = float(candle["close"])
        stop = float(result["stop_price"])
        target = float(result["target_price"])
        if low <= stop:
            # Conservative handling of a gap through the stop.
            exit_price = min(open_price, stop)
            result.update({
                "status": "stopped",
                "outcome": "loss",
                "exit_price": exit_price,
                "closed_at": int(close_time),
                "exit_reason": "stop_loss",
                "last_price": close,
            })
            return result
        if high >= target:
            result.update({
                "status": "target_hit",
                "outcome": "win",
                "exit_price": target,
                "closed_at": int(close_time),
                "exit_reason": "take_profit",
                "last_price": close,
            })
            return result
        last_price = close
    result["last_price"] = last_price
    return result
