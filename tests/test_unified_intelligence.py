from app.confluence import build_unified_intelligence


def _technical():
    return {
        "symbol": "BTCUSDT", "exchange": "binance", "market": "spot",
        "bias": "Bullish", "score": 72, "risk": "Moderate",
        "risk_metrics": {"atr_percent": 1.8},
    }


def test_unified_engine_keeps_funding_as_context_and_oi_non_directional():
    result = build_unified_intelligence(
        _technical(),
        {"available": True, "fundingRate": 0.0008, "openInterest": 1000, "openInterestUnit": "contracts"},
        {"depthUnit": "USDT", "depthNormalization": "price_times_base_quantity", "imbalance": 0.25, "spreadBps": 2.0},
    )
    assert result["technical_score"] == 72
    assert result["overall_assessment"] == "Bullish"
    assert result["data_quality"] == "Complete"
    assert result["evidence"][1]["direction"] == "Neutral"
    assert result["evidence"][2]["direction"] == "Bullish"
    assert any("Open interest" in note for note in result["notes"])


def test_unverified_order_book_is_excluded_not_assumed_directional():
    result = build_unified_intelligence(
        _technical(), {"available": True, "fundingRate": -0.0001, "openInterest": 50},
        {"imbalance": 0.95, "depthUnit": None, "depthNormalization": "unavailable"},
    )
    assert result["evidence"][2]["status"] == "unavailable_or_unverified_units"
    assert result["overall_assessment"] == "Bullish"
    assert result["data_quality"] == "Partial"


def test_missing_optional_modules_do_not_break_or_dilute_technical_bias():
    result = build_unified_intelligence(_technical())
    assert result["technical_score"] == 72
    assert result["overall_assessment"] == "Bullish"
    assert result["data_quality"] == "Limited"
    assert result["available_modules"] == 1
