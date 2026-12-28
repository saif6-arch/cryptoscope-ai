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

    def __init__(self, timeout, limits=None):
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





def test_stale_if_error_rejects_cache_older_than_90_seconds(monkeypatch):
    class BrokenClient(FakeClient):
        async def get(self, url, params=None):
            raise market_data.httpx.ConnectError("offline")

    market_data.clear_cache()
    params = {"symbol": "BTCUSDT"}
    key = ("binance:spot:/api/test", tuple(sorted(params.items())))
    market_data._cache[key] = (market_data.time.monotonic() - 91, {"old": True})
    monkeypatch.setattr(market_data.httpx, "AsyncClient", BrokenClient)
    with pytest.raises(market_data.MarketDataError, match="Unable to retrieve valid market data"):
        asyncio.run(market_data._get("/api/test", params, "spot", stale_if_error=True, force_refresh=True))


def test_exchange_http_client_reuses_keepalive_pool_within_event_loop(monkeypatch):
    class CountingClient(FakeClient):
        instances = 0
        def __init__(self, timeout, limits=None):
            type(self).instances += 1
            super().__init__(timeout, limits=limits)
            self.is_closed = False
        async def aclose(self):
            self.is_closed = True

    market_data.clear_cache()
    CountingClient.instances = 0
    monkeypatch.setattr(market_data.httpx, "AsyncClient", CountingClient)

    async def run_requests():
        await market_data._get("/api/test-a", {"symbol":"BTCUSDT"}, "spot", force_refresh=True)
        await market_data._get("/api/test-b", {"symbol":"ETHUSDT"}, "spot", force_refresh=True)
        assert CountingClient.instances == 1
        await market_data.close_http_client()

    asyncio.run(run_requests())


def test_okx_market_get_retries_transient_rate_limit(monkeypatch):
    class Response(FakeResponse):
        def __init__(self, status_code):
            self.status_code = status_code
            self.headers = {}
        def raise_for_status(self):
            if self.status_code >= 400:
                raise market_data.httpx.HTTPStatusError("rate limited", request=market_data.httpx.Request("GET", "https://okx.test"), response=market_data.httpx.Response(self.status_code))

    class RetryClient:
        calls = 0
        def __init__(self, timeout, limits=None): pass
        async def get(self, url, params=None):
            type(self).calls += 1
            return Response(429 if type(self).calls < 3 else 200)

    async def no_sleep(_): return None
    market_data.clear_cache()
    RetryClient.calls = 0
    monkeypatch.setattr(market_data.httpx, "AsyncClient", RetryClient)
    monkeypatch.setattr(market_data.asyncio, "sleep", no_sleep)
    result = asyncio.run(market_data._get("/api/v5/market/tickers", {"instType":"SPOT"}, "spot", exchange="okx", force_refresh=True))
    assert result is not None
    assert RetryClient.calls == 3


def test_24h_percentage_is_calculated_from_current_and_reference_prices():
    assert market_data._change_percent_from_prices(110, 100) == 10
    assert market_data._change_percent_from_prices(90, 100) == -10


def test_24h_percentage_rejects_invalid_reference_price():
    with pytest.raises(ValueError, match="Invalid current or 24h reference price"):
        market_data._change_percent_from_prices(100, 0)
