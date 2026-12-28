from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_sidebar_live_market_contracts_have_provider_timestamps_and_ttl():
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert '@app.get("/api/market-tools/universe"' in backend
    assert '@app.get("/api/market-tools/watchlist-quotes"' in backend
    assert 'force_refresh=True' in backend
    assert '"ttl_seconds":90' in backend
    assert '"ttl_seconds": _MARKET_TOOLS_CACHE_TTL_SECONDS' in backend
    assert 'age>MARKET_TICKER_MAX_AGE_SECONDS' in backend
    assert 'MARKET_TICKER_MAX_AGE_SECONDS = 300' in backend
    assert '"stale": bool(unavailable)' in backend
    news = backend[backend.index('async def market_news'):backend.index('async def _okx_direction_snapshot')]
    assert '"ttl_seconds": 300' in news
    assert '"partial": bool(errors) and bool(response_items)' in news
    assert '"reason": (' in news


def test_watchlist_quotes_are_live_same_venue_and_stale_values_are_withheld():
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    start = backend.index('async def live_watchlist_quotes')
    end = backend.index('@app.get("/api/markets"', start)
    endpoint = backend[start:end]
    assert 'market_instruments("spot", exchange, force_refresh=True)' in endpoint
    assert '"unavailable": unavailable' in endpoint
    assert '"reason": "Some requested symbols have no fresh verified ticker." if unavailable else None' in endpoint
    assert '"source": source' in endpoint
    assert '"stale": False' in endpoint


def test_sidebar_market_tools_expose_unavailable_reasons_and_non_overlapping_refresh():
    module = (ROOT / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    sidebar = (ROOT / "static" / "js" / "shared" / "sidebar-parity.js").read_text(encoding="utf-8")
    assert 'status.dataset.reason=meta.reason||""' in module
    assert 'reason="upstream_not_configured"' in module
    assert 'refreshInFlight' in module
    assert 'quoteBusy' in module
    assert '/api/market-tools/watchlist-quotes' in module
    assert '},30000)' in module
    assert 'const venueOptions=[["binance","Binance"]]' in module
    assert 'exchange:selectedMarketExchange' in module
    assert 'exchange:selectedWatchlistExchange' in module
    assert 'if(tool==="ai-research"){line.hidden=true;}' in module
    assert 'ar()?"المصدر":"Source"' not in module
    assert 'ar()?"التحديث":"Updated"' not in module
    assert 'const values=[[ar()?"الإطار":"Timeframe"' in module
    assert 'ar()?"المنصة":"Quote source"' in module
    expected_routes = (
        '"/dashboard"', '"/analysis"', '"/global-market"', '"/scanner"',
        '"/opportunities"', '"/market-breadth"', '"/signals"', '"/derivatives"',
        '"/alerts"', '"/portfolio"', '"/strategy-lab"', '"/workspace"',
        '"/major-coins"', '"/altcoin-intelligence"', '"/news-narratives"', '"/ai-research"',
        '"/risk-calculator"', '"/paper-trading"', '"/watchlists"', '"/settings"', '"/start"',
    )
    for route in expected_routes:
        assert route in sidebar, route
    assert sidebar.count('["/') == 22
    for label in ("العملات الرئيسية", "ذكاء العملات البديلة", "الأخبار والروايات",
                  "المحلل الذكي", "حاسبة المخاطر", "التداول الورقي",
                  "قوائم المراقبة", "الإعدادات", "ابدأ من هنا"):
        assert label in sidebar, label
    assert '"Intelligent Analyst"' in sidebar


def test_smart_analyst_omits_nonessential_source_and_timestamp_strip():
    controller = (ROOT / "static" / "js" / "copilot" / "controller.js").read_text(encoding="utf-8")
    assert 'm.hidden=true' in controller
    assert 'tool-metadata' in controller
    assert 'meta.asOf' not in controller
    assert 'meta.source' not in controller
    assert 'const stamp=' not in controller


def test_removed_sidebar_modules_are_not_routed_or_exposed():
    module = (ROOT / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    sidebar = (ROOT / "static" / "js" / "shared" / "sidebar-parity.js").read_text(encoding="utf-8")
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    for slug in ("categories", "ai-chat", "ai-consensus", "memecoin-scanner", "whale-intelligence"):
        assert slug not in module
        assert slug not in sidebar
        assert f'"{slug}"' not in backend
    assert '@app.get("/api/market-categories"' not in backend


def test_daily_market_brief_is_a_real_independent_route_with_live_source_contracts():
    backend = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    module = (ROOT / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    sidebar = (ROOT / "static" / "js" / "shared" / "sidebar-parity.js").read_text(encoding="utf-8")
    assert '"daily-brief"' in backend[backend.index("TOOL_PAGE_SLUGS"):backend.index("@app.get(\"/api/health\"")]
    assert '"/daily-brief"' in sidebar
    assert '"/api/market-intelligence?"' in module
    assert '"/api/opportunity-radar?"' in module
    assert '"/api/news?"' in module
    assert 'Promise.allSettled' in module
    assert 'tool==="daily-brief"?300000' in module
    assert 'd.source_fallback' in module
    assert 'd.ranking_warning' in module
    brief_start = module.index('const dailyBrief=async')
    brief_end = module.index('let refreshInFlight=', brief_start)
    brief = module[brief_start:brief_end]
    assert 'News pulse' in brief and 'News & Narratives' in brief
    assert 'x.title' not in brief
    assert 'افتح الأخبار والروايات لقراءة العناوين' in brief
    assert 'موجز السوق اليومي' in sidebar
    assert 'Daily Market Brief' in module


def test_platform_source_is_locked_to_binance_and_reconnect_badge_is_explicit():
    import re

    pages = (
        "dashboard", "analysis", "global-market", "scanner", "opportunities",
        "market-breadth", "signals", "derivatives", "alerts", "portfolio",
        "strategy-lab", "workspace",
    )
    for page in pages:
        html = (ROOT / "static" / "pages" / f"{page}.html").read_text(encoding="utf-8")
        selectors = re.findall(
            r'<select\\b[^>]*\\bid=["\\'](?:exchange|scanner-exchange|radar-exchange|opportunity-exchange|alert-exchange|backtest-exchange)["\\'][^>]*>[\\s\\S]*?</select>',
            html,
            flags=re.IGNORECASE,
        )
        assert selectors, page
        for selector in selectors:
            assert "disabled" in selector
            assert 'value="binance" selected' in selector
            assert 'value="bybit"' not in selector and 'value="okx"' not in selector

    core = (ROOT / "static" / "js" / "shared" / "core.js").read_text(encoding="utf-8")
    assert 'connection === "reconnecting" || connection === "error" ? "reconnecting"' in core
    assert 'RECONNECTING · BINANCE' in core
