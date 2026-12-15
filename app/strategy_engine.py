"""Independent, explainable strategy profiles for CryptoScope AI."""

from __future__ import annotations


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
