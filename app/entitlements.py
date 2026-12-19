"""Server-authoritative feature entitlements for CryptoScope AI plans.

This module defines access policy only. It does not activate subscriptions or
verify payments; paid plans must be written by a trusted billing workflow.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from .subscriptions import PlanCode, Subscription, SubscriptionStatus, is_subscription_active


_PLAN_POLICIES: dict[PlanCode, dict[str, Any]] = {
    PlanCode.FREE: {
        "features": {
            "basic_analysis": True,
            "market_scanner": True,
            "portfolio_analytics": True,
            "smart_alerts": True,
            "backtesting": True,
            "market_regime": False,
            "multi_timeframe": False,
            "advanced_signal_context": False,
        },
        "limits": {
            "watchlist_symbols": 10,
            "active_alerts": 3,
            "portfolio_holdings": 10,
            "backtest_candles": 500,
        },
    },
    PlanCode.PRO: {
        "features": {
            "basic_analysis": True,
            "market_scanner": True,
            "portfolio_analytics": True,
            "smart_alerts": True,
            "backtesting": True,
            "market_regime": True,
            "multi_timeframe": True,
            "advanced_signal_context": True,
        },
        "limits": {
            "watchlist_symbols": 50,
            "active_alerts": 25,
            "portfolio_holdings": 100,
            "backtest_candles": 5000,
        },
    },
    PlanCode.PREMIUM: {
        "features": {
            "basic_analysis": True,
            "market_scanner": True,
            "portfolio_analytics": True,
            "smart_alerts": True,
            "backtesting": True,
            "market_regime": True,
            "multi_timeframe": True,
            "advanced_signal_context": True,
        },
        "limits": {
            "watchlist_symbols": 200,
            "active_alerts": 100,
            "portfolio_holdings": 500,
            "backtest_candles": 10000,
        },
    },
}


def plan_catalog() -> dict[str, dict[str, Any]]:
    """Return a defensive copy of the public plan capability catalog."""
    return {
        plan.value: {
            "features": dict(policy["features"]),
            "limits": dict(policy["limits"]),
        }
        for plan, policy in _PLAN_POLICIES.items()
    }


def resolve_entitlements(
    plan: str,
    status: str,
    current_period_end: str | datetime | None = None,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Resolve effective access; inactive or malformed paid subscriptions fall back to Free."""
    try:
        requested_plan = PlanCode(plan)
        subscription_status = SubscriptionStatus(status)
        period_end = (
            datetime.fromisoformat(current_period_end.replace("Z", "+00:00"))
            if isinstance(current_period_end, str) and current_period_end
            else current_period_end
        )
        subscription = Subscription(
            user_id="entitlement-check",
            plan=requested_plan,
            status=subscription_status,
            current_period_end=period_end,
        )
        active = is_subscription_active(subscription, now=now)
    except (TypeError, ValueError):
        requested_plan = PlanCode.FREE
        subscription_status = SubscriptionStatus.ACTIVE
        active = False

    effective_plan = requested_plan if active else PlanCode.FREE
    policy = _PLAN_POLICIES[effective_plan]
    return {
        "plan": effective_plan.value,
        "subscription_status": subscription_status.value,
        "is_active": active,
        "features": dict(policy["features"]),
        "limits": dict(policy["limits"]),
    }
