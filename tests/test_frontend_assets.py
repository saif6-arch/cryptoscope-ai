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
        active_link = re.search(r'<a[^>]*class="([^"]*)"[^>]*aria-current="page"', source)
        assert active_link and "nav-link" in active_link.group(1).split() and "active" in active_link.group(1).split(), page.name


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
    ordered_ids = ("symbol", "pair-search", "interval", "market", "exchange", "strategy", "go")
    positions = [markup.index(f'id="{control_id}"') for control_id in ordered_ids]
    assert positions == sorted(positions)
    assert '<span>SEARCH PAIRS (OPTIONAL)</span>' in markup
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
    assert ".market-toolbar > .symbol-field { position: relative; grid-row: 1; grid-column: 1; }" in css
    assert ".market-toolbar .pair-picker-status {\n  position: absolute;" in css



def test_market_toolbar_is_only_visible_on_overview_and_asset_analysis():
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        toolbar = re.search(r'<section([^>]*)class="market-toolbar panel"[^>]*>', source)
        assert toolbar, page.name
        page_name = re.search(r'data-page="([^"]+)"', source).group(1)
        if page_name in {"dashboard", "analysis"}:
            assert "hidden" not in toolbar.group(1), page.name
            assert source.index('class="page-content"') < source.index('class="market-toolbar panel"')
        else:
            assert "hidden" in toolbar.group(1), page.name


def test_market_toolbar_has_one_clean_two_column_grid_without_legacy_overrides():
    css = CSS.read_text(encoding="utf-8")
    assert css.count(".market-toolbar {") == 1
    toolbar_rules = css[css.rfind("/* Market toolbar: page-scoped"):]
    for required in (
        "display: grid;",
        "grid-template-columns: repeat(2, minmax(0, 1fr));",
        "align-items: start;",
        "gap: 12px;",
        ".market-toolbar > .symbol-field { position: relative; grid-row: 1; grid-column: 1; }",
        ".market-toolbar > .pair-search-field { grid-row: 1; grid-column: 2; }",
        ".market-toolbar > .field:has(#exchange) { grid-row: 2; grid-column: 1; }",
        ".market-toolbar > .field:has(#market) { grid-row: 2; grid-column: 2; }",
        ".market-toolbar > .field:has(#interval) { grid-row: 3; grid-column: 1; }",
        ".market-toolbar > .field:has(#strategy) { grid-row: 3; grid-column: 2; }",
        "grid-column: 1 / -1;",
    ):
        assert required in toolbar_rules, required
    assert "align-items: end" not in css
    assert not re.search(r"^\s*order\s*:", toolbar_rules, re.M)
    assert "height: auto;" in toolbar_rules
    assert "grid-template-columns: minmax(0, 1fr);" not in toolbar_rules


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
    assert "setTimeout(() => controller.abort(), timeoutMs)" in core
    assert "Candlestick data is unavailable for this pair and timeframe." in analysis
    assert "تعذر إكمال الفحص" in analysis
    assert 'Array.isArray(data.items) ? data.items : []' in analysis


def test_frontend_asset_cache_keys_are_bumped_consistently():
    css_versions = set()
    module_versions = set()
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        css = re.search(r"/static/style[.]css[?]v=([A-Za-z0-9_-]+)", source)
        app = re.search(r"/static/app[.]js[?]v=([A-Za-z0-9_-]+)", source)
        assert css and app, page.name
        css_versions.add(css.group(1))
        module_versions.add(app.group(1))
    assert len(css_versions) == 1
    assert len(module_versions) == 1
    loader = APP.read_text(encoding="utf-8")
    assert f"?v={next(iter(module_versions))}" in loader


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
    assert re.search(r"/static/js/shared/theme[.]js[?]v=[A-Za-z0-9_-]+", standalone)


def test_professional_workspace_entry_works_as_a_direct_route():
    for page in PAGES:
        source = page.read_text(encoding="utf-8")
        user_mode = re.search(r'<a[^>]*class="user-mode"[^>]*>', source)
        assert user_mode and 'href="/workspace"' in user_mode.group(0), page.name
    workspace = (ROOT / "static" / "pages" / "workspace.html").read_text(encoding="utf-8")
    assert '<a class="nav-link active professional-nav-link" href="/workspace" aria-current="page">' in workspace
    assert workspace.count('id="mobile-nav-toggle"') == 1
    assert '".user-mode": "مساحة المحترفين"' in (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")


def test_trade_plan_exposes_market_basis_and_activation_conditions():
    for name in ("dashboard", "analysis"):
        page = (ROOT / "static" / "pages" / f"{name}.html").read_text(encoding="utf-8")
        for element_id in ("plan-last-close", "plan-swing-low", "plan-swing-high", "plan-atr", "trade-plan-conditions"):
            assert f'id="{element_id}"' in page
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert "plan.activation_conditions" in analysis
    assert 'node.dir = "ltr"' in analysis


def test_arabic_analysis_sections_and_news_disclaimer_are_localized():
    language = (ROOT / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    for phrase in (
        "الأصل المحدد · تحليل مباشر",
        "هيكل السعر",
        "تفسير الإشارة",
        "نموذج التوافق",
        "لماذا يرى النموذج هذا الإعداد؟",
        "نبض السوق",
        "العناوين مقدمة من ناشريها",
    ):
        assert phrase in language, phrase


def test_market_rating_and_orderbook_colors_are_semantic_not_gold():
    css = CSS.read_text(encoding="utf-8")
    assert ".score-bias.bullish{color:#22c55e}" in css
    assert ".score-bias.bearish{color:#ef4444}" in css
    assert ".score-bias.neutral{color:#9ca3af}" in css
    assert "#bid-depth-bar{background:#22c55e" in css
    assert "#ask-depth-bar{background:var(--red)" in css
    assert ".score-bias.bullish{color:#D6A84B}" not in css
    assert ".market-positive{color:#26A69A!important}" not in css
    assert ".market-negative{color:#EF5350!important}" not in css
    assert ".six-asset-change.positive{color:#D6A84B}" not in css
    assert "#bid-depth-bar{background:#D6A84B}" not in css


def test_strategy_and_news_backends_use_independent_metrics_and_stale_fallback():
    strategy = (ROOT / "app" / "strategy_engine.py").read_text(encoding="utf-8")
    main = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert "profile_volume_ratio" in strategy
    assert '"atr": round(strategy_atr, 8)' in strategy
    assert '"fallback": "stale_cache" if stale' in main
    assert '"stale": stale' in main


def test_arabic_news_view_never_falls_back_to_raw_english_headlines():
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    assert "العنوان متاح باللغة الأصلية" in dashboard
    assert "الملخص غير متاح بالعربية" in dashboard
    assert "item.titleAr ||" in dashboard


def test_strategy_cards_display_profile_specific_atr_and_volume_ratio():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert '["atr", t.atrValue, ""]' in analysis
    assert '["volume_ratio", t.volumeRatio, "x"]' in analysis
    assert 'value.dir = "ltr"' in analysis


def test_dynamic_signal_explanations_have_arabic_rendering():
    analysis = (ROOT / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    for phrase in (
        "الاتجاه قصير المدى متوافق مع الصعود",
        "الاتجاه قصير المدى متوافق مع الهبوط",
        "مؤشر RSI(14)",
        "مؤشر ADX(14)",
        "حجم التداول يعادل",
        "يقع السعر عند",
        "يبلغ تذبذب ATR نسبة",
    ):
        assert phrase in analysis, phrase


def test_dashboard_market_news_refreshes_automatically_without_background_publisher_polling():
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    assert 'window.__cryptoScopeNewsPolling = window.setInterval' in dashboard
    assert 'document.visibilityState === "visible"' in dashboard
    assert '}, 5 * 60 * 1000);' in dashboard


def test_dynamic_dashboard_sections_refresh_when_language_changes():
    dashboard = (ROOT / "static" / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    assert "if (byId(\"market-pulse\")) loadDashboardMarketPulse();" in dashboard
    assert "if (byId(\"market-news-list\")) loadDashboardNews();" in dashboard
