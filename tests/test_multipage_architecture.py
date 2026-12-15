"""Regression tests for independent HTML pages and safe page-scoped startup."""
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app

ROOT = Path(__file__).resolve().parents[1]
client = TestClient(app)

PAGES = {
    "dashboard": "overview",
    "analysis": "analysis",
    "global-market": "global-market",
    "scanner": "scanner-section",
    "opportunities": "live-opportunities",
    "market-breadth": "market-intelligence",
    "signals": "unified-intelligence",
    "derivatives": "derivatives",
    "alerts": "alerts",
    "portfolio": "portfolio",
    "strategy-lab": "strategy-lab",
    "workspace": "professional-workspace",
}


def test_each_page_is_a_standalone_document_and_refresh_target():
    for slug, expected_id in PAGES.items():
        first = client.get(f"/{slug}")
        refreshed = client.get(f"/{slug}")
        assert first.status_code == refreshed.status_code == 200
        assert f'id="{expected_id}"' in first.text
        assert f'data-page="{slug}"' in first.text
        assert "/static/page-router.js" not in first.text
        assert "/static/app.js" in first.text
        assert first.text == refreshed.text


def test_scanner_legacy_url_redirects_to_canonical_route():
    response = client.get("/market-scanner", follow_redirects=False)
    assert response.status_code == 308
    assert response.headers["location"] == "/scanner"


def test_order_book_remains_inside_derivatives_page():
    response = client.get("/derivatives")
    assert response.status_code == 200
    assert 'id="derivatives"' in response.text
    assert "Order Book Imbalance" in response.text
    assert 'id="book-spread"' in response.text


def test_shared_assets_are_served():
    for asset in ("/static/style.css", "/static/app.js", "/static/config.js"):
        response = client.get(asset)
        assert response.status_code == 200
        assert response.content


def test_page_scoped_initializers_do_not_assume_other_page_elements():
    source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
    assert 'if (byId("derivatives")) loadDerivativesAndBook();' in source
    assert 'if (byId("global-market-list")) loadGlobalMarket();' in source
    assert 'if (byId("breadth-status")) loadMarketBreadth();' in source
    assert 'if (byId("alerts-list"))' in source
    assert 'if (byId("opportunity-live-list") && byId("opportunity-history-list"))' in source
