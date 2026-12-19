"""Rule-based multi-timeframe directional context from confirmed venue candles."""

from __future__ import annotations

import math


TIMEFRAMES = ("1h", "4h", "1d")


def classify_timeframe(indicators: dict) -> dict:
    """Classify EMA alignment without converting it into a trade recommendation."""
    price = indicators.get("price")
    ema20 = indicators.get("ema20")
    ema50 = indicators.get("ema50")
    ema200 = indicators.get("ema200")
    required = (price, ema20, ema50, ema200)
    try:
        values = tuple(float(value) for value in required)
    except (TypeError, ValueError):
        values = ()
    if len(values) != 4 or any(not math.isfinite(value) or value <= 0 for value in values):
        return {
            "status": "insufficient_data",
            "direction": "Unknown",
            "price": price,
            "ema20": ema20,
            "ema50": ema50,
            "ema200": ema200,
            "rsi14": indicators.get("rsi14"),
            "adx14": indicators.get("adx14"),
        }
    price_value, fast, medium, slow = values
    direction = (
        "Bullish" if price_value > fast > medium > slow else
        "Bearish" if price_value < fast < medium < slow else
        "Neutral"
    )
    return {
        "status": "available",
        "direction": direction,
        "price": price_value,
        "ema20": fast,
        "ema50": medium,
        "ema200": slow,
        "rsi14": indicators.get("rsi14"),
        "adx14": indicators.get("adx14"),
    }


def summarize_timeframes(rows: dict[str, dict]) -> dict:
    """Summarize available classifications without implying full alignment when data is missing."""
    normalized = {timeframe: rows.get(timeframe) or {
        "status": "unavailable", "direction": "Unknown"
    } for timeframe in TIMEFRAMES}
    available = [
        item["direction"] for item in normalized.values()
        if item.get("status") == "available" and item.get("direction") in {"Bullish", "Bearish", "Neutral"}
    ]
    bullish = available.count("Bullish")
    bearish = available.count("Bearish")
    neutral = available.count("Neutral")
    complete = len(available) == len(TIMEFRAMES)
    if not available:
        alignment = "unavailable"
        assessment = "Unknown"
    elif bullish and bearish:
        alignment = "conflicted"
        assessment = "Mixed"
    elif not complete:
        alignment = "partial"
        assessment = "Mixed"
    elif bullish == len(TIMEFRAMES):
        alignment = "aligned_bullish"
        assessment = "Bullish"
    elif bearish == len(TIMEFRAMES):
        alignment = "aligned_bearish"
        assessment = "Bearish"
    elif neutral == len(TIMEFRAMES):
        alignment = "neutral"
        assessment = "Neutral"
    else:
        alignment = "partial"
        assessment = "Mixed"
    return {
        "timeframes": normalized,
        "available_count": len(available),
        "expected_count": len(TIMEFRAMES),
        "bullish_count": bullish,
        "bearish_count": bearish,
        "neutral_count": neutral,
        "alignment": alignment,
        "assessment": assessment,
        "method": "EMA20/EMA50/EMA200 alignment and price position on completed venue candles; descriptive context only.",
        "disclaimer": "Multi-timeframe alignment is not a probability of profit or a buy/sell recommendation.",
    }
