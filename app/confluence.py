"""Cross-module intelligence aggregation with explicit data-quality handling."""
from __future__ import annotations


def _finite(value):
    try:
        number = float(value)
        return number if number == number and abs(number) != float("inf") else None
    except (TypeError, ValueError):
        return None


def build_unified_intelligence(technical: dict, derivatives: dict | None = None, book: dict | None = None) -> dict:
    score = int(technical.get("score", 50))
    technical_bias = technical.get("bias", "Neutral")
    direction = "Bullish" if score >= 60 else "Bearish" if score <= 40 else "Neutral"
    market = str(technical.get("market") or "futures").lower()
    evidence = [{"module": "technical", "status": "available", "direction": direction, "weight": 0.50}]
    conflicts, notes = [], []
    # Keep the technical vote in the overall assessment; neutral votes do not
    # create directional agreement by themselves.
    weighted = [(direction, 0.50)]
    funding = _finite((derivatives or {}).get("fundingRate"))
    if market == "spot" and not (derivatives and derivatives.get("available") and funding is not None):
        evidence.append({"module": "funding", "status": "not_applicable", "direction": None, "weight": 0.0})
    elif derivatives and derivatives.get("available") and funding is not None:
        if funding >= 0.0005: crowding = "Long-side funding elevated"
        elif funding <= -0.0005: crowding = "Short-side funding elevated"
        elif funding > 0: crowding = "Slight positive funding"
        elif funding < 0: crowding = "Slight negative funding"
        else: crowding = "Funding near neutral"
        evidence.append({"module": "funding", "status": "context_only", "funding_rate": funding, "crowding": crowding, "direction": "Neutral", "weight": 0.0})
        notes.append("Funding is positioning/crowding context, not a standalone directional signal.")
    else:
        evidence.append({"module": "funding", "status": "unavailable", "direction": None, "weight": 0.0})
    oi = _finite((derivatives or {}).get("openInterest"))
    if oi is not None:
        evidence[-1]["open_interest"] = oi
        evidence[-1]["open_interest_unit"] = derivatives.get("openInterestUnit")
        notes.append("Open interest is shown as a snapshot; direction requires a time series and price context.")
    imbalance = _finite((book or {}).get("imbalance"))
    normalized = bool(
        book
        and book.get("depthUnit") == "USDT"
        and book.get("depthNormalization") in {"price_times_base_quantity", "contract_value"}
        and imbalance is not None
        and -1.0 <= imbalance <= 1.0
    )
    if book and normalized and imbalance is not None:
        book_direction = "Bullish" if imbalance >= 0.15 else "Bearish" if imbalance <= -0.15 else "Neutral"
        evidence.append({"module": "order_book", "status": "normalized", "direction": book_direction, "imbalance": round(imbalance, 4), "depth_unit": "USDT", "weight": 0.30})
        if book_direction != "Neutral": weighted.append((book_direction, 0.30))
    else:
        evidence.append({"module": "order_book", "status": "unavailable_or_unverified_units", "direction": None, "weight": 0.0})
        notes.append("Order-book depth was excluded because quote-currency normalization was not verified.")
    total_weight = sum(weight for _, weight in weighted)
    bull_weight = sum(weight for side, weight in weighted if side == "Bullish")
    bear_weight = sum(weight for side, weight in weighted if side == "Bearish")
    bull = bull_weight / total_weight if total_weight else 0.0
    bear = bear_weight / total_weight if total_weight else 0.0
    directional_votes = [(side, weight) for side, weight in weighted if side in {"Bullish", "Bearish"}]
    directional_weight = sum(weight for _, weight in directional_votes)
    directional_bull = sum(weight for side, weight in directional_votes if side == "Bullish")
    directional_bear = sum(weight for side, weight in directional_votes if side == "Bearish")
    alignment = round(max(directional_bull, directional_bear) / directional_weight * 100) if len(directional_votes) >= 2 and directional_weight else None
    overall = "Bullish" if bull >= 0.65 else "Bearish" if bear >= 0.65 else "Mixed / Neutral"
    if direction in {"Bullish", "Bearish"} and any(side in {"Bullish", "Bearish"} and side != direction for side, _ in weighted):
        conflicts.append("Available directional modules disagree.")
    risk = technical.get("risk", "Unknown")
    atr_pct = _finite((technical.get("risk_metrics") or {}).get("atr_percent"))
    spread_bps = _finite((book or {}).get("spreadBps")) if book else None
    risk_flags = []
    if atr_pct is not None and atr_pct >= 4: risk_flags.append("High ATR volatility")
    if technical.get("market") == "futures": risk_flags.append("Leverage and liquidation risk are not modeled")
    if spread_bps is not None and spread_bps >= 20: risk_flags.append("Wide observed spread")
    if book and book.get("status") == "stale": risk_flags.append("Order-book snapshot may be stale")
    available_modules = sum(
        1 for item in evidence
        if item["status"] in {"available", "context_only", "normalized"}
        and not (market == "spot" and item["module"] == "funding")
    )
    modules_expected = 2 if market == "spot" else 3
    data_quality = "Complete" if available_modules == modules_expected else "Partial" if available_modules >= 1 else "Limited"
    return {"symbol": technical.get("symbol"), "exchange": technical.get("exchange"), "technical_score": score,
            "technical_bias": technical_bias, "overall_assessment": overall,
            "directional_alignment_percent": alignment, "data_quality": data_quality,
            "available_modules": available_modules, "modules_expected": modules_expected, "evidence": evidence,
            "conflicts": conflicts, "notes": notes,
            "risk_assessment": {"level": risk, "flags": risk_flags, "atr_percent": atr_pct, "spread_bps": spread_bps},
            "method": "Technical score is retained unchanged. Funding and open interest are context only; order-book direction is included only with verified USDT-normalized depth. Missing modules are not treated as neutral votes.",
            "disclaimer": "Decision-support context only; not a probability of profit or a trade instruction."}


def build_confluence(technical: dict, derivatives: dict | None = None, book: dict | None = None) -> dict:
    """Backward-compatible legacy response; unified intelligence remains separately available."""
    technical_score = _finite((technical or {}).get("score"))
    if technical_score is None: technical_score = 50.0
    technical_score = max(0.0, min(100.0, technical_score))
    funding = _finite((derivatives or {}).get("fundingRate"))
    if funding is None or funding == 0: funding_context = "neutral"
    elif funding >= 0.0005: funding_context = "positive_crowding_elevated"
    elif funding > 0: funding_context = "positive_crowding"
    elif funding <= -0.0005: funding_context = "negative_crowding_elevated"
    else: funding_context = "negative_crowding"
    imbalance = _finite((book or {}).get("imbalance"))
    order_book_score, blended_score, coverage = None, technical_score, "technical_only"
    # Legacy API contract: explicit USDT quote-depth is accepted here. The unified
    # API remains stricter and requires verified depthNormalization metadata.
    if book and book.get("depthUnit") == "USDT" and imbalance is not None and -1.0 <= imbalance <= 1.0:
        # Preserve the legacy API contract. The unified engine separately
        # requires verified depthNormalization metadata.
        order_book_score = round(50.0 + imbalance * 50.0, 2)
        blended_score = technical_score * 0.90 + order_book_score * 0.10
        coverage = "multi_factor"
    final_score = int(round(blended_score))
    direction = "Bullish" if final_score >= 60 else "Bearish" if final_score <= 40 else "Neutral"
    return {"score": final_score, "direction": direction, "coverage": coverage,
            "technicalScore": round(technical_score, 2),
            "fundingRate": funding,
            "orderBookScore": None if order_book_score is None else round(order_book_score, 2),
            "fundingContext": funding_context,
            "unified": build_unified_intelligence(technical or {}, derivatives, book)}
