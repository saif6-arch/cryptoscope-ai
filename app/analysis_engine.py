"""Rule-based, explainable market scoring (not a prediction model)."""


def analyze(indicators: dict, frame, symbol: str, interval: str, market: str) -> dict:
    price = indicators["price"]
    score = 50.0
    reasons: list[str] = []
    ema20, ema50, ema200 = indicators["ema20"], indicators["ema50"], indicators["ema200"]

    if ema20 is not None and ema50 is not None:
        if price > ema20 > ema50:
            score += 15
            reasons.append("Price > EMA20 > EMA50.")
        elif price < ema20 < ema50:
            score -= 15
            reasons.append("Price < EMA20 < EMA50.")
        elif price > ema20:
            score += 6
            reasons.append("Price is above EMA20.")
        else:
            score -= 6
            reasons.append("Price is below EMA20.")

    if ema200 is not None:
        score += 8 if price > ema200 else -8
        reasons.append("Price is above EMA200." if price > ema200 else "Price is below EMA200.")

    rsi_value = indicators["rsi14"]
    if rsi_value is not None:
        if 50 <= rsi_value <= 65:
            score += 8
            reasons.append("RSI indicates positive, not extreme momentum.")
        elif rsi_value >= 70:
            score -= 4
            reasons.append("RSI is overbought.")
        elif rsi_value < 30:
            score += 3
            reasons.append("RSI is oversold; bounce is unconfirmed.")
        elif rsi_value < 50:
            score -= 4
            reasons.append("RSI is below its midpoint.")

    macd, macd_signal = indicators["macd"], indicators["macd_signal"]
    if macd is not None and macd_signal is not None:
        score += 10 if macd > macd_signal else -10
        reasons.append("MACD is above signal." if macd > macd_signal else "MACD is below signal.")

    volume_ratio = indicators["volume_ratio"]
    if volume_ratio is not None:
        if volume_ratio >= 1.5:
            score += 5
            reasons.append("Volume is at least 1.5x its 20-candle average.")
        elif volume_ratio < 0.7:
            score -= 3
            reasons.append("Volume is below 70% of its 20-candle average.")

    score = int(round(max(0, min(100, score))))
    bias = "Bullish" if score >= 60 else "Bearish" if score <= 40 else "Neutral"
    recent = frame.tail(50)
    support = float(recent.low.min())
    resistance = float(recent.high.max())
    atr = indicators["atr14"] or price * 0.01
    risk = "High" if atr / price > 0.04 else "Moderate" if atr / price > 0.02 else "Lower"
    if market == "futures":
        risk = "Elevated Futures risk — leverage/liquidation not modeled"

    candles = [
        {
            "time": int(row.open_time // 1000),
            "open": float(row.open),
            "high": float(row.high),
            "low": float(row.low),
            "close": float(row.close),
        }
        for row in frame.tail(180).itertuples()
    ]
    return {
        "symbol": symbol,
        "interval": interval,
        "market": market,
        "bias": bias,
        "score": score,
        "risk": risk,
        "indicators": indicators,
        "support": support,
        "resistance": resistance,
        "scenarios": {
            "upside_reference": round(price + 1.5 * atr, 8),
            "downside_reference": round(price - 1.5 * atr, 8),
        },
        "reasons": reasons,
        "explanation": f"{symbol} has a {bias.lower()} technical bias ({score}/100). This is not a probability of profit.",
        "candles": candles,
        "disclaimer": "Educational analysis only, not investment advice. No outcome is guaranteed.",
    }
