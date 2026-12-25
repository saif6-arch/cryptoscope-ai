import asyncio

from app import market_data


class FakeResponse:
    def raise_for_status(self):
        pass

    def json(self):
        return {
            "retCode": 0,
            "retMsg": "OK",
            "result": {
                "list": [
                    ["1700003600000", "2", "3", "1", "2.5", "10", "25"],
                    ["1700000000000", "1", "2", "0.5", "1.5", "20", "30"],
                ]
            },
        }


class FakeClient:
    requests = []

    def __init__(self, timeout, limits=None):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass

    async def get(self, url, params=None):
        self.requests.append((url, params))
        return FakeResponse()


def test_bybit_spot_klines(monkeypatch):
    FakeClient.requests = []
    market_data.clear_cache()

    monkeypatch.setattr(
        market_data.httpx,
        "AsyncClient",
        FakeClient,
    )

    rows = asyncio.run(
        market_data.klines(
            "BTCUSDT",
            "1h",
            100,
            "spot",
            exchange="bybit",
        )
    )

    url, params = FakeClient.requests[0]

    assert url.startswith(market_data.BYBIT_BASE_URL)
    assert url.endswith("/v5/market/kline")
    assert params["category"] == "spot"
    assert params["symbol"] == "BTCUSDT"
    assert params["interval"] == "60"
    assert params["limit"] == 100

    assert len(rows) == 2
    assert int(rows[0][0]) == 1700000000000
    assert int(rows[1][0]) == 1700003600000


def test_bybit_ticker_normalization(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        assert path == "/v5/market/tickers"
        assert params["category"] == "spot"
        assert params["symbol"] == "BTCUSDT"
        assert exchange == "bybit"
        return {
            "retCode": 0,
            "result": {
                "list": [{
                    "lastPrice": "90000",
                    "price24hPcnt": "0.025",
                    "turnover24h": "1500000",
                }]
            },
        }

    monkeypatch.setattr(market_data, "_get", fake_get)
    result = asyncio.run(
        market_data.ticker("BTCUSDT", "spot", exchange="bybit")
    )

    assert float(result["lastPrice"]) == 90000
    assert result["priceChangePercent"] == 2.5
    assert float(result["quoteVolume"]) == 1500000


def test_bybit_ticker_api_error(monkeypatch):
    async def fake_get(path, params, market, exchange="binance"):
        return {
            "retCode": 10001,
            "retMsg": "Invalid parameter",
        }

    monkeypatch.setattr(market_data, "_get", fake_get)

    try:
        asyncio.run(
            market_data.ticker("BTCUSDT", "spot", exchange="bybit")
        )
    except market_data.MarketDataError:
        return

    assert False, "Expected MarketDataError for invalid Bybit response"
