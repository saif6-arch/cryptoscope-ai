"""Regression guard for user-facing copy across the complete 22-page product."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "static"
PAGE_FILES = [
    STATIC / "pages" / name
    for name in (
        "dashboard.html", "analysis.html", "global-market.html", "scanner.html",
        "opportunities.html", "market-breadth.html", "signals.html", "derivatives.html",
        "alerts.html", "portfolio.html", "strategy-lab.html", "workspace.html",
    )
]
TOOL_SLUGS = (
    "start", "major-coins", "altcoin-intelligence", "news-narratives", "ai-research",
    "daily-brief", "risk-calculator", "paper-trading", "watchlists", "settings",
)


def test_shared_shell_replaces_development_footer_with_product_label():
    sidebar = (STATIC / "js" / "shared" / "sidebar-parity.js").read_text(encoding="utf-8")
    assert 'version.textContent=rtl?"تحليل السوق":"MARKET INTELLIGENCE"' in sidebar
    assert '.sidebar-version{visibility:hidden}' in sidebar
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert 'body = body.replace("CRYPTOSCOPE AI · BETA".encode("utf-8"), b"MARKET INTELLIGENCE")' in backend
    assert "sidebar-parity.js?v=" not in backend
    assert "For informational purposes only; not investment advice." in backend
    assert "لأغراض معلوماتية فقط وليست توصية استثمارية." in (STATIC / "js" / "shared" / "language-ui.js").read_text(encoding="utf-8")
    assert "rule-based technical confluence" not in (STATIC / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    assert "rule-based technical confluence" not in (STATIC / "js" / "shared" / "language-ui.js").read_text(encoding="utf-8")
    assert 'nav-link' in sidebar and 'aria-current' in sidebar


def test_all_twelve_standalone_pages_and_ten_tool_routes_are_covered():
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    sidebar = (STATIC / "js" / "shared" / "sidebar-parity.js").read_text(encoding="utf-8")
    assert len(PAGE_FILES) == 12
    assert all(path.is_file() for path in PAGE_FILES)
    assert len(TOOL_SLUGS) == 10
    for slug in TOOL_SLUGS:
        assert f'"{slug}"' in backend
        assert f'"/{slug}"' in sidebar
    assert sidebar.count('["/') == 22


def test_product_copy_has_no_internal_explanations_or_debug_source_strips():
    market_tools = (STATIC / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    controller = (STATIC / "js" / "copilot" / "controller.js").read_text(encoding="utf-8")
    combined = market_tools + controller
    forbidden = (
        "مساعد محلي مجاني", "قائم على قواعد", "لا يستخدم نموذجًا", "واجهة ذكاء اصطناعي خارجية",
        "local-only", "visible page context", "Evidence Research", "بحث الأدلة",
        "Snapshot refresh", "Declared source fallback", "Declared fallback",
        "Analyzed: ", "Failed: ", "/api/opportunity-radar ·", "/api/market-intelligence ·",
        "publisher RSS metadata",
    )
    for phrase in forbidden:
        assert phrase not in combined, phrase
    assert '"ai-research":["Intelligent Analyst","المحلل الذكي"]' in market_tools
    assert "المحلل الذكي" in market_tools
    assert "Intelligent Analyst" in market_tools
    assert "Market data and publisher headlines" in market_tools
    assert "بيانات السوق وعناوين الناشرين" in market_tools


def test_analyst_is_structured_and_omits_nonessential_source_metadata():
    controller = (STATIC / "js" / "copilot" / "controller.js").read_text(encoding="utf-8")
    assert 'api("/api/market-tools/universe?kind=major' in controller
    assert 'api("/api/market-tools/universe?kind=altcoin' in controller
    assert 'api("/api/news?limit=30' in controller
    assert "m.hidden=true" in controller and "tool-metadata" in controller
    analysis = (STATIC / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    assert 'text === "لا شيء"' not in analysis
    assert "String.fromCharCode(1604, 1575, 32, 1588, 1610, 1569)" in analysis
    assert "meta.asOf" not in controller and "stamp(meta.asOf)" not in controller
    assert "analyst-coin" in controller and "analyst-a" in controller and "analyst-b" in controller
    assert 'i.id="trade-"+id' in controller and '["capital","number",1000' in controller and '["entry","number",""' in controller and '["stop","number",""' in controller
    assert "riskAmount=capital*riskPctInput/100" in controller
    assert "لا توجد عناوين مرتبطة" in controller
    tools = (STATIC / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    assert "const displaySource=" in tools and "const displayTimeframe=" in tools
    assert "formatTimestamp(meta.candle_close_time)" in tools
    assert 'if(tool==="ai-research"){line.hidden=true;}' in tools


def test_timestamp_fallbacks_and_operational_errors_are_user_facing():
    dashboard = (STATIC / "js" / "pages" / "dashboard.js").read_text(encoding="utf-8")
    opportunities = (STATIC / "js" / "pages" / "opportunities.js").read_text(encoding="utf-8")
    strategy = (STATIC / "js" / "pages" / "strategy-backtest.js").read_text(encoding="utf-8")
    assert "evidence.as_of||Date.now()" not in dashboard
    assert "data.asOf || Date.now()" not in dashboard
    assert "SOURCE ERROR" not in opportunities
    assert "Opportunity data is temporarily unavailable" in opportunities
    assert " : reason;" not in strategy


def test_content_hashed_manifest_pipeline_remains_enabled():
    html = (STATIC / "market-tools.html").read_text(encoding="utf-8")
    builder = (ROOT / "scripts" / "build_hashed_assets.py").read_text(encoding="utf-8")
    assert 'fetch("/static/asset-manifest.json"' in (STATIC / "app.js").read_text(encoding="utf-8")
    assert "sha256" in builder
    # The standalone market-tools page keeps the content-hashed manifest pipeline;
    # restored dashboard entrypoints may independently use a ?v= cache key.
    assert "?v=" not in html
    assert "style.css" in builder and "sha256" in builder
