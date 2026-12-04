# CryptoScope AI

**Intelligent Crypto Market Analysis Platform**

CryptoScope AI is an intelligent cryptocurrency market-analysis platform designed for beginners and experienced traders. It combines technical indicators, explainable market signals, interactive charts, and public Binance market data across Spot and Futures markets.

The platform does not execute trades, require exchange API keys, or guarantee trading outcomes.


## Project structure

```text
cryptoscope-ai/
├── app/
│   ├── __init__.py
│   ├── analysis_engine.py
│   ├── config.py
│   ├── indicators.py
│   ├── main.py
│   └── market_data.py
├── static/
│   ├── app.js
│   ├── config.js
│   ├── index.html
│   └── style.css
├── tests/
│   ├── test_api.py
│   └── test_core.py
├── .github/workflows/ci.yml
├── .env.example
├── .gitignore
├── pyproject.toml
├── render.yaml
└── requirements.txt
```

## Requirements

- Python 3.10 or newer
- Internet access to retrieve public Binance market data

## Run locally

```bash
python -m venv .venv

# Windows PowerShell
.venv\\Scripts\\Activate.ps1

# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload
```

Open <http://127.0.0.1:8000>. Interactive API documentation is available at <http://127.0.0.1:8000/docs>.

Optional settings can be copied from `.env.example` into a local `.env` file.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

The GitHub Actions workflow runs the test suite on pushes and pull requests.

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Health and version check |
| GET | `/api/analyze?symbol=BTCUSDT&interval=1h&market=spot` | Full analysis, indicators, levels and candles |
| GET | `/api/markets?symbols=BTCUSDT,ETHUSDT` | 24-hour ticker summary |
| GET | `/api/scan?interval=4h&market=spot&limit=12` | Rule-based multi-symbol scan |

Supported intervals: `1m`, `3m`, `5m`, `15m`, `30m`, `1h`, `2h`, `4h`, `6h`, `8h`, `12h`, `1d`, `3d`, `1w`, `1M`. Market must be `spot` or `futures`.

## Platform status

### Available
- Technical market analysis and indicators.
- Interactive price charts.
- Multi-symbol market scanner.
- Spot and Futures market data.

### Planned
- Advanced derivatives analytics.
- Custom price and signal alerts.
- Portfolio tracking and analytics.

## Notes and limitations

- Scores are rule-based technical confluence, **not probabilities of profit** and not machine-learning predictions.
- Futures leverage, funding, margin and liquidation are not modeled. Futures analysis should be treated as especially risky.
- The market-data cache is in-memory and local to one application process.
- Before a public or paid launch, add deployment-appropriate HTTPS, rate limiting, monitoring, authentication and operational controls. Review Binance availability, terms and data redistribution requirements in every target market.
- This project is an educational analysis tool. No result is guaranteed and nothing here is financial advice.
