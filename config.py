import os
from dotenv import load_dotenv
load_dotenv()
BASE_URL=os.getenv("BINANCE_BASE_URL","https://api.binance.com").rstrip("/")
TIMEOUT=float(os.getenv("REQUEST_TIMEOUT","12"))
TTL=int(os.getenv("CACHE_TTL_SECONDS","20"))
MAX_CANDLES=min(1000,max(100,int(os.getenv("MAX_CANDLES","500"))))
