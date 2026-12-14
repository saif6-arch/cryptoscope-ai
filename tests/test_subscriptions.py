from datetime import datetime, timedelta, timezone

import pytest

from app.subscriptions import (
    PaymentReference,
    PlanCode,
    Subscription,
    SubscriptionStatus,
    is_subscription_active,
)


def test_free_subscription_without_period_end_is_active():
    subscription = Subscription("user-1", PlanCode.FREE, SubscriptionStatus.ACTIVE)
    assert is_subscription_active(subscription)


def test_paid_subscription_requires_future_period_end():
    now = datetime(2026, 12, 14, tzinfo=timezone.utc)
    active = Subscription(
        "user-1", PlanCode.PRO, SubscriptionStatus.ACTIVE,
        current_period_end=now + timedelta(days=30),
    )
    expired = Subscription(
        "user-1", PlanCode.PREMIUM, SubscriptionStatus.ACTIVE,
        current_period_end=now - timedelta(seconds=1),
    )
    assert is_subscription_active(active, now=now)
    assert not is_subscription_active(expired, now=now)


@pytest.mark.parametrize(
    "status",
    [SubscriptionStatus.PAST_DUE, SubscriptionStatus.CANCELED, SubscriptionStatus.EXPIRED],
)
def test_non_active_status_never_grants_paid_access(status):
    subscription = Subscription(
        "user-1", PlanCode.PRO, status,
        current_period_end=datetime(2027, 1, 1, tzinfo=timezone.utc),
    )
    assert not is_subscription_active(
        subscription, now=datetime(2026, 12, 14, tzinfo=timezone.utc)
    )


def test_subscription_rejects_naive_expiration_datetime():
    with pytest.raises(ValueError, match="timezone-aware"):
        Subscription(
            "user-1", PlanCode.PRO, SubscriptionStatus.ACTIVE,
            current_period_end=datetime(2027, 1, 1),
        )


def test_payment_reference_is_stable_and_network_scoped():
    first = PaymentReference("TRON", "TxAbC123", transfer_index=2)
    same = PaymentReference("tron", "TxAbC123", transfer_index=2)
    other_network = PaymentReference("ethereum", "TxAbC123", transfer_index=2)
    other_transfer = PaymentReference("tron", "TxAbC123", transfer_index=3)

    assert first.idempotency_key == same.idempotency_key
    assert first.idempotency_key != other_network.idempotency_key
    assert first.idempotency_key != other_transfer.idempotency_key
    assert "TxAbC123" in first.idempotency_key


@pytest.mark.parametrize(
    "kwargs",
    [
        {"network": " ", "transaction_id": "abc"},
        {"network": "tron", "transaction_id": " "},
        {"network": "tron", "transaction_id": "abc", "transfer_index": -1},
    ],
)
def test_payment_reference_rejects_invalid_identity(kwargs):
    with pytest.raises(ValueError):
        PaymentReference(**kwargs)
