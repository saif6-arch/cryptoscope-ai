from fastapi.testclient import TestClient

from app import main


client = TestClient(main.app)


def test_market_news_falls_back_to_last_verified_cache_when_publishers_fail(monkeypatch):
    cached = [{
        "title": "Previously verified crypto headline",
        "summary": "Cached publisher summary",
        "url": "https://publisher.example/story",
        "source": "Trusted publisher",
        "publishedAt": 1_800_000_000,
    }]
    main._NEWS_CACHE.update({
        "items": cached,
        "expires": 0.0,
        "updated_at": 1_800_000_000,
    })

    def unavailable(_source, _url):
        raise OSError("temporary publisher outage")

    monkeypatch.setattr(main, "_read_news_feed", unavailable)
    response = client.get("/api/news?limit=10&lang=en")

    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["title"] == cached[0]["title"]
    assert payload["cached"] is True
    assert payload["stale"] is True
    assert payload["fallback"] == "stale_cache"
    assert set(payload["unavailableSources"]) == {name for name, _ in main._NEWS_FEEDS}


def test_market_news_returns_explicit_empty_state_when_no_cache_or_sources(monkeypatch):
    main._NEWS_CACHE.update({"items": [], "expires": 0.0, "updated_at": 0.0})

    def unavailable(_source, _url):
        raise OSError("temporary publisher outage")

    monkeypatch.setattr(main, "_read_news_feed", unavailable)
    response = client.get("/api/news?limit=10&lang=en")

    assert response.status_code == 200
    payload = response.json()
    assert payload["items"] == []
    assert payload["fallback"] == "empty"
    assert payload["stale"] is False
    assert payload["unavailableSources"]
