import asyncio

from app import market_data


def test_okx_spot_klines(monkeypatch):
    calls = []

    async def fake_get(path, params, market, exchange="binance"):
        calls.append((path, params, market, exchange))
        return {
            "code": "0",
            "data": [
                ["1700003600000", "2", "3", "1", "2.5", "10", "25", "25", "1"],
                ["1700000000000", "1", "2", "0.5", "1.5", "20", "30", "30", "1"],
            ],
        }

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(
        market_data._okx_klines("BTCUSDT", "1h", 100, "spot")
    )

    assert calls[0][0] == "/api/v5/market/candles"
    assert calls[0][1]["instId"] == "BTC-USDT"
    assert calls[0][1]["bar"] == "1H"
    assert calls[0][2:] == ("spot", "okx")
    assert len(result) == 2
    assert result[0][0] == "1700000000000"
    assert result[1][0] == "1700003600000"
    assert result[0][4] == "1.5"
    assert result[1][4] == "2.5"


def test_okx_ticker_normalization(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        return {
            "code": "0",
            "data": [{
                "last": "90000",
                "open24h": "88000",
                "volCcy24h": "100",
                "volCcyQuote24h": "9000000",
            }],
        }

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(
        market_data.ticker("BTCUSDT", "spot", exchange="okx")
    )

    assert result["lastPrice"] == "90000"
    assert abs(result["priceChangePercent"] - 2.272727) < 0.00001
    assert result["quoteVolume"] == 100


def test_okx_ticker_api_error(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        return {"code": "50000", "msg": "API error", "data": []}

    monkeypatch.setattr(market_data, "_get", fake_get)

    try:
        asyncio.run(
            market_data.ticker("BTCUSDT", "spot", exchange="okx")
        )
    except market_data.MarketDataError:
        pass
    else:
        assert False, "OKX API errors must raise MarketDataError"


def test_okx_klines_pagination_and_closed_candles(monkeypatch):
    calls = []

    async def fake_get(path, params, market, exchange="binance"):
        calls.append((path, params))
        if path == "/api/v5/market/candles":
            return {
                "code": "0",
                "data": [
                    ["3000", "3", "4", "2", "3.5", "10", "30", "30", "1"],
                    ["2000", "2", "3", "1", "2.5", "10", "20", "20", "0"],
                ],
            }
        if params.get("after") == "2000":
            return {
                "code": "0",
                "data": [
                    ["1000", "1", "2", "0.5", "1.5", "10", "10", "10", "1"],
                ],
            }
        return {"code": "0", "data": []}

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(
        market_data._okx_klines("BTCUSDT", "1h", 100, "spot")
    )

    assert calls[0][0] == "/api/v5/market/candles"
    assert calls[1][0] == "/api/v5/market/history-candles"
    assert calls[1][1]["after"] == "2000"
    assert [row[0] for row in result] == ["1000", "3000"]


def test_okx_klines_excludes_unclosed_candles(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/api/v5/market/candles":
            return {
                "code": "0",
                "data": [
                    ["2000", "2", "3", "1", "2.5", "10", "20", "20", "0"],
                ],
            }
        return {"code": "0", "data": []}

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(
        market_data._okx_klines("BTCUSDT", "1h", 100, "spot")
    )

    assert result == []



def test_okx_derivatives_uses_usd_open_interest_and_prices(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/api/v5/public/funding-rate":
            return {"code": "0", "data": [{"fundingRate": "0.0001", "nextFundingTime": "1700000000000"}]}
        if path == "/api/v5/public/open-interest":
            return {"code": "0", "data": [{"oi": "120", "oiCcy": "0.12", "oiUsd": "10000"}]}
        if path == "/api/v5/public/mark-price":
            assert params["instId"] == "BTC-USDT-SWAP"
            return {"code": "0", "data": [{"markPx": "99950"}]}
        if path == "/api/v5/market/index-tickers":
            assert params["instId"] == "BTC-USDT"
            return {"code": "0", "data": [{"idxPx": "99900"}]}
        raise AssertionError(f"Unexpected OKX endpoint: {path}")

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(market_data.derivatives_snapshot("BTCUSDT", "okx"))

    assert result["openInterest"] == 10000
    assert result["openInterestUnit"] == "USD notional"
    assert result["markPrice"] == 99950
    assert result["indexPrice"] == 99900
    assert result["fundingRate"] == 0.0001


def test_okx_derivatives_uses_usd_notional_when_mark_price_unavailable(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        if path == "/api/v5/public/funding-rate":
            return {"code": "0", "data": [{"fundingRate": "0.0002", "nextFundingTime": "1700000000000"}]}
        if path == "/api/v5/public/open-interest":
            return {"code": "0", "data": [{"oi": "120", "oiCcy": "0.12", "oiUsd": "120000", "ts": "1700000000000"}]}
        if path in {"/api/v5/public/mark-price", "/api/v5/market/index-tickers"}:
            return {"code": "50000", "data": []}
        raise AssertionError(f"Unexpected OKX endpoint: {path}")

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(market_data.derivatives_snapshot("BTCUSDT", "okx"))

    assert result["openInterest"] == 120000
    assert result["openInterestUnit"] == "USD notional"
    assert result["openInterestNative"] == 120
    assert result["openInterestNativeUnit"] == "contracts"
    assert result["markPrice"] is None
    assert result["indexPrice"] is None
