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
    for asset in ("/static/style.css", "/static/app.js", "/static/config.js",
                  "/static/js/shared/core.js", "/static/js/shared/bootstrap.js",
                  "/static/js/pages/analysis.js", "/static/js/pages/market.js"):
        response = client.get(asset)
        assert response.status_code == 200
        assert response.content


def test_page_scoped_initializers_do_not_assume_other_page_elements():
    loader = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
    assert 'derivatives: ["pages/market.js", "pages/market-intelligence.js", "pages/dashboard.js"]' in loader
    assert '"global-market": ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"]' in loader
    assert '"market-breadth": ["pages/market.js", "pages/market-intelligence.js", "pages/dashboard.js"]' in loader
    assert 'alerts: ["pages/market.js", "pages/alerts.js", "pages/dashboard.js"]' in loader
    assert 'opportunities: ["pages/market.js", "pages/opportunities.js"]' in loader
    assert 'analysis: ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"]' in loader
    assert 'scanner: ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"]' in loader
    init = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    assert 'if (byId("derivatives-refresh"))' in init
    assert 'if (byId("breadth-refresh")) loadMarketBreadth();' in init
