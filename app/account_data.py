"""Per-user saved data for optional Free accounts.

Each namespace is keyed by the authenticated user ID. Payloads are JSON values,
not executable code, and are size-limited to keep storage bounded.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict

from .auth import _current_user, _require_allowed_origin
from .database import database, initialize_database
from .entitlements import resolve_entitlements

router = APIRouter(prefix="/api/account/data", tags=["account data"])
ALLOWED_NAMESPACES = {"preferences", "alerts", "portfolio", "watchlist", "paper-trading"}
MAX_PAYLOAD_BYTES = 64 * 1024
_NAMESPACE_PATTERN = re.compile(r"^[a-z][a-z0-9_-]{0,31}$")


class AccountDataPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    payload: dict[str, Any] | list[Any]


def _namespace(value: str) -> str:
    normalized = value.strip().lower()
    if not _NAMESPACE_PATTERN.fullmatch(normalized) or normalized not in ALLOWED_NAMESPACES:
        raise HTTPException(status_code=404, detail="Saved data namespace not found")
    return normalized


@router.get("/{namespace}")
def get_account_data(namespace: str, user: Annotated[dict, Depends(_current_user)]):
    namespace = _namespace(namespace)
    initialize_database()
    with database() as connection:
        row = connection.execute(
            "SELECT payload, updated_at FROM account_data WHERE user_id = ? AND namespace = ?",
            (user["id"], namespace),
        ).fetchone()
    if row is None:
        return {"namespace": namespace, "payload": None, "updated_at": None}
    try:
        payload = json.loads(row["payload"])
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=500, detail="Saved account data is unreadable") from exc
    return {"namespace": namespace, "payload": payload, "updated_at": row["updated_at"]}


@router.put("/{namespace}")
def put_account_data(
    namespace: str,
    body: AccountDataPayload,
    user: Annotated[dict, Depends(_current_user)],
    _origin: Annotated[None, Depends(_require_allowed_origin)],
):
    namespace = _namespace(namespace)
    if namespace in {"alerts", "portfolio", "watchlist", "paper-trading"} and not isinstance(body.payload, list):
        raise HTTPException(status_code=422, detail="This saved data namespace requires a list")
    if namespace == "preferences" and not isinstance(body.payload, dict):
        raise HTTPException(status_code=422, detail="Preferences must be a JSON object")
    if namespace == "watchlist":
        seen_symbols: set[str] = set()
        for item in body.payload:
            if not isinstance(item, dict):
                raise HTTPException(status_code=422, detail="Watchlist entries must be objects")
            symbol = item.get("symbol")
            if not isinstance(symbol, str) or not re.fullmatch(r"[A-Z0-9]{2,20}", symbol):
                raise HTTPException(status_code=422, detail="Watchlist symbols must be 2-20 uppercase letters or digits")
            if symbol in seen_symbols:
                raise HTTPException(status_code=422, detail="Watchlist symbols must be unique")
            seen_symbols.add(symbol)
    if namespace in {"alerts", "portfolio", "watchlist"}:
        access = resolve_entitlements(
            user["plan"], user["status"], user["current_period_end"]
        )
        limit_key = {
            "alerts": "active_alerts",
            "portfolio": "portfolio_holdings",
            "watchlist": "watchlist_symbols",
        }[namespace]
        maximum = access["limits"][limit_key]
        # Paused alerts remain saved but do not consume the active-alert quota.
        # Malformed/non-object entries count conservatively as active.
        usage = (
            sum(1 for item in body.payload if not isinstance(item, dict) or item.get("active", True))
            if namespace == "alerts"
            else len(body.payload)
        )
        if usage > maximum:
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "plan_limit_exceeded",
                    "namespace": namespace,
                    "plan": access["plan"],
                    "limit": maximum,
                    "received": usage,
                    "message": f"{namespace} limit for the {access['plan']} plan is {maximum}",
                },
            )
    try:
        serialized = json.dumps(body.payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Saved data must contain valid JSON values") from exc
    if len(serialized.encode("utf-8")) > MAX_PAYLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Saved data exceeds the 64 KB limit")
    now = datetime.now(timezone.utc).isoformat()
    initialize_database()
    with database() as connection:
        connection.execute(
            """
            INSERT INTO account_data(user_id, namespace, payload, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id, namespace) DO UPDATE SET
                payload = excluded.payload,
                updated_at = excluded.updated_at
            """,
            (user["id"], namespace, serialized, now),
        )
    return {"namespace": namespace, "saved": True, "updated_at": now}


@router.delete("/{namespace}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account_data(
    namespace: str,
    user: Annotated[dict, Depends(_current_user)],
    _origin: Annotated[None, Depends(_require_allowed_origin)],
):
    namespace = _namespace(namespace)
    initialize_database()
    with database() as connection:
        connection.execute(
            "DELETE FROM account_data WHERE user_id = ? AND namespace = ?",
            (user["id"], namespace),
        )
    return None
