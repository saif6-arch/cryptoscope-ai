# CryptoScope AI

**Intelligent Crypto Market Analysis Platform**

CryptoScope AI is an intelligent cryptocurrency market-analysis platform designed for beginners and experienced traders. It combines technical indicators, explainable market signals, interactive charts, and public Binance market data across Spot and Futures markets.

The platform uses public exchange market data for analysis. Signed-in users can link a Binance Spot Testnet API key and submit manually confirmed simulated orders. **Live-money trading is not implemented.** No analysis or signal guarantees trading outcomes.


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
│   ├── pages/             # Independent HTML documents for each workspace route
│   ├── js/                 # Shared foundations and page-specific classic-script modules
│   │   ├── shared/
│   │   └── pages/
│   ├── app.js              # Page-aware module loader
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

Open <http://127.0.0.1:8000/dashboard>. Each major workspace section has its own directly addressable URL; for example `/analysis`, `/scanner`, `/signals`, `/derivatives`, and `/portfolio`. The legacy `/market-scanner` route permanently redirects to `/scanner`. Interactive API documentation is available at <http://127.0.0.1:8000/docs>.

Optional settings can be copied from `.env.example` into a local `.env` file.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest -q
python -m playwright install chromium
python tests/browser_smoke.py
```

The GitHub Actions workflow runs the test suite on pushes and pull requests, installs Chromium and runs the responsive browser smoke suite, checks every frontend module for JavaScript syntax errors, and builds a complete source ZIP artifact. The browser suite checks all 12 pages at 360, 390, 430, 768, 1024 and 1366 CSS pixels, navigation, RTL/LTR, key page controls and concurrent-request deduplication. Its isolated run deliberately aborts API requests rather than injecting fabricated market data; live API success and the external chart CDN must be checked in a network-enabled deployment environment. Each standalone page loads shared UI/API foundations and only its own page-feature modules; the Professional Workspace intentionally loads the full feature set.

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
- Technical market analysis, indicators, interactive charts, scanner, market breadth and public Spot/Futures market data.
- Free email/password accounts and user-scoped saved preferences, alerts and portfolio workspace.
- Authenticator-app TOTP MFA enrollment with encrypted per-user secrets, six-digit step-up verification and temporary lockout after repeated invalid codes.
- Binance Spot Testnet connection, test balances, manually confirmed simulated orders, user-scoped order history and order-status reconciliation. Exchange linking and orders require MFA.

### Not available
- Live-money order execution.
- Withdrawals, transfers, margin or futures order execution.
- A production security certification or a guarantee that customer API credentials are safe under every hosting configuration.

## Notes and limitations

- Scores are rule-based technical confluence, **not probabilities of profit** and not machine-learning predictions.
- Futures leverage, funding, margin and liquidation are not modeled. Futures analysis should be treated as especially risky.
- The market-data cache is in-memory and local to one application process.
- Public exchange prices, candles and news are fetched from their respective providers; technical indicators are calculated from the returned market candles. Cached market data may be briefly stale and provider failures should be treated as unavailable data, not a trading signal.
- Account and exchange endpoints require an authenticated session. Mutating requests enforce an allowed Origin and sensitive responses are marked no-store.
- Binance Testnet supports only `/api/*`; its `/sapi/*` API-key restriction endpoint is unavailable. The Testnet integration therefore checks the Spot trading permission exposed by the Testnet account endpoint but does not claim to verify production withdrawal permissions. Testnet balances are virtual and cannot be transferred in or out.
- To enable MFA, set a separate stable `CRYPTOSCOPE_MFA_ENCRYPTION_KEY` (Fernet key) in the hosting secret manager. Users must enroll an authenticator app before linking an exchange. The six-digit TOTP code is required again for exchange linking and each order. Five invalid step-up codes lock MFA for 15 minutes.
- To enable Testnet credential storage, set a stable `CRYPTOSCOPE_EXCHANGE_ENCRYPTION_KEY` in the hosting secret manager. Generate a Fernet key locally with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. Never commit it, paste it into chat, or reuse a development key in production. Losing the key makes stored credentials undecryptable; key rotation/migration is not yet automated.
- Production accounts require a stable `CRYPTOSCOPE_SESSION_SECRET` and durable PostgreSQL `DATABASE_URL`. The current app still has a development fallback session secret; do not expose customer accounts in production until this is removed or guarded by a production startup check.
- Before any live-money trading feature, independently verify production API-key restrictions (withdrawals/transfers/margin/futures disabled), require IP allowlisting, MFA/step-up confirmation, managed key rotation, robust rate limits/monitoring, reconciliation, incident response and an independent security review. Do not enable live trading before these gates pass.
- Review exchange availability, terms and market-data redistribution requirements in every target market.
- This project is an educational analysis tool. No result is guaranteed and nothing here is financial advice.


## Live market intelligence endpoints

- `GET /api/market-intelligence`: venue-specific breadth, equal-weight average 24h change, aggregate quote volume, and leaders/laggards from active USDT instruments.
- `GET /api/derivatives?symbol=BTCUSDT&exchange=binance`: public perpetual funding rate and open interest from Binance, Bybit, or OKX.
- `GET /api/order-book?symbol=BTCUSDT&market=futures&exchange=binance`: normalized public L2 snapshot, spread, displayed depth, and imbalance.
- `GET /api/scan`: scans the highest-24h-volume active USDT pairs from the selected venue, rather than a hard-coded symbol list.

Data limitations: public order-book snapshots are transient; open-interest units are venue-native; cross-venue liquidation events, trader-account positioning, and portfolio balances are not included. The breadth average is calculated over the selected venue's active USDT universe and is not a global market-cap-weighted index.

## Professional Opportunity Radar (new)

- `GET /api/opportunity-radar?exchange=binance&market=futures&interval=1h&limit=8&min_volume=1000000`
- Builds its universe from live active USDT instruments ranked by 24-hour quote volume.
- For each selected market, combines technical analysis with public derivatives context and normalized order-book depth where the venue provides verifiable units.
- Returns evidence, source availability, conflicts, risk flags, per-symbol failures, and the ranking methodology.
- Ranking is based on directional evidence alignment, module coverage, and liquidity. It is **not** a probability of profit, prediction, or trade instruction.
- Optional derivatives/order-book failures do not erase a valid technical result; they are explicitly reported.

This first implementation is an API/backend milestone. The existing scanner UI has not yet been replaced with a dedicated Opportunity Radar screen. Persistent historical storage, server-side alert workers, authentication, billing, and production deployment remain subsequent milestones.

## Android / Termux quick start

```bash
pkg update && pkg upgrade
pkg install python clang make rust
unzip cryptoscope-release.zip -d cryptoscope
cd cryptoscope
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements-dev.txt
python -m pytest -q
python -m playwright install chromium
python tests/browser_smoke.py
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000` in the Android browser. Keep Termux running while using the local server. Some Python wheels may require build tools on older Android/Termux environments.

## Apply and rollback

From the extracted release directory:

```bash
bash apply.sh --apply /path/to/existing/cryptoscope
bash apply.sh --rollback /path/to/existing/cryptoscope
```

The script backs up the folders it replaces (`app`, `static`, `tests`) and `README.md` under `.cryptoscope-backups/` before applying. Keep an independent copy of the project as well.

## Enzonic deployment

The production candidate is connected to the `feat/multipage-architecture` branch in Enzonic. Enzonic's Git deployment is configured to deploy automatically on pushes and restart the application after deployment. The GitHub Actions SFTP workflow separately uploads and verifies the application files; it does not restart the server itself. Keep the existing production deployment available until the candidate has passed its health, database, authentication, and domain checks.


## Strategy Lab

- EMA crossover, RSI reversal, and MACD + EMA200 historical strategy models.
- Completed-candle signals with next-open fills, configurable fees/slippage, and stop-loss/take-profit assumptions.
- Long-only Spot or simulated Long/Short Futures candle testing; futures funding, margin, leverage, and liquidation are not modeled.
- Hierarchical performance KPIs, portfolio equity versus buy-and-hold, drawdown curve, trade CSV export, and last-two-run comparison.
- Historical simulations are educational diagnostics, not forecasts or trading instructions.
- If both a stop-loss and take-profit threshold fall inside the same candle, the simulator assumes the adverse stop was reached first.
