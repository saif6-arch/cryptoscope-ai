"""Canonical EMA direction shared by strategy scoring and trade plans."""

from __future__ import annotations

import math


def _finite_number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def ema_trend_direction(price, ema20, ema50, ema200=None):
    """Return a confirmed direction only when price and available EMAs agree."""
    price = _finite_number(price)
    ema20 = _finite_number(ema20)
    ema50 = _finite_number(ema50)
    ema200 = _finite_number(ema200)

    if price is None or price <= 0 or ema20 is None or ema50 is None:
        return "Unknown"

    bullish = ema20 > ema50 and price >= ema20
    bearish = ema20 < ema50 and price <= ema20

    if ema200 is not None:
        bullish = bullish and price > ema200
        bearish = bearish and price < ema200

    if bullish:
        return "Bullish"
    if bearish:
        return "Bearish"
    return "Neutral"
