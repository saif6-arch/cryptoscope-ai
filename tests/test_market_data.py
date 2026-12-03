import asyncio

from app import market_data


class FakeResponse:
    def raise_for_status(self):
        pass

    def json(self):
        return {"success": True}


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

