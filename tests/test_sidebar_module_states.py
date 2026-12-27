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


def test_market_tools_and_sidebar_asset_versions_match_changed_assets():
    html = Path("static/market-tools.html").read_text()
    main = Path("app/main.py").read_text()
    assert 'src="/static/js/pages/market-tools.js"' in html
    assert "?v=" not in html
    assert 'src="/static/js/copilot/controller.js"' in html
    assert 'src="/static/js/copilot/engine.js"' not in html
    assert 'js/shared/sidebar-parity.js' in main
    builder = Path("scripts/build_hashed_assets.py").read_text()
    assert 'manifest["assets"][relative]' in builder
    sidebar = Path("static/js/shared/sidebar-parity.js").read_text()
    assert "const brand=sidebar.querySelector" in sidebar
    assert "const bottom=sidebar.querySelector" not in sidebar



def test_live_browser_smoke_classifies_account_auth_gates_as_expected():
    smoke = Path("tests/live_browser_smoke.py").read_text()
    assert "def record_http_error(report, response):" in smoke
    assert "authenticated account session required" in smoke
    assert 'report["expected_gated_responses"].extend(expected_gated)' in smoke


def test_market_tools_shared_sign_formatter_and_bidi_are_used_for_raw_metrics():
    js = Path("static/js/pages/market-tools.js").read_text()
    assert 'const signedMetric=(raw' in js
    assert 'raw>0?"positive":raw<0?"negative":"neutral"' in js
    assert 'typeof raw==="number"&&Number.isFinite(raw)' in js
    assert 'signedMetric(x.change24h,2,"%")' in js
    assert 'change.dataset.pollField="change24h"' in js
    assert 'change.dataset.suffix="%"' in js
    assert 'window.CryptoScopeNumericPolling?.register' in js
    assert 'signedMetric(t.pnl,4,"")' in js
    assert 'bdiText(titleText,textDir)' in js
    assert 'bdiText(formatTimestamp(x.as_of))' in js


def test_start_here_is_second_sidebar_item_without_duplicate_group():
    sidebar = Path("static/js/shared/sidebar-parity.js").read_text()
    dashboard = sidebar.index('["/dashboard","Market Overview"')
    start = sidebar.index('["/start","Start Here"')
    analysis = sidebar.index('["/analysis","Asset Intelligence"')
    assert dashboard < start < analysis
    assert 'en:"GETTING STARTED"' not in sidebar
    assert sidebar.count('["/start","Start Here"') == 1


def test_market_tools_theme_sidebar_and_freshness_contracts_are_present():
    html = Path("static/market-tools.html").read_text()
    main = Path("app/main.py").read_text()
    js = Path("static/js/pages/market-tools.js").read_text()
    assert 'src="/static/js/shared/theme.js"' in html
    assert 'src="/static/js/pages/market-tools.js"' in html
    assert "?v=" not in html
    assert 'src="/static/js/copilot/controller.js"' in html
    assert 'src="/static/js/copilot/engine.js"' not in html
    assert 'js/shared/sidebar-parity.js' in main
    assert 'meta.as_of??meta.asOf??meta.timestamp??meta.ticker_as_of??meta.updated_at' in js
    assert 'state==="partial"' in js
    assert 'data-freshness="partial"' in html


def test_ai_research_states_and_modules_are_localized_and_color_coded():
    js = Path("static/js/pages/market-tools.js").read_text()
    for key in ("technical:", "funding:", "order_book:", "bullish:", "complete:"):
        assert key in js
    assert 'const stateBadge=raw=>' in js
    assert 'badge.dataset.state=state' in js
    assert 'localizedKey(x.module)' in js


def test_risk_calculator_and_settings_have_requested_controls_without_plan_sections():
    js = Path("static/js/pages/market-tools.js").read_text()
    risk = js[js.index("const risk="):js.index("const paper=")]
    settings = js[js.index("const settings="):js.index("let refreshInFlight=")]
    assert 'كيفية الاستخدام' in risk
    assert 'Position size = risk amount' in risk
    assert 'spot long only' in risk
    for token in ('Appearance', 'Account status', 'Webhook URL (HTTPS)', 'Save URL',
                  'Test JSON', 'Browser notifications', 'Quick links', '/api/auth/me'):
        assert token in settings
    assert 'Telegram' not in settings
    assert 'خطتك' not in settings
    assert 'Plan / Quota' not in settings
