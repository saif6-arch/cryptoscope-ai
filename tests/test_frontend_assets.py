"""Static integration checks for the production frontend assets."""
from html.parser import HTMLParser
from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess
import sys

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


def test_sidebar_links_are_owned_by_one_canonical_renderer():
    nav = (ROOT / "static" / "js" / "shared" / "sidebar-parity.js").read_text(encoding="utf-8")
    router = (ROOT / "static" / "page-router.js").read_text(encoding="utf-8")
    expected = {
        "/dashboard", "/analysis", "/global-market", "/scanner",
        "/opportunities", "/market-breadth", "/signals", "/derivatives",
        "/alerts", "/portfolio", "/strategy-lab", "/workspace",
        "/major-coins", "/altcoin-intelligence", "/news-narratives",
        "/ai-research", "/risk-calculator", "/paper-trading",
        "/watchlists", "/settings", "/start", "/daily-brief",
    }
    rendered = set(re.findall(r'\["(/[^"]+)",', nav))
    assert rendered == expected
    assert nav.count('["/') == 22
    assert nav.index('["/dashboard","Market Overview"') < nav.index('["/start","Start Here"') < nav.index('["/analysis","Asset Intelligence"')
    assert "sourceAside" not in router and "aside.innerHTML" not in router


def test_canonical_sidebar_loads_before_the_app_module_loader():
    middleware = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert "Load the canonical sidebar renderer before the app module loader." in middleware
    assert "app_script.start()" in middleware
    assert 'manifest.get("assets", {}).get("js/shared/sidebar-parity.js", {}).get("url")' in middleware


def test_main_and_strategy_lab_use_the_same_versioned_stylesheet():
    index = INDEX.read_text(encoding="utf-8")
    strategy = STRATEGY.read_text(encoding="utf-8")
    assert "/static/style.css" in index and "/static/style.css?v=" not in index
    assert "/static/style.css" in strategy and "/static/style.css?v=" not in strategy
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
    portfolio_css = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    assert "@media(max-width:480px){.portfolio-holding" in portfolio_css
    loader = APP.read_text(encoding="utf-8")
    assert "pageModules" in loader and "shared/core.js" in loader
    assert "pages/market-intelligence.js" in loader
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in loader
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        assert "/static/app.js" in source
        assert "/static/app.js?v=" not in source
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


def test_dashboard_analysis_toolbar_uses_two_ordered_columns_at_all_breakpoints():
    dashboard = (ROOT / "static" / "pages" / "dashboard.html").read_text(encoding="utf-8")
    css = CSS.read_text(encoding="utf-8")
    toolbar = re.search(
        r'<section class="market-toolbar panel"[^>]*>(.*?)</section>',
        dashboard,
        re.S,
    )
    assert toolbar
    markup = toolbar.group(1)
    ordered_ids = ("pair-search", "symbol", "interval", "market", "exchange", "strategy", "go")
    positions = [markup.index(f'id="{control_id}"') for control_id in ordered_ids]
    assert positions == sorted(positions)
    assert ('<span>SEARCH PAIRS (OPTIONAL)</span>' in markup or '<span>ابحث عن زوج (اختياري)</span>' in markup)
    assert "grid-template-columns: repeat(2, minmax(0, 1fr));" in css
    assert "align-items: start;" in css
    assert "grid-column: 1 / -1;" in css
    assert "height: auto;" in css
    assert "min-width: 0;" in css
    toolbar_rules = css[css.rfind("/* Market toolbar: page-scoped")]
    assert "align-items: end" not in toolbar_rules
    assert "flex-direction: column" not in toolbar_rules
    assert "grid-template-columns: minmax(0, 1fr);" not in toolbar_rules


def test_mobile_navigation_toggle_is_at_logical_header_start_on_every_page():
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        header = re.search(r'<header class="topbar">(.*?)</header>', source, re.S)
        assert header, page.name
        markup = header.group(1)
        toggle = markup.index('id="mobile-nav-toggle"')
        heading = markup.index('class="topbar-heading"')
        utilities = markup.index('class="topbar-right"')
        assert toggle < heading < utilities, page.name
        assert markup.count('id="mobile-nav-toggle"') == 1, page.name

    css = CSS.read_text(encoding="utf-8")
    assert "grid-template-columns: auto minmax(0, 1fr) auto !important;" in css
    assert ".topbar > .mobile-nav-toggle" in css
    assert "flex-wrap: nowrap !important;" in css


def test_sidebar_selection_closes_drawer_and_pair_status_does_not_expand_toolbar_row():
    nav = (ROOT / "static" / "js" / "shared" / "mobile-nav.js").read_text(encoding="utf-8")
    css = CSS.read_text(encoding="utf-8")
    assert 'sidebar.addEventListener("click"' in nav
    assert 'event.target.closest(\'button, [role="tab"], [data-sidebar-action]\')' in nav
    assert 'window.matchMedia("(max-width: 1100px)")' in nav
    assert ".market-toolbar .pair-picker-status {position:absolute;" in css



def test_market_toolbar_is_only_visible_on_overview_and_asset_analysis():
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        toolbar = re.search(r'<section([^>]*)class="market-toolbar panel"[^>]*>', source)
        assert toolbar, page.name
        page_name = re.search(r'data-page="([^"]+)"', source).group(1)
        if page_name in {"dashboard", "analysis"}:
            assert "hidden" not in toolbar.group(1), page.name
            assert source.index('class="market-toolbar panel"') < source.index('class="page-content"')
        else:
            assert "hidden" in toolbar.group(1), page.name


def test_market_toolbar_matches_reference_two_column_layout_in_desktop_mode():
    css = CSS.read_text(encoding="utf-8")
    canonical = css[css.index("/* Restored standalone toolbar row"): ]
    assert "grid-template-columns: repeat(2, minmax(0, 1fr)) !important" in canonical
    assert "grid-auto-flow: row !important" in canonical
    assert "grid-column: 1 / -1 !important" in canonical
    assert ".main-content > .market-toolbar" in canonical
    assert ".main-content > #asset-analysis-toolbar" in canonical


def test_watchlist_renderer_and_live_polling_force_two_decimals_and_direction_arrows():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    polling = (ROOT / "static" / "js" / "shared" / "numeric-polling.js").read_text(encoding="utf-8")
    assert 'Number(item.change24h).toFixed(2)' in analysis
    assert 'changeValue.dataset.decimals = "2"' in analysis
    assert 'changeValue.dataset.showSign = "true"' in analysis
    assert 'arrow.textContent = arrowDirection === "positive" ? "↗" : arrowDirection === "negative" ? "↘" : "→"' in analysis
    assert "button.append(heading, price, footer)" in analysis
    assert "change.append(arrow, changeValue)" in analysis
    assert "heading.append(identity, arrow)" in analysis
    assert "change.append(changeValue)" in analysis
    assert "change.append(arrow, changeValue)" not in analysis
    assert "scaled.toFixed(2)" in polling
    assert "Reference watchlist finish" in CSS.read_text(encoding="utf-8")
    assert "#six-assets-grid .six-asset-price bdi" in CSS.read_text(encoding="utf-8")
    assert "color: #f8fafc !important" in CSS.read_text(encoding="utf-8")
    assert "font-weight: 750 !important" in CSS.read_text(encoding="utf-8")
    assert "font-variant-numeric: tabular-nums lining-nums !important" in CSS.read_text(encoding="utf-8")
    assert 'arrow.textContent = sign === "positive" ? "↗" : sign === "negative" ? "↘" : "→"' in polling

def test_platform_semantic_colors_and_equal_column_portfolio_form():
    css = CSS.read_text(encoding="utf-8")
    assert "--market-positive: #22c55e" in css
    assert "--market-negative: #ef4444" in css
    for token in (".positive,", ".negative,", ".portfolio-positive,", ".portfolio-negative,"):
        assert token in css
    assert ".portfolio-form {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));" in css
    assert ".portfolio-form #portfolio-add {\n  grid-column: 1 / -1;" in css
    assert ".page-content[data-page=\"dashboard\"] > :is(.market-toolbar)" in css


def test_arabic_market_labels_and_live_opportunity_status_are_complete():
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    ui = (ROOT / "static" / "js" / "shared" / "language-ui.js").read_text(encoding="utf-8")
    assert '"Waiting for data": "بانتظار البيانات"' in language
    assert '"Support": "دعم"' in language
    assert '"Resistance": "مقاومة"' in language
    assert "أضف أول مركز افتراضي للبدء" in ui
    assert 'if (node.textContent.trim().toUpperCase() === "STATUS")' in ui
    assert '"الحالة"' in ui


def test_chart_and_scanner_requests_have_bounded_failure_states():
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'url.includes("/api/market-universe") ? 30000 : 12000' in core
    assert "window.setTimeout(() => {" in core
    assert "timedOut = true" in core
    assert "controller.abort();" in core
    assert "window.clearTimeout(requestTimeout)" in core
    assert "Candlestick data is unavailable for this pair and timeframe." in analysis
    assert "تعذر إكمال الفحص" not in analysis
    assert "failureNote = failed > 0" in analysis
    assert 'Array.isArray(data.items) ? data.items : []' in analysis


def test_frontend_asset_cache_keys_are_bumped_consistently():
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        assert "/static/style.css" in source and "/static/style.css?v=" not in source
        assert "/static/app.js" in source and "/static/app.js?v=" not in source
    loader = APP.read_text(encoding="utf-8")
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in loader
    assert "assetManifest?.assets" in loader
    assert "moduleVersion" not in loader

def test_market_intelligence_uses_existing_request_sequence_without_redeclaring_it():
    market_intelligence = (ROOT / "static" / "js" / "pages" / "market-intelligence.js").read_text(encoding="utf-8")
    assert "let derivativesRequestSequence" not in market_intelligence
    assert "new AbortController()" in market_intelligence
    assert "renderFundingNext" in market_intelligence
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "available directional modules disagree." in analysis
    assert "conflictText=ar?translateConfluenceTerm(e.text):e.text" in analysis


def test_live_radar_and_evidence_endpoint_are_wired_to_real_market_data():
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    scanner = (ROOT / "static" / "pages" / "scanner.html").read_text(encoding="utf-8")
    opportunities = (ROOT / "static" / "pages" / "opportunities.html").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert '@app.get("/api/evidence-intelligence"' in main
    for field in ('"price": price', '"change24h":', '"quote_volume_24h":', '"funding_rate":', '"evidence_summary":'):
        assert field in main
    assert 'id="scanner-market"' in scanner and 'id="scanner-exchange"' in scanner
    assert 'id="opportunity-market"' in opportunities and 'id="opportunity-radar-list"' in opportunities
    assert '/api/evidence-intelligence?' in analysis
    assert 'cryptoscope-last-analysis-context' in analysis




def test_deployed_asset_analysis_grid_and_global_market_default_count():
    analysis_page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    styles = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    market = (ROOT / "static" / "js" / "pages" / "market.js").read_text(encoding="utf-8")
    assert 'id="asset-analysis-toolbar"' in analysis_page
    assert 'class="field exchange-field"' in analysis_page
    assert 'class="field market-field"' in analysis_page
    assert 'class="field timeframe-field"' in analysis_page
    assert 'grid-template-columns: repeat(2, minmax(0, 1fr)) !important' in styles
    assert '"exchange market"' in styles and '"timeframe strategy"' in styles
    assert "items.slice(0, 25)" in market and "available <= 25" in market


def test_deployed_signal_ring_and_orderbook_directional_colors():
    styles = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    market_intelligence = (ROOT / "static" / "js" / "pages" / "market-intelligence.js").read_text(encoding="utf-8")
    assert "conic-gradient(" in styles and 'data-bias="Bullish"' in styles and 'data-bias="Bearish"' in styles
    assert "#bid-depth-bar { background: #22c55e" in styles
    assert "#ask-depth-bar { background: #ef4444" in styles
    assert 'depthTrack.dataset.bias = imbalance > 0.02 ? "positive"' in market_intelligence
    assert 'ring.dataset.bias = model.direction || "Neutral"' in analysis


def test_asset_analysis_toolbar_remains_two_columns_at_mobile_widths():
    css = CSS.read_text(encoding="utf-8")
    for token in ('"symbol pair-search"', '"exchange market"', '"timeframe strategy"', '"analyze analyze"',
                  "grid-template-columns: repeat(2, minmax(0, 1fr));", "align-items: start;", "gap: 12px;",
                  "grid-column: 1 / -1"):
        assert token in css, token
    assert '#asset-analysis-toolbar{grid-template-columns:repeat(2,minmax(0,1fr))}' in css
    assert '@media(max-width:390px){.page-content[data-page="analysis"]>.market-toolbar{grid-template-columns:minmax(0,1fr)}}' not in css


def test_theme_controller_and_chart_palettes_are_wired():
    app = APP.read_text(encoding="utf-8")
    theme = (ROOT / "static" / "js" / "shared" / "theme.js").read_text(encoding="utf-8")
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    css = CSS.read_text(encoding="utf-8")
    assert '"shared/theme.js"' in app
    for token in ('"auto"', '"light"', '"dark"', 'localStorage.setItem', 'prefers-color-scheme: dark', 'data-theme'):
        assert token in theme, token
    assert 'addEventListener("change", onSystemChange)' in theme
    assert ':root[data-theme="light"]' in css
    for token in ("--chart-bg", "--chart-text", "--chart-grid", "--chart-up", "--chart-down", "--chart-ema20", "--chart-ema50"):
        assert token in css and token in core, token
    assert 'cryptoscope:theme-change' in core


def test_standalone_strategy_lab_loads_the_shared_theme_controller():
    standalone = (ROOT / "static" / "strategy-lab.html").read_text(encoding="utf-8")
    assert "/static/js/shared/theme.js" in standalone
    assert "/static/js/shared/theme.js?v=" not in standalone

def test_trade_plan_renders_active_and_watchlist_confidence_states():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    styles = CSS.read_text(encoding="utf-8")
    assert 'active_signal:"إشارة نشطة"' in analysis
    assert 'watchlist_candidate:"بانتظار التأكيد · غير مكتمل الشروط"' in analysis
    assert 'setDirectionalNumber("plan-confidence"' in analysis
    assert 'node.dir = ar ? "rtl" : "ltr"' in analysis
    assert 'numeric.dir = "ltr"' in analysis
    assert 'numeric.style.unicodeBidi = "isolate"' in analysis
    assert 'id="plan-confidence"' in page
    assert '.trade-plan-status[data-state="watchlist_candidate"]' in styles


def test_indicator_settings_have_complete_labels_and_balanced_rows():
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    styles = CSS.read_text(encoding="utf-8")
    for label in ("EMA 20", "EMA 50", "EMA 200", "SMA", "RSI", "Bollinger", "ATR", "MACD", "Stochastic"):
        assert label in page
    assert 'data-param="stoch-k"' in page and 'id="stochastic-toggle"' in page
    assert ".indicator-setting-row>.indicator-name{flex:0 0 132px" in styles
    assert ".chart-indicator-settings{display:flex;flex-direction:column" in styles


def test_trade_plan_uses_readable_prices_and_specific_arabic_statuses():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'watchlist_candidate:"بانتظار التأكيد · غير مكتمل الشروط"' in analysis
    assert "formatPlanPrice(plan.entry_low)" in analysis
    assert "formatPlanPrice(plan.stop_loss)" in analysis
    assert "تحقق من شرط التفعيل قبل اعتبار الإعداد جاهزًا" not in analysis
    assert "At least 30 completed candles, a positive close and a valid ATR are required." in analysis


def test_dashboard_mobile_strategy_grid_and_indicator_drawer_fit_small_viewports():
    dashboard = (ROOT / "static" / "pages" / "dashboard.html").read_text(encoding="utf-8")
    css = CSS.read_text(encoding="utf-8")
    strategy = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'id="strategy-cards" class="strategy-grid"' in dashboard
    assert 'id="chart-indicator-settings"' in dashboard
    assert "root.before(meta);" not in strategy
    assert "strategy-source-meta" not in strategy
    assert "trade-plan-source" in strategy and "trade-plan-updated" in strategy
    assert '.page-content[data-page="dashboard"] .chart-indicator-settings' in css
    assert '.page-content[data-page="dashboard"] .indicator-setting-row' in css
    assert "@media (max-width: 900px)" in css
    assert '.page-content[data-page="dashboard"] .strategy-grid' in css
    assert "grid-template-columns: minmax(0, 1fr) !important;" in css
    assert "/static/style.css" in dashboard and "/static/style.css?v=" not in dashboard
    assert "/static/app.js" in dashboard and "/static/app.js?v=" not in dashboard

def test_indicator_settings_close_on_outside_click_escape_and_cancel():
    dashboard = (ROOT / "static" / "pages" / "dashboard.html").read_text(encoding="utf-8")
    analysis_page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    language = (ROOT / "static" / "js" / "shared" / "language-ui.js").read_text(encoding="utf-8")
    css = CSS.read_text(encoding="utf-8")
    for page in (dashboard, analysis_page):
        assert 'data-indicator-menu-close' in page
        assert 'Cancel / إلغاء' in page
    assert 'menu.open&&!menu.contains(event.target)' in core
    assert 'event.key==="Escape"&&menu.open' in core
    assert 'menu.open=false' in core
    assert 'indicatorClose.textContent = ar ? "إلغاء" : "Cancel"' in language
    assert '.indicator-settings-actions{display:flex;justify-content:flex-end;' in css


def test_stochastic_works_in_builtin_chart_fallback_and_uses_visible_oscillator_scale():
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    assert "function calculateStochastic(candles,kPeriod=14,dPeriod=3)" in core
    assert "fallbackStochasticK" in core and "fallbackStochasticD" in core
    assert "function drawFallbackStochasticPane()" in core
    assert "stochastic:[stochasticSeries(0),stochasticSeries(1)]" in core
    assert "rsiChart.priceScale(key).applyOptions({visible,scaleMargins:{top:0.08,bottom:0.08}})" in core


def test_strategy_assessment_is_requested_only_when_its_panel_is_near_viewport():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    assert 'include_strategy: hasDeferredStrategyPanel ? "false" : "true"' in analysis
    assert '"/api/strategy-analysis?' in dashboard or '`/api/strategy-analysis?${query}`' in dashboard
    assert "loadDashboardStrategyAnalysis" in analysis
    assert "new IntersectionObserver" in dashboard


def test_workspace_rtl_metrics_and_scanner_settled_results_are_isolated():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    portfolio = (ROOT / "static" / "js" / "pages" / "portfolio.js").read_text(encoding="utf-8")
    styles = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert "إشارات غير كافية" in analysis
    assert '"usd notional"' not in analysis.lower()
    assert "failureNote = failed > 0" in analysis
    assert "return_exceptions=True" in main
    assert "setLtrMetricValue(byId(\"breadth-advancing\")" in (ROOT / "static" / "js" / "pages" / "market-intelligence.js").read_text(encoding="utf-8")
    assert "text.split(/([+\\-−]?\\d" in analysis
    assert 'node.dir = "ltr"' in alerts and 'alertSymbolNode' in alerts and 'whitespace-nowrap' in alerts
    assert 'money.dir="ltr"' in portfolio and 'whitespace-nowrap' in portfolio
    assert 'current.dir = "ltr"' in portfolio and 'pnlMoney.dir = "ltr"' in portfolio
    assert '.unified-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))' in styles


def test_workspace_swr_cache_parallel_loading_and_source_badges_are_wired():
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    loader = APP.read_text(encoding="utf-8")
    bootstrap = (ROOT / "static" / "js" / "shared" / "bootstrap.js").read_text(encoding="utf-8")
    intelligence = (ROOT / "static" / "js" / "pages" / "market-intelligence.js").read_text(encoding="utf-8")
    portfolio = (ROOT / "static" / "js" / "pages" / "portfolio.js").read_text(encoding="utf-8")
    css = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    assert "API_CACHE_PREFIX" in core and "API_CACHE_MAX_AGE" in core
    assert "window.localStorage.setItem(storageKey, serialized)" in core
    assert "window.sessionStorage.setItem(storageKey, serialized)" in core
    assert 'cryptoscope:api-refreshed' in core and "getApiCacheInfo" in core
    assert "await Promise.all(files.map(load))" in loader and "script.async = false" in loader
    assert '["pointerenter", "focus", "touchstart"]' in loader
    assert 'setSourceFallbackBadge' in intelligence
    assert 'Promise.allSettled([refreshDerivatives(), refreshOrderBook()])' in intelligence
    assert 'cryptoscope:api-refreshed' in bootstrap
    assert "window.sessionStorage.setItem(PORTFOLIO_STORAGE_KEY" in portfolio
    assert "readPortfolioHoldings()" in portfolio
    assert "installNumericRtlIsolation" in core and "new MutationObserver" in core
    language_ui = (ROOT / "static" / "js" / "shared" / "language-ui.js").read_text(encoding="utf-8")
    assert "try { localStorage.setItem(\"cryptoscope-language\", lang); } catch {}" in language_ui
    assert "pruneApiCacheStorage" in core
    assert ".professional-workspace-shell .derivatives-metrics .metric-card h3{font-size:clamp(11px,.88vw,12px)" in css
    assert 'value.dir = "ltr"' in core and '"whitespace-nowrap"' in core



def test_scanner_reports_real_endpoint_failures_and_restores_last_valid_rows():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    assert "SCANNER_SNAPSHOT_STORAGE_KEY" in analysis
    assert "persistScannerSnapshot(snapshotIdentity, validItems)" in analysis
    assert "restoreScannerSnapshot(snapshotIdentity)" in analysis
    assert "error?.message" in analysis
    assert "retryableStatuses" in core
    assert "Refresh unavailable; keeping the last displayed pairs." in analysis
    assert "No new valid rows; keeping the last valid scanner results." in analysis
    assert "requestTimedOut" in analysis

def test_empty_cloud_portfolio_cannot_replace_local_holdings_and_source_exchange_is_explicit():
    account = (ROOT / "static" / "js" / "shared" / "account-ui.js").read_text(encoding="utf-8")
    portfolio = (ROOT / "static" / "js" / "pages" / "portfolio.js").read_text(encoding="utf-8")
    opportunities = (ROOT / "static" / "js" / "pages" / "opportunities.js").read_text(encoding="utf-8")
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert "remotePortfolio.length === 0 && localPortfolio?.length" in account
    assert "recoveredLocal" in portfolio and "if (!next.length && portfolioHoldings.length)" in portfolio
    assert "source_exchange" in main
    assert "item.source_exchange || item.exchange" in opportunities


def test_workspace_prefetches_technical_and_context_feeds_on_direct_entry():
    loader = APP.read_text(encoding="utf-8")
    assert "`/api/analyze?${analysis}`" in loader
    assert "`/api/evidence-intelligence?${evidence}`" in loader
    assert 'routeDataUrls("/workspace")' in loader
    assert "schedulePrefetch(url)" in loader



def test_opportunity_radar_has_okx_fallback_swr_and_rtl_guards():
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    opportunities = (ROOT / "static" / "js" / "pages" / "opportunities.js").read_text(encoding="utf-8")
    html = (ROOT / "static" / "pages" / "opportunities.html").read_text(encoding="utf-8")
    account = (ROOT / "static" / "js" / "shared" / "account-ui.js").read_text(encoding="utf-8")
    portfolio = (ROOT / "static" / "js" / "pages" / "portfolio.js").read_text(encoding="utf-8")
    assert '@app.get("/api/opportunity", tags=["market intelligence"])' in backend
    assert 'fallback_order = ("bybit", "okx") if exchange == "binance" else ("binance",)' in backend
    assert 'analyze_symbol_for_provider(symbol, fallback_exchange)' in backend
    assert 'fetchJson(radarUrl, { ttlMs: 15000 })' in opportunities
    assert "Provider refresh failed" in opportunities
    assert 'cell.dir = "ltr"' in opportunities
    assert 'id="opportunity-source-label"' in html
    assert "remotePortfolio.length === 0 && localPortfolio?.length" in account
    assert "window.localStorage.setItem(PORTFOLIO_STORAGE_KEY, preserved)" in portfolio


def test_market_compatibility_uses_cached_swr_and_starts_before_primary_analysis():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "function loadMarketCompatibility(context = null)" in analysis
    assert "fetchJsonCached(url, 5000)" in analysis
    assert 'path === "/api/evidence-intelligence"' in analysis
    start = analysis.index("loadMarketCompatibility({ symbol, interval, market, exchange })")
    primary = analysis.index("const analysisPromise = fetchJsonCached")
    assert start < primary

def test_workspace_back_link_and_portfolio_pair_picker_use_live_market_universe():
    workspace = (ROOT / "static" / "pages" / "workspace.html").read_text(encoding="utf-8")
    portfolio_html = (ROOT / "static" / "pages" / "portfolio.html").read_text(encoding="utf-8")
    portfolio = (ROOT / "static" / "js" / "pages" / "portfolio.js").read_text(encoding="utf-8")
    smoke = (ROOT / "tests" / "live_browser_smoke.py").read_text(encoding="utf-8")
    assert 'class="workspace-back-button" href="/dashboard"' in workspace
    assert 'id="portfolio-pair-options"' in portfolio_html
    assert 'id="portfolio-pairs-status"' in portfolio_html
    assert 'page_size: "100"' in portfolio
    assert "loadPortfolioAvailablePairs();" in portfolio
    assert "workspace_back_navigation" in smoke
    assert "pair_count <= 2" in smoke

def test_scanner_retries_only_failed_symbols_and_classifies_provider_errors():
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'symbols: str = ""' in backend
    assert "requested_symbols" in backend
    assert "classify_scan_failure" in backend
    assert '"rate_limit"' in backend and '"timeout"' in backend
    assert "Retry only failed symbols" in analysis
    assert 'symbols: retrySymbols.join(",")' in analysis
    assert "new Map(scannerItems.filter" in analysis
    assert "failureSummary" in analysis

def test_new_active_alert_is_verified_after_reload_in_browser_smoke():
    smoke = (ROOT / "tests" / "live_browser_smoke.py").read_text(encoding="utf-8")
    assert 'page.locator("#alert-type").select_option("bullish")' in smoke
    assert "new_alert_reload_check" in smoke
    assert "stored_after_reload" in smoke and "visible_count" in smoke
    assert "=== 'Spot · Active'" in smoke
    assert 'PAGES = ("analysis", "alerts"' in smoke
    assert 'Path("test-reports/alerts-reload-check.json")' in smoke


def test_scanner_preserves_initial_failure_causes_after_retry():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert "const initialFailureRows = failedRows.slice()" in analysis
    assert "initial causes:" in analysis
    assert 'type(exc).__name__ + ": " + str(exc)' in backend
    assert '"ratelimit" in message' in backend

def test_smart_alerts_localization_notification_state_and_storage_safety():
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    html = (ROOT / "static" / "pages" / "alerts.html").read_text(encoding="utf-8")
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    assert 'id="alert-symbol"' in html and 'dir="ltr"' in html
    assert 'node.dir = "ltr"' in alerts and 'count.dir = "ltr"' not in alerts
    assert "function applyAlertLanguage(lang)" in language
    assert "وصول توافق السوق أو الزوج إلى حد معين" in language
    assert 'default:"غير مفعّلة"' in alerts
    assert 'denied:"مرفوضة من إعدادات المتصفح"' in alerts
    assert "if (!saveAlerts())" in alerts and "if (!saveAlertEvents())" in alerts


def test_trade_plan_uses_atr_bounded_levels_live_funding_and_synced_countdown():
    engine = (ROOT / "app" / "analysis_engine.py").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    assert "stop = support - 0.10 * atr" in engine
    assert "stop = resistance + 0.10 * atr" in engine
    assert "stop < support < entry < resistance < target1 < target2" in engine
    assert "stop > resistance > entry > support > target1 > target2" in engine
    assert "validateTradePlanGeometry" in analysis
    assert "trade-plan activation bands are 48–68 bullish and 32–52 bearish" in engine
    assert 'apiUrl("/api/live-evidence?" + query)' in analysis
    assert 'kind:"funding"' in analysis
    assert "await refreshTradePlan();" in analysis and "scheduleTradePlanRefresh();" in analysis
    assert 'value.dir = "ltr"' in analysis
    assert "لا يوجد عقد دائم مدرج لهذا الزوج" in analysis
    assert "Crowding Alert" not in page
    assert "TP1" not in page and "SL</span>" not in page


def test_trade_plan_countdown_is_anchored_to_last_successful_update_and_retries_on_failure():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "tradePlanLastUpdatedAt = snapshotAsOf * 1000" in analysis
    assert "return 20000;" in analysis and "tradePlanNextRefreshAt = Date.now() + tradePlanRefreshInterval(interval)" in analysis
    assert "tradePlanRefreshFailed" in analysis and "Math.min(30000" in analysis and "tradePlanNextRefreshAt = Date.now() + retryDelay" in analysis
    assert '"ERROR · retry in: "' in analysis
    assert '"OUTDATED · retry in: "' in analysis


def test_trade_plan_crowding_relocalizes_when_language_changes():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'document.addEventListener("cryptoscope:language-changed"' in analysis
    assert 'ar ? " · بديل" : " · FALLBACK"' in analysis


def test_crowding_uses_okx_direction_instead_of_trade_plan_fallback_direction():
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "async def _okx_direction_snapshot" in main
    assert 'for provider in ("binance", "bybit", "okx")' in main
    assert 'interval: str = "1h"' in main
    assert 'data?.direction?.trend' in analysis
    assert 'new URLSearchParams({symbol, market, interval, kind:"funding"})' in analysis
    assert 'node.dataset.directionSource = directionProvider.toLowerCase()' in analysis


def test_analysis_cache_version_tracks_okx_direction_and_trade_geometry():
    loader = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in loader
    assert "assetManifest?.assets" in loader
    assert "/static/app.js" in page and "/static/app.js?v=" not in page

def test_every_html_entrypoint_uses_the_current_shared_module_loader():
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        assert "/static/app.js" in source, page.name
        assert "/static/app.js?v=" not in source, page.name
    assert "/static/app.js?v=" not in INDEX.read_text(encoding="utf-8")

def test_trade_plan_uses_selected_exchange_source_timestamp_and_explicit_waiting_badge():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    engine = (ROOT / "app" / "analysis_engine.py").read_text(encoding="utf-8")
    assert 'new URLSearchParams({symbol, interval, market, exchange})' in analysis
    assert 'tradePlanTimestampBasis = data.timestamp_basis || "exchange"' in analysis
    assert 'setTradePlanHeader(incomingValid || confirmedExpired || safeNoSetup ? tradePlanFreshnessState : "error"' in analysis
    assert 'const safeNoSetup = ["no_setup", "insufficient_data"].includes(String(incoming.status || "").toLowerCase())' in analysis
    assert 'Math.abs(values[0] - values[2]) > 4 * atr' in analysis
    assert 'formatTradePlanTimestamp(epochSeconds)' in analysis
    assert 'Awaiting confirmation · conditions incomplete' in analysis
    assert 'بانتظار التأكيد · غير مكتمل الشروط' in analysis
    assert 'const waitMs = Math.max(1000, tradePlanNextRefreshAt - Date.now())' in analysis
    assert 'activation_missing' in engine
    assert page.count('id="trade-plan"') == 1
    assert page.count('class="trade-plan-grid"') == 1
    for item in ("plan-stop", "plan-target-1", "plan-target-2"):
        assert page.count(f'id="{item}"') == 1



def test_market_universe_never_claims_fresh_without_provider_timestamp():
    market_tools = (ROOT / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    assert "const hasTimestamp=epochMillis(rawAsOf)!==null" in market_tools
    assert "const verified=hasTimestamp&&hasItems" in market_tools
    assert 'reason:"universe_snapshot_unavailable"' in market_tools


def test_performance_probe_checks_manifest_mapped_modules_not_route_count():
    probe = (ROOT / "tests" / "performance_probe.py").read_text(encoding="utf-8")
    assert "required_modules = [" in probe
    assert "missing_loaded = expected_analysis_assets.difference(loaded_hashed_assets)" in probe
    assert "Expected 22 content-hashed JavaScript assets" not in probe

def test_trade_plan_context_change_keeps_explicit_error_source_and_clears_old_levels():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'renderTradePlan({status:"error", direction:"Unknown"' in analysis
    assert 'Awaiting fresh snapshot' in analysis
    assert 'sourceNode.dataset.freshness = "error"' in analysis
    assert 'updatedNode.dataset.freshness = "error"' in analysis
    assert 'syncTradePlanTools(latestTradePlan)' in analysis


def test_asset_build_preserves_explicit_cache_busters():
    build = (ROOT / "scripts" / "build_assets.sh").read_text(encoding="utf-8")
    assert "20261223-performance1" not in build
    assert "for asset in (\"style.css\", \"app.js\", \"config.js\")" not in build


def test_deploy_verifies_analysis_engine_market_data_and_analysis_page_assets():
    workflow = (ROOT / ".github" / "workflows" / "deploy-enzonic-sftp.yml").read_text(encoding="utf-8")
    for path in ("app/analysis_engine.py", "app/market_data.py", "static/pages/analysis.html", "static/js/pages/analysis.js"):
        assert path in workflow


def test_analysis_page_uses_direct_no_store_response_without_query_cache_busting():
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert '@app.get("/analysis", include_in_schema=False)' in main
    assert 'return FileResponse(page_path, headers=HTML_NO_CACHE_HEADERS)' in main
    assert '"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"' in main
    assert 'query.get("_build")' not in main

def test_workspace_has_exactly_nine_canonical_trade_plan_keys_and_no_dropped_resistance():
    workspace = (ROOT / "static" / "pages" / "workspace.html").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    expected = ["direction", "entry-zone", "support", "resistance", "stop-loss", "tp1", "tp2", "risk-reward", "confidence"]
    assert 'id="trade-plan-canonical-grid"' in workspace
    assert [*re.findall(r'data-plan-key="([^"]+)"', workspace)] == expected
    assert workspace.count('id="plan-resistance"') == 1
    assert workspace.count('id="plan-entry"') == 1
    assert "values[1] <= values[2]" in analysis
    assert "values[1] >= values[2]" in analysis
    assert "plan.activation_missing" in analysis
    assert "Invalid plan: no valid ordered levels are available; execution levels are withheld." in analysis
    assert "INVALID_PLAN / NO_VALID_LEVELS" not in analysis


def test_analysis_numeric_values_are_isolated_and_strategy_components_use_100_point_scale():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'value.textContent = `${Math.max(0, Math.min(100, score))' in analysis
    assert '/100`' in analysis
    assert 'value.dir = "ltr"' in analysis
    assert 'atrValue.dir = "ltr"' in analysis
    assert 'split(/(-?\\d+(?:\\.\\d+)?%?)/g)' in analysis
    assert 'test(part)' in analysis
    assert 'tradePlanFreshnessState = staleFailure ? "stale" : (hasPreviousPlan ? "delayed" : "error")' in analysis
    assert 'source age exceeds 90s' in analysis
    assert 'live source unavailable' in analysis


def test_alerts_keep_local_storage_persistence_contract():
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    assert 'const ALERTS_STORAGE_KEY = "cryptoscope-smart-alerts"' in alerts
    assert 'function loadAlerts()' in alerts
    assert 'function saveAlerts()' in alerts
    assert 'localStorage.setItem(key, JSON.stringify(value))' in alerts
    assert 'const ALERT_MAX_AGE_MS = 90_000' in alerts

def test_trade_plan_live_header_is_not_overwritten_by_static_language_translation():
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert '"#trade-plan-source"' not in language
    assert '"#trade-plan-updated"' not in language
    assert '"#trade-plan-countdown"' not in language
    assert "function setTradePlanHeader(" in analysis
    assert 'if (byId("trade-plan")) startTradePlanAutoRefresh();' in analysis
    assert "tradePlanFreshnessState" in analysis
    assert "formatTradePlanTimestamp" in analysis


def test_all_deployed_frontend_assets_receive_a_new_cache_fingerprint():
    loader = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    builder = (ROOT / "scripts" / "build_hashed_assets.py").read_text(encoding="utf-8")
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in loader
    assert "assetManifest?.assets" in loader
    assert "/static/app.js" in analysis and "/static/app.js?v=" not in analysis
    assert "sha256" in builder

def test_alert_symbols_and_event_timestamps_are_isolated_and_normalized():
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    assert "function normalizeAlertSymbol(value)" in alerts
    assert "normalizeAlertSymbol(alert.symbol)" in alerts
    assert "function formatAlertTimestamp(value)" in alerts
    assert 'const time = item.detectedAt' in alerts
    assert 'appendField(ar ? "وقت الرصد: " : "Detected: ", formatAlertTimestamp(time))' in alerts

def test_live_test_target_browser_hard_reload_is_a_blocking_release_gate():
    workflow = (ROOT / ".github" / "workflows" / "live-diagnostics.yml").read_text(encoding="utf-8")
    marker = "Require live test target browser and Trading Plan hard-reload verification"
    assert marker in workflow
    section = workflow.split(marker, 1)[1].split("\n      - name:", 1)[0]
    assert "continue-on-error: true" not in section
    assert "CRYPTOSCOPE_BASE_URL: https://cryptoscope-ai-test.enzonic.dev" in section
    assert "test-reports/" in workflow
    browser = (ROOT / "tests" / "live_browser_smoke.py").read_text(encoding="utf-8")
    assert "trade-plan-after-hard-reload.png" in browser
    assert "trade-plan-stale-after-hard-reload.png" in browser
    assert "analysis_trade_plan_stale_check" in browser
    assert "analysis_trade_plan_hard_reload_check" in browser
    assert "livePlanValid" in browser and "failedPlanSafe" in browser
    assert 'report["page_navigation_failures"] or report["module_readiness_failures"]' in browser

def test_alerts_isolate_live_summary_timestamps_and_mixed_language_reasons():
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    assert "function alertReasonNode(reason)" in alerts
    assert "formatAlertTimestamp(liveResponseAt)" in alerts
    assert "appendField(ar ? \"آخر استجابة حية: \" : \"Last live response: \"" in alerts
    assert "summary.textContent = currentLanguage === \"ar\"" not in alerts

def test_trade_plan_missing_payload_is_reported_as_error_not_silent_waiting():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'if (!data?.plan) throw new Error("Trade Plan response is missing the plan object.")' in analysis

def test_trade_plan_translation_selectors_are_scoped_to_each_grid_shape():
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    assert '#trade-plan .trade-plan-grid:not(#trade-plan-canonical-grid) > div:nth-child(13) span' in language
    assert '#trade-plan-canonical-grid > div:nth-child(9) span' in language
    assert '".trade-plan-grid > div:nth-child(' not in language
    assert '#trade-plan-canonical-grid > div:nth-child(5) span": "وقف الخسارة"' in language
    assert '#trade-plan .trade-plan-grid:not(#trade-plan-canonical-grid) > div:nth-child(5) span": "متوسط المدى الحقيقي ATR"' in language


def test_analysis_plan_labels_no_longer_duplicate_workspace_labels():
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    workspace = (ROOT / "static" / "pages" / "workspace.html").read_text(encoding="utf-8")
    assert 'id="plan-atr"' in analysis and 'id="plan-stop"' in analysis
    assert 'id="trade-plan-canonical-grid"' in workspace
    assert '#trade-plan .trade-plan-grid:not(#trade-plan-canonical-grid)' in language
    assert '#trade-plan-canonical-grid > div:nth-child(9) span' in language

def test_trade_plan_stale_transition_labels_retained_levels_without_recursive_render():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    countdown = analysis.split("function updateTradePlanCountdown()", 1)[1].split("async function refreshTradePlanLivePrice()", 1)[0]
    assert "function clearTradePlanExecutionLevels()" in analysis
    assert "Keep the last validated levels visible as explicitly stale references." in countdown
    assert 'renderTradePlan({status:"stale_data"' not in countdown
    assert 'node.textContent = ar ? "بيانات قديمة · تجاوزت 90 ثانية؛ المستويات مرجعية فقط" : "STALE · older than 90s; levels are reference-only";' in countdown

def test_dedicated_trade_plan_source_is_the_only_analysis_page_renderer():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    assert 'if (!byId("trade-plan-source")) renderTradePlan(data.trade_plan);' in analysis
    assert 'if (!byId("trade-plan-source")) renderTradePlan(data.trade_plan);' in dashboard
    start = analysis.index("async function refreshTradePlanCrowding")
    end = analysis.index("function copyTradePlanSummary", start)
    crowding = analysis[start:end]
    assert 'renderTradePlan({status:"error"' not in crowding
    assert 'byId("trade-plan-source")' not in crowding
    assert "tradePlanRefreshFailed = true" not in crowding

def test_alert_ticker_normalization_is_exercised_after_persisted_reload():
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    live = (ROOT / "tests" / "live_browser_smoke.py").read_text(encoding="utf-8")
    assert "function normalizeAlertSymbol(value)" in alerts
    assert "alertValueNode(normalizeAlertSymbol(symbol))" in alerts
    assert 'stored_before_reload[0]["symbol"] = "BTCUSDTBTCUSDT"' in live
    assert "alert_ticker_normalization_check" in live
    assert "alerts-1366-ltr-ticker-normalized.png" in live

def test_alert_pair_scope_renders_the_symbol_only_once():
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    render = alerts.split("function renderAlerts()", 1)[1].split("function renderAlertEvents", 1)[0]
    assert render.count("alertSymbolNode(") == 1
    assert 'details.append(scopeBadge, document.createTextNode(" · "), title,' in render
    assert 'scopeBadge.textContent = currentLanguage === "ar" ? "الزوج المحدد" : "Pair scope";' in render


def test_platform_instant_swr_contract_is_installed_and_versioned():
    core=(ROOT/"static/js/shared/core.js").read_text(encoding="utf-8")
    app=(ROOT/"static/app.js").read_text(encoding="utf-8")
    assert "cryptoscope-api-swr-v3:" in core
    assert "new AbortController()" in core
    assert "abortApiContextRequests" in core
    assert "Stale market context response discarded" in core
    assert "function prefetchMarketContexts()" in core
    assert 'for(const exchange of ["binance"])' in core
    assert '"1h","4h"' in core
    assert "prefetchMarketContexts()" in app
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in app
    assert "API_CACHE_MAX_AGE = 8 * 60 * 1000" in core
    assert "ageMs > apiCacheTtl" in core
    assert "ageMs <= API_CACHE_MAX_AGE" in core
    assert "cryptoscope:api-refresh-failed" in core
    assert "markDataPaint()" in core


def test_scanner_requests_compact_opportunity_payload():
    analysis=(ROOT/"static/js/pages/analysis.js").read_text(encoding="utf-8")
    app=(ROOT/"static/app.js").read_text(encoding="utf-8")
    backend=(ROOT/"app/main.py").read_text(encoding="utf-8")
    assert 'compact:"true"' in analysis
    assert 'compact: "true"' in analysis
    assert 'compact: "true"' in app
    assert 'if compact:' in backend
    assert 'item.pop(field, None)' in backend


def test_trade_plan_has_one_atr_context_outside_execution_level_grid():
    html = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    assert html.count('id="plan-atr"') == 1
    atr_position = html.index('id="plan-atr"')
    grid_start = html.index('<div class="trade-plan-grid">')
    grid_end = html.index("</div>", grid_start)
    assert atr_position < grid_start or atr_position > grid_end
    for level in ("plan-entry", "plan-stop", "plan-target-1", "plan-target-2", "plan-risk-reward"):
        assert html.count(f'id="{level}"') == 1

def test_trade_plan_context_switch_keeps_explicit_error_source():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "Awaiting fresh snapshot" in analysis
    assert "updatedNode.dataset.freshness = \"error\"" in analysis

def test_alert_storage_schema_version_and_normalization():
    alerts = (ROOT / "static" / "js" / "pages" / "alerts.js").read_text(encoding="utf-8")
    assert 'cryptoscope-smart-alerts-schema-version' in alerts
    assert 'ALERTS_SCHEMA_VERSION = 2' in alerts
    assert 'symbol: normalizeAlertSymbol(alert.symbol || "BTCUSDT")' in alerts


def test_shared_market_context_cancels_stale_requests_and_uses_swr_prefetch():
    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "function abortApiContextRequests" in core
    assert "activeApiContextControllers.forEach(controller => controller.abort(reason))" in core
    assert "Stale market context response discarded" in core
    assert "Shared memory + browser-storage SWR cache" in core
    assert "window.localStorage.setItem(storageKey, serialized)" in core
    assert 'for(const exchange of ["binance"])' in core
    assert 'for(const interval of ["1h","4h"])' in core
    assert "scannerRequestController?.abort()" in analysis
    assert "activeTradePlanController?.abort()" in analysis


def test_live_browser_trade_plan_check_accepts_atr_outside_execution_grid():
    live = (ROOT / "tests" / "live_browser_smoke.py").read_text(encoding="utf-8")
    assert 'document.querySelector(".trade-plan-volatility span")' in live
    assert 'expectedLabels = arabic' in live
    assert 'atr:"ATR · سياق التذبذب"' in live
    assert 'safeNoSetup = state === "live" && levelsBlocked' in live
    assert '!document.getElementById("plan-atr")?.closest(".trade-plan-grid")' in live

def test_trade_plan_rtl_labels_have_real_dom_bindings_and_live_language_sync():
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    for label_id in ("direction","entry-zone","support","resistance","stop","tp1","tp2","risk-reward","confidence"):
        assert page.count(f'id="plan-label-{label_id}"') == 1
    assert "function syncTradePlanLabelsLanguage()" in analysis
    assert 'confidence: ar ? "ثقة الإعداد" : "Setup confidence"' in analysis
    assert "syncTradePlanLabelsLanguage();" in analysis.split("function syncTradePlanLivebarLanguage()", 1)[1].split("function renderTradePlan", 1)[0]


def test_trade_plan_rtl_labels_are_bound_to_the_trade_plan_not_confluence():
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    assert page.count('id="plan-label-direction"') == 1
    assert page.count('id="confluence-label-direction"') == 1
    for label_id in ("entry-zone","support","resistance","stop","tp1","tp2","risk-reward","confidence"):
        assert page.count(f'id="plan-label-{label_id}"') == 1

def test_live_arabic_trade_plan_assertion_uses_semantic_label_ids():
    live = (ROOT / "tests" / "live_browser_smoke.py").read_text(encoding="utf-8")
    assert 'confidence: document.getElementById("plan-label-confidence")?.textContent.trim()' in live
    assert 'target1: document.getElementById("plan-label-tp1")?.textContent.trim()' in live


def test_trade_plan_rtl_labels_have_unique_dom_bindings_and_localized_targets():
    page = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    live = (ROOT / "tests" / "live_browser_smoke.py").read_text(encoding="utf-8")
    assert page.count('id="plan-label-direction"') == 1
    assert page.count('id="confluence-label-direction"') == 1
    assert page.count('id="plan-label-confidence"') == 1
    assert 'set("plan-label-direction", labelsByLanguage.direction)' in analysis
    assert 'document.getElementById("plan-label-confidence")' in live
    assert 'document.getElementById("plan-label-tp1")' in live



def test_arabic_leakage_dictionary_and_radar_error_state_are_locked():
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    opportunities = (ROOT / "static" / "js" / "pages" / "opportunities.js").read_text(encoding="utf-8")
    for token in ("SIGNAL INTELLIGENCE", "No open signals loaded.", "History has not been loaded.",
                  "Breadth is calculated from active USDT pairs", "no_directional_setup", "not_ready"):
        assert token in language
    assert 'status.dataset.freshness = "error"' in opportunities
    assert "SOURCE ERROR" not in opportunities
    assert "Opportunity data is temporarily unavailable" in opportunities

def test_bearish_spot_alignment_never_generates_long_levels():
    engine = (ROOT / "app" / "analysis_engine.py").read_text(encoding="utf-8")
    assert "Spot trading does not support short execution; bearish EMA alignment blocks long levels." in engine
    assert "Price and EMA20/EMA50/EMA200 are not aligned; wait for a confirmed directional setup." in engine


def test_quality_cache_generation_is_shared_by_loader_and_html():
    loader = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in loader
    assert "assetManifest?.assets" in loader
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        assert "/static/app.js" in source and "/static/app.js?v=" not in source
    assert "/static/app.js?v=" not in INDEX.read_text(encoding="utf-8")

def test_light_theme_contrast_and_touch_header_regressions_are_locked():
    css = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
    account = (ROOT / "static" / "js" / "shared" / "account-ui.js").read_text(encoding="utf-8")
    mobile = (ROOT / "static" / "js" / "shared" / "mobile-nav.js").read_text(encoding="utf-8")
    app = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in app
    for selector in ("#indicators dd", ".market-news-item", ".unified-metrics>div",
                     ".unified-evidence-list>div", ".market-confluence-facts>div",
                     ".orderbook-block", ".professional-workspace-shell"):
        assert selector in css
    assert "min-height:44px" in css and "min-width:44px" in css
    assert "white-space:nowrap!important" in css
    assert "word-break:keep-all!important" in css
    assert "--muted:#526078" in css
    assert "renderTrigger(currentUser" in account
    assert "toggle.innerHTML" in mobile


def test_watchlist_prices_remain_visible_in_light_theme():
    css = CSS.read_text(encoding="utf-8")
    assert ':root[data-theme="light"] .six-asset-price { color: var(--strong) !important; }' in css
    assert ':root[data-theme="light"] .price-card h3 { color: var(--accent) !important; }' in css
    assert '.six-asset-price{color:#FFFFFF!important}' in css



def test_sidebar_parity_bundle_is_versioned_accessible_and_explicit_about_unavailable_feeds():
    middleware=(ROOT/"app/main.py").read_text(encoding="utf-8")
    nav=(ROOT/"static/js/shared/sidebar-parity.js").read_text(encoding="utf-8")
    module=(ROOT/"static/js/pages/market-tools.js").read_text(encoding="utf-8")
    page=(ROOT/"static/market-tools.html").read_text(encoding="utf-8")
    assert 'js/shared/sidebar-parity.js' in middleware
    assert 'manifest.get("assets", {})' in middleware
    expected_routes = (
        '"/dashboard"', '"/analysis"', '"/global-market"', '"/scanner"',
        '"/opportunities"', '"/market-breadth"', '"/signals"', '"/derivatives"',
        '"/alerts"', '"/portfolio"', '"/strategy-lab"', '"/workspace"',
        '"/major-coins"', '"/altcoin-intelligence"', '"/news-narratives"', '"/ai-research"',
        '"/risk-calculator"', '"/paper-trading"', '"/watchlists"', '"/settings"', '"/start"', '"/daily-brief"',
    )
    for route in expected_routes:
        assert route in nav, route
    assert 'en:"WORKSPACE",ar:"مساحة العمل"' in nav
    assert 'en:"ADVANCED INTELLIGENCE",ar:"الذكاء المتقدم"' in nav
    assert 'en:"MARKET INTELLIGENCE",ar:"استخبارات السوق"' in nav
    assert 'en:"TRADING TOOLS",ar:"أدوات التداول"' in nav
    assert 'en:"PERSONAL TOOLS",ar:"الأدوات الشخصية"' in nav
    assert '["/start","Start Here","ابدأ من هنا","➜"]' in nav
    assert nav.index('["/dashboard","Market Overview"') < nav.index('["/start","Start Here"') < nav.index('["/analysis","Asset Intelligence"')
    assert 'en:"GETTING STARTED",ar:"البدء والاستخدام"' not in nav
    for removed in (
        "الفئات", "أبحاث الذكاء الاصطناعي", "الدردشة",
        "الإجماع", "فرص التجارة", "تدفق الطلب", "ماسح ميمكوين",
        "ذكاء الحيتان", "/categories", "/ai-chat", "/ai-consensus",
        "/memecoin-scanner", "/whale-intelligence",
    ):
        assert removed not in nav, removed
    assert nav.count('["/') == 22
    tool_slugs = ("start", "risk-calculator", "paper-trading", "major-coins",
                  "altcoin-intelligence", "news-narratives", "watchlists", "settings", "ai-research")
    backend_slugs = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    for slug in tool_slugs:
        assert f'"{slug}"' in backend_slugs
        assert f'"{slug}"' in module
    assert 'aria-current' in nav and 'Escape' in nav
    assert 'managedByApp' in nav
    assert "هذه الميزة غير متاحة حاليًا." in module and "This feature is temporarily unavailable." in module and "dataset.stale" in module
    assert "refreshMs" in module and 'dataset.candleCloseTime' in module
    assert 'id="tool-metadata"' in page
    assert "/api/live-price" in module and "/api/risk/calculate" in module
    assert '["futures","Futures"]' not in module and '["short","Short"]' not in module
    assert "/api/account/data/paper-trading" in module
    assert 'data-page="market-tools"' in page
    assert 'pageRoot.dataset.page=tool' in module
    assert 'document.documentElement.dataset.modulesReady="true"' in module
    assert 'cryptoscope:modules-ready' in module



def test_market_tools_news_and_unsupported_modules_expose_honest_freshness_states():
    js = (ROOT / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    assert '"Showing the last cached headlines; publisher feeds may be stale."' in js
    assert '"Some publisher feeds are unavailable; verified headlines from responding sources are shown."' in js
    assert '"reason":' not in js  # reasons are carried in metadata, never synthesized as data
    assert 'const unavailable=(reason="upstream_not_configured")' in js
    assert 'if(tool==="ai-research"){setTitle()' in js
    assert 'status.dataset.reason=meta.reason||""' in js
    assert 'if(refreshInFlight||document.visibilityState!=="visible")return' in js



def test_analysis_trade_plan_numbers_are_isolated_inside_rtl_field_wrappers():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'wrapper.dir = rtl ? "rtl" : "ltr"' in analysis
    assert 'wrapper.style.direction = rtl ? "rtl" : "ltr"' in analysis
    assert 'node.dir = rtl ? "rtl" : "ltr"' in analysis
    assert 'node.style.direction = rtl ? "rtl" : "ltr"' in analysis
    assert 'numeric.dir = "ltr"' in analysis
    language_sync = analysis.split("function syncTradePlanLabelsLanguage()", 1)[1].split("function syncTradePlanLivebarLanguage()", 1)[0]
    assert '["plan-entry", "plan-target-1", "plan-confidence"]' in language_sync
    assert 'node.querySelector("bdi[dir=\'ltr\']")' in language_sync
    listener = analysis.split('document.addEventListener("cryptoscope:language-changed"', 1)[1].split('if (byId("scanner"))', 1)[0]
    assert "void refreshTradePlanCrowding();" in listener
    for field in ("plan-entry", "plan-target-1", "plan-confidence"):
        assert f'setDirectionalNumber("{field}"' in analysis


def test_trade_plan_client_validates_candle_timestamp_ttl_and_has_timeout_headroom():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "candleTimestampMismatch" in analysis
    assert "data.candle_freshness?.stale === true" in analysis
    assert "ttlInvalid" in analysis
    assert "Math.abs(candleCloseTime - candleAsOf) > 1000" in analysis
    assert "}, 18000);" in analysis



def test_sidebar_market_tools_wire_real_feeds_and_isolate_rtl_status_badges():
    tools = (ROOT / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    html = (ROOT / "static" / "market-tools.html").read_text(encoding="utf-8")
    assert 'if(tool==="ai-research"){setTitle()' in tools
    assert '"/api/analyze?"' in tools
    for removed in ("categories", "ai-chat", "ai-consensus", "memecoin-scanner", "whale-intelligence"):
        assert removed not in tools
    assert '"/api/evidence-intelligence?"' in tools
    assert '"/api/market-tools/universe?"' in tools
    assert '"/api/news?limit=20&lang="' in tools
    assert '"/api/risk/calculate"' in tools
    assert '"/api/live-price?"' in tools
    assert '"/api/account/data/paper-trading"' in tools
    assert '<span class="market-status" dir="ltr" aria-label="Market feed status"><span class="status-dot" aria-hidden="true"></span></span>' in html
    assert "unicode-bidi:isolate" in html
    assert 'const bdiText=(value,dir="ltr",cls="")' in tools
    assert 'n.dir=dir' in tools
    assert 'meta.timeframe||meta.interval' in tools
    assert '?"snapshot":"not-applicable"' in tools



def test_content_hashed_javascript_manifest_rewrites_every_html_entrypoint(tmp_path):
    static_copy = tmp_path / "static"
    shutil.copytree(ROOT / "static", static_copy)
    subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "build_hashed_assets.py"), "--root", str(static_copy)],
        check=True,
        capture_output=True,
        text=True,
    )
    manifest = json.loads((static_copy / "asset-manifest.json").read_text(encoding="utf-8"))
    assert manifest["version"] == 1
    assert "app.js" in manifest["assets"]
    assert "config.js" in manifest["assets"]
    assert "page-router.js" in manifest["assets"]
    assert "js/pages/market-tools.js" in manifest["assets"]
    assert "style.css" in manifest["assets"]
    for logical_name, entry in manifest["assets"].items():
        asset_path = static_copy / entry["url"].removeprefix("/static/")
        content = asset_path.read_bytes()
        assert hashlib.sha256(content).hexdigest() == entry["sha256"], logical_name
        assert asset_path.name.split(".")[-2] == entry["sha256"][:16], logical_name
    market_tools_html = (static_copy / "market-tools.html").read_text(encoding="utf-8")
    market_tools_asset = manifest["assets"]["js/pages/market-tools.js"]["url"]
    stylesheet_asset = manifest["assets"]["style.css"]["url"]
    assert f'src="{market_tools_asset}"' in market_tools_html
    assert f'href="{stylesheet_asset}"' in market_tools_html
    assert "/static/js/pages/market-tools.js?v=" not in market_tools_html
    for page in static_copy.rglob("*.html"):
        source = page.read_text(encoding="utf-8")
        assert "/static/app.js" not in source, page
        assert "/static/js/" not in source, page
        assert "/static/style.css" not in source, page
    loader_path = static_copy / manifest["assets"]["app.js"]["url"].removeprefix("/static/")
    loader = loader_path.read_text(encoding="utf-8")
    assert 'fetch("/static/asset-manifest.json", { cache: "no-store" })' in loader


def test_html_manifest_and_hashed_assets_have_explicit_cache_policies():
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert 'request_path == "/static/asset-manifest.json"' in main
    assert 'request_path.startswith("/static/assets/")' in main
    assert '"public, max-age=31536000, immutable"' in main
    assert 'headers.update(HTML_NO_CACHE_HEADERS)' in main


def test_smart_analyst_is_a_structured_first_party_market_workspace():
    controller = (ROOT / "static" / "js" / "copilot" / "controller.js").read_text(encoding="utf-8")
    html = (ROOT / "static" / "market-tools.html").read_text(encoding="utf-8")
    for label in ("Market Pulse", "Coin Analyzer", "Compare Assets", "Trade Evaluator",
                  "نظرة السوق", "فاحص العملة", "مقارنة الأصول", "مقيّم الصفقة"):
        assert label in controller
    assert "/api/market-tools/universe?kind=major" in controller
    assert "/api/market-tools/universe?kind=altcoin" in controller
    assert "/api/news?limit=30" in controller
    assert "analyst-coin" in controller and "analyst-a" in controller and "analyst-b" in controller
    assert 'i.id="trade-"+id' in controller and '["riskPct","number",1' in controller
    assert "riskAmount=capital*riskPctInput/100" in controller
    assert "m.hidden=true" in controller
    assert "tool-metadata" in controller
    assert "txt!==undefined&&txt!==null" in controller
    assert "panel.append(form,output);calculate(false);" in controller and "analyst-hint" in controller
    assert "toLocaleString(\"en-US\",{minimumFractionDigits:2,maximumFractionDigits:2})" in controller
    assert "translate=\"no\"" in html
    market_tools = (ROOT / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    assert 'marketStatus.append(dot,document.createTextNode(rtl?"بيانات السوق":"Market data"))' in market_tools
    assert "Intl.RelativeTimeFormat" not in controller
    assert "api.openai.com" not in controller
    assert 'src="/static/js/copilot/controller.js"' in html
    assert 'src="/static/js/copilot/engine.js"' not in html


def test_smart_analyst_is_rewritten_to_content_hashed_manifest_assets(tmp_path):
    static_copy = tmp_path / "static"
    shutil.copytree(ROOT / "static", static_copy)
    subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "build_hashed_assets.py"), "--root", str(static_copy)],
        check=True,
        capture_output=True,
        text=True,
    )
    manifest = json.loads((static_copy / "asset-manifest.json").read_text(encoding="utf-8"))
    assert "js/copilot/controller.js" in manifest["assets"]
    html = (static_copy / "market-tools.html").read_text(encoding="utf-8")
    assert manifest["assets"]["js/copilot/controller.js"]["url"] in html
    assert "/static/js/copilot/engine.js" not in html
    assert "/static/js/copilot/controller.js" not in html
    assert "/static/js/" not in html
    assert "?v=" not in html


def test_live_asset_verifier_checks_smart_analyst_hashed_assets():
    verifier = (ROOT / "scripts" / "verify_live_assets.py").read_text(encoding="utf-8")
    assert '"js/copilot/controller.js"' in verifier
    assert '"style.css"' in verifier
    assert '("/ai-research", "Smart Analyst")' in verifier
    assert 'get(args.base_url, f"{route}?verify={nonce}")' in verifier
    assert '"loaded_hashed_js"' in verifier
    assert '"loaded_hashed_css"' in verifier

def test_public_performance_probe_verifies_hashed_manifest_instead_of_query_versions():
    probe = (ROOT / "tests" / "performance_probe.py").read_text(encoding="utf-8")
    workflow = (ROOT / ".github" / "workflows" / "live-diagnostics.yml").read_text(encoding="utf-8")
    assert 'page.request.get(BASE + "/static/asset-manifest.json")' in probe
    assert "manifest_js_asset_count" in probe and "loaded_hashed_assets" in probe
    assert r"\.[a-f0-9]{16}\.js$" in probe
    assert "CRYPTOSCOPE_EXPECTED_ASSET_VERSION" not in workflow
    assert "20261226-keylevels2" not in workflow


def test_analysis_refresh_events_only_apply_to_the_selected_market_context():
    bootstrap = (ROOT / "static" / "js" / "shared" / "bootstrap.js").read_text(encoding="utf-8")
    assert "matchesCurrentContext" in bootstrap
    assert 'params.get("symbol")?.trim().toUpperCase() === current.symbol' in bootstrap
    assert 'params.get("market") === current.market' in bootstrap
    assert 'params.get("exchange") === current.exchange' in bootstrap
    assert '(path !== "/api/analyze" || params.get("interval") === current.interval)' in bootstrap


def test_shared_silent_poller_is_loaded_for_all_22_sidebar_routes():
    nav = (ROOT / "static" / "js" / "shared" / "sidebar-parity.js").read_text(encoding="utf-8")
    app = APP.read_text(encoding="utf-8")
    tools_html = (ROOT / "static" / "market-tools.html").read_text(encoding="utf-8")
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    routes = set(re.findall(r'\["(/[^"]+)",', nav))
    core = {
        "/dashboard", "/analysis", "/global-market", "/scanner", "/opportunities",
        "/market-breadth", "/signals", "/derivatives", "/alerts", "/portfolio",
        "/strategy-lab", "/workspace",
    }
    tool_routes = {
        "/major-coins", "/altcoin-intelligence", "/news-narratives", "/ai-research",
        "/risk-calculator", "/paper-trading", "/watchlists", "/settings", "/start",
        "/daily-brief",
    }
    assert len(routes) == 22 and routes == core | tool_routes
    assert '"shared/numeric-polling.js"' in app
    assert '/static/js/shared/numeric-polling.js' in tools_html
    assert all(route in main for route in core)
    assert "html[data-silent-polling=\"true\"]" in CSS.read_text(encoding="utf-8")


def test_analysis_toolbar_order_and_reference_watchlist_contrast():
    analysis_html = (ROOT / "static" / "pages" / "analysis.html").read_text(encoding="utf-8")
    toolbar = analysis_html.split('id="asset-analysis-toolbar"', 1)[1].split("</section>", 1)[0]
    assert toolbar.index('class="field pair-search-field"') < toolbar.index('class="field symbol-field"')
    css = CSS.read_text(encoding="utf-8")
    assert "#asset-analysis-toolbar > .pair-search-field" in css
    assert "#asset-analysis-toolbar > .symbol-field" in css
    assert "grid-column: 2 !important" in css and "grid-column: 1 !important" in css
    assert "#six-assets-grid .six-asset-price bdi" in css
    assert "-webkit-text-fill-color: #f8fafc !important" in css
    assert "#six-assets-grid .six-asset-arrow.positive { color: #20b987 !important; }" in css
    assert "#six-assets-grid .six-asset-arrow.negative { color: #e34d59 !important; }" in css
    assert "#six-assets-grid .six-asset-arrow.flat { color: #a6a19a !important; }" in css

def test_trade_plan_distinguishes_normal_no_setup_from_invalid_geometry():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    reason_block = analysis.split('set("trade-plan-reason"', 1)[1].split('const labelsByLanguage', 1)[0]
    assert '["no_setup", "insufficient_data"].includes(displayStatus)' in reason_block
    assert "لا توجد فرصة مؤكدة حاليًا" in reason_block
    assert "خطة غير صالحة: لا توجد مجموعة مستويات مستوفية للترتيب المطلوب" in reason_block
    assert "Price and EMA20/EMA50/EMA200 are not aligned" in analysis



def test_trade_plan_validates_swing_points_independently_when_support_is_missing():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'if (plan.swing_low != null && (!Number.isFinite(Number(plan.swing_low)) || Number(plan.swing_low) >= referenceClose))' in analysis
    assert 'if (plan.swing_high != null && (!Number.isFinite(Number(plan.swing_high)) || Number(plan.swing_high) <= referenceClose))' in analysis
    assert '// No-setup payloads may omit support while still carrying a stale/invalid swing_low.' in analysis
