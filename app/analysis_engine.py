"""Explainable multi-factor market intelligence (not a prediction model)."""

import math

from .trend import ema_trend_direction


def _number(value):
    return float(value) if value is not None else None



def build_trade_plan(indicators: dict, frame, market: str, interval: str) -> dict:
    """Build an explainable active signal or a scored watchlist scenario from completed market data."""
    price = _number(indicators.get("price"))
    atr = _number(indicators.get("atr14"))
    ema20 = _number(indicators.get("ema20"))
    ema50 = _number(indicators.get("ema50"))
    ema200 = _number(indicators.get("ema200"))
    rsi = _number(indicators.get("rsi14"))
    adx = _number(indicators.get("adx14"))
    volume_ratio = _number(indicators.get("volume_ratio"))

    def empty_plan(status, direction, reason, support=None, resistance=None):
        return {
            "status": status, "direction": direction, "reason": reason,
            "last_close": round(price, 8) if price is not None else None,
            "support": round(support, 8) if support is not None else None,
            "resistance": round(resistance, 8) if resistance is not None else None,
            "swing_low": round(support, 8) if support is not None else None,
            "swing_high": round(resistance, 8) if resistance is not None else None,
            "atr": round(atr, 8) if atr is not None else None,
            "entry_low": None, "entry_high": None, "entry": None,
            "stop_loss": None, "take_profit_1": None, "take_profit_2": None,
            "risk_distance": None, "risk_reward_1": None, "risk_reward_2": None,
            "volume_ratio": round(volume_ratio, 3) if volume_ratio is not None else None,
            "confidence": 0, "activation_conditions": [],
            "market_state": "range" if direction == "Neutral" else ("trend" if direction in {"Bullish", "Bearish"} else "unknown"),
            "reason_codes": ["completed_candles_required", "levels_withheld"],
            "reason_trace": [reason],
            "reason_fingerprint": "v1:completed_candles_required,levels_withheld",
            "liquidity_clusters": {"support_swings": 0, "resistance_swings": 0},
            "market": market, "interval": interval,
            "disclaimer": "Analytical scenario only; not a recommendation or instruction. No orders are executed.",
        }

    if price is None or price <= 0 or atr is None or atr <= 0 or frame is None or len(frame) < 30:
        plan = empty_plan("insufficient_data", "Unknown",
            "Not enough valid price, completed candles or volatility data to build a trade plan.")
        plan["activation_conditions"] = [
            "At least 30 completed candles, a positive close and a valid ATR are required.",
            "Wait for the next completed candle before reassessing the setup.",
        ]
        return plan

    recent = frame.tail(120).reset_index(drop=True)
    lows, highs = [], []
    low_volumes, high_volumes = [], []
    for i in range(2, len(recent) - 2):
        low, high = float(recent.iloc[i].low), float(recent.iloc[i].high)
        if low <= float(recent.iloc[i-1].low) and low <= float(recent.iloc[i-2].low) and low < float(recent.iloc[i+1].low) and low < float(recent.iloc[i+2].low) and low < price:
            lows.append(low)
            low_volumes.append(max(0.0, float(recent.iloc[i].volume)))
        if high >= float(recent.iloc[i-1].high) and high >= float(recent.iloc[i-2].high) and high > float(recent.iloc[i+1].high) and high > float(recent.iloc[i+2].high) and high > price:
            highs.append(high)
            high_volumes.append(max(0.0, float(recent.iloc[i].volume)))
# Only classify confirmed pivots on the correct side of the reference close.
    # Never promote an arbitrary window extreme into support/resistance when
    # no confirmed pivot exists; absence of evidence must remain unavailable.
    support = max(lows) if lows else None
    resistance = min(highs) if highs else None
    last = recent.iloc[-1]
    previous = recent.iloc[-2]
    candle_bull = float(last.close) > float(last.open) and float(last.close) >= float(previous.close)
    candle_bear = float(last.close) < float(last.open) and float(last.close) <= float(previous.close)

    direction = ema_trend_direction(price, ema20, ema50, ema200)
    if support is None or resistance is None:
        plan = empty_plan(
            "no_setup", direction,
            "No confirmed swing pivot is available on both sides of the reference price; support/resistance and execution levels are withheld.",
            support, resistance
        )
        plan["activation_conditions"] = [
            "Wait for confirmed swing pivots below and above the latest completed-candle close.",
            "Do not infer support or resistance from an unconfirmed window extreme."
        ]
        return plan

    trend_up = direction == "Bullish"
    trend_down = direction == "Bearish"

    # Explicitly suppress execution levels in a compressed, low-trend regime.
    ema_spread = abs(ema20 - ema50) if ema20 is not None and ema50 is not None else None
    if adx is not None and adx < 14 and ema_spread is not None and ema_spread <= 0.25 * atr:
        # Keep the executable trade locked, but expose conditional observation
        # scenarios from confirmed swing pivots and the current ATR only.
        support_level = min(price - 0.25 * atr, max(support, price - 2.0 * atr))
        resistance_level = max(price + 0.25 * atr, min(resistance, price + 2.0 * atr))
        breakout = resistance_level + 0.10 * atr
        breakdown = support_level - 0.10 * atr
        scenarios = {
            "bullish_breakout": {
                "activation": round(breakout, 8),
                "invalidation": round(resistance_level - 0.50 * atr, 8),
                "take_profit_1": round(breakout + 1.00 * atr, 8),
                "take_profit_2": round(breakout + 2.00 * atr, 8),
            },
            "bearish_breakdown": {
                "activation": round(breakdown, 8),
                "invalidation": round(support_level + 0.50 * atr, 8),
                "take_profit_1": round(breakdown - 1.00 * atr, 8),
                "take_profit_2": round(breakdown - 2.00 * atr, 8),
            },
        }
        # Do not publish a negative/zero downside target for unusually small assets.
        if min(scenarios["bearish_breakdown"].values()) <= 0:
            scenarios["bearish_breakdown"] = None
        plan = empty_plan("no_trade_zone", "Neutral",
            "ADX is below 14 and EMA20/EMA50 are compressed within 0.25 ATR; directional evidence is conflicting or insufficient.",
            support_level, resistance_level)
        plan["market_state"] = "range"
        plan["conditional_scenarios"] = scenarios
        plan["reason_codes"] = ["low_adx_range", "compressed_ema_spread", "execution_levels_blocked", "atr_watch_scenarios"]
        plan["reason_trace"] = [
            f"ADX(14)={adx:.2f} is below the 14 trend threshold.",
            f"EMA20/EMA50 spread={ema_spread:.8g} is no more than 0.25 ATR.",
            f"Watch-only levels use confirmed swing support={support_level:.8g}, resistance={resistance_level:.8g}, ATR(14)={atr:.8g}.",
            "No active entry, stop or target is issued while the market is classified as a range."
        ]
        plan["reason_fingerprint"] = "v1:" + ",".join(sorted(plan["reason_codes"]))
        return plan
    if trend_up:
        is_long = True
    elif trend_down:
        if market == "spot":
            plan = empty_plan("no_setup", direction, "Spot trading does not support short execution; bearish EMA alignment blocks long levels.", support, resistance)
            plan["activation_conditions"] = ["Wait for EMA20 to move above EMA50 and for a completed bullish candle."]
            return plan
        is_long = False
    else:
        plan = empty_plan(
            "no_setup", direction,
            "Price and EMA20/EMA50/EMA200 are not aligned; wait for a confirmed directional setup.",
            support, resistance
        )
        plan["activation_conditions"] = [
            "Wait for price, EMA20 and EMA50 to align, with price on the confirming side of EMA200 when available."
        ]
        return plan

    # Bound reference levels to the recent market structure around the live close.
    # This prevents remote historical extrema (and malformed values) from leaking
    # into an otherwise current plan.
    support = min(price - 0.25 * atr, max(support, price - 2.0 * atr))
    resistance = max(price + 0.25 * atr, min(resistance, price + 2.0 * atr))
    entry_floor = support + 0.20 * atr
    entry_ceiling = resistance - 0.20 * atr
    if entry_floor >= entry_ceiling:
        plan = empty_plan("no_setup", direction, "Recent support and resistance do not leave a valid entry area.", support, resistance)
        plan["activation_conditions"] = ["Wait for a wider, confirmed support/resistance range before calculating levels."]
        return plan
    reference_entry = ema20 if ema20 is not None else (entry_floor + entry_ceiling) / 2
    entry = min(entry_ceiling, max(entry_floor, reference_entry))
    if is_long:
        stop = support - 0.10 * atr
        target1, target2 = resistance + 0.25 * atr, resistance + 1.00 * atr
    else:
        stop = resistance + 0.10 * atr
        target1, target2 = support - 0.25 * atr, support - 1.00 * atr
    risk = abs(entry - stop)
    ordered_levels = (stop < support < entry < resistance < target1 < target2) if is_long else (stop > resistance > entry > support > target1 > target2)
    if not ordered_levels or stop <= 0 or risk <= 0:
        plan = empty_plan("INVALID_DATA", direction, "Strict trade-plan level ordering failed; execution levels are blocked.", support, resistance)
        plan["activation_conditions"] = ["Wait for a fresh completed candle and a strictly ordered level structure."]
        return plan
    entry_low, entry_high = sorted((entry - 0.10 * atr, entry + 0.10 * atr))
    near_entry = entry_low <= price <= entry_high
    ema_aligned = trend_up if is_long else trend_down
    rsi_ok = rsi is not None and (48 <= rsi <= 68 if is_long else 32 <= rsi <= 52)
    volume_ok = volume_ratio is not None and volume_ratio >= 0.8
    adx_ok = adx is not None and adx >= 18
    candle_ok = candle_bull if is_long else candle_bear
    confidence = 0
    confidence += 30 if ema_aligned else (15 if (ema20 is not None and ((price >= ema20) if is_long else (price <= ema20))) else 0)
    confidence += 15 if ema200 is not None and ((price > ema200) if is_long else (price < ema200)) else (7 if ema200 is None else 0)
    confidence += 15 if rsi_ok else (7 if rsi is not None and (40 <= rsi <= 72 if is_long else 28 <= rsi <= 60) else 0)
    confidence += 15 if near_entry else max(0, 10 - int(min(abs(price-entry) / atr, 10)))
    confidence += 10 if adx_ok else (5 if adx is not None and adx >= 14 else 0)
    confidence += 10 if volume_ok else (4 if volume_ratio is not None and volume_ratio >= 0.5 else 0)
    confidence += 5 if candle_ok else 0
    confidence = min(100, confidence)

    activation_checks = {
        "trend_alignment": bool(ema_aligned),
        "rsi": bool(rsi_ok),
        "volume": bool(volume_ok),
        "adx": bool(adx_ok),
        "completed_candle": bool(candle_ok),
        "entry_zone": bool(near_entry),
    }
    activation_missing = [key for key, passed in activation_checks.items() if not passed]
    active = not activation_missing
    status = "active_signal" if active else "watchlist_candidate"
    reason = ("All strict trend, momentum, volatility, volume and completed-candle conditions are aligned."
              if active else "Watchlist setup: levels are estimated from current swings and ATR; wait for the listed confirmation.")
    conditions = [
        "A completed candle must confirm the proposed direction.",
        "EMA20/EMA50 trend alignment and EMA200 context must support the direction.",
        "RSI must be between 48 and 68 for a long, or 32 and 52 for a short.",
        "ADX must be at least 18 and volume ratio must be at least 0.8.",
        "Price must trade inside the estimated entry zone; do not chase price.",
    ]
    support_cluster = sum(abs(level - support) <= 0.35 * atr for level in lows)
    resistance_cluster = sum(abs(level - resistance) <= 0.35 * atr for level in highs)
    support_cluster_volume = sum(volume for level, volume in zip(lows, low_volumes) if abs(level - support) <= 0.35 * atr)
    resistance_cluster_volume = sum(volume for level, volume in zip(highs, high_volumes) if abs(level - resistance) <= 0.35 * atr)
    reason_codes = [
        "ema_trend_aligned" if ema_aligned else "ema_trend_partial",
        "support_swing_confirmed", "resistance_swing_confirmed", "atr_stop_and_targets",
        "entry_zone_calculated", "volume_confirmed" if volume_ok else "volume_not_confirmed",
        "rsi_confirmed" if rsi_ok else "rsi_not_confirmed",
        "adx_confirmed" if adx_ok else "adx_not_confirmed",
        "completed_candle_confirmed" if candle_ok else "completed_candle_not_confirmed",
        "support_liquidity_cluster" if support_cluster >= 2 else "support_single_swing",
        "resistance_liquidity_cluster" if resistance_cluster >= 2 else "resistance_single_swing",
    ]
    reason_trace = [
        f"EMA trend: {direction}; EMA20={ema20:.8g}, EMA50={ema50:.8g}, EMA200={ema200:.8g}" if ema200 is not None else f"EMA trend: {direction}; EMA200 unavailable.",
        f"Confirmed swing support={support:.8g} ({support_cluster} nearby swing points; pivot volume={support_cluster_volume:.8g}); resistance={resistance:.8g} ({resistance_cluster} nearby swing points; pivot volume={resistance_cluster_volume:.8g}).",
        f"ATR(14)={atr:.8g}; stop and targets are offset from confirmed structure using ATR.",
        f"RSI(14)={'confirmed' if rsi_ok else 'not confirmed'}; ADX(14)={'confirmed' if adx_ok else 'not confirmed'}; volume ratio={'confirmed' if volume_ok else 'not confirmed'}.",
        f"Last completed candle direction={'confirmed' if candle_ok else 'not confirmed'}; entry-zone proximity={'inside' if near_entry else 'outside'}.",
    ]
    return {
        "status": status, "direction": direction, "reason": reason,
        "last_close": round(price, 8), "support": round(support, 8),
        "resistance": round(resistance, 8), "swing_low": None,
        "swing_high": None, "atr": round(atr, 8),
        "entry_low": round(entry_low, 8), "entry_high": round(entry_high, 8),
        "entry": round(entry, 8), "stop_loss": round(stop, 8),
        "take_profit_1": round(target1, 8), "take_profit_2": round(target2, 8),
        "risk_distance": round(risk, 8),
        "risk_reward_1": round(abs(target1-entry)/risk, 3),
        "risk_reward_2": round(abs(target2-entry)/risk, 3),
        "volume_ratio": round(volume_ratio, 3) if volume_ratio is not None else None,
        "confidence": confidence, "activation_conditions": conditions,
        "market_state": "trend", "reason_codes": reason_codes, "reason_trace": reason_trace,
        "reason_fingerprint": "v1:" + ",".join(sorted(reason_codes)),
        "liquidity_clusters": {"support_swings": support_cluster, "resistance_swings": resistance_cluster,
                              "support_pivot_volume": round(support_cluster_volume, 8),
                              "resistance_pivot_volume": round(resistance_cluster_volume, 8)},
        "activation_checks": activation_checks, "activation_missing": activation_missing,
        "activation_values": {"rsi": round(rsi, 2) if rsi is not None else None,
            "adx": round(adx, 2) if adx is not None else None,
            "volume_ratio": round(volume_ratio, 3) if volume_ratio is not None else None,
            "entry_zone": bool(near_entry)},
        "market": market, "interval": interval,
        "method": "Completed candles, EMA trend, RSI, ADX, volume, confirmed swing support/resistance and ATR.",
        "disclaimer": "Analytical scenario only; not a recommendation or instruction. Levels are estimates, not guaranteed. No orders are executed.",
    }



def apply_live_price_to_trade_plan(plan: dict, live_price: float, completed_close: float) -> dict:
    """Keep candle-close invalidation separate from live-quote entry-zone status."""
    updated = invalidate_trade_plan_for_live_price(plan, completed_close)
    if not isinstance(updated, dict):
        return updated
    try:
        quote = float(live_price)
    except (TypeError, ValueError):
        return updated
    if not math.isfinite(quote) or quote <= 0:
        return updated
    result = dict(updated)
    result["live_price"] = round(quote, 8)
    if result.get("status") == "expired_setup":
        result["entry_zone_status"] = "expired"
        return result
    try:
        low, high = float(result["entry_low"]), float(result["entry_high"])
    except (KeyError, TypeError, ValueError):
        result["entry_zone_status"] = "unavailable"
        return result
    if not (math.isfinite(low) and math.isfinite(high) and 0 < low <= high):
        result["entry_zone_status"] = "unavailable"
        return result
    if quote < low:
        zone_status = "below"
    elif quote > high:
        zone_status = "above"
    else:
        zone_status = "inside"
    result["entry_zone_status"] = zone_status
    result["setup_status"] = result.get("status")
    checks = result.get("activation_checks")
    if isinstance(checks, dict):
        checks = dict(checks)
        checks["entry_zone"] = zone_status == "inside"
        result["activation_checks"] = checks
        result["activation_missing"] = [key for key, passed in checks.items() if not passed]
    values = result.get("activation_values")
    if isinstance(values, dict):
        values = dict(values)
        values["entry_zone"] = zone_status == "inside"
        result["activation_values"] = values
    if zone_status != "inside" and result.get("status") in {"active_signal", "watchlist_candidate"}:
        result["setup_confidence"] = result.get("confidence")
        result["confidence"] = None
        result["status"] = "wait_for_entry"
        result["reason"] = (
            "Live quote is outside the calculated entry area; wait for price to return "
            "to the zone and reassess on a completed candle. Do not chase price."
        )
    return result



def invalidate_trade_plan_for_live_price(plan: dict, completed_close: float) -> dict:
    """Expire a plan only after a completed candle closes beyond its stop; preserve every reference level."""
    if not isinstance(plan, dict) or plan.get("status") in {"expired_setup", "insufficient_data", "no_setup"}:
        return plan
    try:
        close, stop = float(completed_close), float(plan["stop_loss"])
    except (KeyError, TypeError, ValueError):
        return plan
    if not all(value > 0 for value in (close, stop)):
        return plan
    direction = str(plan.get("direction", "")).lower()
    stop_broken = close <= stop if direction == "bullish" else close >= stop if direction == "bearish" else False
    if not stop_broken:
        return plan
    expired = dict(plan)
    expired.update({
        "status": "expired_setup",
        "reason": "A completed candle closed beyond the stop-loss level; reference levels are retained pending recalculation.",
        "completed_close": round(close, 8),
        "stop_loss_broken_on_close": True,
        "confidence": 0,
    })
    return expired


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
        reasons.append(f"RSI(14) is {rsi_value:.1f}; trade-plan activation bands are 48–68 bullish and 32–52 bearish.")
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
