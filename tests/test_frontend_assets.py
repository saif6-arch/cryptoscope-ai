"""Static integration checks for the production frontend assets."""
from html.parser import HTMLParser
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "static" / "index.html"
PAGES = sorted((ROOT / "static" / "pages").glob("*.html"))
APP = ROOT / "static" / "app.js"
JS_MODULES = sorted((ROOT / "static" / "js").rglob("*.js"))
CSS = ROOT / "static" / "style.css"
STRATEGY = ROOT / "static" / "strategy-lab.html"


class AssetParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.hash_links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        href = attrs.get("href", "")
        if href.startswith("#") and href != "#":
            self.hash_links.append(href[1:])


def parse_html(path):
    parser = AssetParser()
    parser.feed(path.read_text(encoding="utf-8"))
    return parser


def test_literal_javascript_dom_references_exist_across_page_documents():
    page_ids = set()
    for page in PAGES:
        page_ids |= parse_html(page).ids
    page_ids |= parse_html(STRATEGY).ids
    js = "\n".join(path.read_text(encoding="utf-8") for path in JS_MODULES)
    referenced = set(re.findall(r'byId\(["\']([^"\']+)["\']\)', js))
    assert not (referenced - page_ids), sorted(referenced - page_ids)


def test_sidebar_links_are_direct_page_routes_and_have_one_active_item():
    expected = {
        "/dashboard", "/analysis", "/global-market", "/scanner",
        "/opportunities", "/market-breadth", "/signals", "/derivatives",
        "/alerts", "/portfolio", "/strategy-lab", "/workspace",
    }
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        links = {href for href in expected if f'href="{href}"' in source}
        assert links == expected, (page.name, sorted(expected - links))
        active = source.count('aria-current="page"')
        assert active == 1, (page.name, active)
        assert 'class="nav-link active"' in source


def test_main_and_strategy_lab_use_the_same_versioned_stylesheet():
    index = INDEX.read_text(encoding="utf-8")
    strategy = STRATEGY.read_text(encoding="utf-8")
    index_version = re.search(r"/static/style\.css\?v=[^\"']+", index)
    strategy_version = re.search(r"/static/style\.css\?v=[^\"']+", strategy)
    assert index_version and strategy_version
    assert index_version.group(0) == strategy_version.group(0)
    assert "<style" not in strategy.lower()


def test_responsive_rtl_design_primitives_are_present_and_css_is_balanced():
    css = CSS.read_text(encoding="utf-8")
    assert css.count("{") == css.count("}")
    for token in (
        ".sidebar", ".mobile-nav-toggle", ".sidebar-backdrop", ".main-content",
        ".metric-grid", ".future-grid", ".portfolio-form", "html[dir=rtl]",
        "@media(max-width:1100px)", "@media(max-width:680px)",
    ):
        assert token in css, token


def test_mobile_drawer_has_accessible_open_close_paths():
    js = (ROOT / "static" / "js" / "shared" / "mobile-nav.js").read_text(encoding="utf-8")
    for page in PAGES:
        html = parse_html(page)
        assert {"primary-sidebar", "mobile-nav-toggle", "sidebar-backdrop"} <= html.ids
    for token in (
        "aria-expanded", "Escape",
        'backdrop.addEventListener("click", () => close(true))',
        'sidebar.querySelectorAll(".nav-link")',
        'sidebar.classList.add("mobile-open")',
        'sidebar.classList.remove("mobile-open")',
        'window.innerWidth > 1100',
    ):
        assert token in js, token


def test_each_page_uses_the_module_loader_and_only_declared_feature_modules():
    loader = APP.read_text(encoding="utf-8")
    assert "pageModules" in loader
    assert "shared/core.js" in loader
    assert "pages/market-intelligence.js" in loader
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        assert re.search(r"/static/app\.js\?v=[^\"']+", source)
        assert "/static/js/pages/" not in source
    for module in JS_MODULES:
        assert module.read_text(encoding="utf-8").strip(), module


def test_language_dispatcher_keeps_live_opportunities_and_breadth_navigation_distinct():
    language = (ROOT / "static" / "js" / "shared" / "language-ui.js").read_text(encoding="utf-8")
    assert '.nav-link[href="/market-breadth"]' in language
    assert '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(5)' not in language


def test_analysis_query_symbol_and_global_market_drilldown_are_supported():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    market = (ROOT / "static" / "js" / "pages" / "market.js").read_text(encoding="utf-8")
    assert 'new URLSearchParams(window.location.search).get("symbol")' in analysis
    assert "encodeURIComponent(symbol)" in market


def test_english_market_toolbar_labels_match_the_actual_control_order():
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    for label in ("TIMEFRAME", "MARKET TYPE", "EXCHANGE", "STRATEGY"):
        assert f'": "{label}"' in language
    assert '"label.field:has(#interval) > span": "TIMEFRAME"' in language
    assert '"label.field:has(#strategy) > span": "STRATEGY"' in language



def test_asset_analysis_filter_grid_and_global_market_default_page_size():
    analysis_page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    styles = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    market = (ROOT / "static" / "js" / "pages" / "market.js").read_text(encoding="utf-8")
    assert 'id="asset-analysis-toolbar" class="market-toolbar panel asset-analysis-toolbar"' in analysis_page
    assert 'class="field exchange-field"' in analysis_page
    assert 'class="field market-field"' in analysis_page
    assert 'class="field timeframe-field"' in analysis_page
    assert '</small>\n        </div>\n        <label class="field timeframe-field">' in analysis_page
    assert 'grid-template-columns: repeat(2, minmax(0, 1fr)) !important' in styles
    assert '#asset-analysis-toolbar > .symbol-field { grid-column: 1 !important; grid-row: 1 !important; }' in styles
    assert '#asset-analysis-toolbar > .timeframe-field { grid-column: 2 !important; grid-row: 1 !important; }' in styles
    assert '#asset-analysis-toolbar > .market-field { grid-column: 1 !important; grid-row: 2 !important; }' in styles
    assert '#asset-analysis-toolbar > .exchange-field { grid-column: 2 !important; grid-row: 2 !important; }' in styles
    assert '#asset-analysis-toolbar > .strategy-field { grid-column: 1 !important; grid-row: 3 !important; }' in styles
    assert '#asset-analysis-toolbar > .pair-search-field { grid-column: 2 !important; grid-row: 3 !important; }' in styles
    assert '#asset-analysis-toolbar > #go' in styles
    assert 'grid-column: 1 / -1 !important' in styles
    assert 'position: static !important' in styles
    assert "items.slice(0, 20)" in market and "available <= 20" in market


def test_signal_ring_and_orderbook_use_directional_semantic_colors():
    styles = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    market_intelligence = (ROOT / "static" / "js" / "pages" / "market-intelligence.js").read_text(encoding="utf-8")
    assert "conic-gradient(" in styles and 'data-bias="Bullish"' in styles and 'data-bias="Bearish"' in styles
    assert "#bid-depth-bar { background: #22c55e" in styles
    assert "#ask-depth-bar { background: #ef4444" in styles
    assert 'depthTrack.dataset.bias = imbalance > 0.02 ? "positive"' in market_intelligence
    assert 'ring.dataset.bias = model.direction || "Neutral"' in analysis


def test_rtl_numeric_news_and_trade_plan_regressions_are_guarded():
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    market = (ROOT / "static" / "js" / "pages" / "market.js").read_text(encoding="utf-8")
    css = CSS.read_text(encoding="utf-8")
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    assert 'new Intl.NumberFormat("en-US"' in core
    assert 'new Intl.NumberFormat("en-US"' in market
    assert "function setLtrText(node, value)" in core
    assert 'dashboardNewsItems.slice(0, 6)' in dashboard
    assert 'normalize("NFKC").toLowerCase()' in dashboard
    assert 'id = "dashboard-news-show-all"' in dashboard
    assert "بانتظار إشارة مكتملة" in analysis
    assert 'set("plan-support",format(plan.support))' in analysis
    assert '"Funding context": "سياق معدل التمويل"' in language
    assert '#bid-depth-bar{background:#22c55e' in css
    assert '#ask-depth-bar{background:#ef4444' in css
    assert "grid-template-columns: repeat(2, minmax(0, 1fr)) !important" in css

def test_all_visible_numeric_locales_are_latin_and_isolated_in_rtl():
    modules = "\\n".join(path.read_text(encoding="utf-8") for path in JS_MODULES)
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    styles = CSS.read_text(encoding="utf-8")
    assert 'new Intl.NumberFormat("en-US"' in core
    assert 'toLocaleString("ar-EG")' not in modules
    assert 'numeric-ltr' in core and 'unicode-bidi: isolate' in styles


def test_trade_plan_hides_unavailable_values_and_has_waiting_fallback():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    styles = CSS.read_text(encoding="utf-8")
    assert "بانتظار إشارة مكتملة" in analysis
    assert 'node.closest("div").hidden = missing' in analysis
    assert 'plan.risk_reward_1 == null || plan.risk_reward_2 == null ? "—"' in analysis
    assert ".trade-plan-grid > div[hidden]" in styles


def test_strategy_profiles_render_actual_interval_and_preferred_intervals():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    engine = (ROOT / "app" / "strategy_engine.py").read_text(encoding="utf-8")
    assert "analysis.interval || byId(\"interval\")?.value" in analysis
    assert "item.preferred_timeframes" in analysis
    assert "timeframe_fit = interval in profile[\"intervals\"]" in engine
    assert '"timeframe": interval' in engine
    assert '"preferred_timeframes": profile["intervals"]' in engine


def test_market_state_colors_and_confluence_evidence_colors_are_independent():
    styles = CSS.read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert ".confluence-track i.positive-fill { background: #22c55e" in styles
    assert ".confluence-track i.negative-fill { background: #ef4444" in styles
    assert ".confluence-track i.neutral-fill { background: #cbd5e1" in styles
    assert 'const validScore = model.score != null && Number.isFinite(score)' in analysis


def test_numeric_formatting_uses_latin_digits_and_asset_sensitive_precision():
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    styles = CSS.read_text(encoding="utf-8")
    assert 'new Intl.NumberFormat("en-US"' in core
    assert "function formatIndicator(value, assetPrice)" in core
    assert "maximumFractionDigits = reference >= 1000 ? 2 : reference >= 1 ? 3 : 4" in core
    assert 'toLocaleString("en-US")} candles' in analysis
    assert "unicode-bidi: isolate" in styles


def test_dashboard_and_analysis_price_use_the_same_latest_candle_close():
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "data.candles?.[data.candles.length - 1]?.close" in dashboard
    assert "data.candles?.[data.candles.length - 1]?.close" in analysis
    assert 'setLtrText(node, value ?? "—")' in dashboard
    assert "candleSeries.setData(data.candles)" in analysis


def test_all_application_pages_use_the_same_fresh_asset_version():
    pages = [INDEX, *PAGES]
    for page in pages:
        source = page.read_text(encoding="utf-8")
        if page.name == "analysis.html":
            assert "20261222-market-hardening1" in source, page.name
            assert "/static/app.js?v=20261222-market-hardening1" in source, page.name
        else:
            assert "20261222-market-hardening1" in source, page.name
            assert "/static/app.js?v=20261222-market-hardening1" in source, page.name


def test_market_status_tracks_live_analysis_and_arabic_initial_price_state():
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    for page in (ROOT / "static" / "pages" / "dashboard.html", ROOT / "static" / "pages" / "analysis.html"):
        source = page.read_text(encoding="utf-8")
        assert 'id="market-status"' in source
        assert "بانتظار تحديث السعر المباشر..." in source
    assert "function updateMarketStatus(bias)" in core
    assert "updateMarketStatus(data.bias)" in dashboard
    assert "updateMarketStatus(data.bias)" in analysis
    assert "Market state: Bullish" in core and "حالة السوق: صاعد" in core


def test_market_pulse_counts_are_en_us_and_news_has_original_language_fallback():
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    assert 'setLtrText(byId("pulse-advancing"), advancing.toLocaleString("en-US"))' in dashboard
    assert 'const count = value => Number(value).toLocaleString("en-US")' in dashboard
    assert "العنوان أو الملخص باللغة الأصلية للمصدر" in dashboard
    assert '(ar ? item.summaryAr : item.summary) || item.summary || ""' in dashboard
    assert 'dashboardNewsItems.slice(0, 6)' in dashboard


def test_trade_plan_no_setup_is_one_status_without_empty_grid_cells():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'const noClearSetup = ["no_setup", "insufficient_data", "waiting_for_signal"].includes(String(plan.status || "").toLowerCase())' in analysis
    assert 'set("trade-plan-status", noClearSetup ? (ar ? "بانتظار إشارة مكتملة" : "Waiting for a complete signal")' in analysis
    assert 'plan.activation_conditions' in analysis
    assert 'node.closest("div").hidden = missing' in analysis


def test_final_technical_evidence_track_contrast_and_root_market_state():
    styles = CSS.read_text(encoding="utf-8")
    root = INDEX.read_text(encoding="utf-8")
    assert ".confluence-track { background: rgba(255,255,255,0.08) !important; }" in styles
    assert ".confluence-track i { min-width: 4px; }" in styles
    assert ".confluence-track i.positive-fill { background: #22c55e !important; }" in styles
    assert ".confluence-track i.negative-fill { background: #ef4444 !important; }" in styles
    assert ".confluence-track i.neutral-fill { background: rgba(255,255,255,0.55) !important; }" in styles
    assert 'id="market-status"' in root
    assert "بانتظار تحديث السعر المباشر..." in root


def test_analysis_filter_grid_is_not_overridden_by_responsive_toolbar_rules():
    styles = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    grid = styles[styles.rfind("#asset-analysis-toolbar {"):]
    assert 'grid-template-columns: repeat(2, minmax(0, 1fr)) !important' in grid
    assert 'gap: 12px !important' in grid
    assert 'align-items: start !important' in grid
    assert '#asset-analysis-toolbar > .symbol-field { grid-column: 1 !important; grid-row: 1 !important; }' in grid
    assert 'grid-column: 1 / -1 !important' in grid
    assert 'id="asset-analysis-toolbar"' in analysis
    assert "style.css?v=20261222-market-hardening1" in analysis
    assert "app.js?v=20261222-market-hardening1" in analysis


def test_default_trading_pair_cache_preserves_bitcoin_when_market_api_fails():
    market = (ROOT / "static" / "js" / "pages" / "market.js").read_text(encoding="utf-8")
    assert 'PAIR_OPTIONS_CACHE_KEY = "cryptoscope:pair-options:v1"' in market
    assert "readTradingPairCache(cacheKey)" in market
    assert "writeTradingPairCache(cacheKey, applied)" in market
    assert 'symbol: currentSymbol || "BTCUSDT"' in market
    assert "Saved trading pairs and the selected asset were kept available." in market
    assert "Could not load pairs. Check the connection and retry." not in market


def test_trade_plan_exposes_market_basis_and_activation_conditions():
    analysis_page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    styles = CSS.read_text(encoding="utf-8")
    for token in ("plan-last-close", "plan-swing-low", "plan-swing-high", "plan-atr", "trade-plan-conditions"):
        assert f'id="{token}"' in analysis_page
    assert "plan.activation_conditions" in analysis
    assert "plan.last_close" in analysis
    assert '"#trade-plan-conditions-title": "شروط التفعيل"' in language
    assert ".trade-plan-activation" in styles


def test_market_news_stale_cache_and_strategy_profile_context_are_visible():
    app = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    engine = (ROOT / "app" / "strategy_engine.py").read_text(encoding="utf-8")
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert '"updated_at": 0.0' in app
    assert '"fallback": "stale_cache"' in app
    assert 'data.stale' in dashboard
    assert '5 * 60 * 1000' in dashboard
    for key in ("trend_fast", "trend_slow", "momentum_lookback", "structure_lookback", "volume_lookback", "atr_lookback"):
        assert key in engine
    assert 'item.risk?.[key]' in analysis
    assert 'volume_ratio' in analysis
