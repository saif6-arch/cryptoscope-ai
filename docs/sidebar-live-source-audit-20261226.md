# Sidebar live-source audit — 2026-12-26

Scope: `feat/sidebar-market-parity-20261226`. No main-branch changes. No preview deployment performed.

## Module matrix

| Module / route | Status | Real source / endpoint | Refresh | Stale / failure contract |
|---|---|---|---|---|
| Start here | Wired navigation | Internal links only | On navigation | Not a market-data module |
| Categories | Blocked, honest unavailable | No verified sector/taxonomy feed configured | None | UI marks error/stale with reason `upstream_not_configured` |
| Today | Live | Publisher RSS via `/api/news` | 5 min | Publisher cache/source timestamp shown; failures become error/stale |
| AI Research | Blocked, honest unavailable | No configured model/provider credentials or research API | None | No generated claims; error/stale reason |
| AI Chat | Blocked, honest unavailable | No configured LLM/chat provider | None | No fabricated responses; error/stale reason |
| AI Consensus | Blocked, honest unavailable | No verified consensus aggregation feed | None | No percentages or synthetic votes; error/stale reason |
| Trade Ideas / Opportunities | Live existing module | `/api/opportunity-radar`, `/api/opportunities/live`, `/api/opportunities/history` | Existing page polling/manual refresh | Existing API freshness/error contracts; no AI consensus implied |
| Order Flow | Live existing module | `/api/order-book`, `/api/derivatives` | Existing derivatives page refresh | Provider failure is an error; Bybit does not silently fall back to another venue |
| Risk Calculator | Live, user-triggered | `POST /api/risk/calculate` -> same-venue ticker + completed 1m candle via `/api/live-price` | On calculation; 5s scoped cache | 503 with stale/reason; Spot Long only; no fees, slippage or leverage |
| Paper Trading | Live quotes + account ledger | `/api/live-price`, `/api/account/data/paper-trading` | On open/close action | Entry/exit require verified live quote; PnL is realized on close only; not a mark-to-market feed |
| Major Coins | Live | `/api/market-tools/universe?kind=major`; Binance Spot 24h tickers sorted by quote volume | 30 sec | Provider timestamp max age 90 sec; partial list flagged stale; top 20 by venue volume, not market cap |
| Altcoin Intelligence | Live | `/api/market-tools/universe?kind=altcoin`; Binance Spot 24h tickers excluding BTC/ETH | 30 sec | Same 90 sec timestamp gate and partial stale behavior |
| Memecoin Scanner | Blocked, honest unavailable | No verified memecoin classification/listing provider configured | None | No hardcoded token list or synthetic score; error/stale reason |
| Whale Intelligence | Blocked, honest unavailable | No verified large-trade/flow provider configured | None | No estimated whale flows; error/stale reason |
| News & Narratives | Live | Publisher RSS via `/api/news` | 5 min | Source and publication time shown; stale/error state when provider fails |
| Watchlists | Live saved symbols + live quotes | `/api/account/data/watchlist` + `/api/market-tools/watchlist-quotes` (Binance Spot 24h ticker) | 30 sec | Missing/old ticker is withheld per symbol; stale/reason surfaced |
| Settings | Wired local controls | Existing language/theme controls | On user change | No market-data claims |
| Dashboard / Analysis | Live existing modules | `/api/analyze`, `/api/ticker`, `/api/market-universe` | Existing page polling / user context changes | Analysis uses completed candle scope and existing freshness gates |
| Global Market / Scanner / Breadth | Live existing modules | `/api/market-universe`, `/api/opportunity-radar`, `/api/market-intelligence` | Existing page polling | Existing endpoint partial/error contracts |
| Signals & Confluence | Live existing modules | `/api/analyze`, `/api/evidence-intelligence` | Existing page polling | Existing evidence/freshness gates |
| Alerts | Live trigger evaluation + saved rules | Existing alerts module and account storage | Existing alerts polling | No external signal feed is fabricated |
| Portfolio / Wallet | Saved holdings + market valuation endpoints | `/api/account/data/portfolio`, `/api/markets` | Existing portfolio refresh | Note: legacy `/api/markets` has an OKX-to-Binance fallback; callers must display `requested_exchange` and `source_fallback` |
| Strategy Lab | Live candle backtests | `/api/backtest` and existing strategy engine | On user run | Historical simulation, not live execution |
| Professional Workspace | Aggregated live evidence | Existing analysis, evidence, market intelligence, derivatives, order-book and opportunity endpoints | Existing module polling | Each panel retains its source/error state |

## Freshness contract changes in this audit

- Strict live price snapshots publish `ttl_seconds=5`, `source`, `as_of`, `timeframe=1m`, `candle_close_time`, `stale`, and `cache_used`.
- Major/altcoin universe publishes `ttl_seconds=90` and per-item provider timestamps; only timestamp-verified values are rendered.
- Watchlist quotes are fetched from the selected venue without cross-exchange fallback; requested symbols that fail the 90-second timestamp gate are returned in `unavailable` and their prices are withheld.
- The market-tools UI exposes a machine-readable `data-reason` on the status element and guards its scheduled refresh against overlapping executions.
- Sidebar Major Coins now points to the actual `/major-coins` module rather than the legacy Global Market page.

## Preview/deployment gate

The repository's current `.github/workflows/deploy-enzonic-sftp.yml` is explicitly production-only:
- push trigger is restricted to `feat/multipage-architecture`;
- job condition rejects every ref except `refs/heads/feat/multipage-architecture`;
- it uploads to the configured production SFTP target and has no isolated preview host/secret contract.

Therefore this audit did **not** dispatch or alter that workflow. Deploying this feature branch through it would require changing a production deployment gate and risks overwriting production. A separately provisioned preview SFTP host/credentials and preview URL are required before safe Incognito/Hard Reload verification.

## Explicit limitations / blocking defects

1. AI Research, AI Chat and AI Consensus remain unavailable because no verified upstream provider or credentials are configured.
2. Categories remains unavailable because no authoritative taxonomy source is configured.
3. Memecoin Scanner and Whale Intelligence remain unavailable because no verified listing classification / large-trade feed is configured.
4. Paper Trading is not continuous mark-to-market: unrealized PnL is not shown; realized PnL is computed only after a fresh verified exit quote.
5. Legacy `/api/markets` may fall back from OKX to Binance. The response marks this via `requested_exchange` and `source_fallback`; it is not suitable for strict same-venue risk/paper calculations.
6. No public production Incognito/Hard Reload, Light Mode or mobile-device preview proof is claimed until a separate preview deployment is available.

## Recommendation

**NO-GO for merge and production release.** Keep the standalone branch isolated. The current deploy workflow cannot safely deploy it as a preview. Provision an isolated preview target, then run browser tests for BTCUSDT/ETHUSDT, timeframe changes, live watchlists, paper-trading open/close, risk calculation, news, injected provider failures, light theme and mobile navigation. Revisit the blocked integrations only when verified upstream providers are available.
