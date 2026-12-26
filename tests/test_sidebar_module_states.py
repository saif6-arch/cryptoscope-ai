from pathlib import Path


def test_market_tools_research_has_bounded_abort_and_terminal_state():
    js = Path("static/js/pages/market-tools.js").read_text()
    assert "new AbortController()" in js
    assert "research_request_timeout" in js
    assert "15000" in js
    assert "controller.abort()" in js
    assert "Research did not complete within 15 seconds" in js


def test_account_storage_401_has_dedicated_sign_in_state():
    js = Path("static/js/pages/market-tools.js").read_text()
    assert 'const signInRequired=()=>' in js
    assert 'node("h3",ar()?"تسجيل الدخول مطلوب":"Sign-in required")' in js
    assert 'if(e.status===401)signInRequired()' in js


def test_unconfigured_sidebar_modules_expose_exact_codes_and_env_contract():
    js = Path("static/js/pages/market-tools.js").read_text()
    env = Path(".env.example").read_text()
    codes = [
        "verified_llm_provider_not_configured",
        "verified_consensus_feed_not_configured",
        "verified_memecoin_classification_feed_not_configured",
        "verified_large_trade_flow_feed_not_configured",
    ]
    keys = [
        "CRYPTOSCOPE_LLM_API_KEY", "CRYPTOSCOPE_LLM_BASE_URL", "CRYPTOSCOPE_LLM_MODEL",
        "CRYPTOSCOPE_CONSENSUS_FEED_URL", "CRYPTOSCOPE_CONSENSUS_FEED_TOKEN",
        "CRYPTOSCOPE_MEMECOIN_CLASSIFICATION_URL", "CRYPTOSCOPE_MEMECOIN_CLASSIFICATION_TOKEN",
        "CRYPTOSCOPE_LARGE_TRADE_FLOW_URL", "CRYPTOSCOPE_LARGE_TRADE_FLOW_TOKEN",
    ]
    for value in codes + keys:
        assert value in js or value in env
        assert value in (js + env)


def test_market_tools_asset_version_changes_without_changing_sidebar_asset_key():
    html = Path("static/market-tools.html").read_text()
    main = Path("app/main.py").read_text()
    assert "market-tools.js?v=20261226-market-tools3" in html
    assert "sidebar-parity.js?v=20261226-sidebar1" in main
