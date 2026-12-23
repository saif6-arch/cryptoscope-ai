from app.confluence import build_confluence


def test_technical_only_confluence_is_explicitly_partial():
    result = build_confluence({"score": 72})
    assert result["score"] == 72
    assert result["direction"] == "Bullish"
    assert result["coverage"] == "technical_only"
    assert result["orderBookScore"] is None


def test_quote_depth_is_blended_but_funding_is_context_only():
    result = build_confluence({"score": 60}, {"fundingRate": 0.0008}, {"depthUnit": "USDT", "imbalance": 0.5})
    assert result["score"] == 62
    assert result["coverage"] == "multi_factor"
    assert result["fundingContext"] == "positive_crowding_elevated"
    assert result["direction"] == "Bullish"


def test_unverified_depth_units_are_not_used():
    result = build_confluence({"score": 35}, {"fundingRate": -0.001}, {"depthUnit": "venue_native", "imbalance": 1.0})
    assert result["score"] == 35
    assert result["coverage"] == "technical_only"
    assert result["orderBookScore"] is None


def test_order_book_score_scales_full_normalized_imbalance_range():
    import pytest

    result = build_confluence(
        {"score": 27, "bias": "Bearish"},
        book={
            "depthUnit": "USDT",
            "depthNormalization": "price_times_base_quantity",
            "imbalance": 0.5877,
        },
    )
    assert result["orderBookScore"] == pytest.approx(79.39)
    assert result["coverage"] == "multi_factor"


def test_legacy_confluence_rejects_non_quote_order_book_units():
    result = build_confluence(
        {"score": 27},
        book={"depthUnit": "BASE", "imbalance": 0.5877},
    )
    assert result["orderBookScore"] is None
    assert result["coverage"] == "technical_only"


def test_confluence_rejects_out_of_range_order_book_imbalance():
    result = build_confluence(
        {"score": 27},
        book={
            "depthUnit": "USDT",
            "depthNormalization": "price_times_base_quantity",
            "imbalance": 1.5,
        },
    )
    assert result["orderBookScore"] is None
    assert result["unified"]["evidence"][-1]["status"] == "unavailable_or_unverified_units"



def test_neutral_votes_do_not_render_zero_percent_directional_alignment():
    from app.confluence import build_unified_intelligence

    result = build_unified_intelligence(
        {"score": 50, "market": "futures"},
        {"available": True, "fundingRate": 0.0001},
        {"depthUnit": "USDT", "depthNormalization": "price_times_base_quantity", "imbalance": 0.0},
    )
    assert result["available_modules"] == 3
    assert result["modules_expected"] == 3
    assert result["data_quality"] == "Complete"
    assert result["directional_alignment_percent"] is None
    assert result["overall_assessment"] == "Mixed / Neutral"


def test_spot_funding_is_context_only_and_counts_as_available_module():
    from app.confluence import build_unified_intelligence

    result = build_unified_intelligence(
        {"score": 72, "market": "spot"},
        {"available": True, "fundingRate": 0.0003},
        {"depthUnit": "USDT", "depthNormalization": "price_times_base_quantity", "imbalance": 0.35},
    )
    assert result["available_modules"] == 3
    assert result["modules_expected"] == 3
    assert result["data_quality"] == "Complete"
    assert result["directional_alignment_percent"] == 100
    assert result["evidence"][1]["status"] == "context_only"


def test_single_directional_module_does_not_claim_full_alignment():
    from app.confluence import build_unified_intelligence

    result = build_unified_intelligence(
        {"score": 72, "market": "futures"},
        None,
        {"depthUnit": "USDT", "depthNormalization": "price_times_base_quantity", "imbalance": 0.0},
    )
    assert result["directional_alignment_percent"] is None
    assert result["overall_assessment"] == "Bullish"
