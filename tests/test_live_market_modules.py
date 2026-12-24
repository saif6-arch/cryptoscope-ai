import asyncio
from app import market_data


def test_binance_derivatives_normalization(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path.endswith("premiumIndex"):
            return {"lastFundingRate": "0.0001", "nextFundingTime": 1700000000000, "markPrice": "50010", "indexPrice": "50000"}
        return {"openInterest": "12345"}
    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(market_data.derivatives_snapshot("BTCUSDT", "binance"))
    assert data["fundingRate"] == 0.0001
    assert data["openInterest"] == 617373450.0
    assert data["openInterestUnit"] == "USD notional"
    assert data["openInterestNative"] == 12345.0
    assert data["markPrice"] == 50010.0


def test_bybit_derivatives_normalization(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        return {"retCode": 0, "result": {"list": [{"fundingRate": "-0.0002", "nextFundingTime": "1700000000000", "markPrice": "99", "indexPrice": "100", "openInterest": "800"}]}}
    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(market_data.derivatives_snapshot("ETHUSDT", "bybit"))
    assert data["fundingRate"] == -0.0002
    assert data["openInterest"] == 79200.0
    assert data["openInterestUnit"] == "USD notional"
    assert data["openInterestNative"] == 800.0


def test_okx_derivatives_normalization(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if "funding-rate" in path:
            return {"code": "0", "data": [{"fundingRate": "0.0003", "nextFundingTime": "1700000000000"}]}
        return {"code": "0", "data": [{"oi": "900", "oiCcy": "900", "oiUsd": "90000", "ts": "1700000000000"}]}
    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(market_data.derivatives_snapshot("ETHUSDT", "okx"))
    assert data["fundingRate"] == 0.0003
    assert data["openInterest"] == 90000.0
    assert data["openInterestUnit"] == "USD notional"
    assert data["openInterestNative"] == 900.0
    assert data["openInterestNativeUnit"] == "contracts"
    assert data["openInterestAsOf"] == 1700000000000


def test_okx_derivatives_rejects_missing_usd_notional(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if "funding-rate" in path:
            return {"code": "0", "data": [{"fundingRate": "0.0003", "nextFundingTime": "1700000000000"}]}
        if "open-interest" in path:
            return {"code": "0", "data": [{"oi": "900", "oiCcy": "900"}]}
        return {"code": "0", "data": []}

    monkeypatch.setattr(market_data, "_get", fake_get)
    try:
        asyncio.run(market_data.derivatives_snapshot("ETHUSDT", "okx"))
    except market_data.MarketDataError as exc:
        assert "Invalid OKX derivatives data" in str(exc)
    else:
        raise AssertionError("OKX open interest without USD notional must not be mislabeled")


def test_order_book_normalizes_levels_and_imbalance(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        return {"lastUpdateId": 1, "bids": [["100", "2"], ["99", "1"]], "asks": [["101", "1"], ["102", "1"]]}
    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(market_data.order_book("BTCUSDT", "spot", "binance", 20))
    assert data["bestBid"] == 100.0
    assert data["bestAsk"] == 101.0
    assert data["spread"] == 1.0
    assert data["bidDepthQuote"] == 299.0
    assert data["askDepthQuote"] == 203.0
    assert data["imbalance"] > 0


def test_okx_linear_futures_normalizes_contract_depth(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/api/v5/public/instruments":
            return {
                "code": "0",
                "data": [{
                    "instId": "BTC-USDT-SWAP",
                    "ctType": "linear",
                    "ctVal": "0.01",
                    "ctValCcy": "BTC",
                    "settleCcy": "USDT",
                    "state": "live",
                }],
            }

        if path == "/api/v5/market/books":
            return {
                "code": "0",
                "data": [{
                    "bids": [["100", "2"], ["99", "1"]],
                    "asks": [["101", "1"], ["102", "1"]],
                }],
            }

        raise AssertionError(f"Unexpected endpoint: {path}")

    monkeypatch.setattr(market_data, "_get", fake_get)

    data = asyncio.run(
        market_data.order_book("BTCUSDT", "futures", "okx", 20)
    )

    assert data["bidDepthQuoteNormalized"] == 2.99
    assert abs(data["askDepthQuoteNormalized"] - 2.03) < 1e-9
    assert data["depthUnit"] == "USDT"
    assert data["depthNormalization"] == "contract_value"



def test_okx_inverse_contract_depth_is_not_normalized(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/api/v5/public/instruments":
            return {
                "code": "0",
                "data": [{
                    "instId": "BTC-USDT-SWAP",
                    "ctType": "inverse",
                    "ctVal": "100",
                    "ctValCcy": "USD",
                    "settleCcy": "BTC",
                    "state": "live",
                }],
            }

        if path == "/api/v5/market/books":
            return {
                "code": "0",
                "data": [{
                    "bids": [["100", "2"], ["99", "1"]],
                    "asks": [["101", "1"], ["102", "1"]],
                }],
            }

        raise AssertionError(f"Unexpected endpoint: {path}")

    monkeypatch.setattr(market_data, "_get", fake_get)

    data = asyncio.run(
        market_data.order_book("BTCUSDT", "futures", "okx", 20)
    )

    assert data["bidDepthQuoteNormalized"] is None
    assert data["askDepthQuoteNormalized"] is None
    assert data["depthUnit"] is None
    assert data["depthNormalization"] == "unavailable"


def test_binance_usdt_futures_normalizes_quote_depth(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/fapi/v1/exchangeInfo":
            return {"symbols": [{
                "symbol": "BTCUSDT",
                "status": "TRADING",
                "quoteAsset": "USDT",
                "contractType": "PERPETUAL",
            }]}
        return {
            "lastUpdateId": 1,
            "bids": [["100", "2"], ["99", "1"]],
            "asks": [["101", "1"], ["102", "1"]],
        }

    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(
        market_data.order_book("BTCUSDT", "futures", "binance", 20)
    )

    assert data["bidDepthQuoteNormalized"] == 299.0
    assert data["askDepthQuoteNormalized"] == 203.0
    assert data["depthUnit"] == "USDT"
    assert data["depthNormalization"] == "price_times_base_quantity"


def test_binance_spot_normalizes_quote_depth(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/api/v3/exchangeInfo":
            return {"symbols": [{
                "symbol": "BTCUSDT",
                "status": "TRADING",
                "quoteAsset": "USDT",
                "isSpotTradingAllowed": True,
            }]}
        return {
            "lastUpdateId": 1,
            "bids": [["100", "2"], ["99", "1"]],
            "asks": [["101", "1"], ["102", "1"]],
        }

    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(
        market_data.order_book("BTCUSDT", "spot", "binance", 20)
    )

    assert data["bidDepthQuoteNormalized"] == 299.0
    assert data["askDepthQuoteNormalized"] == 203.0
    assert data["depthUnit"] == "USDT"
    assert data["depthNormalization"] == "price_times_base_quantity"


def test_binance_unverified_instrument_keeps_order_book(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/fapi/v1/exchangeInfo":
            return {"symbols": []}
        return {
            "lastUpdateId": 1,
            "bids": [["100", "2"], ["99", "1"]],
            "asks": [["101", "1"], ["102", "1"]],
        }

    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(
        market_data.order_book("BTCUSDT", "futures", "binance", 20)
    )

    assert data["bestBid"] == 100.0
    assert data["bestAsk"] == 101.0
    assert data["bidDepthQuote"] == 299.0
    assert data["bidDepthQuoteNormalized"] is None
    assert data["askDepthQuoteNormalized"] is None
    assert data["depthUnit"] is None
    assert data["depthNormalization"] == "unavailable"


def test_binance_exchange_info_failure_keeps_order_book(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/fapi/v1/exchangeInfo":
            raise market_data.MarketDataError("Exchange info unavailable")
        return {
            "lastUpdateId": 1,
            "bids": [["100", "2"], ["99", "1"]],
            "asks": [["101", "1"], ["102", "1"]],
        }

    monkeypatch.setattr(market_data, "_get", fake_get)
    data = asyncio.run(
        market_data.order_book("BTCUSDT", "futures", "binance", 20)
    )

    assert data["bestBid"] == 100.0
    assert data["bidDepthQuoteNormalized"] is None
    assert data["depthNormalization"] == "unavailable"



def test_binance_pair_discovery_survives_ticker_feed_failure(monkeypatch):
    async def fake_get(path, params, market, exchange="binance", stale_if_error=False, force_refresh=False):
        if path == "/api/v3/exchangeInfo":
            return {"symbols": [{
                "symbol": "BTCUSDT", "status": "TRADING", "quoteAsset": "USDT",
                "isSpotTradingAllowed": True,
            }]}
        if path == "/api/v3/ticker/24hr":
            raise market_data.MarketDataError("temporary ticker outage")
        raise AssertionError(f"Unexpected endpoint: {path}")

    monkeypatch.setattr(market_data, "_get", fake_get)
    items = asyncio.run(market_data.market_instruments("spot", "binance"))
    assert items == [{
        "symbol": "BTCUSDT", "baseAsset": "BTC", "price": 0.0,
        "change24h": 0.0, "volume": 0.0, "tickerAvailable": False,
    }]


def test_bybit_pair_discovery_survives_ticker_feed_failure(monkeypatch):
    async def fake_get(path, params, market, exchange="binance", stale_if_error=False, force_refresh=False):
        if path == "/v5/market/instruments-info":
            return {"retCode": 0, "result": {"list": [{
                "symbol": "BTCUSDT", "status": "Trading", "quoteCoin": "USDT",
                "contractType": "LinearPerpetual",
            }], "nextPageCursor": ""}}
        if path == "/v5/market/tickers":
            raise market_data.MarketDataError("temporary ticker outage")
        raise AssertionError(f"Unexpected endpoint: {path}")

    monkeypatch.setattr(market_data, "_get", fake_get)
    items = asyncio.run(market_data.market_instruments("spot", "bybit"))
    assert items and items[0]["symbol"] == "BTCUSDT"
    assert items[0]["tickerAvailable"] is False


def test_okx_pair_discovery_survives_ticker_feed_failure(monkeypatch):
    async def fake_get(path, params, market, exchange="binance", stale_if_error=False, force_refresh=False):
        if path == "/api/v5/public/instruments":
            return {"code": "0", "data": [{
                "instId": "BTC-USDT", "state": "live", "quoteCcy": "USDT",
            }]}
        if path == "/api/v5/market/tickers":
            raise market_data.MarketDataError("temporary ticker outage")
        raise AssertionError(f"Unexpected endpoint: {path}")

    monkeypatch.setattr(market_data, "_get", fake_get)
    items = asyncio.run(market_data.market_instruments("spot", "okx"))
    assert items and items[0]["symbol"] == "BTCUSDT"
    assert items[0]["tickerAvailable"] is False
