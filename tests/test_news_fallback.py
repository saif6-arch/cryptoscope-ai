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
    assert payload["partial"] is True
    assert payload["fallback"] == "stale_cache"
    assert set(payload["unavailableSources"]) == {name for name, _ in main._NEWS_FEEDS}
    assert "Publisher feeds unavailable" in payload["reason"]


def test_market_news_returns_explicit_stale_empty_state_when_all_publishers_fail(monkeypatch):
    main._NEWS_CACHE.update({"items": [], "expires": 0.0, "updated_at": 0.0})

    def unavailable(_source, _url):
        raise OSError("temporary publisher outage")

    monkeypatch.setattr(main, "_read_news_feed", unavailable)
    response = client.get("/api/news?limit=10&lang=en")

    assert response.status_code == 200
    payload = response.json()
    assert payload["items"] == []
    assert payload["fallback"] == "empty"
    assert payload["cached"] is False
    # Empty is a display state, not proof of fresh upstream data.
    assert payload["stale"] is True
    assert payload["partial"] is False
    assert payload["unavailableSources"]
    assert payload["reason"]


def test_market_news_empty_successful_feeds_are_fresh_empty_state(monkeypatch):
    main._NEWS_CACHE.update({"items": [], "expires": 0.0, "updated_at": 0.0})
    monkeypatch.setattr(main, "_read_news_feed", lambda _source, _url: [])

    response = client.get("/api/news?limit=10&lang=en")

    assert response.status_code == 200
    payload = response.json()
    assert payload["items"] == []
    assert payload["fallback"] == "empty"
    assert payload["cached"] is False
    assert payload["stale"] is False
    assert payload["partial"] is False
    assert payload["unavailableSources"] == []
    assert payload["reason"] == "No verified publisher headlines returned."


def test_market_news_merges_multiple_publisher_feeds_and_deduplicates(monkeypatch):
    main._NEWS_CACHE.update({"items": [], "expires": 0.0, "updated_at": 0.0})

    def feed(source, _url):
        if source == "CoinDesk":
            return [
                {"title": "Headline A", "summary": "", "url": "https://publisher.example/a", "source": source, "publishedAt": 2},
                {"title": "Duplicate", "summary": "", "url": "https://publisher.example/shared", "source": source, "publishedAt": 1},
            ]
        return [
            {"title": "Headline B", "summary": "", "url": "https://publisher.example/b", "source": source, "publishedAt": 3},
            {"title": "Duplicate", "summary": "", "url": "https://publisher.example/shared", "source": source, "publishedAt": 1},
        ]

    monkeypatch.setattr(main, "_read_news_feed", feed)
    response = client.get("/api/news?limit=10&lang=en")

    assert response.status_code == 200
    payload = response.json()
    assert {item["source"] for item in payload["items"]} == {"CoinDesk", "Cointelegraph"}
    assert len(payload["items"]) == 3
    assert payload["stale"] is False
    assert payload["partial"] is False
