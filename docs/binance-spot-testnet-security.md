# Binance Spot Testnet: security and setup

This integration is deliberately restricted to Binance Spot Testnet. It cannot address Binance production, margin, futures, withdrawals, or transfers. It is for integration testing only and does not enable real-money trading.

## Required server settings

Configure these in the hosting provider's secret/environment settings. Never put values in Git, source files, screenshots, or chat.

- `CRYPTOSCOPE_EXCHANGE_ENCRYPTION_KEY`: a persistent Fernet key used to encrypt exchange API keys and secrets at rest. Generate one with:

  ```bash
  python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
  ```

  Store the value in the hosting secret manager. Back it up securely. Losing it makes stored exchange credentials undecryptable. Do not rotate it until a controlled re-encryption migration is available.

- `CRYPTOSCOPE_SESSION_SECRET`: a stable, high-entropy session signing secret. Do not use an ephemeral fallback in production.
- `DATABASE_URL`: a durable PostgreSQL connection string. Do not use ephemeral local SQLite storage for customer accounts or exchange order records.

If the encryption key is missing or invalid, exchange credential storage fails closed with HTTP 503.

## Binance Testnet API key permissions

1. Create API credentials only on the official Binance Spot Testnet.
2. Enable Spot trading only.
3. Disable withdrawals and transfers; the server verifies `canTrade=true` and `canWithdraw=false` before storing credentials and before each order.
4. Do not reuse production Binance credentials.
5. Never paste API keys or secrets into issues, pull requests, logs, support messages, or ChatGPT.

The app stores both the API key and secret encrypted with Fernet. The browser receives only a masked key hint. Credentials are scoped to the signed-in user.

## Order safeguards

- Manual orders only; the user must tick the explicit confirmation checkbox.
- Spot Testnet only; no live-money endpoint is implemented.
- Symbol, side, order type, quantity, and limit price are validated.
- Five new order submissions per user per minute.
- Each submission requires an idempotency key. A replay with the same payload returns the recorded accepted response; reusing the key with a different payload is rejected.
- Uncertain requests are not automatically retried. Use the order-status check to reconcile against Binance by the generated client order ID before taking further action.
- The app never asks for withdrawal permission.

## Before any live-money trading

This Testnet implementation is not a security certification and must not be repointed to production. A separate production-trading project requires an independent security review and threat model, MFA/step-up confirmation, managed key storage and rotation, least-privilege network controls, robust rate limits and monitoring, durable order reconciliation, operational alerts, incident response, audit retention, and legal/compliance review. Production support must be designed and tested separately rather than changing the Testnet URL.
