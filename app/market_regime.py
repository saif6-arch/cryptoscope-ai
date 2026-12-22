"""Rule-based market regime classification from confirmed OHLCV history.

This is descriptive market context, not a forecast or probability of profit.
"""
from __future__ import annotations

import math
import pandas as pd


def classify_market_regime(indicators: dict, frame: pd.DataFrame) -> dict:
    """Classify trend/range/volatility using EMA structure, ADX and ATR history."""
    required = ("price", "ema20", "ema50", "ema200", "adx14", "atr14")
    values = {}
    for key in required:
        try:
            value = float(indicators.get(key))
        except (TypeError, ValueError):
            value = math.nan
        values[key] = value
    method = "EMA20/50/200 structure, ADX(14), and rolling ATR(14) percentile."
    disclaimer = "Descriptive market context only; not a prediction or trading instruction."
    if frame is None or len(frame) < 220 or any(not math.isfinite(v) for v in values.values()):
        return {"regime":"insufficient_data","label":"Insufficient data","direction":"unknown",
                "trend_strength":None,"volatility":None,"volatility_percentile":None,
                "reasons":["At least 220 valid candles and complete EMA/ADX/ATR values are required."],
                "method":method,"disclaimer":disclaimer}
    price, atr = values["price"], values["atr14"]
    if price <= 0 or atr <= 0:
        return {"regime":"insufficient_data","label":"Insufficient data","direction":"unknown",
                "trend_strength":None,"volatility":None,"volatility_percentile":None,
                "reasons":["Price and ATR must be positive to classify the market."],
                "method":method,"disclaimer":disclaimer}
    true_range = pd.concat([frame["high"]-frame["low"],
        (frame["high"]-frame["close"].shift()).abs(),
        (frame["low"]-frame["close"].shift()).abs()],axis=1).max(axis=1)
    atr_history = true_range.ewm(alpha=1/14,adjust=False,min_periods=14).mean()
    atr_percent = (atr_history/frame["close"].replace(0,float("nan"))*100).dropna().tail(100)
    current_volatility = atr/price*100
    if len(atr_percent) < 30:
        return {"regime":"insufficient_data","label":"Insufficient data","direction":"unknown",
                "trend_strength":None,"volatility":round(current_volatility,3),"volatility_percentile":None,
                "reasons":["Not enough valid ATR history to compare current volatility."],
                "method":method,"disclaimer":disclaimer}
    lower_rank = float((atr_percent < current_volatility).mean())
    equal_rank = float((atr_percent == current_volatility).mean())
    percentile = (lower_rank + 0.5 * equal_rank) * 100
    typical_volatility = float(atr_percent.median())
    adx = values["adx14"]
    bullish = price > values["ema20"] > values["ema50"] > values["ema200"]
    bearish = price < values["ema20"] < values["ema50"] < values["ema200"]
    if percentile >= 90 and current_volatility >= typical_volatility * 1.2:
        regime,label = "high_volatility","High volatility"
        direction = "bullish" if bullish else "bearish" if bearish else "mixed"
        reasons = [f"Current ATR is in the {percentile:.0f}th percentile of its recent 100-candle history.",
                   f"ADX(14) is {adx:.1f}; volatility is elevated regardless of direction."]
    elif adx >= 25 and bullish:
        regime,label,direction = "bullish_trend","Bullish trend","bullish"
        reasons = ["Price and EMA20/50/200 are aligned upward.",f"ADX(14) is {adx:.1f}, indicating an established trend."]
    elif adx >= 25 and bearish:
        regime,label,direction = "bearish_trend","Bearish trend","bearish"
        reasons = ["Price and EMA20/50/200 are aligned downward.",f"ADX(14) is {adx:.1f}, indicating an established trend."]
    elif adx <= 18 and not bullish and not bearish:
        regime,label,direction = "ranging","Range-bound","neutral"
        reasons = ["ADX(14) is low, indicating limited directional trend strength.",
                   "EMA structure is not aligned in one direction."]
    else:
        regime,label = "transition","Transition / mixed"
        direction = "bullish" if bullish else "bearish" if bearish else "mixed"
        if bullish and adx < 25:
            reasons = ["Early bullish alignment; ADX(14) is below 25, so trend strength is not yet confirmed.",f"ADX(14) is {adx:.1f}."]
        else:
            reasons = ["Trend strength or moving-average alignment is not decisive.",f"ADX(14) is {adx:.1f}."]
    return {"regime":regime,"label":label,"direction":direction,
            "trend_strength":round(adx,2),"volatility":round(current_volatility,3),
            "volatility_percentile":round(percentile,1),"reasons":reasons,
            "method":method+" over up to 100 candles.",
            "disclaimer":"Descriptive market context only; regimes can change quickly and are not trading instructions."}
