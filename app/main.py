"""FastAPI application and HTTP endpoints for CryptoScope AI."""

import asyncio
from pathlib import Path

import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .analysis_engine import analyze
from .indicators import calculate
from .market_data import MarketDataError, klines, ticker, market_instruments

ROOT_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT_DIR / "static"
INTERVALS = {
    "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h",
    "1d", "3d", "1w", "1M",
}
SCAN_SYMBOLS = [
    "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "ADAUSDT", "DOGEUSDT",
    "LINKUSDT", "AVAXUSDT", "LTCUSDT", "TRXUSDT", "DOTUSDT", "BCHUSDT", "ATOMUSDT",
    "NEARUSDT", "APTUSDT", "ARBUSDT", "OPUSDT", "SUIUSDT", "ETCUSDT",
]

app = FastAPI(
    title="CryptoScope AI",
    version="0.2.0",
    description="Explainable cryptocurrency market analysis using public Binance, Bybit, and OKX data.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://saif6-arch.github.io"],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


def validate_request(symbol: str, interval: str, market: str, exchange: str = "binance") -> str:
    normalized = symbol.strip().upper()
    if not normalized or not normalized.isalnum() or len(normalized) > 20:
        raise HTTPException(status_code=400, detail="Invalid symbol")
    if interval not in INTERVALS:
        raise HTTPException(status_code=400, detail="Unsupported interval")
    if market not in {"spot", "futures"}:
        raise HTTPException(status_code=400, detail="Market must be spot or futures")
    if exchange not in {"binance", "bybit", "okx"}:
        raise HTTPException(status_code=400, detail="Unsupported exchange")
    if exchange == "bybit" and interval in {"8h", "3d"}:
        raise HTTPException(status_code=400, detail="Unsupported Bybit interval")
    if exchange == "okx" and interval == "8h":
        raise HTTPException(status_code=400, detail="Unsupported OKX interval")
    return normalized


def candles_to_frame(raw) -> pd.DataFrame:
    if not isinstance(raw, list) or len(raw) < 50:
        raise HTTPException(status_code=502, detail="Insufficient candle data from market provider")
    columns = [
        "open_time", "open", "high", "low", "close", "volume", "close_time",
        "quote_volume", "trades", "taker_base_volume", "taker_quote_volume", "ignore",
    ]
    try:
        frame = pd.DataFrame(raw, columns=columns)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Invalid candle data format") from exc

    numeric_columns = ["open_time", "open", "high", "low", "close", "volume"]
    for column in numeric_columns:
        frame[column] = pd.to_numeric(frame[column], errors="coerce")
    frame = frame.dropna(subset=numeric_columns)
    frame = frame[(frame.open > 0) & (frame.high > 0) & (frame.low > 0) & (frame.close > 0) & (frame.volume >= 0)]
    frame = frame[frame.high >= frame.low]
    frame = frame.sort_values("open_time").drop_duplicates("open_time", keep="last").reset_index(drop=True)
    if len(frame) < 50:
        raise HTTPException(status_code=502, detail="Not enough valid candles to calculate indicators")
    return frame


@app.get("/", include_in_schema=False)
async def home():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health", tags=["system"])
async def health():
    return {"status": "ok", "version": app.version}


@app.get("/api/analyze", tags=["analysis"])
async def api_analyze(
    symbol: str = "BTCUSDT",
    interval: str = "1h",
    market: str = "spot",
    limit: int = Query(default=300, ge=100, le=1000),
    exchange: str = "binance",
):
    exchange = exchange.strip().lower()
    normalized_symbol = validate_request(symbol, interval, market, exchange)
    try:
        if exchange == "binance":
            raw = await klines(normalized_symbol, interval, limit, market)
        else:
            raw = await klines(normalized_symbol, interval, limit, market, exchange=exchange)
        frame = candles_to_frame(raw)
        result = analyze(calculate(frame), frame, normalized_symbol, interval, market)
        result["exchange"] = exchange
        return result
    except MarketDataError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc




@app.get("/api/market-universe", tags=["market data"])
async def market_universe(
    market: str = "spot",
    exchange: str = "binance",
    search: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    sort: str = "volume",
    order: str = "desc",
):
    exchange = exchange.strip().lower()
    if exchange not in {"binance", "bybit", "okx"}:
        raise HTTPException(status_code=400, detail="Unsupported exchange")
    if market not in {"spot", "futures"}:
        raise HTTPException(status_code=400, detail="Market must be spot or futures")
    if sort not in {"volume", "change", "price", "symbol"}:
        raise HTTPException(status_code=400, detail="Unsupported sort field")
    if order not in {"asc", "desc"}:
        raise HTTPException(status_code=400, detail="Order must be asc or desc")

    try:
        items = await market_instruments(market, exchange)
    except MarketDataError as exc:
        raise HTTPException(
            status_code=502,
            detail="Unable to load global market data",
        ) from exc

    term = search.strip().upper()
    if term:
        items = [
            item for item in items
            if term in item["symbol"] or term in item["baseAsset"]
        ]

    reverse = order == "desc"
    if sort == "symbol":
        items.sort(key=lambda item: item["symbol"], reverse=reverse)
    else:
        items.sort(key=lambda item: item[sort if sort != "change" else "change24h"], reverse=reverse)

    total = len(items)
    start = (page - 1) * page_size

    return {
        "exchange": exchange,
        "market": market,
        "page": page,
        "pageSize": page_size,
        "total": total,
        "pages": (total + page_size - 1) // page_size,
        "items": items[start:start + page_size],
    }

@app.get("/api/markets", tags=["market data"])
async def markets(
    symbols: str = "BTCUSDT,ETHUSDT,SOLUSDT",
    market: str = "spot",
    exchange: str = "binance",
):
    exchange = exchange.strip().lower()
    if exchange not in {"binance", "bybit", "okx"}:
        raise HTTPException(status_code=400, detail="Unsupported exchange")
    if market not in {"spot", "futures"}:
        raise HTTPException(status_code=400, detail="Market must be spot or futures")
    requested = [item.strip().upper() for item in symbols.split(",") if item.strip()]
    if not requested or len(requested) > 20:
        raise HTTPException(status_code=400, detail="Provide between 1 and 20 symbols")

    results = []
    try:
        for symbol in requested:
            normalized = validate_request(symbol, "1h", market, exchange)
            data = await ticker(normalized, market, exchange=exchange)
            results.append({
                "symbol": normalized,
                "price": float(data["lastPrice"]),
                "change24h": float(data["priceChangePercent"]),
                "volume": float(data["quoteVolume"]),
            })
    except (MarketDataError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Unable to load market ticker data") from exc
    return {"market": market, "exchange": exchange, "items": results}


async def scan_one(symbol: str, interval: str, market: str, exchange: str = "binance"):
    if exchange == "binance":
        raw = await klines(symbol, interval, 250, market)
    else:
        raw = await klines(symbol, interval, 250, market, exchange=exchange)
    frame = candles_to_frame(raw)
    result = analyze(calculate(frame), frame, symbol, interval, market)
    return {key: result[key] for key in ("symbol", "bias", "score", "risk")}


@app.get("/api/scan", tags=["analysis"])
async def scan(
    interval: str = "1h",
    market: str = "spot",
    limit: int = Query(default=10, ge=1, le=20),
    exchange: str = "binance",
):
    exchange = exchange.strip().lower()
    validate_request("BTCUSDT", interval, market, exchange)
    # A small concurrency cap makes scans faster without flooding the public API.
    semaphore = asyncio.Semaphore(5)

    async def bounded_scan(symbol: str):
        async with semaphore:
            try:
                if exchange == "binance":
                    return await scan_one(symbol, interval, market)
                return await scan_one(symbol, interval, market, exchange=exchange)
            except (MarketDataError, HTTPException, KeyError, TypeError, ValueError):
                return None

    responses = await asyncio.gather(*(bounded_scan(symbol) for symbol in SCAN_SYMBOLS[:limit]))
    items = sorted((item for item in responses if item is not None), key=lambda item: item["score"], reverse=True)
    return {
        "market": market,
        "exchange": exchange,
        "interval": interval,
        "requested": min(limit, len(SCAN_SYMBOLS)),
        "successful": len(items),
        "failed": min(limit, len(SCAN_SYMBOLS)) - len(items),
        "items": items,
    }
