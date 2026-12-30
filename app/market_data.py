"""HTTP client and bounded cache for exchange market data."""
from __future__ import annotations

import time
import math
import asyncio
import weakref
from typing import Any

import httpx

from .config import (
    BYBIT_BASE_URL,
    CACHE_MAX_ENTRIES,
    CACHE_TTL_SECONDS,
    FUTURES_BASE_URL,
    MAX_CANDLES,
    OKX_BASE_URL,
    SPOT_BASE_URL,
    TIMEOUT,
)

_cache: dict[tuple[str, tuple[tuple[str, Any], ...]], tuple[float, Any]] = {}
STALE_MARKET_CACHE_SECONDS = 90
COINBASE_BASE_URL = "https://api.exchange.coinbase.com"
_REQUEST_SEMAPHORE = asyncio.Semaphore(8)
_EXCHANGE_SEMAPHORES = {"binance": asyncio.Semaphore(6), "bybit": asyncio.Semaphore(4), "okx": asyncio.Semaphore(3)}
_HTTP_CLIENTS: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()


async def _get_http_client():
    loop = asyncio.get_running_loop()
    client = _HTTP_CLIENTS.get(loop)
    if client is None or getattr(client, "is_closed", False):
        client = httpx.AsyncClient(
            timeout=httpx.Timeout(min(TIMEOUT, 6.0), connect=min(TIMEOUT, 3.0)),
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=16, keepalive_expiry=30.0),
        )
        _HTTP_CLIENTS[loop] = client
    return client


async def close_http_client():
    loop = asyncio.get_running_loop()
    client = _HTTP_CLIENTS.pop(loop, None)
    if client is not None and hasattr(client, "aclose") and not getattr(client, "is_closed", False):
        await client.aclose()


class MarketDataError(RuntimeError):
    """Raised when market data cannot be retrieved or decoded."""


_BYBIT_INTERVALS = {
    "1m": "1",
    "3m": "3",
    "5m": "5",
    "15m": "15",
    "30m": "30",
    "1h": "60",
    "2h": "120",
    "4h": "240",
    "6h": "360",
    "12h": "720",
    "1d": "D",
    "1w": "W",
    "1M": "M",
}


_OKX_INTERVALS = {
    "1m": "1m",
    "3m": "3m",
    "5m": "5m",
    "15m": "15m",
    "30m": "30m",
    "1h": "1H",
    "2h": "2H",
    "4h": "4H",
    "6h": "6H",
    "12h": "12H",
    "1d": "1D",
    "3d": "3D",
    "1w": "1W",
    "1M": "1M",
}


def clear_cache() -> None:
    _cache.clear()


async def _get_uncached(
    path: str,
    params: dict[str, Any],
    market: str,
    exchange: str = "binance",
    stale_if_error: bool = False,
    force_refresh: bool = False,
) -> Any:
    if exchange == "bybit":
        base_url = BYBIT_BASE_URL
    elif exchange == "okx":
        base_url = OKX_BASE_URL
    elif exchange == "binance":
        base_url = FUTURES_BASE_URL if market == "futures" else SPOT_BASE_URL
    else:
        raise MarketDataError(f"Unsupported exchange: {exchange}")

    key = (
        f"{exchange}:{market}:{path}",
        tuple(sorted(params.items())),
    )
    now = time.monotonic()
    cached = _cache.get(key)

    fresh_okx_market_data = exchange == "okx" and path in {"/api/v5/market/ticker", "/api/v5/market/candles", "/api/v5/market/history-candles"}
    if not force_refresh and not fresh_okx_market_data and cached and now - cached[0] < CACHE_TTL_SECONDS:
        return cached[1]

    last_error = None
    for attempt in range(3):
        try:
            # Bound concurrent requests per venue; OKX public endpoints are especially
            # sensitive to burst traffic during universe scans.
            async with _REQUEST_SEMAPHORE:
                async with _EXCHANGE_SEMAPHORES[exchange]:
                    client = await _get_http_client()
                    response = await client.get(f"{base_url}{path}", params=params)
                    status_code = int(getattr(response, "status_code", 200))
                    if status_code == 429 or status_code in {500, 502, 503, 504}:
                        retry_after = getattr(response, "headers", {}).get("Retry-After")
                        delay = min(2.0, max(0.15, float(retry_after))) if retry_after else 0.2 * (2 ** attempt)
                        if attempt < 2:
                            await asyncio.sleep(delay)
                            continue
                    response.raise_for_status()
                    data = response.json()
                    last_error = None
            break
        except (httpx.TimeoutException, httpx.NetworkError, httpx.HTTPStatusError, ValueError) as exc:
            last_error = exc
            retryable = not isinstance(exc, httpx.HTTPStatusError) or exc.response.status_code == 429 or exc.response.status_code in {500, 502, 503, 504}
            if attempt < 2 and retryable:
                await asyncio.sleep(0.2 * (2 ** attempt))
                continue
            break
    else:
        data = None
    if last_error is not None:
        if stale_if_error and cached and now - cached[0] <= STALE_MARKET_CACHE_SECONDS:
            return cached[1]
        raise MarketDataError(f"Unable to retrieve valid market data from {exchange}: {str(last_error)[:160]}") from last_error

    if len(_cache) >= CACHE_MAX_ENTRIES:
        oldest_key = min(_cache, key=lambda item: _cache[item][0])
        _cache.pop(oldest_key, None)

    if CACHE_TTL_SECONDS and not fresh_okx_market_data:
        _cache[key] = (now, data)

    return data



# Coalesce identical exchange requests across concurrent API handlers. The
# underlying TTL cache remains the source of truth; this layer only prevents
# duplicate upstream calls while one request is already in progress.
_INFLIGHT_EXCHANGE_REQUESTS: dict[tuple, asyncio.Task] = {}


async def _get(
    path: str,
    params: dict[str, Any],
    market: str,
    exchange: str = "binance",
    stale_if_error: bool = True,
    force_refresh: bool = False,
) -> Any:
    key = (
        exchange,
        market,
        path,
        tuple(sorted((str(name), repr(value)) for name, value in params.items())),
        bool(stale_if_error),
        bool(force_refresh),
    )
    task = _INFLIGHT_EXCHANGE_REQUESTS.get(key)
    if task is None or task.done():
        task = asyncio.create_task(
            _get_uncached(
                path,
                params,
                market,
                exchange=exchange,
                stale_if_error=stale_if_error,
                force_refresh=force_refresh,
            )
        )
        _INFLIGHT_EXCHANGE_REQUESTS[key] = task

        def clear_completed(completed: asyncio.Task, request_key=key) -> None:
            if _INFLIGHT_EXCHANGE_REQUESTS.get(request_key) is completed:
                _INFLIGHT_EXCHANGE_REQUESTS.pop(request_key, None)

        task.add_done_callback(clear_completed)

    # A disconnected browser must not cancel the shared upstream request for
    # other callers waiting on the same symbol/interval/source.
    return await asyncio.shield(task)


async def _bybit_klines(
    symbol: str,
    interval: str,
    limit: int,
    market: str,
    end_time: int | None = None,
) -> Any:
    bybit_interval = _BYBIT_INTERVALS.get(interval)
    if bybit_interval is None:
        raise MarketDataError(f"Unsupported Bybit interval: {interval}")

    category = "linear" if market == "futures" else "spot"
    rows_by_time = {}

    while len(rows_by_time) < limit:
        request_limit = min(1000, limit - len(rows_by_time))
        params = {
            "category": category,
            "symbol": symbol,
            "interval": bybit_interval,
            "limit": request_limit,
        }
        if end_time is not None:
            params["end"] = end_time

        data = await _get(
            "/v5/market/kline",
            params,
            market,
            exchange="bybit",
        )
        if not isinstance(data, dict) or data.get("retCode") != 0:
            message = data.get("retMsg", "Invalid Bybit response") if isinstance(data, dict) else "Invalid Bybit response"
            raise MarketDataError(f"Bybit API error: {message}")

        try:
            raw_rows = data["result"]["list"]
            if not raw_rows:
                break
            timestamps = [int(row[0]) for row in raw_rows if len(row) >= 7]
            if not timestamps:
                break
            oldest = min(timestamps)
            if end_time is not None and oldest >= end_time:
                break
            for row in raw_rows:
                if len(row) >= 7:
                    rows_by_time[int(row[0])] = [
                        row[0], row[1], row[2], row[3], row[4], row[5],
                        None, row[6], None, None, None, None,
                    ]
            end_time = oldest - 1
        except (KeyError, TypeError, IndexError, ValueError) as exc:
            raise MarketDataError("Invalid Bybit kline data") from exc

        if len(raw_rows) < request_limit:
            break

    return [rows_by_time[key] for key in sorted(rows_by_time)][-limit:]


async def _okx_klines(
    symbol: str,
    interval: str,
    limit: int,
    market: str,
    before: int | None = None,
) -> Any:
    okx_interval = _OKX_INTERVALS.get(interval)
    if okx_interval is None:
        raise MarketDataError(f"Unsupported OKX interval: {interval}")

    inst_id = symbol.replace("USDT", "-USDT")
    if market == "futures":
        inst_id += "-SWAP"

    target = min(limit, MAX_CANDLES)
    rows_by_time = {}
    cursor = str(before) if before is not None else None

    while len(rows_by_time) < target:
        request_limit = min(100 if cursor is not None else 300, target - len(rows_by_time))
        path = (
            "/api/v5/market/candles"
            if cursor is None
            else "/api/v5/market/history-candles"
        )
        params = {
            "instId": inst_id,
            "bar": okx_interval,
            "limit": request_limit,
        }
        if cursor is not None:
            params["after"] = cursor

        data = await _get(path, params, market, exchange="okx")

        if not isinstance(data, dict) or data.get("code") != "0":
            message = data.get("msg", "Invalid OKX response") if isinstance(data, dict) else "Invalid OKX response"
            raise MarketDataError(f"OKX API error: {message}")

        raw_rows = data.get("data")
        if not isinstance(raw_rows, list) or not raw_rows:
            break

        try:
            timestamps = [
                int(row[0]) for row in raw_rows
                if isinstance(row, (list, tuple)) and len(row) >= 9
            ]
            if not timestamps:
                raise ValueError("Missing candle timestamps")

            oldest = min(timestamps)
            if cursor is not None and oldest >= int(cursor):
                break

            for row in raw_rows:
                if len(row) < 9 or row[8] != "1":
                    continue
                rows_by_time[row[0]] = [
                    row[0], row[1], row[2], row[3], row[4], row[5],
                    None, row[7], None, None, None, None,
                ]

            cursor = str(oldest)

        except (KeyError, TypeError, IndexError, ValueError) as exc:
            raise MarketDataError("Invalid OKX candle data") from exc

    rows = sorted(rows_by_time.values(), key=lambda row: int(row[0]))
    return rows[-target:]


async def klines(
    symbol: str,
    interval: str,
    limit: int,
    market: str,
    exchange: str = "binance",
) -> Any:
    safe_limit = min(MAX_CANDLES, max(100, limit))

    if exchange == "bybit":
        return await _bybit_klines(symbol, interval, safe_limit, market)
    if exchange == "okx":
        return await _okx_klines(symbol, interval, safe_limit, market)

    if exchange != "binance":
        raise MarketDataError(f"Unsupported exchange: {exchange}")

    path = "/fapi/v1/klines" if market == "futures" else "/api/v3/klines"
    rows_by_time = {}
    end_time = None

    while len(rows_by_time) < safe_limit:
        request_limit = min(1000, safe_limit - len(rows_by_time))
        params = {"symbol": symbol, "interval": interval, "limit": request_limit}
        if end_time is not None:
            params["endTime"] = end_time
        data = await _get(path, params, market)
        if not isinstance(data, list):
            raise MarketDataError("Invalid Binance kline response")
        if not data:
            break
        try:
            timestamps = [int(row[0]) for row in data if len(row) >= 6]
            if not timestamps:
                break
            oldest = min(timestamps)
            if end_time is not None and oldest >= end_time:
                break
            for row in data:
                if len(row) >= 6:
                    rows_by_time[int(row[0])] = row
            end_time = oldest - 1
        except (TypeError, ValueError, IndexError) as exc:
            raise MarketDataError("Invalid Binance kline data") from exc
        if len(data) < request_limit:
            break

    return [rows_by_time[key] for key in sorted(rows_by_time)][-safe_limit:]


async def klines_before(symbol: str, interval: str, limit: int, market: str, exchange: str, before_ms: int) -> Any:
    """Return bounded market-history candles strictly older than a timestamp."""
    safe_limit = min(MAX_CANDLES, max(100, int(limit)))
    cursor = max(1, int(before_ms)) - 1
    if exchange == "bybit":
        return await _bybit_klines(symbol, interval, safe_limit, market, end_time=cursor)
    if exchange == "okx":
        return await _okx_klines(symbol, interval, safe_limit, market, before=cursor)
    if exchange != "binance":
        raise MarketDataError(f"Unsupported exchange: {exchange}")
    path = "/fapi/v1/klines" if market == "futures" else "/api/v3/klines"
    rows_by_time = {}
    end_time = cursor
    while len(rows_by_time) < safe_limit:
        request_limit = min(1000, safe_limit - len(rows_by_time))
        data = await _get(path, {"symbol": symbol, "interval": interval, "limit": request_limit, "endTime": end_time}, market)
        if not isinstance(data, list):
            raise MarketDataError("Invalid Binance historical kline response")
        if not data:
            break
        try:
            timestamps = [int(row[0]) for row in data if len(row) >= 6]
            if not timestamps:
                break
            oldest = min(timestamps)
            if oldest >= end_time:
                break
            for row in data:
                if len(row) >= 6 and int(row[0]) < int(before_ms):
                    rows_by_time[int(row[0])] = row
            end_time = oldest - 1
        except (TypeError, ValueError, IndexError) as exc:
            raise MarketDataError("Invalid Binance historical kline data") from exc
        if len(data) < request_limit:
            break
    return [rows_by_time[key] for key in sorted(rows_by_time)][-safe_limit:]


async def ticker(
    symbol: str,
    market: str,
    exchange: str = "binance",
) -> Any:
    if exchange == "bybit":
        category = "linear" if market == "futures" else "spot"
        data = await _get(
            "/v5/market/tickers",
            {"category": category, "symbol": symbol},
            market,
            exchange="bybit",
        )
        if not isinstance(data, dict) or data.get("retCode") != 0:
            raise MarketDataError("Invalid Bybit ticker response")
        try:
            item = data["result"]["list"][0]
            return {
                "lastPrice": item["lastPrice"],
                "priceChangePercent": float(item["price24hPcnt"]) * 100,
                "quoteVolume": item["turnover24h"],
                "as_of": int(data.get("time") or item.get("ts") or 0) or None,
            }
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise MarketDataError("Invalid Bybit ticker data") from exc

    if exchange == "okx":
        inst_id = symbol.replace("USDT", "-USDT")
        if market == "futures":
            inst_id += "-SWAP"

        data = await _get(
            "/api/v5/market/ticker",
            {"instId": inst_id},
            market,
            exchange="okx",
        )
        if not isinstance(data, dict) or data.get("code") != "0":
            raise MarketDataError("Invalid OKX ticker response")

        try:
            item = data["data"][0]
            last = float(item["last"])
            opened = float(item["open24h"])
            volume = float(item["volCcy24h"])

            if opened <= 0:
                raise ValueError("Invalid 24h opening price")

            if market == "futures":
                volume *= last

            return {
                "lastPrice": item["last"],
                "priceChangePercent": (last - opened) / opened * 100,
                "quoteVolume": volume,
                "as_of": int(item.get("ts") or 0) or None,
            }
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise MarketDataError("Invalid OKX ticker data") from exc

    if exchange != "binance":
        raise MarketDataError(f"Unsupported exchange: {exchange}")

    path = (
        "/fapi/v1/ticker/24hr"
        if market == "futures"
        else "/api/v3/ticker/24hr"
    )
    return await _get(path, {"symbol": symbol}, market)


def _coinbase_product_id(symbol: str) -> str:
    normalized = symbol.upper()
    if not normalized.endswith("USDT") or len(normalized) <= 4:
        raise MarketDataError("Coinbase fallback supports USDT-quoted crypto pairs only")
    return f"{normalized[:-4]}-USD"


async def coinbase_klines(symbol: str, interval: str, limit: int = 500) -> list[list[Any]]:
    """Fetch and normalize completed Coinbase Exchange candles."""
    granularities = {"15m": 900, "1h": 3600, "4h": 3600, "1d": 86400}
    granularity = granularities.get(interval)
    if granularity is None:
        raise MarketDataError(f"Coinbase does not support fallback timeframe: {interval}")
    aggregate = 4 if interval == "4h" else 1
    requested = min(MAX_CANDLES, max(100, int(limit)))
    target = requested * aggregate
    product = _coinbase_product_id(symbol)
    rows_by_time: dict[int, list[Any]] = {}
    end = int(time.time())
    while len(rows_by_time) < target:
        start = max(0, end - 300 * granularity)
        try:
            async with _REQUEST_SEMAPHORE:
                async with httpx.AsyncClient(timeout=httpx.Timeout(TIMEOUT, connect=min(TIMEOUT, 5.0))) as client:
                    response = await client.get(
                        f"{COINBASE_BASE_URL}/products/{product}/candles",
                        params={"start": start, "end": end, "granularity": granularity},
                    )
                    response.raise_for_status()
                    payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise MarketDataError("Unable to retrieve valid market data from Coinbase Exchange") from exc
        if not isinstance(payload, list) or not payload:
            break
        stamps = []
        for candle in payload:
            if not isinstance(candle, (list, tuple)) or len(candle) < 6:
                continue
            stamp = int(candle[0])
            stamps.append(stamp)
            rows_by_time[stamp] = [
                stamp * 1000, candle[3], candle[2], candle[1], candle[4], candle[5],
                (stamp + granularity) * 1000 - 1, None, None, None, None, None,
            ]
        if not stamps:
            break
        oldest = min(stamps)
        if oldest >= end or len(payload) < 300:
            break
        end = oldest
    rows = [rows_by_time[key] for key in sorted(rows_by_time)]
    if aggregate == 4:
        grouped: dict[int, list[list[Any]]] = {}
        for row in rows:
            bucket = (int(row[0]) // 14_400_000) * 14_400_000
            grouped.setdefault(bucket, []).append(row)
        rows = []
        for bucket, group in sorted(grouped.items()):
            if len(group) != 4:
                continue
            rows.append([
                bucket, group[0][1], max(float(item[2]) for item in group),
                min(float(item[3]) for item in group), group[-1][4],
                sum(float(item[5]) for item in group), bucket + 14_400_000 - 1,
                None, None, None, None, None,
            ])
    return rows[-requested:]


async def coinbase_ticker(symbol: str) -> dict[str, Any]:
    """Return Coinbase Exchange 24-hour ticker statistics."""
    product = _coinbase_product_id(symbol)
    try:
        async with _REQUEST_SEMAPHORE:
            async with httpx.AsyncClient(timeout=httpx.Timeout(TIMEOUT, connect=min(TIMEOUT, 5.0))) as client:
                response = await client.get(f"{COINBASE_BASE_URL}/products/{product}/stats")
                response.raise_for_status()
                data = response.json()
        last, opened = float(data["last"]), float(data["open"])
        volume = float(data.get("volume", 0))
        if last <= 0 or opened <= 0:
            raise ValueError("Invalid Coinbase ticker values")
        return {"lastPrice": last, "priceChangePercent": (last - opened) / opened * 100, "quoteVolume": volume * last}
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise MarketDataError("Unable to retrieve valid market data from Coinbase Exchange") from exc


def _change_percent_from_prices(current_price: Any, reference_price: Any) -> float:
    """Calculate a 24h percentage move from the current and 24h reference prices."""
    current = float(current_price)
    reference = float(reference_price)
    if not math.isfinite(current) or not math.isfinite(reference) or current <= 0 or reference <= 0:
        raise ValueError("Invalid current or 24h reference price")
    return (current - reference) / reference * 100


async def market_instruments(
    market: str,
    exchange: str = "binance",
    force_refresh: bool = False,
) -> list[dict[str, Any]]:
    """Return active USDT trading pairs with their 24h market data."""
    if market not in {"spot", "futures"}:
        raise MarketDataError("Market must be spot or futures")

    if exchange not in {"binance", "bybit", "okx"}:
        raise MarketDataError(f"Unsupported exchange: {exchange}")

    instruments = {}
    tickers = {}

    if exchange == "binance":
        futures = market == "futures"
        info_path = "/fapi/v1/exchangeInfo" if futures else "/api/v3/exchangeInfo"
        ticker_path = "/fapi/v1/ticker/24hr" if futures else "/api/v3/ticker/24hr"

        info = await _get(info_path, {}, market, stale_if_error=not force_refresh, force_refresh=force_refresh)
        try:
            prices = await _get(ticker_path, {}, market, stale_if_error=not force_refresh, force_refresh=force_refresh)
        except MarketDataError:
            # Pair discovery must remain available even when the 24h ticker feed is down.
            prices = []

        for item in info.get("symbols", []):
            if (
                item.get("status") == "TRADING"
                and item.get("quoteAsset") == "USDT"
                and (not futures or item.get("contractType") == "PERPETUAL")
                and (futures or item.get("isSpotTradingAllowed", True))
            ):
                instruments[item["symbol"]] = item

        tickers = {
            item["symbol"]: item
            for item in prices
            if item.get("symbol") in instruments
        }
        for ticker_item in tickers.values():
            try:
                ticker_item["tickerAsOf"] = int(ticker_item.get("closeTime") or 0) or None
            except (TypeError, ValueError, OverflowError):
                ticker_item["tickerAsOf"] = None

    elif exchange == "bybit":
        category = "linear" if market == "futures" else "spot"
        cursor = None

        while True:
            params = {"category": category, "limit": 1000}
            if cursor:
                params["cursor"] = cursor

            data = await _get(
                "/v5/market/instruments-info",
                params,
                market,
                exchange="bybit",
                stale_if_error=not force_refresh, force_refresh=force_refresh,
            )

            if not isinstance(data, dict) or data.get("retCode") != 0:
                raise MarketDataError("Invalid Bybit instruments response")

            result = data.get("result", {})
            for item in result.get("list", []):
                if (
                    item.get("status") == "Trading"
                    and item.get("quoteCoin") == "USDT"
                    and item.get("symbol", "").endswith("USDT")
                    and (
                        market == "spot"
                        or item.get("contractType") == "LinearPerpetual"
                    )
                ):
                    instruments[item["symbol"]] = item

            next_cursor = result.get("nextPageCursor")
            if not next_cursor or next_cursor == cursor:
                break
            cursor = next_cursor

        try:
            data = await _get(
                "/v5/market/tickers",
                {"category": category},
                market,
                exchange="bybit",
                stale_if_error=not force_refresh, force_refresh=force_refresh,
            )
        except MarketDataError:
            data = None
        if not isinstance(data, dict) or data.get("retCode") != 0:
            data = {"result": {"list": []}}

        provider_time = data.get("time")
        tickers = {
            item["symbol"]: item
            for item in data.get("result", {}).get("list", [])
            if item.get("symbol") in instruments
        }
        for ticker_item in tickers.values():
            try:
                ticker_item["tickerAsOf"] = int(ticker_item.get("ts") or provider_time or 0) or None
            except (TypeError, ValueError, OverflowError):
                ticker_item["tickerAsOf"] = None

    else:
        inst_type = "SWAP" if market == "futures" else "SPOT"

        info = await _get(
            "/api/v5/public/instruments",
            {"instType": inst_type},
            market,
            exchange="okx",
            stale_if_error=not force_refresh, force_refresh=force_refresh,
        )
        if not isinstance(info, dict) or info.get("code") != "0":
            raise MarketDataError("Invalid OKX instruments response")

        for item in info.get("data", []):
            inst_id = item.get("instId", "")
            valid = (
                item.get("state") == "live"
                and (
                    item.get("settleCcy") == "USDT"
                    if market == "futures"
                    else item.get("quoteCcy") == "USDT"
                )
            )
            if valid and inst_id.endswith("-USDT-SWAP" if market == "futures" else "-USDT"):
                symbol = inst_id.replace("-USDT-SWAP", "").replace("-USDT", "") + "USDT"
                instruments[symbol] = item

        try:
            data = await _get(
                "/api/v5/market/tickers",
                {"instType": inst_type},
                market,
                exchange="okx",
                stale_if_error=not force_refresh, force_refresh=force_refresh,
            )
        except MarketDataError:
            data = None
        if not isinstance(data, dict) or data.get("code") != "0":
            data = {"data": []}

        for item in data.get("data", []):
            inst_id = item.get("instId", "")
            symbol = inst_id.replace("-USDT-SWAP", "").replace("-USDT", "") + "USDT"
            if symbol in instruments:
                try:
                    item["tickerAsOf"] = int(item.get("ts") or 0) or None
                except (TypeError, ValueError, OverflowError):
                    item["tickerAsOf"] = None
                tickers[symbol] = item

    results = []

    for symbol, instrument in instruments.items():
        item = tickers.get(symbol)
        if not item:
            # Preserve the tradable pair in the selector; price metrics can refresh later.
            results.append({
                "symbol": symbol,
                "baseAsset": symbol[:-4],
                "price": 0.0,
                "change24h": 0.0,
                "volume": 0.0,
                "tickerAvailable": False,
            })
            continue

        try:
            if exchange == "okx":
                last = float(item["last"])
                opened = float(item["open24h"])
                if market == "spot":
                    volume = float(item.get("volCcy24h", 0))
                else:
                    volume = float(item.get("volCcy24h", 0)) * last
            else:
                last = float(item["lastPrice"])
                provider_change = (
                    float(item["priceChangePercent"])
                    if exchange == "binance"
                    else float(item["price24hPcnt"]) * 100
                )
                volume = float(
                    item["quoteVolume"]
                    if exchange == "binance"
                    else item["turnover24h"]
                )
                # Prefer the venue's actual 24h reference price so every asset's
                # percentage is derived consistently from price movement.
                reference_key = "openPrice" if exchange == "binance" else "prevPrice24h"
                try:
                    opened = float(item.get(reference_key))
                except (TypeError, ValueError):
                    opened = 0.0
                change = (
                    _change_percent_from_prices(last, opened)
                    if math.isfinite(opened) and opened > 0
                    else provider_change
                )

            if exchange == "okx":
                change = _change_percent_from_prices(last, opened)

            results.append({
                "symbol": symbol,
                "baseAsset": symbol[:-4],
                "price": last,
                "change24h": change,
                "volume": volume,
                "tickerAvailable": True,
                "tickerAsOf": item.get("tickerAsOf"),
            })
        except (KeyError, TypeError, ValueError, ZeroDivisionError):
            continue

    return results


async def derivatives_snapshot(symbol: str, exchange: str = "binance") -> dict[str, Any]:
    """Return public perpetual-swap positioning metrics where the venue exposes them."""
    if exchange == "binance":
        premium, interest = await asyncio.gather(
            _get("/fapi/v1/premiumIndex", {"symbol": symbol}, "futures"),
            _get("/fapi/v1/openInterest", {"symbol": symbol}, "futures"),
        )
        try:
            mark_price = float(premium["markPrice"])
            native_open_interest = float(interest["openInterest"])
            if not math.isfinite(mark_price) or mark_price <= 0 or not math.isfinite(native_open_interest) or native_open_interest < 0:
                raise ValueError("Invalid Binance open-interest units")
            return {
                "exchange": exchange, "symbol": symbol,
                "fundingRate": float(premium["lastFundingRate"]),
                "nextFundingTime": int(premium["nextFundingTime"]),
                "markPrice": mark_price,
                "indexPrice": float(premium["indexPrice"]),
                "openInterest": native_open_interest * mark_price,
                "openInterestUnit": "USD notional",
                "openInterestNative": native_open_interest,
                "openInterestNativeUnit": symbol[:-4],
                "available": True,
            }
        except (KeyError, TypeError, ValueError) as exc:
            raise MarketDataError("Invalid Binance derivatives response") from exc

    if exchange == "bybit":
        data = await _get("/v5/market/tickers", {"category": "linear", "symbol": symbol}, "futures", exchange="bybit")
        if not isinstance(data, dict) or data.get("retCode") != 0:
            raise MarketDataError("Invalid Bybit derivatives response")
        try:
            item = data["result"]["list"][0]
            mark_price = float(item["markPrice"])
            native_open_interest = float(item["openInterest"])
            if not math.isfinite(mark_price) or mark_price <= 0 or not math.isfinite(native_open_interest) or native_open_interest < 0:
                raise ValueError("Invalid Bybit open-interest units")
            return {
                "exchange": exchange, "symbol": symbol,
                "fundingRate": float(item["fundingRate"]),
                "nextFundingTime": int(item["nextFundingTime"]),
                "markPrice": mark_price,
                "indexPrice": float(item["indexPrice"]),
                "openInterest": native_open_interest * mark_price,
                "openInterestUnit": "USD notional",
                "openInterestNative": native_open_interest,
                "openInterestNativeUnit": symbol[:-4],
                "available": True,
            }
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise MarketDataError("Invalid Bybit derivatives data") from exc

    if exchange == "okx":
        inst_id = symbol.replace("USDT", "-USDT") + "-SWAP"
        funding, interest = await asyncio.gather(
            _get("/api/v5/public/funding-rate", {"instId": inst_id}, "futures", exchange="okx"),
            _get("/api/v5/public/open-interest", {"instType": "SWAP", "instId": inst_id}, "futures", exchange="okx"),
        )
        if not isinstance(funding, dict) or funding.get("code") != "0" or not isinstance(interest, dict) or interest.get("code") != "0":
            raise MarketDataError("Invalid OKX derivatives response")

        # Mark and index prices are useful context, but should not make the
        # core funding/open-interest feed unavailable if either optional
        # endpoint is temporarily down.
        mark_result, index_result = await asyncio.gather(
            _get("/api/v5/public/mark-price", {"instType": "SWAP", "instId": inst_id}, "futures", exchange="okx"),
            _get("/api/v5/market/index-tickers", {"instId": inst_id.replace("-SWAP", "")}, "futures", exchange="okx"),
            return_exceptions=True,
        )
        try:
            f = funding["data"][0]
            oi = interest["data"][0]
            mark_data = mark_result.get("data", []) if isinstance(mark_result, dict) and mark_result.get("code") == "0" else []
            index_data = index_result.get("data", []) if isinstance(index_result, dict) and index_result.get("code") == "0" else []
            mark_price = float(mark_data[0]["markPx"]) if mark_data and mark_data[0].get("markPx") else None
            index_price = float(index_data[0]["idxPx"]) if index_data and index_data[0].get("idxPx") else None

            # Compare perpetual open interest on one notional basis across venues.
            # OKX defines oiUsd as USD notional and oi as contract count.
            if oi.get("oiUsd") in (None, ""):
                raise ValueError("OKX did not provide oiUsd notional")
            open_interest = float(oi["oiUsd"])
            if not math.isfinite(open_interest) or open_interest < 0:
                raise ValueError("Invalid OKX USD notional open interest")
            open_interest_unit = "USD notional"

            return {
                "exchange": exchange, "symbol": symbol,
                "fundingRate": float(f["fundingRate"]),
                "nextFundingTime": int(f["nextFundingTime"]),
                "markPrice": mark_price, "indexPrice": index_price,
                "openInterest": open_interest,
                "openInterestUnit": open_interest_unit,
                "openInterestNative": float(oi["oi"]),
                "openInterestNativeUnit": "contracts",
                "openInterestAsOf": int(oi.get("ts") or 0) or None,
                "available": True,
            }
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise MarketDataError("Invalid OKX derivatives data") from exc

    raise MarketDataError(f"Unsupported exchange: {exchange}")


async def funding_snapshot(symbol: str) -> dict[str, Any]:
    """Fetch live OKX perpetual funding, with an explicit Binance Futures fallback."""
    inst_id = symbol.replace("USDT", "-USDT") + "-SWAP"
    okx_error = ""
    okx_missing = False
    try:
        data = await _get("/api/v5/public/funding-rate", {"instId": inst_id}, "futures", exchange="okx", force_refresh=True, stale_if_error=False)
        if not isinstance(data, dict) or data.get("code") != "0" or not data.get("data"):
            code = str(data.get("code", "")) if isinstance(data, dict) else ""
            message = str(data.get("msg", "")) if isinstance(data, dict) else ""
            okx_missing = code == "51001" or "does not exist" in message.lower() or "instrument not found" in message.lower()
            raise MarketDataError(f"OKX perpetual {inst_id} unavailable ({code or 'empty response'}): {message or 'no funding record'}")
        item = data["data"][0]
        rate = float(item["fundingRate"])
        next_time = int(item.get("nextFundingTime") or 0)
        if not math.isfinite(rate) or next_time <= 0:
            raise ValueError("Invalid OKX funding values")
        return {"exchange": "okx", "symbol": symbol, "fundingRate": rate, "nextFundingTime": next_time, "available": True}
    except (MarketDataError, KeyError, IndexError, TypeError, ValueError, httpx.HTTPError) as exc:
        okx_error = str(exc)
        lowered = okx_error.lower()
        okx_missing = okx_missing or any(token in lowered for token in ("51001", "does not exist", "instrument not found"))

    try:
        data = await _get("/fapi/v1/premiumIndex", {"symbol": symbol}, "futures", force_refresh=True, stale_if_error=False)
        rate = float(data["lastFundingRate"])
        next_time = int(data["nextFundingTime"])
        if not math.isfinite(rate) or next_time <= 0:
            raise ValueError("Invalid Binance funding values")
        return {"exchange": "binance", "symbol": symbol, "fundingRate": rate, "nextFundingTime": next_time, "available": True, "fallback": True}
    except (MarketDataError, KeyError, TypeError, ValueError, httpx.HTTPError) as exc:
        binance_error = str(exc)
        lowered = binance_error.lower()
        binance_missing = any(token in lowered for token in ("-1121", "invalid symbol", "unknown symbol", "symbol not found"))
        if okx_missing and binance_missing:
            raise MarketDataError(f"No listed USDT perpetual contract was found for {symbol} on OKX or Binance Futures.") from exc
        if okx_missing:
            raise MarketDataError(f"OKX has no listed USDT perpetual contract for {symbol}; Binance Futures funding fallback failed: {binance_error[:140]}") from exc
        raise MarketDataError(f"Perpetual funding is temporarily unavailable; OKX: {okx_error[:140] or 'no response'}; Binance: {binance_error[:140]}") from exc



async def order_book(symbol: str, market: str, exchange: str = "binance", limit: int = 20) -> dict[str, Any]:
    """Return normalized public L2 order book; quantities remain in venue-native units."""
    limit = min(100, max(5, int(limit)))
    if exchange == "binance":
        path = "/fapi/v1/depth" if market == "futures" else "/api/v3/depth"
        data = await _get(path, {"symbol": symbol, "limit": limit}, market)
        bids, asks = data.get("bids", []), data.get("asks", [])
    elif exchange == "bybit":
        data = await _get("/v5/market/orderbook", {"category": "linear" if market == "futures" else "spot", "symbol": symbol, "limit": limit}, market, exchange="bybit")
        if not isinstance(data, dict) or data.get("retCode") != 0:
            raise MarketDataError("Invalid Bybit order book response")
        bids, asks = data.get("result", {}).get("b", []), data.get("result", {}).get("a", [])
    elif exchange == "okx":
        inst_id = symbol.replace("USDT", "-USDT") + ("-SWAP" if market == "futures" else "")
        data = await _get("/api/v5/market/books", {"instId": inst_id, "sz": limit}, market, exchange="okx")
        if not isinstance(data, dict) or data.get("code") != "0":
            raise MarketDataError("Invalid OKX order book response")
        try:
            bids, asks = data["data"][0]["bids"], data["data"][0]["asks"]
        except (KeyError, IndexError, TypeError) as exc:
            raise MarketDataError("Invalid OKX order book data") from exc
    else:
        raise MarketDataError(f"Unsupported exchange: {exchange}")

    try:
        normalized_bids = [{"price": float(row[0]), "quantity": float(row[1])} for row in bids[:limit]]
        normalized_asks = [{"price": float(row[0]), "quantity": float(row[1])} for row in asks[:limit]]
        best_bid = normalized_bids[0]["price"] if normalized_bids else None
        best_ask = normalized_asks[0]["price"] if normalized_asks else None
        bid_depth = sum(level["price"] * level["quantity"] for level in normalized_bids)
        ask_depth = sum(level["price"] * level["quantity"] for level in normalized_asks)

        # Only expose normalized quote depth when instrument metadata proves
        # that venue quantities can be converted into USDT notional.
        bid_depth_normalized = None
        ask_depth_normalized = None
        depth_normalization = "unavailable"
        if exchange == "binance":
            info_path = "/fapi/v1/exchangeInfo" if market == "futures" else "/api/v3/exchangeInfo"
            try:
                info = await _get(info_path, {}, market)
                instruments = info.get("symbols", []) if isinstance(info, dict) else []
                instrument = next((item for item in instruments if item.get("symbol") == symbol), None)
                verified = bool(
                    instrument
                    and instrument.get("status") == "TRADING"
                    and instrument.get("quoteAsset") == "USDT"
                    and (market != "spot" or instrument.get("isSpotTradingAllowed", True))
                )
                if verified:
                    bid_depth_normalized = bid_depth
                    ask_depth_normalized = ask_depth
                    depth_normalization = "price_times_base_quantity"
            except (MarketDataError, TypeError, AttributeError):
                pass
        elif exchange == "okx" and market == "spot":
            inst_id = symbol.replace("USDT", "-USDT")
            info = await _get("/api/v5/public/instruments", {"instType": "SPOT", "instId": inst_id}, market, exchange="okx")
            instruments = info.get("data", []) if isinstance(info, dict) and info.get("code") == "0" else []
            instrument = next((item for item in instruments if item.get("instId") == inst_id and item.get("state") == "live" and item.get("quoteCcy") == "USDT"), None)
            if instrument:
                bid_depth_normalized = bid_depth
                ask_depth_normalized = ask_depth
                depth_normalization = "price_times_base_quantity"
        elif exchange == "okx" and market == "futures":
            inst_id = symbol.replace("USDT", "-USDT") + "-SWAP"
            try:
                info = await _get("/api/v5/public/instruments", {"instType": "SWAP", "instId": inst_id}, market, exchange="okx")
                instruments = info.get("data", []) if isinstance(info, dict) and info.get("code") == "0" else []
                instrument = next((item for item in instruments if item.get("instId") == inst_id), None)
                if (
                    instrument
                    and instrument.get("ctType") == "linear"
                    and instrument.get("settleCcy") == "USDT"
                    and instrument.get("ctValCcy") not in {None, "USDT", "USD"}
                ):
                    contract_value = float(instrument["ctVal"])
                    if contract_value > 0:
                        bid_depth_normalized = sum(level["price"] * level["quantity"] * contract_value for level in normalized_bids)
                        ask_depth_normalized = sum(level["price"] * level["quantity"] * contract_value for level in normalized_asks)
                        depth_normalization = "contract_value"
            except (MarketDataError, KeyError, TypeError, ValueError, AttributeError):
                pass

        total = bid_depth + ask_depth
        normalized_total = (
            bid_depth_normalized + ask_depth_normalized
            if bid_depth_normalized is not None and ask_depth_normalized is not None
            else None
        )
        return {
            "exchange": exchange, "market": market, "symbol": symbol,
            "bids": normalized_bids, "asks": normalized_asks,
            "bestBid": best_bid, "bestAsk": best_ask,
            "spread": (best_ask - best_bid) if best_bid is not None and best_ask is not None else None,
            "spreadBps": ((best_ask - best_bid) / ((best_ask + best_bid) / 2) * 10000) if best_bid and best_ask else None,
            "bidDepthQuote": bid_depth, "askDepthQuote": ask_depth,
            "bidDepthQuoteNormalized": bid_depth_normalized,
            "askDepthQuoteNormalized": ask_depth_normalized,
            "depthNormalization": depth_normalization,
            "imbalance": ((bid_depth_normalized - ask_depth_normalized) / normalized_total) if normalized_total else (((bid_depth - ask_depth) / total) if total else None),
            "depthUnit": "USDT" if normalized_total is not None else None,
            "levels": limit,
            "disclaimer": "Snapshot of public order-book depth; not a prediction and may change immediately.",
        }
    except (TypeError, ValueError, IndexError) as exc:
        raise MarketDataError("Invalid normalized order book data") from exc
