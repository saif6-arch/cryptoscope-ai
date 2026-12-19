from datetime import datetime, timedelta, timezone

from app.entitlements import plan_catalog, resolve_entitlements


NOW = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)


def test_free_plan_has_basic_features_and_conservative_limits():
    result = resolve_entitlements("free", "active", now=NOW)
    assert result["plan"] == "free"
    assert result["features"]["basic_analysis"] is True
    assert result["features"]["multi_timeframe"] is False
    assert result["limits"]["active_alerts"] == 3


def test_active_pro_plan_gets_advanced_features():
    expiry = (NOW + timedelta(days=30)).isoformat()
    result = resolve_entitlements("pro", "active", expiry, now=NOW)
    assert result["plan"] == "pro"
    assert result["features"]["multi_timeframe"] is True
    assert result["features"]["market_regime"] is True
    assert result["limits"]["backtest_candles"] == 5000


def test_expired_or_non_active_paid_plan_falls_back_to_free():
    expiry = (NOW - timedelta(seconds=1)).isoformat()
    expired = resolve_entitlements("premium", "active", expiry, now=NOW)
    canceled = resolve_entitlements(
        "pro", "canceled", (NOW + timedelta(days=30)).isoformat(), now=NOW
    )
    assert expired["plan"] == "free"
    assert canceled["plan"] == "free"
    assert expired["features"]["multi_timeframe"] is False


def test_unknown_or_malformed_subscription_fails_closed_to_free():
    unknown = resolve_entitlements("enterprise", "active", now=NOW)
    malformed = resolve_entitlements("pro", "active", "not-a-date", now=NOW)
    assert unknown["plan"] == "free"
    assert malformed["plan"] == "free"
    assert malformed["features"]["advanced_signal_context"] is False


def test_free_catalog_is_returned_as_defensive_copy():
    first = plan_catalog()
    first["free"]["limits"]["active_alerts"] = 999
    second = plan_catalog()
    assert second["free"]["limits"]["active_alerts"] == 3
    assert set(second) == {"free", "pro", "premium"}
