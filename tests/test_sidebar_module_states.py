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


def test_removed_provider_modules_are_not_exposed():
    js = Path("static/js/pages/market-tools.js").read_text()
    assert "unconfiguredProviders" not in js
    sidebar = Path("static/js/shared/sidebar-parity.js").read_text()
    backend = Path("app/main.py").read_text()
    for slug in ("ai-chat", "ai-consensus", "memecoin-scanner", "whale-intelligence"):
        assert slug not in js and slug not in sidebar
        assert f'"{slug}"' not in backend


def test_market_tools_asset_version_changes_without_changing_sidebar_asset_key():
    html = Path("static/market-tools.html").read_text()
    main = Path("app/main.py").read_text()
    assert "market-tools.js?v=20261226-market-tools3" in html
    assert "sidebar-parity.js?v=20261226-sidebar2" in main
    sidebar = Path("static/js/shared/sidebar-parity.js").read_text()
    assert "const brand=sidebar.querySelector" in sidebar
    assert "const bottom=sidebar.querySelector" not in sidebar
