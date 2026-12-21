"""Explainable multi-factor market intelligence (not a prediction model)."""


def _number(value):
    return float(value) if value is not None else None



def build_trade_plan(indicators: dict, frame, market: str, interval: str) -> dict:
    """Build a market-data-backed scenario from the last close, swing levels and ATR."""
    price = _number(indicators.get("price"))
    atr = _number(indicators.get("atr14"))
    ema20 = _number(indicators.get("ema20"))
    ema50 = _number(indicators.get("ema50"))
    ema200 = _number(indicators.get("ema200"))
    volume_ratio = _number(indicators.get("volume_ratio"))

    def empty_plan(status, direction, reason, support=None, resistance=None, swing_low=None, swing_high=None):
        return {
            "status": status,
            "direction": direction,
            "reason": reason,
            "last_close": round(price, 8) if price is not None else None,
            "support": round(support, 8) if support is not None else None,
            "resistance": round(resistance, 8) if resistance is not None else None,
            "swing_low": round(swing_low, 8) if swing_low is not None else None,
            "swing_high": round(swing_high, 8) if swing_high is not None else None,
            "atr": round(atr, 8) if atr is not None else None,
            "entry_low": None,
            "entry_high": None,
            "entry": None,
            "stop_loss": None,
            "take_profit_1": None,
            "take_profit_2": None,
            "risk_distance": None,
            "risk_reward_1": None,
            "risk_reward_2": None,
            "volume_ratio": round(volume_ratio, 3) if volume_ratio is not None else None,
            "activation_conditions": [],
            "market": market,
            "interval": interval,
            "disclaimer": "Analytical scenario only; not a recommendation or instruction. No orders are executed.",
        }

    if price is None or price <= 0 or atr is None or atr <= 0 or frame is None or len(frame) < 30:
        plan = empty_plan(
            "insufficient_data",
            "Unknown",
            "Not enough valid price, completed candles or volatility data to build a trade plan.",
        )
        plan["activation_conditions"] = [
            "At least 30 valid candles are required.",
            "A positive last close and ATR value are required.",
            "Wait for a completed candle before reassessing the setup.",
        ]
        return plan

    recent = frame.tail(120).reset_index(drop=True)
    lows, highs = [], []
    for i in range(2, len(recent) - 2):
        low = float(recent.iloc[i].low)
        high = float(recent.iloc[i].high)
        if (
            low <= float(recent.iloc[i - 1].low)
            and low <= float(recent.iloc[i - 2].low)
            and low < float(recent.iloc[i + 1].low)
            and low < float(recent.iloc[i + 2].low)
            and low < price
        ):
            lows.append(low)
        if (
            high >= float(recent.iloc[i - 1].high)
            and high >= float(recent.iloc[i - 2].high)
            and high > float(recent.iloc[i + 1].high)
            and high > float(recent.iloc[i + 2].high)
            and high > price
        ):
            highs.append(high)

    swing_low = max(lows) if lows else float(recent["low"].min())
    swing_high = min(highs) if highs else float(recent["high"].max())
    support = swing_low
    resistance = swing_high

    bullish = ema20 is not None and ema50 is not None and price > ema20 > ema50
    bearish = ema20 is not None and ema50 is not None and price < ema20 < ema50
    if ema200 is not None:
        bullish = bullish and price > ema200
        bearish = bearish and price < ema200
    direction = "Bullish" if bullish else "Bearish" if bearish else "Neutral"

    if direction == "Neutral" or (direction == "Bearish" and market != "futures"):
        reason = (
            "Bearish conditions are present, but this plan does not create short entries for Spot."
            if direction == "Bearish"
            else "Directional trend is not sufficiently aligned for a complete setup."
        )
        plan = empty_plan("no_setup", direction, reason, support, resistance, swing_low, swing_high)
        plan["activation_conditions"] = (
            [
                "For Spot, wait until price is above EMA20 and EMA20 is above EMA50.",
                "If EMA200 is available, price must also remain above EMA200.",
                "Wait for a completed candle and volume confirmation.",
            ]
            if market == "spot"
            else [
                "Wait for EMA20/EMA50 alignment in one direction.",
                "If EMA200 is available, price must confirm the same direction.",
                "Wait for a completed candle and volume confirmation.",
            ]
        )
        return plan

    is_long = direction == "Bullish"
    level = support if is_long else resistance
    entry = level + (0.15 * atr if is_long else -0.15 * atr)
    stop = level - (0.85 * atr if is_long else -0.85 * atr)
    risk = abs(entry - stop)
    if not risk or risk <= 0:
        plan = empty_plan(
            "no_setup", direction, "A valid risk distance could not be calculated.",
            support, resistance, swing_low, swing_high,
        )
        plan["activation_conditions"] = [
            "Wait until a valid swing level and positive ATR produce a non-zero stop distance."
        ]
        return plan

    sign = 1 if is_long else -1
    target1 = entry + sign * risk * 1.5
    target2 = entry + sign * risk * 2.5
    entry_low, entry_high = sorted((entry - 0.2 * atr, entry + 0.2 * atr))
    near_entry = entry_low <= price <= entry_high or abs(price - entry) <= 0.5 * atr
    volume_ok = volume_ratio is not None and volume_ratio >= 0.8
    ready = near_entry and volume_ok
    status = "entry_zone" if ready else "wait_for_entry"
    reason = (
        "Price is inside the calculated entry area and volume confirmation is present."
        if ready
        else "The setup is not active: wait for the entry area and volume confirmation."
    )
    activation_conditions = [
        f"Price must trade inside {entry_low:.8g}–{entry_high:.8g}.",
        "Volume ratio must be at least 0.8.",
        "EMA direction must remain aligned on the selected timeframe.",
        "Reassess using a completed candle; do not chase price.",
    ]
    return {
        "status": status,
        "direction": direction,
        "reason": reason,
        "last_close": round(price, 8),
        "support": round(support, 8),
        "resistance": round(resistance, 8),
        "swing_low": round(swing_low, 8),
        "swing_high": round(swing_high, 8),
        "atr": round(atr, 8),
        "entry_low": round(entry_low, 8),
        "entry_high": round(entry_high, 8),
        "entry": round(entry, 8),
        "stop_loss": round(stop, 8),
        "take_profit_1": round(target1, 8),
        "take_profit_2": round(target2, 8),
        "risk_distance": round(risk, 8),
        "risk_reward_1": round(abs(target1 - entry) / risk, 3),
        "risk_reward_2": round(abs(target2 - entry) / risk, 3),
        "volume_ratio": round(volume_ratio, 3) if volume_ratio is not None else None,
        "activation_conditions": activation_conditions,
        "market": market,
        "interval": interval,
        "method": "Last candle close, nearest confirmed swing levels and ATR-based risk distance.",
        "disclaimer": "Analytical scenario only; not a recommendation or instruction. No orders are executed.",
    }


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
    directional = [value for value in components.values() if value >= 55 or value <= 45]
    bullish_votes = sum(value >= 55 for value in directional)
    bearish_votes = sum(value <= 45 for value in directional)
    aligned_votes = max(bullish_votes, bearish_votes)
    agreement = round((aligned_votes / len(components)) * 100)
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

    # Keep the full validated history returned by the provider; the chart controls its initial zoom.
    candles = [{"time": int(row.open_time // 1000), "open": float(row.open), "high": float(row.high),
                "low": float(row.low), "close": float(row.close)}
               for row in frame.itertuples()]
    return {
        "symbol": symbol, "interval": interval, "market": market, "bias": bias, "score": score,
        "trade_plan": build_trade_plan(indicators, frame, market, interval),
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
            "components_evaluated": len(components),
            "meaning": "Measures agreement among technical components; it is not a probability of success.",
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
