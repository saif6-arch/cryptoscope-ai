"""Subscription domain primitives.

This module intentionally contains no payment processor, wallet, or chain RPC code.
A subscription may only be activated by a trusted payment-verification workflow.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from enum import StrEnum


class PlanCode(StrEnum):
    FREE = "free"
    PRO = "pro"
    PREMIUM = "premium"


class SubscriptionStatus(StrEnum):
    ACTIVE = "active"
    PAST_DUE = "past_due"
    CANCELED = "canceled"
    EXPIRED = "expired"


@dataclass(frozen=True, slots=True)
class Subscription:
    """A user's current plan state; persistence and identity are handled elsewhere."""

    user_id: str
    plan: PlanCode
    status: SubscriptionStatus
    current_period_end: datetime | None = None

    def __post_init__(self) -> None:
        if not self.user_id.strip():
            raise ValueError("user_id must not be empty")
        if self.current_period_end is not None and self.current_period_end.tzinfo is None:
            raise ValueError("current_period_end must be timezone-aware")


@dataclass(frozen=True, slots=True)
class PaymentReference:
    """Chain-specific transfer identity used for idempotency, not proof of payment."""

    network: str
    transaction_id: str
    transfer_index: int = 0

    def __post_init__(self) -> None:
        if not self.network.strip():
            raise ValueError("network must not be empty")
        if not self.transaction_id.strip():
            raise ValueError("transaction_id must not be empty")
        if self.transfer_index < 0:
            raise ValueError("transfer_index must be non-negative")

    @property
    def idempotency_key(self) -> str:
        # Preserve transaction_id casing: some chains use case-sensitive identifiers.
        return f"{self.network.strip().lower()}:{self.transaction_id.strip()}:{self.transfer_index}"


def is_subscription_active(
    subscription: Subscription,
    *,
    now: datetime | None = None,
) -> bool:
    """Return whether the subscription is active at the supplied UTC-aware time."""
    if subscription.status != SubscriptionStatus.ACTIVE:
        return False

    current_time = now or datetime.now(timezone.utc)
    if current_time.tzinfo is None:
        raise ValueError("now must be timezone-aware")

    if subscription.current_period_end is None:
        return subscription.plan == PlanCode.FREE

    return subscription.current_period_end > current_time
