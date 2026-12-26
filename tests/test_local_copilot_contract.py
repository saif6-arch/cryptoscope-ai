"""Regression contracts for the production Local Copilot experience."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = (ROOT / "static/js/copilot/engine.js").read_text(encoding="utf-8")
CONTROLLER = (ROOT / "static/js/copilot/controller.js").read_text(encoding="utf-8")
HTML = (ROOT / "static/market-tools.html").read_text(encoding="utf-8")


def test_context_is_persisted_across_tabs_and_sessions():
    assert "window.localStorage.getItem(STORAGE_KEY)" in ENGINE
    assert "window.sessionStorage.getItem(STORAGE_KEY)" in ENGINE
    assert "window.localStorage.setItem(STORAGE_KEY" in ENGINE
    assert "window.sessionStorage.setItem(STORAGE_KEY" in ENGINE


def test_direct_api_fallback_uses_only_first_party_market_endpoints():
    assert "/api/market-tools/universe?kind=major" in ENGINE
    assert "/api/market-tools/universe?kind=altcoin" in ENGINE
    assert '"/api/news?limit=12&lang="' in ENGINE
    assert "hydrateSnapshots" in CONTROLLER
    assert "local-copilot-fetch" in CONTROLLER
    assert "engine.hydrateSnapshots()" in CONTROLLER
    assert "api.openai.com" not in ENGINE + CONTROLLER


def test_ticker_routing_never_invents_missing_prices():
    assert '"ticker_price"' in ENGINE
    assert "tickerPrice(context || readPageContext(), query, arabic)" in ENGINE
    assert "No estimated price is shown." in ENGINE
    assert "لا يوجد سعر تقديري." in ENGINE


def test_quick_risk_inputs_and_mobile_context_cards_exist():
    for token in ('input.name=name', "local-copilot-context-cards", "local-copilot-risk-grid"):
        assert token in CONTROLLER
    assert ".local-copilot-context-cards{display:grid" in HTML
    assert "@media(max-width:640px)" in HTML
    assert ".topbar-right{display:flex" in HTML


def test_source_metadata_uses_directionally_isolated_values():
    source = (ROOT / "static/js/pages/market-tools.js").read_text(encoding="utf-8")
    assert 'bdiText(value,"ltr","meta-value")' in source
