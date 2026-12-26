"""Independent, explainable strategy profiles for CryptoScope AI."""

from __future__ import annotations

from .trend import ema_trend_direction


PROFILES = {
    "scalping": {
        "name": "Scalping",
        "intervals": ["1m", "3m", "5m", "15m"],
        "weights": {
            "trend": 0.25,
            "momentum": 0.25,
            "volume": 0.25,
            "structure": 0.15,
            "volatility": 0.10,
        },
        "max_atr_percent": 2.0,
        "trend_fast": 5, "trend_slow": 13, "momentum_lookback": 3, "structure_lookback": 12, "volume_lookback": 10, "atr_lookback": 10,
        "min_volume_ratio": 1.0,
    },
    "intraday": {
        "name": "Intraday",
        "intervals": ["15m", "30m", "1h", "2h"],
        "weights": {
            "trend": 0.30,
            "momentum": 0.25,
            "volume": 0.15,
            "structure": 0.20,
            "volatility": 0.10,
        },
        "max_atr_percent": 4.0,
        "trend_fast": 9, "trend_slow": 21, "momentum_lookback": 6, "structure_lookback": 24, "volume_lookback": 20, "atr_lookback": 14,
        "min_volume_ratio": 0.8,
    },
    "swing": {
        "name": "Swing",
        "intervals": ["4h", "6h", "12h", "1d", "1w"],
        "weights": {
            "trend": 0.35,
            "momentum": 0.20,
            "volume": 0.10,
            "structure": 0.25,
            "volatility": 0.10,
        },
        "max_atr_percent": 8.0,
        "trend_fast": 20, "trend_slow": 50, "momentum_lookback": 12, "structure_lookback": 48, "volume_lookback": 30, "atr_lookback": 20,
        "min_volume_ratio": 0.5,
    },
}

DIRECTIONAL_COMPONENTS = ("trend", "momentum", "structure")


def _number(value):
    try:
        number = float(value)
        if number != number or abs(number) == float("inf"):
            return None
        return number
    except (TypeError, ValueError):
        return None


def _clamp(value):
    return max(0.0, min(100.0, float(value)))


def _evaluate_profile(key, profile, indicators, frame, interval, market):
    price = _number(indicators.get("price"))
    ema20 = _number(indicators.get("ema20"))
    ema50 = _number(indicators.get("ema50"))
    ema200 = _number(indicators.get("ema200"))
    rsi = _number(indicators.get("rsi14"))
    macd = _number(indicators.get("macd"))
    macd_signal = _number(indicators.get("macd_signal"))
    volume_ratio = _number(indicators.get("volume_ratio"))
    atr = _number(indicators.get("atr14"))
    adx = _number(indicators.get("adx14"))

    missing = []
    components = {}

    if price is None or price <= 0:
        return {
            "strategy": key,
            "name": profile["name"],
            "status": "insufficient_data",
            "reason": "Valid price is unavailable.",
            "score": None,
            "direction": "Unknown",
            "missing_inputs": ["price"],
            "blockers": ["Valid price is unavailable."],
            "multi_timeframe_status": "not_evaluated",
        }

    # Trend: EMA alignment provides direction. ADX only adds trend strength.
    if ema20 is not None and ema50 is not None:
        if price > ema20 > ema50:
            trend = 85.0
        elif price < ema20 < ema50:
            trend = 15.0
        else:
            trend = 50.0

        if ema200 is not None:
            trend += 10 if price > ema200 else -10
        else:
            missing.append("ema200")

        if adx is not None:
            if adx >= 25:
                trend += 5
        else:
            missing.append("adx14")

        components["trend"] = _clamp(trend)
    else:
        components["trend"] = None
        missing.append("ema20/ema50")

    # Momentum: use whichever valid momentum signals are available.
    momentum_signals = []
    if rsi is not None:
        momentum_signals.append(
            80 if 52 <= rsi <= 68 else
            20 if rsi < 45 or rsi >= 75 else 50
        )
    else:
        missing.append("rsi14")

    if macd is not None and macd_signal is not None:
        momentum_signals.append(80 if macd > macd_signal else 20)
    else:
        missing.append("macd")

    components["momentum"] = (
        sum(momentum_signals) / len(momentum_signals)
        if momentum_signals else None
    )

    # Volume is confirmation, not directional evidence.
    if volume_ratio is not None:
        components["volume"] = _clamp(50 + (volume_ratio - 1) * 25)
    else:
        components["volume"] = None
        missing.append("volume_ratio")

    # Market structure is directional evidence only when enough candles exist.
    structure = None
    if frame is not None and len(frame) >= 30:
        try:
            recent = frame.iloc[-21:-1]
            recent_high = _number(recent["high"].max())
            recent_low = _number(recent["low"].min())
            if recent_high is not None and recent_low is not None:
                if price > recent_high:
                    structure = 85.0
                elif price < recent_low:
                    structure = 15.0
                else:
                    structure = 50.0
        except (KeyError, TypeError, ValueError):
            structure = None

    if structure is None:
        missing.append("structure")
    components["structure"] = structure

    # Volatility is a risk/suitability filter, never directional evidence.
    atr_percent = (atr / price * 100) if atr is not None and atr >= 0 else None
    if atr_percent is None:
        components["volatility"] = None
        missing.append("atr14")
    elif atr_percent > profile["max_atr_percent"]:
        components["volatility"] = 20.0
    else:
        components["volatility"] = 75.0

    # Recalculate each profile from its own lookback windows on the selected timeframe.
    # This keeps all strategies grounded in the same venue candles without reusing
    # one generic indicator snapshot as three nominally different evaluations.
    if frame is not None and len(frame) >= max(profile["trend_slow"], profile["structure_lookback"] + 2):
        try:
            closes = frame["close"].astype(float)
            volumes = frame["volume"].astype(float) if "volume" in frame else None
            current_close = float(closes.iloc[-1])
            fast_ema = float(closes.ewm(span=profile["trend_fast"], adjust=False).mean().iloc[-1])
            slow_ema = float(closes.ewm(span=profile["trend_slow"], adjust=False).mean().iloc[-1])
            # Preserve missing-input semantics: candle-derived trend is only
            # substituted when the source EMA inputs are available.
            if ema20 is not None and ema50 is not None:
                if current_close > fast_ema > slow_ema:
                    components["trend"] = _clamp(85 + (5 if ema200 is not None and current_close > ema200 else 0))
                elif current_close < fast_ema < slow_ema:
                    components["trend"] = _clamp(15 - (5 if ema200 is not None and current_close < ema200 else 0))
                else:
                    components["trend"] = 50.0

            lookback = profile["momentum_lookback"]
            momentum_change = float(closes.pct_change(lookback).iloc[-1]) if len(closes) > lookback else 0.0
            components["momentum"] = _clamp(50 + momentum_change * 2500)

            structure_window = frame.iloc[-profile["structure_lookback"]-1:-1]
            recent_high = float(structure_window["high"].astype(float).max())
            recent_low = float(structure_window["low"].astype(float).min())
            components["structure"] = 85.0 if current_close > recent_high else 15.0 if current_close < recent_low else 50.0

            if volumes is not None and len(volumes) >= profile["volume_lookback"]:
                average_volume = float(volumes.iloc[-profile["volume_lookback"]-1:-1].mean())
                current_volume = float(volumes.iloc[-1])
                profile_volume_ratio = current_volume / average_volume if average_volume > 0 else None
                if profile_volume_ratio is not None and volume_ratio is None:
                    components["volume"] = _clamp(50 + (profile_volume_ratio - 1) * 25)
                    volume_ratio = profile_volume_ratio

            # Profile-specific true-range estimate makes the volatility filter
            # responsive to each strategy's holding horizon.
            highs = frame["high"].astype(float)
            lows = frame["low"].astype(float)
            previous_close = closes.shift(1)
            true_range = highs - lows
            true_range = true_range.combine((highs - previous_close).abs(), max)
            true_range = true_range.combine((lows - previous_close).abs(), max)
            profile_atr = float(true_range.tail(profile["atr_lookback"]).mean())
            profile_atr_percent = profile_atr / current_close * 100 if current_close > 0 else None
            # Use the more conservative of the profile window and canonical ATR.
            if profile_atr_percent is not None:
                atr_percent = max(atr_percent or 0.0, profile_atr_percent)
            components["volatility"] = (
                20.0 if atr_percent is not None and atr_percent > profile["max_atr_percent"] else 75.0
            ) if atr_percent is not None else None
        except (KeyError, TypeError, ValueError, ZeroDivisionError):
            missing.append("profile_candle_calculation")

    # Re-normalize weights over available directional evidence only.
    # Volume and volatility are deliberately excluded from the direction score.
    available = {
        name: components[name]
        for name in DIRECTIONAL_COMPONENTS
        if components.get(name) is not None
    }
    raw_weights = {
        name: profile["weights"][name]
        for name in available
    }
    weight_total = sum(raw_weights.values())

    if weight_total > 0:
        score_weights = {
            name: weight / weight_total
            for name, weight in raw_weights.items()
        }
        score = round(sum(
            available[name] * score_weights[name]
            for name in available
        ))
        direction = (
            "Bullish" if score >= 60 else
            "Bearish" if score <= 40 else
            "Neutral"
        )
    else:
        score_weights = {}
        score = None
        direction = "Unknown"

    direction_source = "directional_score"
    if ema20 is not None and ema50 is not None:
        # Keep the displayed direction identical to Trade Plan: price must
        # confirm EMA20/EMA50 and, when present, EMA200 alignment.
        direction = ema_trend_direction(price, ema20, ema50, ema200)
        direction_source = "price_ema20_ema50_ema200"

    timeframe_fit = interval in profile["intervals"]
    volume_ok = (
        volume_ratio is not None
        and volume_ratio >= profile["min_volume_ratio"]
    )
    volatility_ok = (
        atr_percent is not None
        and atr_percent <= profile["max_atr_percent"]
    )

    blockers = []
    warnings = []
    if "profile_candle_calculation" in missing:
        warnings.append("Profile-specific candle calculations were unavailable; canonical indicators were retained.")
    if not timeframe_fit:
        blockers.append("Timeframe is outside this strategy's preferred intervals.")
    if not volume_ok:
        warnings.append("Volume confirmation is missing or below the profile threshold.")
    if not volatility_ok:
        blockers.append("Volatility is unavailable or above the profile threshold.")

    missing_directional = [
        name for name in DIRECTIONAL_COMPONENTS
        if components.get(name) is None
    ]
    if missing_directional:
        blockers.append(
            "Directional evidence is incomplete: "
            + ", ".join(missing_directional)
            + "."
        )

    if blockers:
        status = "not_ready"
    elif direction == "Neutral":
        status = "no_directional_setup"
    elif direction == "Unknown":
        status = "insufficient_data"
    else:
        status = "watchlist_candidate"

    # A profile evaluated on an unsupported timeframe is not a valid strategy
    # assessment for that horizon. Keep its incompatibility blocker and EMA
    # direction context, but never publish a score or component grades that
    # could be mistaken for an applicable setup.
    if not timeframe_fit:
        score = None
        score_weights = {}
        available = {}
        components = {}

    risk_flags = []
    if market == "futures":
        risk_flags.append("Leverage and liquidation risk are not modeled.")
    if atr_percent is not None and atr_percent > 4:
        risk_flags.append("High observed ATR volatility.")

    return {
        "strategy": key,
        "name": profile["name"],
        "status": status,
        "direction": direction,
        "direction_source": direction_source,
        "score": score,
        "timeframe": interval,
        "preferred_timeframes": profile["intervals"],
        "timeframe_fit": timeframe_fit,
        "components": {
            name: round(value, 2) if value is not None else None
            for name, value in components.items()
        },
        "weights": profile["weights"],
        "score_weights": {
            name: round(value, 4)
            for name, value in score_weights.items()
        },
        "score_basis": list(available),
        "missing_inputs": sorted(set(missing)),
        "blockers": blockers,
        "warnings": warnings,
        "risk": {
            "atr_percent": round(atr_percent, 3) if atr_percent is not None else None,
            "flags": risk_flags,
        },
        "multi_timeframe_status": "not_evaluated",
        "meaning": (
            "Directional evidence score with separate volume and volatility filters; "
            "not a probability of profit or a trade instruction."
        ),
    }


def evaluate_strategies(indicators, frame, interval, market):
    """Evaluate all profiles independently using the supplied candle timeframe."""
    return {
        "symbol": None,
        "interval": interval,
        "market": market,
        "strategies": {
            key: _evaluate_profile(
                key, profile, indicators, frame, interval, market
            )
            for key, profile in PROFILES.items()
        },
        "disclaimer": (
            "Educational decision support only. Scores are not win probabilities. "
            "No outcome is guaranteed."
        ),
    }
