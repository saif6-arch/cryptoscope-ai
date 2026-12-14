"""Explainable multi-factor market intelligence (not a prediction model)."""


def _number(value):
    return float(value) if value is not None else None


def analyze(indicators: dict, frame, symbol: str, interval: str, market: str) -> dict:
    price = float(indicators["price"])
    ema20, ema50, ema200 = (_number(indicators.get(key)) for key in ("ema20", "ema50", "ema200"))
    rsi_value = _number(indicators.get("rsi14"))
    macd, macd_signal = (_number(indicators.get(key)) for key in ("macd", "macd_signal"))
    volume_ratio = _number(indicators.get("volume_ratio"))
    adx = _number(indicators.get("adx14"))
    atr = _number(indicators.get("atr14")) or price * 0.01
    atr_pct = atr / price * 100 if price else 0.0

    # Each pillar is normalized to a 0–100 directional contribution.
    trend = 50.0
    if ema20 is not None and ema50 is not None:
        trend += 22 if price > ema20 > ema50 else -22 if price < ema20 < ema50 else 10 if price > ema20 else -10
    if ema200 is not None:
        trend += 12 if price > ema200 else -12
    if adx is not None and adx >= 25:
        trend += 8 if (ema20 is not None and ema50 is not None and ema20 > ema50) else -8 if (ema20 is not None and ema50 is not None and ema20 < ema50) else 0
    trend = max(0, min(100, trend))

    momentum = 50.0
    if rsi_value is not None:
        momentum += 15 if 52 <= rsi_value <= 68 else -12 if rsi_value >= 75 else 5 if rsi_value < 30 else -12 if rsi_value < 45 else 0
    if macd is not None and macd_signal is not None:
        momentum += 18 if macd > macd_signal else -18
    momentum = max(0, min(100, momentum))

    volume = 50.0
    if volume_ratio is not None:
        volume += 20 if volume_ratio >= 1.5 else 8 if volume_ratio >= 1.1 else -12 if volume_ratio < 0.65 else 0
    volume = max(0, min(100, volume))

    volatility = 50.0
    if atr_pct > 5:
        volatility = 20
    elif atr_pct > 3:
        volatility = 35
    elif atr_pct < 0.7:
        volatility = 65
    else:
        volatility = 55

    recent = frame.tail(50)
    support = float(recent.low.min())
    resistance = float(recent.high.max())
    width = resistance - support
    range_position = ((price - support) / width * 100) if width > 0 else 50.0
    structure = 50.0
    if range_position >= 75:
        structure += 15
    elif range_position <= 25:
        structure -= 15
    # Recent swing progression provides directional context, not a breakout claim.
    first_half, second_half = frame.iloc[-50:-25], frame.iloc[-25:]
    if len(first_half) and len(second_half):
        if float(second_half.high.max()) > float(first_half.high.max()) and float(second_half.low.min()) > float(first_half.low.min()):
            structure += 15
        elif float(second_half.high.max()) < float(first_half.high.max()) and float(second_half.low.min()) < float(first_half.low.min()):
            structure -= 15
    structure = max(0, min(100, structure))

    weights = {"trend": 0.35, "momentum": 0.25, "volume": 0.15, "volatility": 0.10, "structure": 0.15}
    components = {"trend": round(trend), "momentum": round(momentum), "volume": round(volume),
                  "volatility": round(volatility), "structure": round(structure)}
    score = int(round(sum(components[key] * weight for key, weight in weights.items())))
    bias = "Bullish" if score >= 60 else "Bearish" if score <= 40 else "Neutral"

    reasons = []
    if ema20 is not None and ema50 is not None:
        reasons.append("Short-term trend is aligned bullish." if price > ema20 > ema50 else
                       "Short-term trend is aligned bearish." if price < ema20 < ema50 else
                       "Short-term trend is mixed around EMA20/EMA50.")
    if ema200 is not None:
        reasons.append("Price is above the long-term EMA200." if price > ema200 else "Price is below the long-term EMA200.")
    if rsi_value is not None:
        reasons.append(f"RSI(14) is {rsi_value:.1f}; momentum is {'strong' if rsi_value >= 60 else 'weak' if rsi_value < 45 else 'mixed'}.")
    if adx is not None:
        reasons.append(f"ADX(14) is {adx:.1f}; trend strength is {'strong' if adx >= 25 else 'weak or developing'}.")
    if volume_ratio is not None:
        reasons.append(f"Volume is {volume_ratio:.2f}x its 20-candle average.")
    reasons.append(f"Price is {range_position:.0f}% through the recent 50-candle range.")
    reasons.append(f"ATR volatility is {atr_pct:.2f}% of price.")

    risk = "High" if atr_pct > 4 else "Moderate" if atr_pct > 2 else "Lower"
    if market == "futures":
        risk = "Elevated Futures risk — leverage/liquidation not modeled"

    # Additional decision-support layer. This does not alter the established
    # technical score or its weights; it describes agreement, regime and risk.
    # Only directional pillars vote on direction. Volume measures participation,
    # while volatility describes risk; neither is inherently bullish or bearish.
    directional_keys = ("trend", "momentum", "structure")
    directional = {key: components[key] for key in directional_keys}
    bullish_votes = sum(value >= 55 for value in directional.values())
    bearish_votes = sum(value <= 45 for value in directional.values())
    aligned_votes = max(bullish_votes, bearish_votes)
    agreement = round((aligned_votes / len(directional)) * 100)
    if agreement >= 80:
        signal_quality = "High alignment"
    elif agreement >= 60:
        signal_quality = "Moderate alignment"
    else:
        signal_quality = "Mixed signals"
    dominant_direction = "Bullish" if bullish_votes > bearish_votes else "Bearish" if bearish_votes > bullish_votes else "Mixed"

    if atr_pct >= 4:
        regime = "High volatility"
    elif adx is not None and adx >= 25:
        regime = "Trending"
    elif adx is not None and adx < 18:
        regime = "Range-bound / weak trend"
    else:
        regime = "Transitional"

    stop_distance = 1.5 * atr
    target_distance = 2.0 * atr
    risk_metrics = {
        "atr_percent": round(atr_pct, 3),
        "reference_stop_distance": round(stop_distance, 8),
        "reference_upside_level": round(price + target_distance, 8),
        "reference_downside_level": round(price - target_distance, 8),
        "reference_reward_to_risk": round(target_distance / stop_distance, 2) if stop_distance > 0 else None,
        "method": "Illustrative ATR distances only; not personalized stop-loss or take-profit instructions.",
    }

    candles = [{"time": int(row.open_time // 1000), "open": float(row.open), "high": float(row.high),
                "low": float(row.low), "close": float(row.close)}
               for row in frame.tail(180).itertuples()]
    return {
        "symbol": symbol, "interval": interval, "market": market, "bias": bias, "score": score,
        "risk": risk, "indicators": indicators, "support": support, "resistance": resistance,
        "scenarios": {"upside_reference": round(price + 1.5 * atr, 8),
                      "downside_reference": round(price - 1.5 * atr, 8)},
        "market_context": {"atr_percent": round(atr_pct, 3), "range_position": round(range_position, 1),
                           "trend_strength": "Strong" if (adx or 0) >= 25 else "Developing",
                           "range_high": resistance, "range_low": support},
        "score_breakdown": {"components": components, "weights": weights,
                            "method": "Weighted technical confluence; component values are directional context, not probabilities."},
        "signal_quality": {
            "label": signal_quality,
            "agreement_percent": agreement,
            "dominant_direction": dominant_direction,
            "bullish_components": bullish_votes,
            "bearish_components": bearish_votes,
            "components_evaluated": len(directional),
            "directional_components": list(directional_keys),
            "context_only_components": ["volume", "volatility"],
            "meaning": "Measures agreement among trend, momentum, and structure only. Volume is participation context and volatility is risk context; this is not a probability of success.",
        },
        "regime_analysis": {
            "regime": regime,
            "adx14": round(adx, 2) if adx is not None else None,
            "atr_percent": round(atr_pct, 3),
            "range_position": round(range_position, 1),
        },
        "risk_metrics": risk_metrics,
        "reasons": reasons,
        "explanation": f"{symbol} has a {bias.lower()} multi-factor technical bias ({score}/100). This is not a probability of profit.",
        "candles": candles,
        "disclaimer": "Educational analysis only, not investment advice. No outcome is guaranteed. Technical scores are not probabilities.",
    }
