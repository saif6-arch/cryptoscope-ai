"""Application configuration loaded from environment variables."""

import os

from dotenv import load_dotenv

load_dotenv()

BASE_URL = os.getenv("BINANCE_BASE_URL", "https://api.binance.com").strip().rstrip("/")
TIMEOUT = max(1.0, float(os.getenv("REQUEST_TIMEOUT", "12")))
CACHE_TTL_SECONDS = max(0, int(os.getenv("CACHE_TTL_SECONDS", "20")))
MAX_CANDLES = min(1000, max(100, int(os.getenv("MAX_CANDLES", "500"))))
CACHE_MAX_ENTRIES = 256

if not BASE_URL.startswith(("https://", "http://")):
    raise ValueError("BINANCE_BASE_URL must be an HTTP(S) URL")
