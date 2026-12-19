from app.multi_timeframe import classify_timeframe, summarize_timeframes


def test_classify_timeframe_requires_full_ema_stack():
    result = classify_timeframe({
        "price": 120, "ema20": 115, "ema50": 110, "ema200": 100,
        "rsi14": 62, "adx14": 28,
    })
    assert result["status"] == "available"
    assert result["direction"] == "Bullish"


def test_classify_timeframe_marks_missing_or_invalid_values_unavailable():
    missing = classify_timeframe({"price": 120, "ema20": 115, "ema50": 110})
    invalid = classify_timeframe({
        "price": 120, "ema20": 115, "ema50": 110, "ema200": float("nan")
    })
    assert missing["status"] == "insufficient_data"
    assert invalid["direction"] == "Unknown"


def test_summary_reports_partial_alignment_when_a_timeframe_is_missing():
    rows = {
        "1h": {"status": "available", "direction": "Bullish"},
        "4h": {"status": "available", "direction": "Bullish"},
        "1d": None,
    }
    result = summarize_timeframes(rows)
    assert result["alignment"] == "partial"
    assert result["assessment"] == "Mixed"
    assert result["available_count"] == 2
    assert result["timeframes"]["1d"]["status"] == "unavailable"


def test_summary_reports_full_bullish_alignment_only_when_all_timeframes_are_available():
    rows = {
        timeframe: {"status": "available", "direction": "Bullish"}
        for timeframe in ("1h", "4h", "1d")
    }
    result = summarize_timeframes(rows)
    assert result["alignment"] == "aligned_bullish"
    assert result["assessment"] == "Bullish"


def test_summary_exposes_conflicts_instead_of_averaging_them_away():
    result = summarize_timeframes({
        "1h": {"status": "available", "direction": "Bullish"},
        "4h": {"status": "available", "direction": "Bearish"},
        "1d": {"status": "available", "direction": "Neutral"},
    })
    assert result["alignment"] == "conflicted"
    assert result["assessment"] == "Mixed"
    assert result["bullish_count"] == 1
    assert result["bearish_count"] == 1


def test_summary_with_no_data_is_unavailable():
    result = summarize_timeframes({})
    assert result["alignment"] == "unavailable"
    assert result["assessment"] == "Unknown"
    assert result["available_count"] == 0
