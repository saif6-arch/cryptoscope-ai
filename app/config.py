"""Application configuration loaded from environment variables."""

import os

from dotenv import load_dotenv

load_dotenv()

_DEFAULT_BINANCE_SPOT_BASE_URL = "https://api.binance.com"
_configured_binance_spot_url = os.getenv("BINANCE_SPOT_BASE_URL", "").strip().rstrip("/")
SPOT_BASE_URL = (
    _configured_binance_spot_url
    if _configured_binance_spot_url.startswith(("https://", "http://"))
    else _DEFAULT_BINANCE_SPOT_BASE_URL
)

BYBIT_BASE_URL = os.getenv(
    "BYBIT_BASE_URL",
    "https://api.bybit.com",
).strip().rstrip("/")

OKX_BASE_URL = os.getenv(
    "OKX_BASE_URL",
    "https://www.okx.com",
).strip().rstrip("/")

FUTURES_BASE_URL = os.getenv(
    "BINANCE_FUTURES_BASE_URL",
    "https://fapi.binance.com",
).strip().rstrip("/")

TIMEOUT = max(1.0, float(os.getenv("REQUEST_TIMEOUT", "12")))
CACHE_TTL_SECONDS = max(0, int(os.getenv("CACHE_TTL_SECONDS", "20")))
MAX_CANDLES = min(3000, max(100, int(os.getenv("MAX_CANDLES", "2200"))))
CACHE_MAX_ENTRIES = 256

for name, url in (
    ("BINANCE_SPOT_BASE_URL", SPOT_BASE_URL),
    ("BINANCE_FUTURES_BASE_URL", FUTURES_BASE_URL),
    ("BYBIT_BASE_URL", BYBIT_BASE_URL),
    ("OKX_BASE_URL", OKX_BASE_URL),
):
    if not url.startswith(("https://", "http://")):
        raise ValueError(f"{name} must be an HTTP(S) URL")
