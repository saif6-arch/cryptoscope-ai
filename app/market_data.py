"""Small, bounded cache and HTTP client for public Binance market data."""

from __future__ import annotations

import time
from typing import Any

import httpx

from .config import BASE_URL, CACHE_MAX_ENTRIES, CACHE_TTL_SECONDS, MAX_CANDLES, TIMEOUT

_cache: dict[tuple[str, tuple[tuple[str, Any], ...]], tuple[float, Any]] = {}


class MarketDataError(RuntimeError):
    """Raised when Binance data cannot be retrieved or decoded."""


def clear_cache() -> None:
    """Clear cached responses (also useful in tests)."""
    _cache.clear()


async def _get(path: str, params: dict[str, Any]) -> Any:
    key = (path, tuple(sorted(params.items())))
    now = time.monotonic()
    cached = _cache.get(key)
    if cached and now - cached[0] < CACHE_TTL_SECONDS:
        return cached[1]

    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            response = await client.get(f"{BASE_URL}{path}", params=params)
            response.raise_for_status()
            data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise MarketDataError("Unable to retrieve valid market data from Binance") from exc

    # Avoid unbounded memory growth when users request many symbols/intervals.
    if len(_cache) >= CACHE_MAX_ENTRIES:
        oldest_key = min(_cache, key=lambda item: _cache[item][0])
        _cache.pop(oldest_key, None)
    if CACHE_TTL_SECONDS:
        _cache[key] = (now, data)
    return data


async def klines(symbol: str, interval: str, limit: int, market: str) -> Any:
    path = "/fapi/v1/klines" if market == "futures" else "/api/v3/klines"
    safe_limit = min(MAX_CANDLES, max(100, limit))
    return await _get(path, {"symbol": symbol, "interval": interval, "limit": safe_limit})


async def ticker(symbol: str, market: str) -> Any:
    path = "/fapi/v1/ticker/24hr" if market == "futures" else "/api/v3/ticker/24hr"
    return await _get(path, {"symbol": symbol})
