"""FastAPI application and HTTP endpoints for CryptoScope AI."""

import asyncio
import gzip
import math
import logging
import email.utils
import html
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import os
import secrets
import subprocess
from pathlib import Path

import pandas as pd
from fastapi import Cookie, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from starlette.middleware.sessions import SessionMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from .analysis_engine import analyze, build_trade_plan, apply_live_price_to_trade_plan
from .strategy_engine import PROFILES, evaluate_strategies
from .backtest_engine import run_ema_backtest, run_strategy_backtest
from .indicators import calculate
from .market_data import MarketDataError, klines, klines_before, ticker, coinbase_klines, coinbase_ticker, market_instruments, derivatives_snapshot, order_book, funding_snapshot, close_http_client
from .confluence import build_unified_intelligence, build_confluence
from .auth import _current_user, router as auth_router
from .entitlements import resolve_entitlements
from .market_regime import classify_market_regime
from .multi_timeframe import classify_timeframe, summarize_timeframes
from .account_data import router as account_data_router
from .exchange_connections import router as exchange_connections_router
from .google_auth import router as google_auth_router
from .database import database, initialize_database
from .opportunity_engine import build_spot_signal, resolve_signal

def _request_entitlements(cs_session: str | None) -> dict:
    """Resolve server-side plan access; anonymous traffic receives Free limits."""
    if not cs_session:
        return resolve_entitlements("free", "active")
    user = _current_user(cs_session)
    return resolve_entitlements(
        user.get("plan", "free"),
        user.get("status", "active"),
        user.get("current_period_end"),
    )

def _require_feature(cs_session: str | None, feature: str) -> dict:
    """Reject advanced API access unless the authenticated plan includes it."""
    entitlements = _request_entitlements(cs_session)
    if not entitlements["features"].get(feature, False):
        raise HTTPException(
            status_code=403,
            detail={
                "code": "feature_not_in_plan",
                "feature": feature,
                "plan": entitlements["plan"],
            },
        )
    return entitlements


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

HTML_NO_CACHE_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
}


logger = logging.getLogger("cryptoscope.api")
_MARKET_TOOLS_CACHE: dict[tuple, tuple[float, dict]] = {}
_MARKET_TOOLS_CACHE_TTL_SECONDS = 5.0
_MARKET_TOOLS_CACHE_MAX_ENTRIES = 512

# Keep the user-facing analysis request bounded independently of the global
# exchange retry policy (which is intentionally more patient for background feeds).
ANALYSIS_CANDLE_TIMEOUT_SECONDS = max(1.0, float(os.getenv("ANALYSIS_CANDLE_TIMEOUT_SECONDS", "15")))
ANALYSIS_STRATEGY_TIMEOUT_SECONDS = max(0.5, float(os.getenv("ANALYSIS_STRATEGY_TIMEOUT_SECONDS", "3")))
ANALYSIS_CONTEXT_TIMEOUT_SECONDS = max(0.5, float(os.getenv("ANALYSIS_CONTEXT_TIMEOUT_SECONDS", "2")))
ANALYSIS_REQUEST_BUDGET_SECONDS = 12.0


async def _analysis_upstream_call(stage: str, awaitable, timeout_seconds: float):
    """Measure and bound one analysis upstream operation; log its exact stage."""
    started = time.monotonic()
    try:
        result = await asyncio.wait_for(awaitable, timeout=timeout_seconds)
    except asyncio.TimeoutError:
        elapsed_ms = round((time.monotonic() - started) * 1000, 2)
        logger.warning(
            "analysis_upstream_timeout",
            extra={"analysis_stage": stage, "elapsed_ms": elapsed_ms, "timeout_seconds": timeout_seconds},
        )
        raise
    except Exception:
        elapsed_ms = round((time.monotonic() - started) * 1000, 2)
        logger.warning(
            "analysis_upstream_error",
            extra={"analysis_stage": stage, "elapsed_ms": elapsed_ms},
            exc_info=True,
        )
        raise
    elapsed_ms = round((time.monotonic() - started) * 1000, 2)
    logger.info(
        "analysis_upstream_complete",
        extra={"analysis_stage": stage, "elapsed_ms": elapsed_ms, "timeout_seconds": timeout_seconds},
    )
    return result


def _analysis_error_response(symbol: str, interval: str, exchange: str, reason: str, *,
                             status_code: int, code: str, upstream: str,
                             timeout_seconds: float | None = None):
    """Return a machine-readable error freshness state without stale analysis values."""
    freshness = {
        "status": "error",
        "stale": True,
        "reason": reason,
        "upstream": upstream,
        "timeout_seconds": timeout_seconds,
        "as_of": None,
    }
    return JSONResponse(
        status_code=status_code,
        content={
            "symbol": symbol, "interval": interval, "exchange": exchange,
            "detail": reason, "code": code, "freshness": freshness,
            "market_data_freshness": freshness,
        },
        headers={"Retry-After": "3", "Cache-Control": "no-store, no-cache, must-revalidate, private"},
    )

app = FastAPI(
    title="CryptoScope AI",
    version="0.2.0",
    description="Explainable cryptocurrency market analysis using public Binance, Bybit, and OKX data.",
)

@app.on_event("shutdown")
async def close_exchange_http_pool():
    await close_http_client()


app.add_middleware(
    SessionMiddleware,
    secret_key=os.getenv("CRYPTOSCOPE_SESSION_SECRET") or secrets.token_urlsafe(32),
    same_site="none",
    https_only=True,
)
app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv("CRYPTOSCOPE_ALLOWED_ORIGINS", "https://saif6-arch.github.io,https://cryptoscope-ai.enzonic.dev").split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def handle_unexpected_exception(request: Request, exc: Exception):
    """Log unexpected faults and return an explicit retryable service error, not HTTP 500."""
    request_id = secrets.token_hex(8)
    logger.exception("Unhandled CryptoScope request failure", extra={"request_id": request_id, "path": request.url.path})
    return JSONResponse(status_code=503, content={"detail":"Service temporarily unavailable; the failure was logged.","code":"service_unavailable","request_id":request_id,"path":request.url.path}, headers={"Retry-After":"2","X-Request-ID":request_id})

@app.middleware("http")
async def protect_sensitive_api_responses(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(("/api/auth/", "/api/account/", "/api/exchanges/", "/api/analyze")):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response


@app.middleware("http")
async def prevent_stale_html_cache(request: Request, call_next):
    response = await call_next(request)
    request_path = request.url.path
    if request_path == "/static/asset-manifest.json":
        response.headers.update(HTML_NO_CACHE_HEADERS)
        return response
    if request_path.startswith("/static/assets/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response
    if response.headers.get("content-type", "").lower().startswith("text/html"):
        body = b"".join([chunk async for chunk in response.body_iterator])
        if response.headers.get("content-encoding", "").lower() == "gzip":
            body = gzip.decompress(body)
        body = body.replace("CRYPTOSCOPE AI · BETA".encode("utf-8"), b"MARKET INTELLIGENCE")
        body = body.replace("Educational analysis only — not investment advice. Scores represent rule-based technical confluence, not probabilities of profit. No outcome is guaranteed. Futures leverage and liquidation are not modeled.".encode("utf-8"), "For informational purposes only; not investment advice.".encode("utf-8"))
        # The source repository may be deployed without a generated asset manifest
        # (Enzonic's FastAPI serverless bundle installs Python dependencies but does
        # not run a frontend build). Fall back to the committed canonical renderer.
        sidebar_asset = None
        try:
            manifest = json.loads((STATIC_DIR / "asset-manifest.json").read_text(encoding="utf-8"))
            sidebar_asset = manifest.get("assets", {}).get("js/shared/sidebar-parity.js", {}).get("url")
        except (OSError, ValueError, AttributeError):
            pass
        if not sidebar_asset and (STATIC_DIR / "js" / "shared" / "sidebar-parity.js").is_file():
            sidebar_asset = "/static/js/shared/sidebar-parity.js"
        if sidebar_asset:
            script = f'<script defer src="{html.escape(sidebar_asset, quote=True)}"></script>'.encode("utf-8")
            if b"</head>" in body and script not in body:
                # Load the canonical sidebar renderer before the app module loader.
                # It owns all 22 links; app.js attaches shared mobile behavior afterward.
                app_script = re.search(
                    rb'<script[^>]*src="[^"]*/app(?:\.[a-f0-9]+)?\.js[^"]*"[^>]*></script>',
                    body,
                )
                if app_script:
                    body = body[:app_script.start()] + script + body[app_script.start():]
                else:
                    body = body.replace(b"</head>", script + b"</head>", 1)
        headers = dict(response.headers)
        headers.pop("content-length", None)
        headers.pop("content-encoding", None)
        headers.pop("transfer-encoding", None)
        headers.update(HTML_NO_CACHE_HEADERS)
        return Response(content=body, status_code=response.status_code, headers=headers, media_type="text/html")
    return response


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.include_router(auth_router)
app.include_router(account_data_router)
app.include_router(exchange_connections_router)
app.include_router(google_auth_router)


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


def _with_confirmed_candle_close_times(raw: list, interval: str, exchange: str) -> list:
    """Add close timestamps for confirmed Bybit/OKX candles that omit them."""
    if exchange == "binance":
        return raw
    fixed_ms = {
        "1m": 60_000, "3m": 180_000, "5m": 300_000, "15m": 900_000,
        "30m": 1_800_000, "1h": 3_600_000, "2h": 7_200_000,
        "4h": 14_400_000, "6h": 21_600_000, "8h": 28_800_000,
        "12h": 43_200_000, "1d": 86_400_000, "3d": 259_200_000,
        "1w": 604_800_000,
    }
    normalized = []
    for source in raw:
        row = list(source)
        if len(row) >= 7 and row[6] is None:
            opened = int(row[0])
            if interval == "1M":
                start = pd.to_datetime(opened, unit="ms", utc=True)
                close = start + pd.DateOffset(months=1) - pd.Timedelta(milliseconds=1)
                row[6] = int(close.timestamp() * 1000)
            elif interval in fixed_ms:
                row[6] = opened + fixed_ms[interval] - 1
        normalized.append(row)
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
    frame["close_time"] = pd.to_numeric(frame["close_time"], errors="coerce")
    frame = frame.dropna(subset=numeric_columns)
    frame = frame[(frame.open > 0) & (frame.high > 0) & (frame.low > 0) & (frame.close > 0) & (frame.volume >= 0)]
    frame = frame[frame.high >= frame.low]
    frame = frame.sort_values("open_time").drop_duplicates("open_time", keep="last").reset_index(drop=True)
    if len(frame) < 50:
        raise HTTPException(status_code=502, detail="Not enough valid candles to calculate indicators")
    return frame



STRATEGY_PROFILE_INTERVALS = {
    "scalping": "5m",
    "intraday": "1h",
    "swing": "4h",
}


async def load_strategy_assessment(symbol, chart_interval, market, exchange):
    """Evaluate each strategy on its own canonical timeframe using fresh venue candles."""
    async def evaluate_one(key, timeframe):
        try:
            if exchange == "binance":
                request = klines(symbol, timeframe, 300, market)
            else:
                request = klines(symbol, timeframe, 300, market, exchange=exchange)
            raw = await _analysis_upstream_call(
                f"strategy_candles:{exchange}:{market}:{symbol}:{timeframe}",
                request,
                ANALYSIS_STRATEGY_TIMEOUT_SECONDS,
            )
            frame = completed_candles_frame(raw, timeframe, exchange)
            freshness = market_data_freshness(frame, timeframe)
            if freshness["stale"]:
                return key, {
                    "strategy": key, "name": PROFILES[key]["name"], "status": "stale_data", "score": None,
                    "direction": "Unknown", "timeframe": timeframe,
                    "timeframe_fit": True, "components": {},
                    "blockers": [freshness["reason"] or "Market data is stale."],
                    "freshness": freshness, "data_source": f"{exchange.upper()} public {market} completed candles",
                    "candle_count": len(frame),
                    "as_of": int(frame["close_time"].iloc[-1]),
                }
            item = evaluate_strategies(calculate(frame), frame, timeframe, market)["strategies"][key]
            item.update({
                "timeframe": timeframe,
                "timeframe_fit": True,
                "freshness": freshness,
                "data_source": f"{exchange.upper()} public {market} completed candles",
                "candle_count": len(frame),
                "as_of": int(frame["close_time"].iloc[-1]),
            })
            return key, item
        except Exception as exc:
            timed_out = isinstance(exc, asyncio.TimeoutError)
            reason = (
                f"{exchange.upper()} {market} {timeframe} candles exceeded the "
                f"{ANALYSIS_STRATEGY_TIMEOUT_SECONDS:g}s strategy upstream budget."
                if timed_out else f"Strategy timeframe data unavailable: {str(exc)[:120]}"
            )
            return key, {
                "strategy": key, "name": PROFILES[key]["name"], "status": "timeout" if timed_out else "data_unavailable", "score": None,
                "direction": "Unknown", "timeframe": timeframe,
                "timeframe_fit": True, "components": {},
                "blockers": [reason],
                "freshness": {"status": "error" if timed_out else "unavailable", "stale": True, "reason": reason},
                "data_source": f"{exchange.upper()} public {market} completed candles",
                "candle_count": 0, "as_of": None,
            }

    pairs = await asyncio.gather(*(
        evaluate_one(key, timeframe)
        for key, timeframe in STRATEGY_PROFILE_INTERVALS.items()
    ))
    strategies = dict(pairs)
    profile_freshness = {
        key: item.get("freshness", {"status": "unavailable", "stale": True})
        for key, item in strategies.items()
    }
    all_stale = all(item.get("stale", True) for item in profile_freshness.values())
    has_error = any(item.get("status") == "error" for item in profile_freshness.values())
    return {
        "symbol": symbol,
        "interval": chart_interval,
        "market": market,
        "exchange": exchange,
        "timeframe_mode": "independent_strategy_timeframes",
        "strategy_timeframes": dict(STRATEGY_PROFILE_INTERVALS),
        "freshness": {
            "status": "error" if has_error and all_stale else ("partial" if has_error or any(item.get("stale", True) for item in profile_freshness.values()) else "fresh"),
            "stale": all_stale,
            "profiles": profile_freshness,
        },
        "data_source": f"{exchange.upper()} public {market} completed candles · independent strategy timeframes",
        "strategies": strategies,
        "disclaimer": (
            "Educational decision support only. Scores are not win probabilities. "
            "Each strategy uses its own confirmed-candle timeframe; no outcome is guaranteed."
        ),
    }


def market_data_freshness(frame, interval: str, now_ms: int | None = None) -> dict:
    """Validate the age of the newest completed venue candle before publishing derived levels."""
    interval_seconds = {
        "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
        "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600,
        "8h": 28800, "12h": 43200, "1d": 86400, "3d": 259200,
        "1w": 604800, "1M": 2592000,
    }.get(interval)
    if frame is None or frame.empty or "close_time" not in frame or interval_seconds is None:
        return {"status": "unverified", "stale": True, "reason": "Completed candle timestamp or timeframe is unavailable.", "age_seconds": None, "max_age_seconds": None, "as_of": None}
    try:
        close_ms = int(frame["close_time"].iloc[-1])
        now_ms = int(now_ms if now_ms is not None else time.time() * 1000)
        age_seconds = max(0.0, (now_ms - close_ms) / 1000.0)
    except (TypeError, ValueError, OverflowError):
        return {"status": "unverified", "stale": True, "reason": "Completed candle timestamp is invalid.", "age_seconds": None, "max_age_seconds": None, "as_of": None}
    max_age_seconds = max(90, interval_seconds * 1.5)
    stale = age_seconds > max_age_seconds or close_ms > now_ms + 60_000
    return {"status": "stale" if stale else "fresh", "stale": stale,
            "reason": "Latest completed candle is older than the allowed timeframe window." if stale else None,
            "age_seconds": round(age_seconds, 3), "max_age_seconds": max_age_seconds,
            "as_of": close_ms}

def completed_candles_frame(raw: list, interval: str, exchange: str) -> pd.DataFrame:
    """Build a frame containing only venue candles whose close time has passed."""
    normalized = _with_confirmed_candle_close_times(raw, interval, exchange)
    frame = candles_to_frame(normalized)
    now_ms = int(time.time() * 1000)
    if "close_time" not in frame:
        raise HTTPException(status_code=502, detail="Candle close timestamps are unavailable")
    frame = frame[frame["close_time"].notna() & (frame["close_time"] < now_ms)].reset_index(drop=True)
    if len(frame) < 50:
        raise HTTPException(status_code=502, detail="Not enough completed candles to calculate indicators")
    return frame


@app.get("/", include_in_schema=False)
async def home():
    return RedirectResponse(url="/dashboard", status_code=307, headers=HTML_NO_CACHE_HEADERS)

@app.get("/dashboard", include_in_schema=False)
async def page_dashboard():
    return FileResponse(STATIC_DIR / "pages" / "dashboard.html")

@app.get("/analysis", include_in_schema=False)
async def page_analysis():
    page_path = STATIC_DIR / "pages" / "analysis.html"
    return FileResponse(page_path, headers=HTML_NO_CACHE_HEADERS)


@app.get("/global-market", include_in_schema=False)
async def page_global_market():
    return FileResponse(STATIC_DIR / "pages" / "global-market.html")

@app.get("/scanner", include_in_schema=False)
async def page_scanner():
    return FileResponse(STATIC_DIR / "pages" / "scanner.html")

@app.get("/opportunities", include_in_schema=False)
async def page_opportunities():
    return FileResponse(STATIC_DIR / "pages" / "opportunities.html")

@app.get("/market-breadth", include_in_schema=False)
async def page_market_breadth():
    return FileResponse(STATIC_DIR / "pages" / "market-breadth.html")

@app.get("/signals", include_in_schema=False)
async def page_signals():
    return FileResponse(STATIC_DIR / "pages" / "signals.html")

@app.get("/derivatives", include_in_schema=False)
async def page_derivatives():
    return FileResponse(STATIC_DIR / "pages" / "derivatives.html")

@app.get("/alerts", include_in_schema=False)
async def page_alerts():
    return FileResponse(STATIC_DIR / "pages" / "alerts.html")

@app.get("/portfolio", include_in_schema=False)
async def page_portfolio():
    return FileResponse(STATIC_DIR / "pages" / "portfolio.html")

@app.get("/strategy-lab", include_in_schema=False)
async def page_strategy_lab():
    return FileResponse(STATIC_DIR / "pages" / "strategy-lab.html")

@app.get("/workspace", include_in_schema=False)
async def page_workspace():
    return FileResponse(STATIC_DIR / "pages" / "workspace.html")

@app.get("/market-scanner", include_in_schema=False)
async def legacy_market_scanner_page():
    return RedirectResponse(url="/scanner", status_code=308)



TOOL_PAGE_SLUGS = {"daily-brief","start","today","ai-research","risk-calculator","paper-trading","major-coins","altcoin-intelligence","news-narratives","watchlists","settings"}

@app.get("/{tool_slug}", include_in_schema=False)
async def page_market_tool(tool_slug: str):
    if tool_slug not in TOOL_PAGE_SLUGS:
        raise HTTPException(status_code=404, detail="Page not found")
    return FileResponse(STATIC_DIR / "market-tools.html", headers=HTML_NO_CACHE_HEADERS)

@app.get("/api/health", tags=["system"])
async def health():
    return {"status": "ok", "version": app.version}


@app.get("/api/health/database", tags=["system"])
async def database_health():
    """Check the configured database with a read-only query; never expose connection details."""
    try:
        with database() as connection:
            row = connection.execute("SELECT 1").fetchone()
            if row is None:
                raise RuntimeError("Database health query returned no row")
    except Exception as exc:
        # Keep credentials, hostnames, and driver details out of the public response.
        raise HTTPException(status_code=503, detail="Database connection unavailable") from exc
    return {"status": "ok", "database": "connected"}


@app.get("/api/build/version", tags=["system"])
async def build_version():
    """Expose non-secret build identity and static asset readiness for deployment diagnostics."""
    from fastapi.responses import JSONResponse
    # The SFTP deployment writes this marker from the exact source SHA on every
    # upload. Prefer it over host-provided environment variables, which can remain
    # pinned to an older deployment and otherwise mask the files actually installed.
    commit = None
    try:
        candidate = (ROOT_DIR / "app" / "build_commit.txt").read_text(encoding="utf-8").strip()
        if len(candidate) == 40 and all(char in "0123456789abcdefABCDEF" for char in candidate):
            commit = candidate.lower()
    except OSError:
        pass
    if not commit:
        commit = next(
            (
                os.getenv(name, "").strip()
                for name in (
                    "CRYPTOSCOPE_BUILD_COMMIT",
                    "GIT_COMMIT",
                    "SOURCE_COMMIT",
                    "SOURCE_VERSION",
                    "COMMIT_SHA",
                    "GITHUB_SHA",
                )
                if os.getenv(name, "").strip()
            ),
            None,
        )
    if not commit:
        try:
            git_result = subprocess.run(
                ["git", "-C", str(ROOT_DIR), "rev-parse", "HEAD"],
                check=True,
                capture_output=True,
                text=True,
                timeout=2,
            )
            candidate = git_result.stdout.strip()
            if len(candidate) == 40 and all(char in "0123456789abcdefABCDEF" for char in candidate):
                commit = candidate.lower()
        except (OSError, subprocess.SubprocessError):
            # Some hosts deploy source archives without the .git directory.
            commit = None
    required_pages = {
        "dashboard": "pages/dashboard.html",
        "analysis": "pages/analysis.html",
        "global-market": "pages/global-market.html",
        "scanner": "pages/scanner.html",
        "opportunities": "pages/opportunities.html",
        "market-breadth": "pages/market-breadth.html",
        "signals": "pages/signals.html",
        "derivatives": "pages/derivatives.html",
        "alerts": "pages/alerts.html",
        "portfolio": "pages/portfolio.html",
        "strategy-lab": "pages/strategy-lab.html",
        "workspace": "pages/workspace.html",
        "major-coins": "market-tools.html",
        "altcoin-intelligence": "market-tools.html",
        "news-narratives": "market-tools.html",
        "ai-research": "market-tools.html",
        "risk-calculator": "market-tools.html",
        "paper-trading": "market-tools.html",
        "watchlists": "market-tools.html",
        "settings": "market-tools.html",
        "start": "market-tools.html",
        "daily-brief": "market-tools.html",
    }
    available_pages = [slug for slug, relative_path in required_pages.items() if (STATIC_DIR / relative_path).is_file()]
    response = JSONResponse({
        "version": app.version,
        "build_id": "cryptoscope-platform-expansion-20261226-r1",
        "commit": commit,
        "static_root_present": STATIC_DIR.is_dir(),
        "pages_directory_present": (STATIC_DIR / "pages").is_dir(),
        "pages_available": len(available_pages),
        "pages_expected": len(required_pages),
    })
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    return response


@app.get("/api/analyze", tags=["analysis"])
async def api_analyze(
    symbol: str = "BTCUSDT",
    interval: str = "1h",
    market: str = "spot",
    limit: int = Query(default=2200, ge=100, le=3000),
    exchange: str = "binance",
    strategy: str = Query(default="all", pattern="^(all|scalping|intraday|swing)$"),
    include_strategy: bool = Query(default=True),
    include_context: bool = Query(default=False),
    cs_session: str | None = Cookie(default=None),
):
    exchange = exchange.strip().lower()
    normalized_symbol = validate_request(symbol, interval, market, exchange)
    if include_context:
        _require_feature(cs_session, "advanced_signal_context")
    try:
        if exchange == "binance":
            candle_request = klines(normalized_symbol, interval, limit, market)
        else:
            candle_request = klines(normalized_symbol, interval, limit, market, exchange=exchange)
        raw = await _analysis_upstream_call(
            f"primary_candles:{exchange}:{market}:{normalized_symbol}:{interval}",
            candle_request,
            ANALYSIS_CANDLE_TIMEOUT_SECONDS,
        )
        frame = completed_candles_frame(raw, interval, exchange)
        indicators = calculate(frame)
        result = analyze(indicators, frame, normalized_symbol, interval, market)
        # Key levels are derived from this exact completed-candle frame; never reuse
        # a historical report or a snapshot belonging to another symbol/timeframe.
        candle_open_time = int(frame["open_time"].iloc[-1])
        candle_close_time = int(frame["close_time"].iloc[-1])
        as_of_iso = pd.to_datetime(candle_close_time, unit="ms", utc=True).isoformat()
        level_source = f"{exchange.upper()} public {market} completed candles"
        result["candle_open_time"] = candle_open_time
        result["candle_close_time"] = candle_close_time
        freshness = market_data_freshness(frame, interval)
        result["market_data_freshness"] = freshness
        levels_available = not freshness["stale"]
        result["key_levels"] = {
            "symbol": normalized_symbol,
            "timeframe": interval,
            "as_of": candle_close_time,
            "as_of_iso": as_of_iso,
            "candle_close_time": candle_close_time,
            "source": level_source,
            "stale": freshness["stale"],
            "freshness": freshness,
            "support": result.get("support") if levels_available else None,
            "resistance": result.get("resistance") if levels_available else None,
            "ascending_reference": (result.get("scenarios") or {}).get("upside_reference") if levels_available else None,
            "descending_reference": (result.get("scenarios") or {}).get("downside_reference") if levels_available else None,
        }
        if _request_entitlements(cs_session)["features"].get("market_regime", False):
            result["market_regime"] = classify_market_regime(indicators, frame)
        result["exchange"] = exchange

        if include_strategy:
            strategy_result = await load_strategy_assessment(
                normalized_symbol, interval, market, exchange
            )

            if strategy == "all":
                result["strategy_analysis"] = strategy_result
            else:
                result["strategy_analysis"] = {
                    "symbol": normalized_symbol,
                    "interval": interval,
                    "market": market,
                    "selected": strategy,
                    "result": strategy_result["strategies"][strategy],
                    "disclaimer": strategy_result["disclaimer"],
                    "freshness": strategy_result["strategies"][strategy]["freshness"],
                    "timeframe_mode": strategy_result["timeframe_mode"],
                }

        # Optional futures context must never break the technical analysis response.
        if include_context:
            async def optional_context_call(name, coro):
                try:
                    return await _analysis_upstream_call(
                        f"optional_context:{name}:{exchange}:{normalized_symbol}",
                        coro,
                        ANALYSIS_CONTEXT_TIMEOUT_SECONDS,
                    ), None
                except Exception as exc:
                    return None, (
                        f"{name} exceeded {ANALYSIS_CONTEXT_TIMEOUT_SECONDS:g}s context budget."
                        if isinstance(exc, asyncio.TimeoutError) else str(exc)[:160]
                    )

            (derivatives_result, derivatives_error), (book_result, book_error) = await asyncio.gather(
                optional_context_call("derivatives", derivatives_snapshot(normalized_symbol, exchange)),
                optional_context_call("order_book", order_book(normalized_symbol, market, exchange, 20)),
            )
            result["confluence"] = build_confluence(result, derivatives_result, book_result)
            result["market_context_data"] = {
                "derivatives": derivatives_result,
                "order_book": book_result,
                "errors": {
                    key: value
                    for key, value in (
                        ("derivatives", derivatives_error),
                        ("order_book", book_error),
                    )
                    if value is not None
                },
            }
        return result
    except asyncio.TimeoutError:
        reason = (
            f"{exchange.upper()} {market} candle upstream exceeded "
            f"{ANALYSIS_CANDLE_TIMEOUT_SECONDS:g}s; no current analysis or key levels are available."
        )
        return _analysis_error_response(
            normalized_symbol, interval, exchange, reason,
            status_code=503, code="analysis_upstream_timeout",
            upstream=f"{exchange}:{market}:candles",
            timeout_seconds=ANALYSIS_CANDLE_TIMEOUT_SECONDS,
        )
    except MarketDataError as exc:
        reason = f"{exchange.upper()} {market} candle upstream failed: {str(exc)[:160]}"
        return _analysis_error_response(
            normalized_symbol, interval, exchange, reason,
            status_code=502, code="analysis_upstream_error",
            upstream=f"{exchange}:{market}:candles",
        )


async def _trade_plan_provider_snapshot(symbol: str, interval: str, market: str, preferred_exchange: str = "okx"):
    """Build a plan only from fresh completed candles and a fresh quote from one venue."""
    labels = {"okx": "OKX", "binance": "Binance"}
    # Never silently mix venues: candles and live quote must come from the same provider.
    attempts = [(preferred_exchange, labels[preferred_exchange], market)]
    errors = []
    for provider, label, provider_market in attempts:
        try:
            request = asyncio.gather(
                klines(symbol, interval, 500, provider_market, exchange=provider),
                ticker(symbol, provider_market, exchange=provider),
            )
            raw, live = await asyncio.wait_for(request, timeout=14.0)
            frame = completed_candles_frame(raw, interval, provider)
            candle_freshness = market_data_freshness(frame, interval)
            if candle_freshness["stale"]:
                raise MarketDataError(
                    f"{label} completed candles are stale: {candle_freshness['reason']}"
                )

            received_at = time.time()
            raw_source_time = live.get("as_of") or live.get("closeTime")
            try:
                source_as_of = (
                    float(raw_source_time) /
                    (1000 if float(raw_source_time) > 10_000_000_000 else 1)
                    if raw_source_time else None
                )
            except (TypeError, ValueError):
                source_as_of = None
            if not source_as_of or not (1_600_000_000 <= source_as_of <= received_at + 60):
                raise MarketDataError(f"{label} did not provide a valid exchange timestamp")
            age_seconds = max(0.0, received_at - source_as_of)
            if age_seconds > 90:
                raise MarketDataError(f"{label} quote is stale ({age_seconds:.1f}s old; maximum 90s)")
            try:
                live_price = float(live["lastPrice"])
            except (KeyError, TypeError, ValueError) as exc:
                raise MarketDataError(f"{label} did not provide a valid live price") from exc
            if not math.isfinite(live_price) or live_price <= 0:
                raise MarketDataError(f"{label} did not provide a valid positive live price")

            indicators = calculate(frame)
            plan = build_trade_plan(indicators, frame, provider_market, interval)
            completed_close = float(frame.iloc[-1]["close"])
            plan = apply_live_price_to_trade_plan(plan, live_price, completed_close)
            market_label = "Spot" if provider_market == "spot" else "Futures"
            source_label = f"{label} · {market_label}"
            plan["source"] = source_label
            return {
                "symbol": symbol, "interval": interval, "market": provider_market,
                "source": source_label, "source_exchange": provider,
                "price": live_price, "change24h": float(live.get("priceChangePercent", 0)),
                "as_of": source_as_of, "timestamp_basis": "exchange",
                "received_at": received_at, "age_seconds": round(age_seconds, 3),
                "cache_used": False, "status": "live", "candle_count": len(frame),
                "ttl_seconds": 75, "max_age_seconds": 90,
                "candle_freshness": candle_freshness,
                "candle_as_of": candle_freshness["as_of"],
                "candle_close_time": int(frame.iloc[-1]["close_time"]), "plan": plan,
            }
        except Exception as exc:
            errors.append(label + ": " + str(exc)[:180])
    raise HTTPException(status_code=502, detail="All trade-plan data sources are unavailable: " + " | ".join(errors))


@app.get("/api/trade-plan", tags=["analysis"])
async def api_trade_plan(symbol: str = "BTCUSDT", interval: str = "1h", market: str = "spot", exchange: str = "okx"):
    exchange = exchange.strip().lower()
    if exchange not in {"okx", "binance"}:
        raise HTTPException(status_code=400, detail="Unsupported trade-plan exchange")
    normalized = validate_request(symbol, interval, market, exchange)
    if interval not in {"15m", "1h", "4h", "1d"}:
        raise HTTPException(status_code=400, detail="Trade-plan auto-refresh supports 15m, 1h, 4h and 1d")
    return await _trade_plan_provider_snapshot(normalized, interval, market, exchange)


@app.get("/api/trade-plan-price", tags=["market data"])
async def api_trade_plan_price(symbol: str = "BTCUSDT", market: str = "spot", exchange: str = "okx"):
    exchange = exchange.strip().lower()
    if exchange not in {"okx", "binance"}:
        raise HTTPException(status_code=400, detail="Unsupported trade-plan exchange")
    normalized = validate_request(symbol, "1h", market, exchange)
    try:
        live = await asyncio.wait_for(ticker(normalized, market, exchange=exchange), timeout=5.0)
        received_at = time.time()
        raw_timestamp = live.get("as_of") or live.get("closeTime")
        source_as_of = float(raw_timestamp) / (1000 if float(raw_timestamp) > 10_000_000_000 else 1) if raw_timestamp else None
        if not source_as_of or not (1_600_000_000 <= source_as_of <= received_at + 60):
            raise MarketDataError(f"{exchange.upper()} did not provide a valid exchange timestamp")
        age_seconds = max(0.0, received_at - source_as_of)
        if age_seconds > 90:
            raise MarketDataError(f"{exchange.upper()} quote is stale ({age_seconds:.1f}s old; maximum 90s)")
        return {"symbol": normalized, "price": float(live["lastPrice"]), "source": exchange.upper(),
                "source_exchange": exchange, "as_of": source_as_of, "received_at": received_at,
                "age_seconds": round(age_seconds, 3), "timestamp_basis": "exchange",
                "cache_used": False, "status": "live"}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Live {exchange.upper()} price unavailable: {str(exc)[:180]}") from exc



@app.get("/api/candle-history", tags=["analysis"])
async def api_candle_history(
    symbol: str = "BTCUSDT",
    interval: str = "1h",
    market: str = "spot",
    before: int = Query(..., ge=1, description="Oldest loaded candle open time in milliseconds"),
    limit: int = Query(default=500, ge=100, le=500),
    exchange: str = "binance",
):
    """Load a bounded page of older completed candles for chart scroll-back."""
    exchange = exchange.strip().lower()
    normalized_symbol = validate_request(symbol, interval, market, exchange)
    try:
        raw = await klines_before(normalized_symbol, interval, limit, market, exchange, before)
        if not isinstance(raw, list) or len(raw) < 50:
            return {"symbol": normalized_symbol, "interval": interval, "exchange": exchange, "candles": [], "has_more": False}
        frame = completed_candles_frame(raw, interval, exchange)
        candles = [
            {"time": int(row.open_time // 1000), "open": float(row.open), "high": float(row.high),
             "low": float(row.low), "close": float(row.close), "volume": float(row.volume)}
            for row in frame.itertuples(index=False) if int(row.open_time) < before
        ]
        return {"symbol": normalized_symbol, "interval": interval, "exchange": exchange,
                "candles": candles, "has_more": len(candles) >= limit}
    except MarketDataError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/strategy-analysis", tags=["analysis"])
async def api_strategy_analysis(
    symbol: str = "BTCUSDT",
    interval: str = "1h",
    market: str = "spot",
    limit: int = Query(default=500, ge=100, le=3000),
    exchange: str = "binance",
    strategy: str = Query(default="all", pattern="^(all|scalping|intraday|swing)$"),
):
    """Load the non-critical strategy assessment independently when its panel is needed."""
    exchange = exchange.strip().lower()
    normalized_symbol = validate_request(symbol, interval, market, exchange)
    try:
        result = await load_strategy_assessment(
            normalized_symbol, interval, market, exchange
        )
        if strategy == "all":
            return result
        return {
            "symbol": normalized_symbol,
            "interval": interval,
            "market": market,
            "selected": strategy,
            "result": result["strategies"][strategy],
            "disclaimer": result["disclaimer"],
            "data_source": result["strategies"][strategy]["data_source"],
            "candle_count": result["strategies"][strategy]["candle_count"],
            "as_of": result["strategies"][strategy]["as_of"],
            "freshness": result["strategies"][strategy]["freshness"],
            "timeframe_mode": result["timeframe_mode"],
        }
    except MarketDataError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/multi-timeframe", tags=["analysis", "market intelligence"])
async def api_multi_timeframe(
    symbol: str = "BTCUSDT",
    market: str = "spot",
    exchange: str = "binance",
    cs_session: str | None = Cookie(default=None),
):
    """Compare confirmed 1h, 4h and 1d EMA alignment for eligible plans."""
    _require_feature(cs_session, "multi_timeframe")
    exchange = exchange.strip().lower()
    normalized = validate_request(symbol, "1h", market, exchange)

    async def fetch_timeframe(timeframe):
        if exchange == "binance":
            raw = await klines(normalized, timeframe, 260, market)
        else:
            raw = await klines(normalized, timeframe, 260, market, exchange=exchange)
        raw = _with_confirmed_candle_close_times(raw, timeframe, exchange)
        frame = candles_to_frame(raw)
        now_ms = int(time.time() * 1000)
        frame = frame[frame["close_time"].notna() & (frame["close_time"] < now_ms)].reset_index(drop=True)
        if len(frame) < 205:
            raise ValueError("Insufficient completed candles")
        return classify_timeframe(calculate(frame))

    results = await asyncio.gather(
        *(fetch_timeframe(timeframe) for timeframe in ("1h", "4h", "1d")),
        return_exceptions=True,
    )
    rows = {
        timeframe: result if not isinstance(result, Exception) else None
        for timeframe, result in zip(("1h", "4h", "1d"), results)
    }
    summary = summarize_timeframes(rows)
    summary.update({
        "symbol": normalized,
        "market": market,
        "exchange": exchange,
        "as_of": int(time.time() * 1000),
        "source": f"{exchange.title()} public {market} klines",
    })
    return summary


@app.get("/api/backtest", tags=["backtesting"])
async def api_backtest(
    symbol: str = "BTCUSDT", interval: str = "1h",
    limit: int = Query(default=500, ge=100, le=10000),
    cs_session: str | None = Cookie(default=None),
    initial_capital: float = Query(default=1000, gt=0, le=1_000_000),
    fast_period: int = Query(default=20, ge=2, le=200),
    slow_period: int = Query(default=50, ge=3, le=500),
    exchange: str = "binance",
    fee_rate: float = Query(default=0.001, ge=0, le=0.05),
    slippage_rate: float = Query(default=0.0005, ge=0, le=0.05),
    stop_loss_percent: float = Query(default=0, ge=0, le=100),
    take_profit_percent: float = Query(default=0, ge=0, le=100),
    strategy: str = Query(default="ema_crossover", pattern="^(ema_crossover|rsi_reversal|macd_ema200)$"),
    direction: str = Query(default="long", pattern="^(long|both)$"),
    market: str = Query(default="spot", pattern="^(spot|futures)$"),
):
    """Backtest completed public candles with explicit costs and conservative stop/target fills."""
    exchange = exchange.strip().lower()
    normalized = validate_request(symbol, interval, market, exchange)
    entitlements = _request_entitlements(cs_session)
    candle_limit = entitlements["limits"]["backtest_candles"]
    if limit > candle_limit:
        raise HTTPException(status_code=403, detail={"code": "plan_limit_exceeded", "limit": candle_limit, "resource": "backtest_candles", "plan": entitlements["plan"]})
    if fast_period >= slow_period:
        raise HTTPException(status_code=400, detail="fast_period must be lower than slow_period")
    if market == "spot" and direction == "both":
        raise HTTPException(status_code=400, detail="Short positions require the futures market")
    requested_exchange = exchange
    source_fallback = None
    try:
        try:
            raw = await klines(normalized, interval, limit, market, exchange=exchange)
            if not raw:
                raise MarketDataError("Selected exchange returned no candles")
        except MarketDataError:
            if exchange != "okx":
                raise
            raw = await klines(normalized, interval, limit, market, exchange="binance")
            if not raw:
                raise MarketDataError("OKX and Binance returned no candles")
            exchange = "binance"
            source_fallback = "okx_unavailable"
        raw = _with_confirmed_candle_close_times(raw, interval, exchange)
        frame = candles_to_frame(raw)
        now_ms = int(__import__("time").time() * 1000)
        if "close_time" in frame:
            frame = frame[frame["close_time"].notna() & (frame["close_time"] < now_ms)].reset_index(drop=True)
        result = run_strategy_backtest(
            frame[["open_time", "close_time", "open", "high", "low", "close"]].to_dict("records"),
            initial_capital=initial_capital, fast_period=fast_period, slow_period=slow_period,
            fee_rate=fee_rate, slippage_rate=slippage_rate, stop_loss_percent=stop_loss_percent,
            take_profit_percent=take_profit_percent, strategy=strategy, direction=direction,
        )
        result.update({
            "symbol": normalized, "exchange": exchange, "requested_exchange": requested_exchange, "source_fallback": source_fallback, "market": market, "interval": interval,
            "candle_count": len(frame), "period_start": int(frame.iloc[0]["open_time"]),
            "period_end": int(frame.iloc[-1]["close_time"]), "data_source": f"{exchange.title()} public {market} klines",
            "as_of": now_ms,
        })
        return result
    except MarketDataError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/unified-intelligence", tags=["analysis", "market intelligence"])
async def unified_intelligence(
    symbol: str = "BTCUSDT", interval: str = "1h", market: str = "spot",
    exchange: str = "binance", limit: int = Query(default=20, ge=5, le=100),
    cs_session: str | None = Cookie(default=None),
):
    """Combine technical analysis with optional derivatives and verified order-book context."""
    _require_feature(cs_session, "advanced_signal_context")
    exchange = exchange.strip().lower()
    normalized = validate_request(symbol, interval, market, exchange)
    try:
        raw = await klines(normalized, interval, 300, market) if exchange == "binance" else await klines(normalized, interval, 300, market, exchange=exchange)
        frame = completed_candles_frame(raw, interval, exchange)
        technical = analyze(calculate(frame), frame, normalized, interval, market)
        technical["exchange"] = exchange
        technical["market"] = market
    except MarketDataError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    async def optional_call(coro):
        try:
            return await coro
        except (MarketDataError, KeyError, TypeError, ValueError, HTTPException):
            return None

    derivatives_result, book_result = await asyncio.gather(
        optional_call(derivatives_snapshot(normalized, exchange)),
        optional_call(order_book(normalized, market, exchange, limit)),
    )
    result = build_unified_intelligence(technical, derivatives_result, book_result)
    result["interval"] = interval
    result["market"] = market
    result["source_status"] = {
        "technical": "available",
        "derivatives": "available" if derivatives_result else "unavailable",
        "order_book": "available" if book_result else "unavailable",
    }
    return result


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

    requested_exchange = exchange
    source_fallback = None
    # Try the selected venue first, then the remaining supported public venues.
    # Only provider/data failures trigger fallback; request validation above remains 400.
    fallback_order = ("okx", "binance", "bybit")
    candidates = (requested_exchange,) + tuple(
        venue for venue in fallback_order if venue != requested_exchange
    )
    provider_errors = []
    items = None
    for provider in candidates:
        try:
            items = await market_instruments(market, provider)
            if not isinstance(items, list) or not items:
                raise MarketDataError(f"{provider.upper()} returned no tradable market instruments")
            exchange = provider
            if provider != requested_exchange:
                source_fallback = f"{requested_exchange}_unavailable"
                logger.warning(
                    "market_universe_provider_fallback",
                    extra={"requested_exchange": requested_exchange, "source_exchange": provider,
                           "market": market},
                )
            break
        except MarketDataError as exc:
            provider_errors.append(f"{provider}: {str(exc)[:160]}")
            logger.warning(
                "market_universe_provider_unavailable",
                extra={"requested_exchange": requested_exchange, "failed_exchange": provider,
                       "market": market},
            )

    if items is None:
        request_id = secrets.token_hex(8)
        logger.error(
            "market_universe_all_providers_failed",
            extra={"request_id": request_id, "requested_exchange": requested_exchange,
                   "market": market, "provider_errors": provider_errors},
        )
        raise HTTPException(
            status_code=502,
            detail={"code": "market_data_unavailable",
                    "message": "Unable to load global market data from supported providers.",
                    "request_id": request_id},
            headers={"X-Request-ID": request_id, "Retry-After": "3"},
        )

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
        "requested_exchange": requested_exchange,
        "source_fallback": source_fallback,
        "market": market,
        "page": page,
        "pageSize": page_size,
        "total": total,
        "pages": (total + page_size - 1) // page_size,
        "items": items[start:start + page_size],
    }


@app.get("/api/market-intelligence", tags=["market intelligence"])
async def market_intelligence(
    market: str = "spot",
    exchange: str = "binance",
):
    """Market breadth and leaders/laggards calculated from live 24h venue tickers."""
    exchange = exchange.strip().lower()
    if exchange not in {"binance", "bybit", "okx"}:
        raise HTTPException(status_code=400, detail="Unsupported exchange")
    if market not in {"spot", "futures"}:
        raise HTTPException(status_code=400, detail="Market must be spot or futures")
    requested_exchange = exchange
    source_fallback = None
    discovered_universe_size = 0
    missing_ticker_count = 0

    async def usable_breadth_items(venue: str):
        discovered = await market_instruments(market, venue)
        usable = [item for item in discovered if item.get("tickerAvailable", True) is not False]
        return discovered, usable

    try:
        discovered, items = await usable_breadth_items(exchange)
        discovered_universe_size = len(discovered)
        missing_ticker_count = discovered_universe_size - len(items)
        if not items:
            raise MarketDataError(f"No usable {exchange.upper()} 24h tickers")
    except MarketDataError as exc:
        if exchange != "okx":
            raise HTTPException(status_code=502, detail="Unable to load usable market breadth from the selected venue") from exc
        try:
            exchange = "binance"
            discovered, items = await usable_breadth_items(exchange)
            discovered_universe_size = len(discovered)
            missing_ticker_count = discovered_universe_size - len(items)
            if not items:
                raise MarketDataError("No usable Binance 24h tickers")
            source_fallback = "okx_unavailable_or_without_usable_tickers"
        except MarketDataError as fallback_exc:
            raise HTTPException(status_code=502, detail="OKX and Binance market breadth are unavailable") from fallback_exc
    advancing = sum(1 for item in items if item["change24h"] > 0)
    declining = sum(1 for item in items if item["change24h"] < 0)
    unchanged = len(items) - advancing - declining
    total_volume = sum(max(0.0, float(item["volume"])) for item in items)
    average_change = sum(float(item["change24h"]) for item in items) / len(items)
    return {
        "exchange": exchange, "market": market, "asOf": __import__("time").time(),
        "universeSize": len(items), "discoveredUniverseSize": discovered_universe_size,
        "missingTickerCount": missing_ticker_count, "partial": missing_ticker_count > 0,
        "advancing": advancing, "declining": declining,
        "unchanged": unchanged, "advanceDeclineRatio": round(advancing / declining, 3) if declining else None,
        "averageChange24h": round(average_change, 4), "totalQuoteVolume24h": total_volume,
        "leaders": sorted(items, key=lambda item: item["change24h"], reverse=True)[:5],
        "laggards": sorted(items, key=lambda item: item["change24h"])[:5],
        "source": exchange, "requested_exchange": requested_exchange, "source_fallback": source_fallback,
        "method": "Equal-weight average of listed active USDT pairs; volume is summed from venue 24h tickers.",
    }


@app.get("/api/derivatives", tags=["derivatives"])
async def api_derivatives(symbol: str = "BTCUSDT", exchange: str = "binance"):
    normalized = validate_request(symbol, "1h", "futures", exchange.strip().lower())
    requested_exchange = exchange.strip().lower()
    try:
        data = await derivatives_snapshot(normalized, requested_exchange)
        data.update({"requested_exchange": requested_exchange, "source_fallback": None})
        return data
    except MarketDataError as exc:
        if requested_exchange != "okx":
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        try:
            data = await derivatives_snapshot(normalized, "binance")
            data.update({"requested_exchange": requested_exchange, "source_fallback": "okx_unavailable"})
            return data
        except MarketDataError as fallback_exc:
            raise HTTPException(status_code=502, detail="OKX and Binance derivatives feeds are unavailable") from fallback_exc


@app.get("/api/order-book", tags=["market microstructure"])
async def api_order_book(
    symbol: str = "BTCUSDT", market: str = "spot", exchange: str = "binance",
    limit: int = Query(default=20, ge=5, le=100),
):
    normalized = validate_request(symbol, "1h", market, exchange.strip().lower())
    requested_exchange = exchange.strip().lower()
    try:
        data = await order_book(normalized, market, requested_exchange, limit)
        if requested_exchange == "okx" and data.get("depthNormalization") not in {"price_times_base_quantity", "contract_value"}:
            data = await order_book(normalized, market, "binance", limit)
            data.update({"requested_exchange": requested_exchange, "source_fallback": "okx_depth_units_unverified"})
            return data
        data.update({"requested_exchange": requested_exchange, "source_fallback": None})
        return data
    except MarketDataError as exc:
        if requested_exchange != "okx":
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        try:
            data = await order_book(normalized, market, "binance", limit)
            data.update({"requested_exchange": requested_exchange, "source_fallback": "okx_unavailable"})
            return data
        except MarketDataError as fallback_exc:
            raise HTTPException(status_code=502, detail="OKX and Binance order books are unavailable") from fallback_exc


@app.get("/api/ticker", tags=["market data"])
async def live_ticker(
    symbol: str = "BTCUSDT",
    market: str = "spot",
    exchange: str = "binance",
):
    """Return a fresh public venue ticker with an explicit server timestamp."""
    exchange = exchange.strip().lower()
    normalized = validate_request(symbol, "1h", market, exchange)
    requested_exchange = exchange
    source_fallback = None
    try:
        try:
            data = await ticker(normalized, market, exchange=exchange)
        except MarketDataError:
            if exchange != "okx":
                raise
            data = await ticker(normalized, market, exchange="binance")
            exchange = "binance"
            source_fallback = "okx_unavailable"
        price = float(data["lastPrice"])
        change = float(data["priceChangePercent"])
        if not __import__("math").isfinite(price) or price <= 0 or not __import__("math").isfinite(change):
            raise ValueError("Invalid ticker values")
    except (MarketDataError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Live market price is temporarily unavailable") from exc
    return {
        "symbol": normalized,
        "price": price,
        "change24h": change,
        "exchange": exchange,
        "requested_exchange": requested_exchange,
        "source_fallback": source_fallback,
        "market": market,
        "source": exchange,
        "asOf": __import__("time").time(),
    }



async def _strict_live_price_snapshot(symbol: str, market: str, exchange: str, module: str = "live-price") -> dict:
    """Fetch a fresh candle scope, then use a 5s cache keyed by module/symbol/timeframe/close."""
    normalized = validate_request(symbol, "1m", market, exchange)
    now_ms = int(time.time() * 1000)
    try:
        raw = await klines(normalized, "1m", 80, market, exchange=exchange)
        frame = completed_candles_frame(raw, "1m", exchange)
        freshness = market_data_freshness(frame, "1m", now_ms)
        if freshness.get("stale") or freshness.get("status") != "fresh":
            raise MarketDataError("Selected venue's latest completed 1m candle is stale.")
        candle_close_time = int(frame["close_time"].iloc[-1])
        cache_key = (module, normalized, "1m", candle_close_time, exchange, market)
        cached = _MARKET_TOOLS_CACHE.get(cache_key)
        if cached and time.monotonic() - cached[0] < _MARKET_TOOLS_CACHE_TTL_SECONDS:
            snapshot = dict(cached[1])
            quote_age = (now_ms - int(snapshot["as_of"])) / 1000.0
            if -60 <= quote_age <= 90:
                snapshot.update({"cache_used": True, "received_at": now_ms,
                                 "age_seconds": round(max(0.0, quote_age), 3)})
                return snapshot
        # No cached fallback is used after TTL expiry or on any upstream failure.
        quote = await ticker(normalized, market, exchange=exchange)
        price = float(quote.get("lastPrice"))
        quote_as_of = int(quote.get("as_of") or quote.get("closeTime") or quote.get("time") or 0)
        if not math.isfinite(price) or price <= 0 or quote_as_of <= 0:
            raise MarketDataError("Selected venue did not provide a verifiable quote timestamp.")
        quote_age = (now_ms - quote_as_of) / 1000.0
        if quote_age < -60 or quote_age > 90:
            raise MarketDataError("Selected venue quote is stale or has an invalid future timestamp.")
        snapshot = {"symbol":normalized,"market":market,"exchange":exchange,"timeframe":"1m",
            "candle_close_time":candle_close_time,"price":price,
            "source":f"{exchange.upper()} public {market} ticker + completed 1m candles",
            "as_of":quote_as_of,"received_at":now_ms,"age_seconds":round(max(0.0,quote_age),3),
            "stale":False,"cache_used":False,"ttl_seconds":_MARKET_TOOLS_CACHE_TTL_SECONDS,"freshness":freshness}
        if len(_MARKET_TOOLS_CACHE) >= _MARKET_TOOLS_CACHE_MAX_ENTRIES:
            oldest = min(_MARKET_TOOLS_CACHE, key=lambda key: _MARKET_TOOLS_CACHE[key][0])
            _MARKET_TOOLS_CACHE.pop(oldest, None)
        _MARKET_TOOLS_CACHE[cache_key] = (time.monotonic(), snapshot)
        return snapshot
    except HTTPException:
        raise
    except (MarketDataError,KeyError,TypeError,ValueError,OverflowError) as exc:
        raise HTTPException(status_code=503,detail={"code":"live_data_unavailable","stale":True,
            "symbol":normalized,"market":market,"exchange":exchange,"timeframe":"1m",
            "candle_close_time":None,"source":f"{exchange.upper()} public market feed","ttl_seconds":_MARKET_TOOLS_CACHE_TTL_SECONDS,
            "reason":str(exc)[:180]}) from exc

@app.get("/api/live-price", tags=["market data"])
async def strict_live_price(symbol: str="BTCUSDT",market: str="spot",exchange: str="binance"):
    return await _strict_live_price_snapshot(symbol,market,exchange.strip().lower())


@app.post("/api/risk/calculate", tags=["risk"])
async def calculate_live_trade_risk(request: Request):
    try:
        body=await request.json()
        symbol=str(body.get("symbol","BTCUSDT")).strip().upper()
        market=str(body.get("market","spot")).strip().lower()
        exchange=str(body.get("exchange","binance")).strip().lower()
        direction=str(body.get("direction","long")).strip().lower()
        balance=float(body.get("account_balance"))
        risk_percent=float(body.get("risk_percent"))
        stop_price=float(body.get("stop_price"))
    except (TypeError,ValueError,AttributeError) as exc:
        raise HTTPException(status_code=422,detail="Provide valid account balance, risk percent and stop price.") from exc
    if market != "spot" or direction != "long":
        raise HTTPException(status_code=422,detail="Verified risk sizing currently supports spot long positions only; futures contract multipliers are not assumed.")
    if not all(math.isfinite(v) for v in (balance,risk_percent,stop_price)):
        raise HTTPException(status_code=422,detail="Risk inputs must be finite.")
    if balance<=0 or not 0<risk_percent<=10 or stop_price<=0:
        raise HTTPException(status_code=422,detail="Balance and stop must be positive; risk percent must be above 0 and at most 10.")
    snapshot=await _strict_live_price_snapshot(symbol,market,exchange,module="risk-calculator")
    entry=snapshot["price"]
    if stop_price>=entry:
        raise HTTPException(status_code=422,detail="Stop price must be below the verified live entry for a spot long position.")
    risk_amount=balance*risk_percent/100.0
    quantity=risk_amount/abs(entry-stop_price)
    return {**snapshot,"direction":direction,"entry_price":entry,"stop_price":stop_price,
        "account_balance":balance,"risk_percent":risk_percent,"risk_amount":risk_amount,
        "quantity":quantity,"position_notional":quantity*entry}


MARKET_TICKER_MAX_AGE_SECONDS = 300  # Provider ticker timestamps can lag per symbol; allow a 5-minute verification window.


@app.get("/api/market-tools/universe", tags=["market intelligence"])
async def live_market_tools_universe(
    kind: str=Query("major",pattern="^(major|altcoin)$"),
    market: str=Query("spot",pattern="^(spot|futures)$"),
    exchange: str=Query("binance",pattern="^(binance|bybit|okx)$"),
):
    now_ms=int(time.time()*1000)
    try:
        raw_items=await market_instruments(market,exchange,force_refresh=True)
    except MarketDataError as exc:
        return JSONResponse(status_code=503,content={"symbol":None,"timeframe":"24h-ticker","candle_close_time":None,
            "as_of":None,"source":f"{exchange.upper()} public 24h ticker","stale":True,"items":[],"reason":str(exc)[:180]})
    fresh=[]; stale_count=0
    for item in raw_items:
        try:
            ts=int(item.get("tickerAsOf") or 0); age=(now_ms-ts)/1000.0
            price=float(item.get("price")); volume=float(item.get("volume")); change=float(item.get("change24h"))
            if ts<=0 or age < -60 or age>MARKET_TICKER_MAX_AGE_SECONDS or not all(math.isfinite(v) for v in (price,volume,change)) or price<=0 or volume<0:
                raise ValueError("unverified ticker")
        except (TypeError,ValueError,OverflowError):
            stale_count+=1
            continue
        fresh.append({**item,"as_of":ts,"source":f"{exchange.upper()} public {market} 24h ticker",
            "timeframe":"24h-ticker","candle_close_time":None,"stale":False,"age_seconds":round(max(0.0,age),3)})
    fresh.sort(key=lambda row:row["volume"],reverse=True)
    # Build mutually exclusive universes from the same verified venue snapshot.
    major_symbols={row.get("symbol") for row in fresh[:20]}
    if kind=="major":
        fresh=fresh[:20]
        definition="Top 20 verified venue instruments ranked by reported 24h volume."
    else:
        fresh=[row for row in fresh if row.get("symbol") not in major_symbols
            and row.get("symbol") not in {"BTCUSDT","ETHUSDT"}]
        definition="Verified venue instruments outside the top 20 by reported 24h volume, excluding BTC and ETH."
    if not fresh:
        return JSONResponse(status_code=503,content={"symbol":None,"timeframe":"24h-ticker","candle_close_time":None,
            "as_of":None,"source":f"{exchange.upper()} public {market} 24h ticker","stale":True,
            "items":[],"unavailable_count":stale_count,"kind":kind,"universe_definition":definition,
            "reason":"No venue tickers passed provider timestamp and freshness checks for this universe."})
    return {"symbol":None,"timeframe":"24h-ticker","candle_close_time":None,
        "as_of":min(row["as_of"] for row in fresh),"source":f"{exchange.upper()} public {market} 24h ticker",
        "received_at":now_ms,"ttl_seconds":90,"stale":stale_count>0,"partial":stale_count>0,"unavailable_count":stale_count,
        "kind":kind,"universe_definition":definition,"exchange":exchange,"market":market,"items":fresh}


@app.get("/api/market-tools/watchlist-quotes", tags=["market intelligence"])
async def live_watchlist_quotes(
    symbols: str = Query(..., min_length=2, max_length=420),
    exchange: str = Query("binance", pattern="^(binance|bybit|okx)$"),
):
    requested = list(dict.fromkeys(item.strip().upper() for item in symbols.split(",") if item.strip()))
    if not requested or len(requested) > 20 or any(not item.isalnum() or len(item) > 20 for item in requested):
        raise HTTPException(status_code=400, detail="Provide between 1 and 20 valid symbols.")
    now_ms = int(time.time() * 1000)
    source = f"{exchange.upper()} public spot 24h ticker"
    try:
        universe = await market_instruments("spot", exchange, force_refresh=True)
    except MarketDataError as exc:
        return JSONResponse(status_code=503, content={
            "items": [], "symbol": None, "timeframe": "24h-ticker", "candle_close_time": None,
            "as_of": None, "source": source, "ttl_seconds": 90, "stale": True,
            "reason": str(exc)[:180],
        })
    by_symbol = {item.get("symbol"): item for item in universe}
    items, unavailable = [], []
    for symbol in requested:
        item = by_symbol.get(symbol)
        try:
            ts = int((item or {}).get("tickerAsOf") or 0)
            price = float((item or {}).get("price"))
            change = float((item or {}).get("change24h"))
            age = (now_ms - ts) / 1000.0
            if ts <= 0 or age < -60 or age > MARKET_TICKER_MAX_AGE_SECONDS or not math.isfinite(price) or price <= 0 or not math.isfinite(change):
                raise ValueError("Ticker timestamp or values failed freshness validation.")
        except (TypeError, ValueError, OverflowError):
            unavailable.append(symbol)
            continue
        items.append({
            "symbol": symbol, "price": price, "change24h": change, "as_of": ts,
            "source": source, "timeframe": "24h-ticker", "candle_close_time": None,
            "age_seconds": round(max(0.0, age), 3), "stale": False,
        })
    return {
        "items": items, "unavailable": unavailable, "symbol": None,
        "timeframe": "24h-ticker", "candle_close_time": None,
        "as_of": min((item["as_of"] for item in items), default=None),
        "source": source, "ttl_seconds": 90, "received_at": now_ms,
        "stale": bool(unavailable),
        "reason": "Some requested symbols have no fresh verified ticker." if unavailable else None,
    }


@app.get("/api/markets", tags=["market data"])
async def markets(
    symbols: str = "BTCUSDT,ETHUSDT,SOLUSDT",
    market: str = "spot",
    exchange: str = "binance",
):
    if exchange not in {"binance", "bybit", "okx"}:
        raise HTTPException(status_code=400, detail="Unsupported exchange")
    if market not in {"spot", "futures"}:
        raise HTTPException(status_code=400, detail="Market must be spot or futures")
    requested = list(dict.fromkeys(
        item.strip().upper() for item in symbols.split(",") if item.strip()
    ))
    if not requested or len(requested) > 20:
        raise HTTPException(status_code=400, detail="Provide between 1 and 20 symbols")

    requested_exchange = exchange
    source_fallback = None
    try:
        # Use the venue's bulk 24h ticker feed instead of issuing one request per asset.
        universe = await market_instruments(market, exchange)
    except MarketDataError as exc:
        if exchange != "okx":
            raise HTTPException(status_code=502, detail="Live market prices are temporarily unavailable") from exc
        try:
            universe = await market_instruments(market, "binance")
            exchange = "binance"
            source_fallback = "okx_unavailable"
        except MarketDataError as fallback_exc:
            raise HTTPException(status_code=502, detail="OKX and Binance market prices are unavailable") from fallback_exc

    by_symbol = {item["symbol"]: item for item in universe}
    items = [by_symbol[symbol] for symbol in requested if symbol in by_symbol]
    unavailable = [symbol for symbol in requested if symbol not in by_symbol]
    return {
        "market": market,
        "exchange": exchange,
        "requested_exchange": requested_exchange,
        "source_fallback": source_fallback,
        "items": items,
        "unavailable": unavailable,
        "requested": len(requested),
    }


@app.get("/api/opportunity", tags=["market intelligence"])
@app.get("/api/opportunity-radar", tags=["market intelligence"])
async def opportunity_radar(
    interval: str = "1h",
    market: str = "futures",
    exchange: str = "binance",
    limit: int = Query(default=50, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    min_volume: float = Query(default=1_000_000, ge=0),
    symbols: str = "",
    compact: bool = False,
):
    """Rank live markets by explainable cross-module alignment, never by win probability.

    The endpoint uses active USDT instruments, technical candles, derivatives context,
    and quote-normalized order-book depth. Missing optional sources remain visible.
    """
    exchange = exchange.strip().lower()
    requested_exchange = exchange
    source_fallback = None
    validate_request("BTCUSDT", interval, market, exchange)
    universe_ticker_failures = 0
    discovered_universe_size = 0
    ticker_as_of = None
    try:
        universe = await market_instruments(market, exchange, force_refresh=True)
        discovered_universe_size = len(universe)
        usable_universe = [item for item in universe if item.get("tickerAvailable", True) is not False]
        universe_ticker_failures = len(universe) - len(usable_universe)
        if not usable_universe:
            raise MarketDataError(f"No usable {exchange.upper()} ticker universe")
        universe = usable_universe
        ticker_as_of = time.time()
    except Exception as primary_exc:
        # OKX is the first public-data fallback; Binance is reciprocal for OKX.
        fallback_exchange = "okx" if exchange != "okx" else "binance"
        try:
            universe = await market_instruments(market, fallback_exchange, force_refresh=True)
            discovered_universe_size = len(universe)
            usable_universe = [item for item in universe if item.get("tickerAvailable", True) is not False]
            universe_ticker_failures = len(universe) - len(usable_universe)
            if not usable_universe:
                raise MarketDataError(f"No usable {fallback_exchange.upper()} ticker universe")
            universe = usable_universe
            ticker_as_of = time.time()
            exchange = fallback_exchange
            source_fallback = ("okx_unavailable_or_without_usable_tickers" if requested_exchange == "okx" else f"{requested_exchange}_unavailable")
        except Exception as fallback_exc:
            raise HTTPException(status_code=502, detail=f"{requested_exchange.upper()} and {fallback_exchange.upper()} opportunity universes are unavailable") from fallback_exc

    stablecoin_bases = {
        "USDT", "USDC", "FDUSD", "BUSD", "TUSD", "DAI", "USDE",
        "USDS", "PYUSD", "USDP", "USD1", "USDD", "USTC", "EURC",
        "EURT", "EURI", "AEUR", "FRAX", "LUSD", "GUSD", "USDK",
    }
    def quote_volume(item):
        try:
            value = float(item.get("volume") or 0)
            return value if math.isfinite(value) and value > 0 else 0.0
        except (TypeError, ValueError):
            return 0.0

    eligible = [
        item for item in universe
        if quote_volume(item) >= min_volume
        and str(item.get("symbol", "")).endswith("USDT")
        and str(item.get("baseAsset") or str(item.get("symbol", ""))[:-4]).upper() not in stablecoin_bases
    ]
    eligible.sort(key=quote_volume, reverse=True)
    requested_symbols = list(dict.fromkeys(item.strip().upper() for item in symbols.split(",") if item.strip()))
    if len(requested_symbols) > 50:
        raise HTTPException(status_code=400, detail="A retry may include at most 50 symbols")
    total_eligible = len(eligible)
    if requested_symbols:
        eligible_symbols = {item["symbol"] for item in eligible}
        symbols = [symbol for symbol in requested_symbols if symbol in eligible_symbols]
    else:
        symbols = [item["symbol"] for item in eligible[offset:offset + limit]]
    next_offset = offset + len(symbols)
    has_more = next_offset < total_eligible
    if not symbols:
        eligible_usdt = [
            item for item in universe
            if str(item.get("symbol", "")).endswith("USDT")
            and str(item.get("baseAsset") or str(item.get("symbol", ""))[:-4]).upper() not in stablecoin_bases
        ]
        empty_reason = "no_pairs_above_min_volume" if eligible_usdt else "no_eligible_usdt_pairs"
        return {
            "exchange": exchange, "requested_exchange": requested_exchange, "source_fallback": source_fallback,
            "market": market, "interval": interval, "as_of": __import__("time").time(),
            "ticker_as_of": ticker_as_of, "ticker_source": "live_exchange_response", "ticker_cache_used": False, "total_eligible": total_eligible, "offset": offset,
            "next_offset": next_offset, "has_more": has_more,
            "universe_source": "live_active_usdt_quote_volume",
            "discovered_universe_size": discovered_universe_size,
            "usable_universe_size": len(universe),
            "eligible_universe_size": len(eligible),
            "min_volume": min_volume, "ticker_as_of": ticker_as_of, "empty_reason": empty_reason,
            "total_eligible": 0, "offset": offset, "next_offset": 0, "has_more": False,
            "requested": 0, "successful": 0, "failed": 0,
            "universe_ticker_failures": universe_ticker_failures,
            "items": [], "failures": [],
        }

    market_by_symbol = {item["symbol"]: item for item in eligible}
    semaphore = asyncio.Semaphore(5)

    async def analyze_symbol_for_provider(symbol: str, provider: str):
        async with semaphore:
            async def optional(coro):
                try:
                    return await coro, None
                except Exception as exc:
                    return None, str(exc)[:240]

            try:
                candles_task = klines(symbol, interval, 300, market) if provider == "binance" else klines(symbol, interval, 300, market, exchange=provider)
                derivatives_task = (
                    optional(derivatives_snapshot(symbol, provider))
                    if market == "futures"
                    else asyncio.sleep(0, result=(None, None))
                )
                raw, (derivatives_data, derivatives_error), (book_data, book_error) = await asyncio.gather(
                    candles_task,
                    derivatives_task,
                    optional(order_book(symbol, market, provider, 20)),
                )
                frame = completed_candles_frame(raw, interval, provider)
                indicators = calculate(frame)
                technical = analyze(indicators, frame, symbol, interval, market)
                technical["exchange"] = provider
                technical["market"] = market
                intelligence = build_unified_intelligence(technical, derivatives_data, book_data)
                strategy_analysis = evaluate_strategies(indicators, frame, interval, market)
                profiles = list(strategy_analysis["strategies"].values())
                ticker_data = market_by_symbol.get(symbol, {})
                price = float((ticker_data.get("price") if provider == exchange else None) or indicators.get("price") or 0)
                ema20, ema50 = indicators.get("ema20"), indicators.get("ema50")
                rsi14, volume_ratio = indicators.get("rsi14"), indicators.get("volume_ratio")
                support = technical.get("support")
                resistance = technical.get("resistance")
                ema20_distance_pct = ((price - float(ema20)) / float(ema20) * 100) if ema20 is not None and float(ema20) > 0 else None
                support_distance_pct = ((price - float(support)) / float(support) * 100) if support is not None and float(support) > 0 else None
                rsi_value = float(rsi14) if rsi14 is not None else None
                rsi_state = ("overbought" if rsi_value is not None and rsi_value >= 70 else "oversold" if rsi_value is not None and rsi_value <= 30 else "neutral" if rsi_value is not None else "unavailable")
                evidence_parts = []
                if ema20 is not None and ema50 is not None: evidence_parts.append("EMA20 > EMA50" if ema20 > ema50 else "EMA20 < EMA50" if ema20 < ema50 else "EMA20 = EMA50")
                if rsi14 is not None: evidence_parts.append(f"RSI14 {float(rsi14):.1f}")
                if volume_ratio is not None: evidence_parts.append(f"Volume {float(volume_ratio):.2f}x")
                evidence_summary = " · ".join(evidence_parts) or "Technical indicators unavailable"
                timeframe_profiles = [profile for profile in profiles if profile.get("timeframe_fit")]
                candidates = [profile for profile in timeframe_profiles if profile.get("status") == "watchlist_candidate"]
                best_profile = max(
                    candidates or timeframe_profiles or profiles,
                    key=lambda profile: profile.get("score") if profile.get("score") is not None else -1,
                )
                technical_score = intelligence.get("technical_score")
                alignment_score = intelligence.get("directional_alignment_percent")
                strategy_score = best_profile.get("score")
                expected_modules = max(1, int(intelligence.get("modules_expected") or 1))
                available_modules = int(intelligence.get("available_modules") or 0)
                module_coverage = min(100.0, max(0.0, available_modules / expected_modules * 100))
                previous_high = float(frame.iloc[-21:-1]["high"].max()) if len(frame) >= 21 else None
                completed_close = float(frame.iloc[-1]["close"]) if len(frame) else None
                volume_breakout = bool(
                    volume_ratio is not None and float(volume_ratio) >= 1.5
                    and previous_high is not None and completed_close is not None
                    and completed_close > previous_high
                )
                quality_components = [(float(value), weight) for value, weight in ((technical_score, 0.35), (alignment_score, 0.30), (strategy_score, 0.20), (module_coverage, 0.15)) if value is not None and math.isfinite(float(value))]
                quality_weight = sum(weight for _, weight in quality_components)
                quality_score = round(sum(value * weight for value, weight in quality_components) / quality_weight) if quality_weight else None
                source_status = {
                    "technical": "available",
                    "derivatives": ("not_applicable" if market == "spot" else "available" if derivatives_data else "unavailable"),
                    "order_book": "available" if book_data and book_data.get("depthNormalization") in {"price_times_base_quantity", "contract_value"} else "unverified_or_unavailable",
                }
                return {
                    "symbol": symbol,
                    "source_exchange": provider,
                    "market": market, "interval": interval, "price": price,
                    "signal_candle_close_time": int(frame.iloc[-1]["close_time"]),
                    "change24h": float(ticker_data.get("change24h") or 0),
                    "quote_volume_24h": float(ticker_data.get("volume") or 0),
                    "funding_rate": (derivatives_data or {}).get("fundingRate") if market == "futures" else None,
                    "funding_status": "available" if market == "futures" and derivatives_data and (derivatives_data or {}).get("fundingRate") is not None else ("unavailable" if market == "futures" else "not_applicable"),
                    "ema20_distance_pct": round(ema20_distance_pct, 3) if ema20_distance_pct is not None else None,
                    "support_distance_pct": round(support_distance_pct, 3) if support_distance_pct is not None else None,
                    "support": support,
                    "resistance": resistance,
                    "rsi_state": rsi_state,
                    "volume_breakout": volume_breakout,
                    "quality_score": quality_score,
                    "evidence_summary": evidence_summary,
                    "evidence_indicators": {"ema20": ema20, "ema50": ema50, "rsi14": rsi14, "volume_ratio": volume_ratio},
                    "technical_score": intelligence["technical_score"],
                    "technical_bias": intelligence["technical_bias"],
                    "overall_assessment": intelligence["overall_assessment"],
                    "opportunity_status": "candidate" if candidates else "watch",
                    "strategy": best_profile["strategy"],
                    "strategy_status": best_profile["status"],
                    "strategy_direction": best_profile["direction"],
                    "strategy_score": best_profile["score"],
                    "strategy_blockers": best_profile.get("blockers", []),
                    "strategy_warnings": best_profile.get("warnings", []),
                    "strategy_candidates": [
                        {
                            "strategy": profile["strategy"],
                            "status": profile["status"],
                            "direction": profile["direction"],
                            "score": profile["score"],
                            "timeframe_fit": profile["timeframe_fit"],
                            "blockers": profile.get("blockers", []),
                            "warnings": profile.get("warnings", []),
                        }
                        for profile in profiles
                    ],
                    "directional_alignment_percent": intelligence["directional_alignment_percent"],
                    "data_quality": intelligence["data_quality"],
                    "available_modules": intelligence["available_modules"],
                    "modules_expected": intelligence["modules_expected"],
                    "evidence": intelligence["evidence"],
                    "conflicts": intelligence["conflicts"],
                    "risk_assessment": intelligence["risk_assessment"],
                    "source_status": source_status,
                    "source_errors": {k: v for k, v in (("derivatives", derivatives_error), ("order_book", book_error)) if v},
                    "method": intelligence["method"],
                }
            except Exception as exc:
                return {"symbol": symbol, "status": "failed", "error": (type(exc).__name__ + ": " + str(exc))[:240], "source_exchange": provider}

    async def analyze_symbol(symbol: str):
        result = await analyze_symbol_for_provider(symbol, exchange)
        if result.get("status") == "failed" and exchange != "okx":
            fallback = await analyze_symbol_for_provider(symbol, "okx")
            if fallback.get("status") != "failed":
                fallback["source_fallback"] = "okx"
                return fallback
        return result

    settled = await asyncio.gather(*(analyze_symbol(symbol) for symbol in symbols), return_exceptions=True)
    results = [
        ({"symbol": symbols[index], "status": "failed", "error": (type(result).__name__ + ": " + str(result))[:240]}
         if isinstance(result, BaseException) else result)
        for index, result in enumerate(settled)
    ]
    successful = [item for item in results if item.get("status") != "failed"]
    successful.sort(
        key=lambda item: (
            item.get("opportunity_status") == "candidate",
            item.get("strategy_score") if item.get("strategy_score") is not None else -1,
            item["directional_alignment_percent"],
            item["available_modules"],
            item["quote_volume_24h"] or 0,
        ),
        reverse=True,
    )
    if compact:
        # The scanner renders summary fields only; omit nested diagnostics to reduce transfer size.
        for item in successful:
            for field in ("strategy_candidates", "evidence", "risk_assessment", "source_errors", "conflicts", "overall_assessment", "method"):
                item.pop(field, None)
    def classify_scan_failure(error: str) -> str:
        message = str(error or "").lower()
        if "429" in message or "rate limit" in message or "ratelimit" in message or "too many requests" in message:
            return "rate_limit"
        if "timeout" in message or "timed out" in message or "deadline" in message:
            return "timeout"
        if "symbol" in message or "instrument" in message or "not found" in message or "does not exist" in message:
            return "invalid_symbol"
        if "418" in message or "403" in message or "451" in message:
            return "provider_blocked"
        return "provider_error"

    failure_items = [
        {**item, "failure_kind": classify_scan_failure(item.get("error", ""))}
        for item in results if item.get("status") == "failed"
    ]
    return {
        "exchange": exchange, "requested_exchange": requested_exchange, "source_fallback": source_fallback,
        "market": market, "interval": interval,
        "as_of": __import__("time").time(),
        "ticker_as_of": ticker_as_of, "ticker_source": "live_exchange_response", "ticker_cache_used": False, "total_eligible": total_eligible, "offset": offset,
        "next_offset": next_offset, "has_more": has_more,
        "universe_source": "live_active_usdt_quote_volume",
        "ranking_basis": ["directional_alignment_percent", "available_modules", "quote_volume_24h"],
        "ranking_warning": "Alignment is evidence agreement, not probability of profit or a guaranteed opportunity.",
        "requested": len(symbols), "successful": len(successful),
        "failed": len(results) - len(successful),
        "discovered_universe_size": discovered_universe_size,
        "usable_universe_size": len(universe),
        "eligible_universe_size": len(eligible), "min_volume": min_volume,
        "universe_ticker_failures": universe_ticker_failures,
        "items": successful,
        "payload_mode": "compact" if compact else "full",
        "failures": failure_items,
    }


@app.post("/api/opportunities/scan", tags=["live opportunities"])
async def scan_live_spot_opportunities(
    symbols: str = "BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,XRPUSDT",
    interval: str = "1h",
    exchange: str = "binance",
):
    """Create immutable candidate records from completed Spot candles on one venue."""
    exchange = exchange.strip().lower()
    validate_request("BTCUSDT", interval, "spot", exchange)
    requested = list(dict.fromkeys(item.strip().upper() for item in symbols.split(",") if item.strip()))
    if not requested or len(requested) > 10:
        raise HTTPException(status_code=400, detail="Provide between 1 and 10 symbols")
    for symbol in requested:
        validate_request(symbol, interval, "spot", exchange)

    initialize_database()
    now_ms = int(__import__("time").time() * 1000)
    created, skipped, failures = [], [], []
    semaphore = asyncio.Semaphore(3)

    async def scan_symbol(symbol: str):
        async with semaphore:
            try:
                raw = await klines(symbol, interval, 250, "spot", exchange=exchange)
                raw = _with_confirmed_candle_close_times(raw, interval, exchange)
                frame = candles_to_frame(raw)
                frame = frame[frame["close_time"].notna() & (frame["close_time"] < now_ms)].reset_index(drop=True)
                if len(frame) < 60:
                    skipped.append({"symbol": symbol, "reason": "insufficient_completed_candles"})
                    return
                candidate = build_spot_signal(
                    frame[["open_time", "close_time", "open", "high", "low", "close"]].to_dict("records"),
                    symbol, interval, exchange=exchange,
                )
                if candidate is None:
                    skipped.append({"symbol": symbol, "reason": "no_confirmed_bullish_ema_crossover"})
                    return
                with database() as connection:
                    existing = connection.execute(
                        """SELECT 1 FROM opportunity_signals
                        WHERE symbol = ? AND exchange = ? AND market = 'spot'
                          AND interval = ? AND strategy = ? AND status = 'open' LIMIT 1""",
                        (symbol, exchange, interval, candidate["strategy"]),
                    ).fetchone()
                    if existing:
                        skipped.append({"symbol": symbol, "reason": "open_signal_already_exists"})
                        return
                    cursor = connection.execute(
                        """INSERT INTO opportunity_signals
                        (signal_key, symbol, exchange, market, interval, strategy, created_at,
                         signal_candle_close_time, entry_price, stop_price, target_price, risk_reward,
                         status, last_price, outcome, closed_at, exit_price, exit_reason)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(signal_key) DO NOTHING""",
                        tuple(candidate[key] for key in (
                            "signal_key", "symbol", "exchange", "market", "interval", "strategy",
                            "created_at", "signal_candle_close_time", "entry_price", "stop_price",
                            "target_price", "risk_reward", "status", "last_price", "outcome",
                            "closed_at", "exit_price", "exit_reason",
                        )),
                    )
                    if cursor.rowcount:
                        created.append(candidate)
                    else:
                        skipped.append({"symbol": symbol, "reason": "signal_already_recorded"})
            except (MarketDataError, HTTPException, KeyError, TypeError, ValueError) as exc:
                failures.append({"symbol": symbol, "error": str(exc)[:200]})

    await asyncio.gather(*(scan_symbol(symbol) for symbol in requested))
    return {
        "exchange": exchange, "market": "spot", "interval": interval,
        "created": created, "created_count": len(created),
        "skipped": skipped, "failures": failures,
        "warning": "Signals are technical candidates, not trade instructions or profit guarantees.",
    }


async def _refresh_open_opportunities() -> None:
    initialize_database()
    with database() as connection:
        rows = connection.execute(
            "SELECT * FROM opportunity_signals WHERE status = 'open' ORDER BY created_at ASC"
        ).fetchall()
    grouped = {}
    for row in rows:
        item = dict(row)
        grouped.setdefault((item["symbol"], item["interval"], item["exchange"]), []).append(item)
    for (symbol, interval, exchange), signals in grouped.items():
        try:
            raw = await klines(symbol, interval, 1000, "spot", exchange=exchange)
            raw = _with_confirmed_candle_close_times(raw, interval, exchange)
            frame = candles_to_frame(raw)
            now_ms = int(__import__("time").time() * 1000)
            frame = frame[frame["close_time"].notna() & (frame["close_time"] < now_ms)].reset_index(drop=True)
            candles = frame[["open_time", "close_time", "open", "high", "low", "close"]].to_dict("records")
            with database() as connection:
                for signal in signals:
                    updated = resolve_signal(signal, candles)
                    connection.execute(
                        """UPDATE opportunity_signals
                        SET status = ?, last_price = ?, outcome = ?, closed_at = ?,
                            exit_price = ?, exit_reason = ?
                        WHERE signal_key = ? AND status = 'open'""",
                        (updated["status"], updated["last_price"], updated["outcome"],
                         updated["closed_at"], updated["exit_price"], updated["exit_reason"], signal["signal_key"]),
                    )
        except (MarketDataError, HTTPException, KeyError, TypeError, ValueError):
            # Keep the signal open when fresh verified data is unavailable; never infer an outcome.
            continue


@app.get("/api/opportunities/live", tags=["live opportunities"])
async def live_opportunities():
    """Refresh open signal outcomes from completed Binance Spot candles, then return open records."""
    await _refresh_open_opportunities()
    with database() as connection:
        rows = connection.execute(
            "SELECT * FROM opportunity_signals WHERE status = 'open' ORDER BY created_at DESC"
        ).fetchall()
    return {
        "items": [{**dict(row), "source_exchange": str(row["exchange"]).lower()} for row in rows],
        "count": len(rows),
        "as_of": __import__("time").time(),
        "note": "Open signals are marked using completed candles; data gaps never count as a win or loss.",
    }


@app.get("/api/opportunities/history", tags=["live opportunities"])
async def opportunity_history(limit: int = Query(default=100, ge=1, le=500)):
    """Return the append-only signal ledger, including all winners and losers."""
    initialize_database()
    with database() as connection:
        rows = connection.execute(
            "SELECT * FROM opportunity_signals ORDER BY created_at DESC LIMIT ?", (limit,)
        ).fetchall()
    return {"items": [{**dict(row), "source_exchange": str(row["exchange"]).lower()} for row in rows], "count": len(rows)}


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
    # Build the scan universe from live venue tickers, ranked by 24h quote volume.
    try:
        universe = await market_instruments(market, exchange)
    except MarketDataError as exc:
        raise HTTPException(status_code=502, detail="Unable to build live scanner universe") from exc
    symbols = [item["symbol"] for item in sorted(universe, key=lambda item: item["volume"], reverse=True)[:limit]]
    if not symbols:
        raise HTTPException(status_code=502, detail="No active USDT markets available for scanning")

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

    responses = await asyncio.gather(*(bounded_scan(symbol) for symbol in symbols))
    items = sorted((item for item in responses if item is not None), key=lambda item: item["score"], reverse=True)
    return {
        "market": market,
        "exchange": exchange,
        "interval": interval,
        "requested": len(symbols),
        "successful": len(items),
        "failed": len(symbols) - len(items),
        "universeSource": "live_24h_quote_volume",
        "items": items,
    }


_NEWS_CACHE = {"expires": 0.0, "items": [], "updated_at": 0.0}
_NEWS_FEEDS = (
    ("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"),
    ("Cointelegraph", "https://cointelegraph.com/rss"),
)


def _news_text(value: str, limit: int = 320) -> str:
    clean = re.sub(r"<[^>]*>", " ", html.unescape(value or ""))
    return re.sub(r"\s+", " ", clean).strip()[:limit]


def _translate_news_field(value: str) -> str:
    """Best-effort Arabic translation for public publisher text; source links stay unchanged."""
    if not value:
        return ""
    query = urllib.parse.urlencode({"client": "gtx", "sl": "auto", "tl": "ar", "dt": "t", "q": value[:1200]})
    request = urllib.request.Request(
        "https://translate.googleapis.com/translate_a/single?" + query,
        headers={"User-Agent": "Mozilla/5.0 CryptoScopeAI/1.0"},
    )
    with urllib.request.urlopen(request, timeout=5) as response:
        payload = json.loads(response.read(500_000).decode("utf-8"))
    translated = "".join(part[0] for part in payload[0] if part and isinstance(part[0], str))
    return translated.strip()


def _translate_news_item(item: dict) -> dict:
    translated = dict(item)
    try:
        translated["titleAr"] = _translate_news_field(item.get("title", ""))
        translated["summaryAr"] = _translate_news_field(item.get("summary", ""))
        translated["translationStatus"] = "translated" if translated["titleAr"] else "unavailable"
    except (OSError, ValueError, TypeError, IndexError, KeyError):
        translated["titleAr"] = ""
        translated["summaryAr"] = ""
        translated["translationStatus"] = "unavailable"
    return translated


def _read_news_feed(source: str, feed_url: str) -> list[dict]:
    request = urllib.request.Request(
        feed_url,
        headers={"User-Agent": "CryptoScopeAI/1.0 (public market headlines)", "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml"},
    )
    with urllib.request.urlopen(request, timeout=8) as response:
        payload = response.read(1_500_000)
    root = ET.fromstring(payload)
    entries = [node for node in root.iter() if node.tag.rsplit("}", 1)[-1].lower() in {"item", "entry"}]
    results = []
    for entry in entries[:20]:
        fields = {}
        for node in list(entry):
            key = node.tag.rsplit("}", 1)[-1].lower()
            if key not in fields:
                fields[key] = node
        title = _news_text(fields.get("title").text if fields.get("title") is not None else "", 180)
        link_node = fields.get("link")
        link = (link_node.attrib.get("href") if link_node is not None else None) or (link_node.text if link_node is not None else "")
        link = (link or "").strip()
        if not title or not link.startswith("https://"):
            continue
        summary_node = next((fields.get(key) for key in ("description", "summary", "content") if fields.get(key) is not None), None)
        summary = _news_text("".join(summary_node.itertext()) if summary_node is not None else "", 320)
        date_node = fields.get("pubdate") or fields.get("published") or fields.get("updated")
        published = date_node.text.strip() if date_node is not None and date_node.text else ""
        try:
            parsed = email.utils.parsedate_to_datetime(published)
            published_at = parsed.timestamp()
        except (TypeError, ValueError, OverflowError):
            published_at = 0
        language = "en" if re.search(r"[A-Za-z]", title) else "unknown"
        results.append({
            "title": title, "summary": summary, "url": link,
            "source": source, "published": published, "publishedAt": published_at,
            "language": language,
        })
    return results


@app.get("/api/news", tags=["market news"])
async def market_news(limit: int = Query(default=12, ge=1, le=30), lang: str = Query(default="en", pattern="^(en|ar)$")):
    """Return publisher RSS headlines with a short cache and stale-cache fallback."""
    now = time.time()

    async def localized(items):
        if lang != "ar" or not items:
            return items
        semaphore = asyncio.Semaphore(4)

        async def translate_item(item):
            async with semaphore:
                return await asyncio.to_thread(_translate_news_item, item)

        return await asyncio.gather(*(translate_item(item) for item in items))

    if _NEWS_CACHE["expires"] > now and _NEWS_CACHE["items"]:
        cached_items = await localized(_NEWS_CACHE["items"][:limit])
        return {
            "items": cached_items,
            "asOf": _NEWS_CACHE.get("updated_at") or now,
            "as_of": int((_NEWS_CACHE.get("updated_at") or now) * 1000),
            "cached": True,
            "ttl_seconds": 300,
            "stale": False,
            "partial": False,
            "source": "publisher RSS: " + ", ".join(name for name, _ in _NEWS_FEEDS),
            "sources": [name for name, _ in _NEWS_FEEDS],
            "unavailableSources": [],
            "reason": None,
        }

    tasks = [
        asyncio.to_thread(_read_news_feed, source, url)
        for source, url in _NEWS_FEEDS
    ]
    responses = await asyncio.gather(*tasks, return_exceptions=True)
    items = []
    errors = []
    for (source, _), response in zip(_NEWS_FEEDS, responses):
        if isinstance(response, Exception):
            errors.append(source)
        else:
            items.extend(response)

    items.sort(key=lambda item: item.get("publishedAt", 0), reverse=True)
    unique = []
    seen = set()
    for item in items:
        url = item.get("url")
        if not isinstance(url, str) or not url.startswith("https://") or not item.get("title"):
            continue
        if url not in seen:
            seen.add(url)
            unique.append(item)
    if unique:
        _NEWS_CACHE.update({
            "items": unique[:30],
            "expires": now + 300,
            "updated_at": now,
        })
        response_items = unique[:limit]
        stale = False
        as_of = now
    else:
        # If every publisher is temporarily unavailable, keep the last verified
        # headlines visible instead of replacing the dashboard with an empty state.
        response_items = _NEWS_CACHE["items"][:limit]
        stale = bool(response_items)
        as_of = _NEWS_CACHE.get("updated_at") or now

    response_items = await localized(response_items)
    return {
        "items": response_items,
        "asOf": as_of,
        "as_of": int(as_of * 1000),
        "cached": stale,
        "ttl_seconds": 300,
        "stale": stale or bool(errors),
        "partial": bool(errors) and bool(response_items),
        "source": "publisher RSS: " + ", ".join(name for name, _ in _NEWS_FEEDS),
        "sources": [name for name, _ in _NEWS_FEEDS],
        "unavailableSources": errors,
        "reason": ("Publisher feeds unavailable: " + ", ".join(errors)) if errors else ("No verified publisher headlines returned." if not response_items else None),
        "fallback": "stale_cache" if stale else ("empty" if not response_items else None),
    }


async def _okx_direction_snapshot(symbol: str, interval: str, market: str) -> dict:
    """Derive a directional regime only from completed candles fetched directly from OKX."""
    source = f"OKX public {market} completed candles"
    try:
        raw = await klines(symbol, interval, 300, market, exchange="okx")
        frame = completed_candles_frame(raw, interval, "okx")
        indicators = calculate(frame)
        price = float(indicators["price"])
        ema20 = indicators.get("ema20")
        ema50 = indicators.get("ema50")
        ema200 = indicators.get("ema200")
        if any(value is None or not math.isfinite(float(value)) for value in (ema20, ema50, ema200, price)):
            raise MarketDataError("Insufficient completed OKX candles to calculate EMA20, EMA50 and EMA200.")
        ema20, ema50, ema200 = float(ema20), float(ema50), float(ema200)
        trend = "bullish" if ema20 > ema50 and price > ema200 else "bearish" if ema20 < ema50 and price < ema200 else "mixed"
        return {
            "exchange": "okx", "market": market, "timeframe": interval, "trend": trend,
            "price": price, "ema20": ema20, "ema50": ema50, "ema200": ema200,
            "source": source, "as_of": int(time.time() * 1000),
        }
    except Exception as exc:
        return {
            "exchange": "okx", "market": market, "timeframe": interval, "trend": "unavailable",
            "reason": str(exc)[:180], "source": source, "as_of": int(time.time() * 1000),
        }


@app.get("/api/live-evidence", tags=["market intelligence"])
async def api_live_evidence(symbol: str = "BTCUSDT", market: str = "spot", interval: str = "1h", kind: str = Query(default="all", pattern="^(all|funding|book)$")):
    """Live OKX direction and order-book context, plus perpetual funding with explicit provider fallback."""
    normalized = validate_request(symbol, interval, market, "okx")
    if interval not in {"15m", "1h", "4h", "1d"}:
        raise HTTPException(status_code=400, detail="Live direction evidence supports 15m, 1h, 4h and 1d")
    payload = {"symbol": normalized, "market": market, "interval": interval, "as_of": int(time.time() * 1000)}
    if kind in {"all", "funding"}:
        try:
            funding = await funding_snapshot(normalized)
        except MarketDataError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        direction = await _okx_direction_snapshot(normalized, interval, market)
        rate = float(funding["fundingRate"])
        funding["context"] = "buy_crowded" if rate > 0.0005 else "sell_crowded" if rate < -0.0005 else "neutral"
        payload["funding"] = funding
        payload["direction"] = direction
    if kind in {"all", "book"}:
        try:
            book = await order_book(normalized, market, "okx", 20)
        except MarketDataError as exc:
            raise HTTPException(status_code=502, detail="Live OKX order-book depth is temporarily unavailable") from exc
        if book.get("depthUnit") != "USDT" or book.get("bidDepthQuoteNormalized") is None or book.get("askDepthQuoteNormalized") is None:
            raise HTTPException(status_code=502, detail="OKX order-book contract units could not be verified as USDT")
        bids = float(book["bidDepthQuoteNormalized"])
        asks = float(book["askDepthQuoteNormalized"])
        total = bids + asks
        best_bid, best_ask = book.get("bestBid"), book.get("bestAsk")
        payload["order_book"] = {
            "exchange": "okx", "levels": 20, "bidDepthUSDT": bids, "askDepthUSDT": asks,
            "imbalancePercent": ((bids - asks) / total * 100) if total > 0 else 0.0,
            "spreadPercent": ((float(best_ask) - float(best_bid)) / ((float(best_ask) + float(best_bid)) / 2) * 100) if best_bid and best_ask else 0.0,
            "buyStrengthPercent": (bids / total * 100) if total > 0 else 50.0,
            "sellStrengthPercent": (asks / total * 100) if total > 0 else 50.0,
            "bestBid": best_bid, "bestAsk": best_ask,
        }
    payload["as_of"] = int(time.time() * 1000)
    return payload


@app.get("/api/evidence-intelligence", tags=["analysis", "market intelligence"])
async def evidence_intelligence(symbol: str = "BTCUSDT", interval: str = "1h", market: str = "spot", exchange: str = "binance"):
    """Public evidence snapshot built from the selected venue's current candles."""
    exchange = exchange.strip().lower()
    normalized = validate_request(symbol, interval, market, exchange)
    try:
        raw = await klines(normalized, interval, 300, market) if exchange == "binance" else await klines(normalized, interval, 300, market, exchange=exchange)
        frame = candles_to_frame(raw)
        indicators = calculate(frame)
        technical = analyze(indicators, frame, normalized, interval, market)
        technical["exchange"] = exchange
        technical["market"] = market
    except MarketDataError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    async def optional(coro):
        try: return await coro
        except (MarketDataError, HTTPException, KeyError, TypeError, ValueError): return None
    derivatives_data, book_data = await asyncio.gather(
        optional(derivatives_snapshot(normalized, exchange)),
        optional(order_book(normalized, market, exchange, 20)),
    )
    if derivatives_data is None:
        # Keep the perpetual funding pillar populated even for spot analysis and
        # even when the venue open-interest endpoint is temporarily unavailable.
        derivatives_data = await optional(funding_snapshot(normalized))
    unified = build_unified_intelligence(technical, derivatives_data, book_data)
    return {
        "symbol": normalized, "exchange": exchange, "market": market, "interval": interval,
        "as_of": int(time.time() * 1000), "source": f"{exchange.title()} public {market} candles",
        "indicators": {key: indicators.get(key) for key in ("price", "ema20", "ema50", "ema200", "rsi14", "volume", "volume_ratio")},
        "confluence": build_confluence(technical, derivatives_data, book_data), "unified": unified,
        "source_status": {"technical": "available", "derivatives": "available" if derivatives_data else "unavailable",
          "order_book": "available" if book_data and book_data.get("depthNormalization") in {"price_times_base_quantity", "contract_value"} else "unavailable_or_unverified"},
    }

