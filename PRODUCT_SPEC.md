# CryptoScope AI — Product Specification

**Status:** Approved product direction and implementation baseline  
**Product:** CryptoScope AI  
**Repository:** `saif6-arch/cryptoscope-ai`

## 1. Product vision

CryptoScope AI is a global, bilingual cryptocurrency market-analysis platform. It helps beginners and experienced market watchers understand market conditions, inspect technical indicators, discover assets matching defined criteria, and monitor markets from one place.

**Release 1 is analysis-only.** It will not execute trades, connect to exchange trading accounts, custody funds, or request exchange trading API keys.

The product must be explainable: each analysis should expose its inputs, reasons, data timestamp, provider, and limitations.

## 2. Product principles

1. Explainability over hype: technical scores are rule-based confluence indicators, not probabilities of profit or guaranteed predictions.
2. Data transparency: show provider, market type, interval, last update time, and stale/unavailable states.
3. Safety by default: no trade execution, custody, leverage recommendations, or guaranteed-return claims in v1.
4. Bilingual from the foundation: English (LTR) and Arabic (RTL), including navigation, forms, errors, dates, and email templates.
5. Mobile-first: core workflows must work on Android/iOS browsers and desktop.
6. Progressive monetization: a useful Free tier, with Pro entitlements enforced by the backend.
7. Incremental delivery: feature branches, automated tests, and pull requests; do not develop directly on `main`.

## 3. Target users

- Beginners who need understandable market context.
- Active market watchers who use technical indicators and alerts.
- Advanced users who scan multiple assets and timeframes.
- Arabic- and English-speaking users worldwide.

## 4. MVP functionality

### 4.1 Market dashboard
- Market summary and selected major-asset quotes.
- Price change and volume summaries for supported symbols.
- Provider status and data freshness timestamp.
- Clear loading, empty, stale-data, rate-limit, and provider-error states.

### 4.2 Asset explorer and charts
- Search and select supported trading pairs.
- Candlestick charts with supported intervals.
- Show symbol, provider, market type, interval, and data timestamp.
- Responsive chart controls and accessible labels.

### 4.3 Technical analysis
Initial indicators:
- EMA and SMA (configurable periods).
- RSI.
- MACD.
- ATR / volatility context.
- Bollinger Bands.
- Volume and relative-volume context.

Each analysis should include:
- Indicator values and calculation timestamp.
- Trend/momentum bias and a bounded technical-confluence score.
- Individual contributing reasons and conflicting/neutral signals.
- Clearly labeled reference support/resistance levels and volatility scenarios.
- Data-quality status and educational disclaimer.

The score must never be described as an AI prediction, win probability, or expected return. The existing rule-based engine remains rule-based unless a separately validated model is introduced and documented.

### 4.4 Market scanner
- Scan a controlled, configurable universe of supported symbols.
- Filter by interval, trend, momentum, volume, and volatility criteria.
- Return partial results if individual symbols fail; report successful and failed counts.
- Enforce request limits, caching, and provider rate limits.

### 4.5 Accounts and preferences
- Email sign-up/sign-in through a managed authentication provider.
- Email verification, password reset, and sign-out.
- User preferences: language, theme, and default market/timeframe.
- Never store plaintext passwords or expose provider secrets in the browser.

### 4.6 Watchlists
- Add/remove supported symbols and persist lists per user.
- Enforce Free/Pro item limits on the server.
- Handle duplicates and unsupported symbols gracefully.

### 4.7 Alerts
- Price-threshold alerts first.
- Indicator-condition alerts may follow once price alerts are stable.
- Create, pause, edit, and delete alerts.
- Deduplicate delivery and record trigger timestamps.
- In-app/email delivery depends on provider and operational readiness.

### 4.8 Virtual portfolio
- Manual simulated entries only; no exchange connection or order placement.
- Record asset, quantity, simulated entry price, and timestamp.
- Label all results as hypothetical; do not imply simulated fills are real trades.

## 5. Explicit non-goals for v1

- Real trade execution or exchange account connections.
- Custody, deposits, withdrawals, or private-key handling.
- Personalized financial advice or guaranteed signals.
- Copy trading or leveraged execution.
- Smart-money/whale-wallet identification until reliable labeled on-chain data is licensed and integrated.
- Comprehensive sentiment claims without a defined, auditable data source.
- Native mobile apps; responsive web is the first target.

## 6. Free and Pro model

### Free
- Core dashboard and asset explorer.
- Basic technical analysis and limited timeframes.
- Limited watchlist and active-alert quotas.
- Basic scanner filters.
- Short analysis-history retention.

### Pro (planned)
- Expanded watchlists and alert quotas.
- More timeframes and advanced scanner filters.
- Extended analysis history and exportable reports.
- Advanced analytics only when the required data source is available and costed.

Initial quota proposals, subject to load/provider-cost testing:
- Free watchlist: 10 symbols; Pro: 100.
- Free active alerts: 3; Pro: 50.
- Free history: 7 days; Pro: 90 days.

All entitlements must be enforced by the backend, not merely hidden in the UI. Pricing, billing provider, taxes, refunds, and country availability are separate launch decisions. Verify support for an Egypt-based merchant and international customers before selecting a payment provider.

## 7. Proposed technical architecture

- **Frontend:** Next.js / React, responsive design, internationalization, RTL/LTR.
- **Backend:** FastAPI (Python), versioned REST API under `/api/v1`.
- **Database:** PostgreSQL for user-owned application data.
- **Authentication:** managed email authentication. Supabase Auth is a candidate; verify pricing, regional availability, and security settings before selection.
- **Cache/background jobs:** Redis and a task worker when measured load or scheduled alerts require them.
- **Charts:** Lightweight Charts or a maintained equivalent, subject to licensing review.
- **Market data:** start with the existing public Binance integration behind a provider adapter. Validate symbol coverage, spot/futures semantics, rate limits, uptime, redistribution terms, and target-country availability. Add a secondary provider only after comparison.
- **Hosting:** use services that support the frontend and Python API. GitHub Pages is static hosting and cannot run the FastAPI backend.
- **Operations:** HTTPS, managed secrets, structured logs, health checks, error monitoring, backups, and documented deployment/rollback steps.

Keep the existing FastAPI analysis engine and market-data integration where they pass review. Refactor incrementally rather than replacing working code without evidence.

## 8. Planned API boundary

Use versioned endpoints, request validation, consistent errors, and sensible limits:

- `GET /api/v1/health`
- `GET /api/v1/markets`
- `GET /api/v1/coins/{symbol}`
- `GET /api/v1/charts/{symbol}`
- `GET /api/v1/analysis/{symbol}`
- `GET /api/v1/scanner`
- `GET|POST|DELETE /api/v1/watchlists`
- `GET|POST|PATCH|DELETE /api/v1/alerts`
- `GET|POST|PATCH|DELETE /api/v1/portfolio/entries`
- `GET /api/v1/account`
- Subscription/entitlement endpoints after billing design is selected.

Current unversioned endpoints may remain temporarily during migration, with tests and a documented deprecation plan.

## 9. Initial data model

- `profiles`: auth user reference, language, theme, preferences.
- `subscriptions`: provider customer/subscription references, status, period, plan.
- `watchlists` and `watchlist_items`: user-owned lists and symbols.
- `alerts`: user, symbol, condition, threshold, state, last-triggered time.
- `alert_deliveries`: deduplication and delivery status.
- `analysis_history`: user-requested analysis snapshots and metadata, subject to retention.
- `virtual_portfolios` and `virtual_entries`: simulated holdings/entries.

Use migrations, foreign keys, indexes, and per-user access controls. Apply row-level security where supported and appropriate.

## 10. Security, privacy, and reliability

- Validate every user-controlled symbol, interval, filter, and pagination parameter.
- Authenticate and authorize access to all user-owned resources.
- Rate-limit public and authenticated endpoints; protect sign-up and alert creation from abuse.
- Keep secrets server-side and rotate exposed credentials.
- Use HTTPS in deployed environments.
- Never log passwords or tokens; minimize personal data in logs.
- Define retention and deletion behavior for account and user data.
- Prevent cross-user access to watchlists, alerts, portfolios, and history.
- Use timeouts, bounded concurrency, cache limits, and graceful provider-failure handling.
- Distinguish unavailable, stale, delayed, and live data.
- Back up production data and test restoration before public launch.

## 11. Quality and acceptance criteria

A feature is not complete merely because the page loads. Each release must include:
- Unit tests for calculations and validation.
- API tests for success, invalid input, authorization, provider failures, and quotas.
- Frontend checks for mobile layout, keyboard use, loading/error states, and Arabic RTL.
- CI passing on supported Python and Node versions.
- No secrets committed to the repository.
- Documented environment variables and deployment procedure.
- Manual smoke tests against deployed frontend and backend.
- A verified rollback path.

Analysis-specific acceptance:
- Indicator calculations are deterministic for a fixed candle set.
- Missing/insufficient data produces a clear error, never fabricated values.
- Score reasons reconcile with the scoring logic.
- Scores are never represented as profit probabilities.
- Timestamp, symbol, interval, and provider are visible.

## 12. Delivery roadmap

1. **Foundation:** repository audit, architecture decisions, environment baseline, CI, and deployment plan.
2. **Experience:** responsive app shell, bilingual navigation, RTL/LTR, design system, and authentication.
3. **Market intelligence:** provider adapter, dashboard, asset explorer, charts, indicators, explainable analysis, and scanner.
4. **Personal tools:** watchlists, price alerts, and virtual portfolio.
5. **Monetization:** server-side entitlements, subscription integration, and billing/country-availability review.
6. **Launch readiness:** security review, load/rate-limit testing, monitoring, backups, accessibility, and beta feedback.

## 13. Immediate engineering sequence

The first engineering PR should be deliberately small:
1. Audit the current repository and CI; do not assume tests pass until a real workflow run confirms it.
2. Add architecture and environment-configuration documentation.
3. Correct deployment assumptions: GitHub Pages is static hosting and cannot serve FastAPI; the app needs a separately hosted API or a unified host.
4. Establish frontend/backend development and deployment workflows.
5. Add or update tests before migrating existing endpoints.
6. Then begin the UI and account-system migration.

## 14. Product disclaimer

CryptoScope AI provides educational market information and technical analysis, not personalized investment advice. Indicators can be wrong, data may be delayed or incomplete, and no result guarantees a market outcome. Users remain responsible for their own decisions.
