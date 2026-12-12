"""HTTP client and bounded cache for exchange market data."""
from __future__ import annotations

import time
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


async def _get(
    path: str,
    params: dict[str, Any],
    market: str,
    exchange: str = "binance",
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

    if cached and now - cached[0] < CACHE_TTL_SECONDS:
        return cached[1]

    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            response = await client.get(f"{base_url}{path}", params=params)
            response.raise_for_status()
            data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise MarketDataError(
            f"Unable to retrieve valid market data from {exchange}"
        ) from exc

    if len(_cache) >= CACHE_MAX_ENTRIES:
        oldest_key = min(_cache, key=lambda item: _cache[item][0])
        _cache.pop(oldest_key, None)

    if CACHE_TTL_SECONDS:
        _cache[key] = (now, data)

    return data


async def _bybit_klines(
    symbol: str,
    interval: str,
    limit: int,
    market: str,
) -> Any:
    bybit_interval = _BYBIT_INTERVALS.get(interval)
    if bybit_interval is None:
        raise MarketDataError(f"Unsupported Bybit interval: {interval}")

    category = "linear" if market == "futures" else "spot"

    data = await _get(
        "/v5/market/kline",
        {
            "category": category,
            "symbol": symbol,
            "interval": bybit_interval,
            "limit": limit,
        },
        market,
        exchange="bybit",
    )

    if not isinstance(data, dict) or data.get("retCode") != 0:
        message = data.get("retMsg", "Invalid Bybit response") if isinstance(data, dict) else "Invalid Bybit response"
        raise MarketDataError(f"Bybit API error: {message}")

    try:
        raw_rows = data["result"]["list"]
        rows = [
            [
                row[0], row[1], row[2], row[3], row[4], row[5],
                None, row[6], None, None, None, None,
            ]
            for row in raw_rows
            if len(row) >= 7
        ]
    except (KeyError, TypeError, IndexError) as exc:
        raise MarketDataError("Invalid Bybit kline data") from exc

    rows.sort(key=lambda row: int(row[0]))
    return rows


async def _okx_klines(
    symbol: str,
    interval: str,
    limit: int,
    market: str,
) -> Any:
    okx_interval = _OKX_INTERVALS.get(interval)
    if okx_interval is None:
        raise MarketDataError(f"Unsupported OKX interval: {interval}")

    inst_id = symbol.replace("USDT", "-USDT")
    if market == "futures":
        inst_id += "-SWAP"

    target = min(limit, MAX_CANDLES)
    rows_by_time = {}
    cursor = None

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

    return await _get(
        path,
        {"symbol": symbol, "interval": interval, "limit": safe_limit},
        market,
    )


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


async def market_instruments(
    market: str,
    exchange: str = "binance",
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

        info = await _get(info_path, {}, market)
        prices = await _get(ticker_path, {}, market)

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

        data = await _get(
            "/v5/market/tickers",
            {"category": category},
            market,
            exchange="bybit",
        )
        if not isinstance(data, dict) or data.get("retCode") != 0:
            raise MarketDataError("Invalid Bybit tickers response")

        tickers = {
            item["symbol"]: item
            for item in data.get("result", {}).get("list", [])
            if item.get("symbol") in instruments
        }

    else:
        inst_type = "SWAP" if market == "futures" else "SPOT"

        info = await _get(
            "/api/v5/public/instruments",
            {"instType": inst_type},
            market,
            exchange="okx",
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

        data = await _get(
            "/api/v5/market/tickers",
            {"instType": inst_type},
            market,
            exchange="okx",
        )
        if not isinstance(data, dict) or data.get("code") != "0":
            raise MarketDataError("Invalid OKX tickers response")

        for item in data.get("data", []):
            inst_id = item.get("instId", "")
            symbol = inst_id.replace("-USDT-SWAP", "").replace("-USDT", "") + "USDT"
            if symbol in instruments:
                tickers[symbol] = item

    results = []

    for symbol, instrument in instruments.items():
        item = tickers.get(symbol)
        if not item:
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
                change = (
                    float(item["priceChangePercent"])
                    if exchange == "binance"
                    else float(item["price24hPcnt"]) * 100
                )
                volume = float(
                    item["quoteVolume"]
                    if exchange == "binance"
                    else item["turnover24h"]
                )
                opened = last / (1 + change / 100) if change != -100 else 0

            if exchange == "okx":
                change = (last - opened) / opened * 100 if opened > 0 else 0

            results.append({
                "symbol": symbol,
                "baseAsset": symbol[:-4],
                "price": last,
                "change24h": change,
                "volume": volume,
            })
        except (KeyError, TypeError, ValueError, ZeroDivisionError):
            continue

    return results
