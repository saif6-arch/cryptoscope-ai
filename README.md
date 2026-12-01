# CryptoScope AI 0.1.0

Explainable cryptocurrency market-analysis MVP. Public Binance market data only; no trading, user exchange keys, or investment advice.

## Run (Python 3.10+)
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```
Open http://127.0.0.1:8000; API docs: /docs.

## Tests
```bash
pip install -r requirements-dev.txt
pytest -q
```

## API
GET /api/health; GET /api/analyze?symbol=BTCUSDT&interval=1h&market=spot; GET /api/markets?symbols=BTCUSDT,ETHUSDT; GET /api/scan?interval=4h&market=spot&limit=12.

Supported intervals: 1m,3m,5m,15m,30m,1h,2h,4h,6h,8h,12h,1d,3d,1w,1M. Market: spot or futures (analysis only).

## Production checklist
Use a host permitting commercial workloads; add HTTPS, rate limiting, monitoring, authentication, billing, and provider licensing review before paid launch. Check Binance availability and data redistribution terms in target markets. Scores are rule-based technical confluence, not probabilities of profit. Futures leverage/liquidation are not modeled.
