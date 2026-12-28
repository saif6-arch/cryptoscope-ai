"""HTTP client and bounded cache for exchange market data."""
from __future__ import annotations

import time
import asyncio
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
STALE_MARKET_CACHE_SECONDS = 600
_REQUEST_SEMAPHORE = asyncio.Semaphore(8)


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
    stale_if_error: bool = False,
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
        async with _REQUEST_SEMAPHORE:
            async with httpx.AsyncClient(timeout=httpx.Timeout(TIMEOUT, connect=min(TIMEOUT, 5.0))) as client:
                response = await client.get(f"{base_url}{path}", params=params)
                response.raise_for_status()
                data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        if stale_if_error and cached and now - cached[0] <= STALE_MARKET_CACHE_SECONDS:
            return cached[1]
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
    rows_by_time = {}
    end_time = None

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


async def _klines_from_exchange(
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


async def _ticker_from_exchange(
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


async def _market_instruments_from_exchange(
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

        info, prices = await asyncio.gather(
            _get(info_path, {}, market, stale_if_error=True),
            _get(ticker_path, {}, market, stale_if_error=True),
        )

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
                stale_if_error=True,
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
            stale_if_error=True,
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
            stale_if_error=True,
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
            stale_if_error=True,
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


async def _derivatives_snapshot_from_exchange(symbol: str, exchange: str = "binance") -> dict[str, Any]:
    """Return public perpetual-swap positioning metrics where the venue exposes them."""
    if exchange == "binance":
        premium, interest = await asyncio.gather(
            _get("/fapi/v1/premiumIndex", {"symbol": symbol}, "futures"),
            _get("/fapi/v1/openInterest", {"symbol": symbol}, "futures"),
        )
        try:
            return {
                "exchange": exchange, "symbol": symbol,
                "fundingRate": float(premium["lastFundingRate"]),
                "nextFundingTime": int(premium["nextFundingTime"]),
                "markPrice": float(premium["markPrice"]),
                "indexPrice": float(premium["indexPrice"]),
                "openInterest": float(interest["openInterest"]),
                "openInterestUnit": "contracts",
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
            return {
                "exchange": exchange, "symbol": symbol,
                "fundingRate": float(item["fundingRate"]),
                "nextFundingTime": int(item["nextFundingTime"]),
                "markPrice": float(item["markPrice"]),
                "indexPrice": float(item["indexPrice"]),
                "openInterest": float(item["openInterest"]),
                "openInterestUnit": "contracts",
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

            # Prefer USD notional for comparability. Otherwise report the
            # native contract count with an accurate unit label; oiCcy is
            # the coin amount and is not the unit of oi.
            if oi.get("oiUsd") not in (None, ""):
                open_interest = float(oi["oiUsd"])
                open_interest_unit = "USD notional"
            else:
                open_interest = float(oi["oi"])
                open_interest_unit = "contracts"

            return {
                "exchange": exchange, "symbol": symbol,
                "fundingRate": float(f["fundingRate"]),
                "nextFundingTime": int(f["nextFundingTime"]),
                "markPrice": mark_price, "indexPrice": index_price,
                "openInterest": open_interest,
                "openInterestUnit": open_interest_unit,
                "available": True,
            }
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise MarketDataError("Invalid OKX derivatives data") from exc

    raise MarketDataError(f"Unsupported exchange: {exchange}")


async def _order_book_from_exchange(symbol: str, market: str, exchange: str = "binance", limit: int = 20) -> dict[str, Any]:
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



class MarketDataRows(list):
    """List-compatible market payload carrying provenance without changing row shape."""

    def __init__(self, rows, source_used: str, is_fallback: bool, fetched_at: float):
        super().__init__(rows)
        self.source_used = source_used
        self.is_fallback = is_fallback
        self.fetched_at = fetched_at


def source_metadata(value: Any) -> dict[str, Any]:
    """Return explicit provider provenance for dictionaries and list-compatible results."""
    if isinstance(value, dict):
        source_used = value.get("source_used") or value.get("exchange") or "binance"
        return {
            "source_used": source_used,
            "is_fallback": bool(value.get("is_fallback", source_used == "okx_fallback")),
            "fetched_at": value.get("fetched_at", time.time()),
        }
    source_used = getattr(value, "source_used", "binance")
    return {
        "source_used": source_used,
        "is_fallback": bool(getattr(value, "is_fallback", source_used == "okx_fallback")),
        "fetched_at": getattr(value, "fetched_at", time.time()),
    }


def _tag_dict_result(data: dict[str, Any], source: str, fallback: bool) -> dict[str, Any]:
    fetched_at = time.time()
    source_used = "okx_fallback" if fallback else source
    tagged = dict(data)
    tagged.update({
        "exchange": source_used,
        "source_used": source_used,
        "is_fallback": fallback,
        "fetched_at": fetched_at,
    })
    return tagged


def _tag_rows_result(rows: list, source: str, fallback: bool) -> MarketDataRows:
    return MarketDataRows(
        rows,
        "okx_fallback" if fallback else source,
        fallback,
        time.time(),
    )


async def _binance_primary_with_okx_fallback(operation, *args, **kwargs):
    """Use Binance first; consult OKX only after a Binance market-data failure."""
    try:
        result = await operation(*args, exchange="binance", **kwargs)
        return result, False
    except MarketDataError as binance_error:
        try:
            result = await operation(*args, exchange="okx", **kwargs)
            return result, True
        except MarketDataError:
            raise binance_error


async def klines(
    symbol: str,
    interval: str,
    limit: int,
    market: str,
    exchange: str = "binance",
) -> Any:
    if exchange == "okx":
        exchange = "binance"
    if exchange != "binance":
        rows = await _klines_from_exchange(symbol, interval, limit, market, exchange=exchange)
        return _tag_rows_result(rows, exchange, False)
    async def fetch_candles(*args, exchange):
        rows = await _klines_from_exchange(*args, exchange=exchange)
        if not isinstance(rows, list) or len(rows) < 50:
            raise MarketDataError(f"Insufficient {exchange} candle data")
        return rows

    rows, fallback = await _binance_primary_with_okx_fallback(
        fetch_candles, symbol, interval, limit, market
    )
    return _tag_rows_result(rows, "binance", fallback)


async def ticker(symbol: str, market: str, exchange: str = "binance") -> Any:
    if exchange == "okx":
        exchange = "binance"
    if exchange != "binance":
        data = await _ticker_from_exchange(symbol, market, exchange=exchange)
        return _tag_dict_result(data, exchange, False)
    async def fetch_ticker(*args, exchange):
        data = await _ticker_from_exchange(*args, exchange=exchange)
        if not isinstance(data, dict) or not data.get("lastPrice"):
            raise MarketDataError(f"Invalid {exchange} ticker snapshot")
        return data

    data, fallback = await _binance_primary_with_okx_fallback(
        fetch_ticker, symbol, market
    )
    return _tag_dict_result(data, "binance", fallback)


async def market_instruments(market: str, exchange: str = "binance") -> list[dict[str, Any]]:
    if exchange == "okx":
        exchange = "binance"
    if exchange != "binance":
        rows = await _market_instruments_from_exchange(market, exchange=exchange)
        return _tag_rows_result(rows, exchange, False)
    async def fetch_universe(*args, exchange):
        rows = await _market_instruments_from_exchange(*args, exchange=exchange)
        if not rows:
            raise MarketDataError(f"Empty {exchange} market universe")
        return rows

    rows, fallback = await _binance_primary_with_okx_fallback(
        fetch_universe, market
    )
    return _tag_rows_result(rows, "binance", fallback)


async def derivatives_snapshot(symbol: str, exchange: str = "binance") -> dict[str, Any]:
    if exchange == "okx":
        exchange = "binance"
    if exchange != "binance":
        data = await _derivatives_snapshot_from_exchange(symbol, exchange=exchange)
        return _tag_dict_result(data, exchange, False)
    data, fallback = await _binance_primary_with_okx_fallback(
        _derivatives_snapshot_from_exchange, symbol
    )
    return _tag_dict_result(data, "binance", fallback)


async def order_book(
    symbol: str,
    market: str,
    exchange: str = "binance",
    limit: int = 20,
) -> dict[str, Any]:
    if exchange == "okx":
        exchange = "binance"
    if exchange != "binance":
        data = await _order_book_from_exchange(symbol, market, exchange=exchange, limit=limit)
        return _tag_dict_result(data, exchange, False)
    async def fetch_book(*args, exchange, limit):
        data = await _order_book_from_exchange(*args, exchange=exchange, limit=limit)
        if not data.get("bids") or not data.get("asks"):
            raise MarketDataError(f"Empty {exchange} order book")
        return data

    data, fallback = await _binance_primary_with_okx_fallback(
        fetch_book, symbol, market, limit=limit
    )
    return _tag_dict_result(data, "binance", fallback)
