import pytest
import asyncio

from app import market_data


class FakeResponse:
    def raise_for_status(self):
        pass

    def json(self):
        return [[str(index * 3_600_000), "100", "101", "99", "100", "10", "0", "1000", "1", "5", "500", "0"] for index in range(100)]


class FakeClient:
    urls = []

    def __init__(self, timeout):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass

    async def get(self, url, params=None):
        self.urls.append(url)
        return FakeResponse()


def test_spot_uses_spot_base_url(monkeypatch):
    FakeClient.urls = []
    market_data.clear_cache()
    monkeypatch.setattr(market_data.httpx, "AsyncClient", FakeClient)

    asyncio.run(market_data.klines("BTCUSDT", "1h", 100, "spot"))

    assert FakeClient.urls[0].startswith(market_data.SPOT_BASE_URL)


def test_futures_uses_futures_base_url(monkeypatch):
    FakeClient.urls = []
    market_data.clear_cache()
    monkeypatch.setattr(market_data.httpx, "AsyncClient", FakeClient)

    asyncio.run(market_data.klines("BTCUSDT", "1h", 100, "futures"))

    assert FakeClient.urls[0].startswith(market_data.FUTURES_BASE_URL)



def test_funding_snapshot_prefers_live_okx_perpetual(monkeypatch):
    async def fake_get(path, params, market, exchange="binance", **kwargs):
        assert path == "/api/v5/public/funding-rate"
        assert params["instId"] == "BTC-USDT-SWAP"
        assert exchange == "okx"
        return {"code": "0", "data": [{"fundingRate": "0.0002", "nextFundingTime": "1800000000000"}]}

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(market_data.funding_snapshot("BTCUSDT"))
    assert result["exchange"] == "okx"
    assert result["fundingRate"] == 0.0002
    assert result["available"] is True


def test_funding_snapshot_explains_missing_perpetual_contract(monkeypatch):
    async def fake_get(path, params, market, exchange="binance", **kwargs):
        if exchange == "okx":
            return {"code": "51001", "msg": "Instrument ID does not exist", "data": []}
        raise market_data.MarketDataError('{"code":-1121,"msg":"Invalid symbol."}')

    monkeypatch.setattr(market_data, "_get", fake_get)
    with pytest.raises(market_data.MarketDataError, match="No listed USDT perpetual contract"):
        asyncio.run(market_data.funding_snapshot("ABCUSDT"))
