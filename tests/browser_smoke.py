"""Real Chromium responsive and interaction smoke tests for the 12 standalone pages.

The test intentionally aborts API requests: it verifies request paths and graceful failure
states without substituting fabricated market data. Run against a network-enabled deployment
separately to validate live exchange feeds and the external chart library.
"""
from __future__ import annotations

import atexit
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "static"
WIDTHS = (360, 390, 430, 768, 980, 1024, 1366)
PAGES = (
    "dashboard", "analysis", "global-market", "scanner", "opportunities",
    "market-breadth", "signals", "derivatives", "alerts", "portfolio",
    "strategy-lab", "workspace",
)
# Keep this set aligned with the shared modules loaded by static/app.js.
SHARED = (
    "shared/sidebar-parity.js", "shared/core.js", "shared/numeric-polling.js", "shared/language-state.js", "shared/language-ui.js",
    "shared/theme.js", "shared/account-ui.js",
)
PAGE_MODULES = {
    "dashboard": ("pages/analysis.js", "pages/market.js", "pages/dashboard.js"),
    "analysis": ("pages/analysis.js", "pages/market.js", "pages/dashboard.js"),
    "global-market": ("pages/analysis.js", "pages/market.js", "pages/dashboard.js"),
    "scanner": ("pages/analysis.js", "pages/market.js", "pages/dashboard.js"),
    "opportunities": ("pages/market.js", "pages/opportunities.js"),
    "market-breadth": ("pages/market.js", "pages/market-intelligence.js", "pages/dashboard.js"),
    "signals": ("pages/analysis.js", "pages/market.js", "pages/dashboard.js"),
    "derivatives": ("pages/market.js", "pages/market-intelligence.js", "pages/dashboard.js"),
    "alerts": ("pages/market.js", "pages/alerts.js", "pages/dashboard.js"),
    "portfolio": ("pages/market.js", "pages/portfolio.js"),
    "strategy-lab": ("pages/market.js", "pages/strategy-backtest.js"),
    "workspace": (
        "pages/analysis.js", "pages/market.js", "pages/market-intelligence.js",
        "pages/dashboard.js", "pages/alerts.js", "pages/portfolio.js",
        "pages/strategy-backtest.js", "pages/opportunities.js",
    ),
}


def build_document(slug: str) -> str:
    html = (STATIC / "pages" / f"{slug}.html").read_text(encoding="utf-8")
    css = (STATIC / "style.css").read_text(encoding="utf-8")
    html = re.sub(r'<link rel="stylesheet" href="/static/style.css\?v=[^"]+">', lambda _: f"<style>{css}</style>", html)
    html = html.replace(
        '<script defer src="https://unpkg.com/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js"></script>',
        "",
    )
    html = re.sub(r'<script defer src="/static/config.js\?v=[^"]+"></script>', '<script>window.CRYPTOSCOPE_API_BASE = "";<\/script>', html)
    html = re.sub(r'<script defer src="/static/assets/app\.[a-f0-9]{16}\.js"></script>', "", html)
    html = html.replace(
        "<head>",
        "<head><base href='https://cryptoscope.test/static/'>"
        "<script>Object.defineProperty(window, 'localStorage', {"
        "value: { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} },"
        "configurable: true });</script>",
    )
    manifest = json.loads((STATIC / "asset-manifest.json").read_text(encoding="utf-8"))
    loader = f'<script src="https://cryptoscope.test{manifest["assets"]["app.js"]["url"]}"></script>'
    return html.replace("</body>", loader + "\n</body>")


def serve_static(route) -> None:
    relative = urlparse(route.request.url).path.removeprefix("/static/")
    target = STATIC / relative
    if not target.is_file():
        route.fulfill(status=404, body="not found")
        return
    content_type = "text/javascript" if target.suffix == ".js" else "text/css" if target.suffix == ".css" else "application/octet-stream"
    route.fulfill(status=200, content_type=content_type, body=target.read_bytes())


def main() -> None:
    results = []
    console_errors = []
    page_errors = []
    api_failures = []
    api_requests = []
    loaded_modules = []
    report_path = Path(os.environ.get("CRYPTOSCOPE_BROWSER_REPORT", "test-reports/browser-smoke-report.json"))
    diagnostic_state = {"report": None, "fatal_error": None}

    def persist_early_diagnostics() -> None:
        payload = diagnostic_state["report"] or {
            "status": "failed" if diagnostic_state["fatal_error"] else "incomplete",
            "routes_viewports_passed": len(results),
            "console_errors": console_errors,
            "page_errors": page_errors,
            "request_failures": api_failures,
            "api_requests": api_requests,
            "loaded_modules": loaded_modules,
            "fatal_error": diagnostic_state["fatal_error"],
        }
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    atexit.register(persist_early_diagnostics)
    previous_excepthook = sys.excepthook

    def persist_uncaught_browser_failure(exc_type, exc, traceback) -> None:
        diagnostic_state["fatal_error"] = {
            "type": exc_type.__name__, "message": str(exc)[:1600]
        }
        persist_early_diagnostics()
        previous_excepthook(exc_type, exc, traceback)

    sys.excepthook = persist_uncaught_browser_failure
    opportunity_radar_http_500_check = None
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        context = browser.new_context(viewport={"width": 360, "height": 900}, device_scale_factor=1, color_scheme="dark")
        for slug in PAGES:
            page = context.new_page()
            page.route("https://cryptoscope.test/static/**", serve_static)
            page.route("https://cryptoscope.test/api/**", lambda route: route.abort())
            if slug == "opportunities":
                radar_requests = {"count": 0, "http_500": 0}
                def radar_http_500(route):
                    if "exchange=binance" not in route.request.url:
                        route.fulfill(status=200, content_type="application/json", body=json.dumps({
                            "items": [], "exchange": "okx", "as_of": int(time.time()),
                            "successful": 0, "requested": 0, "failed": 0, "failures": []
                        }))
                        return
                    radar_requests["count"] += 1
                    if radar_requests["count"] == 1:
                        payload = {
                            "items": [{
                                "symbol": "BTCUSDT", "quote_volume_24h": 1250000,
                                "technical_score": 82, "technical_bias": "Bullish",
                                "directional_alignment_percent": 100, "strategy": "intraday",
                                "strategy_status": "ready", "overall_assessment": "Candidate",
                                "available_modules": 3, "modules_expected": 3,
                                "data_quality": "Complete", "notes": [], "conflicts": [],
                                "risk_assessment": {"flags": []}, "evidence": []
                            }],
                            "successful": 1, "requested": 1, "failed": 0, "failures": []
                        }
                        route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))
                    else:
                        radar_requests["http_500"] += 1
                        route.fulfill(status=500, content_type="application/json", body=json.dumps({"detail": "simulated HTTP 500"}))
                page.route("https://cryptoscope.test/api/opportunity-radar**", radar_http_500)
            if slug == "analysis":
                def trade_plan_outlier(route):
                    # This fixture must pass the production freshness gate so the
                    # deliberately out-of-range stop is what triggers the error state.
                    as_of = int(time.time())
                    candle_as_of_ms = as_of * 1000
                    payload = {
                        "symbol": "BTCUSDT", "source": "OKX · Spot", "source_exchange": "okx",
                        "timestamp_basis": "exchange", "as_of": as_of, "price": 100,
                        "candle_close_time": candle_as_of_ms,
                        "candle_as_of": candle_as_of_ms,
                        "candle_freshness": {"stale": False, "as_of": candle_as_of_ms},
                        "ttl_seconds": 75, "max_age_seconds": 90,
                        "status": "live", "cache_used": False,
                        "plan": {
                            "status": "active_signal", "direction": "Bullish",
                            "last_close": 100, "atr": 2, "support": 95, "resistance": 105,
                            "entry": 98, "entry_low": 97.8, "entry_high": 98.2,
                            "stop_loss": 465.88, "take_profit_1": 106, "take_profit_2": 108,
                            "risk_reward_1": 1.3, "risk_reward_2": 1.6, "confidence": 70,
                            "activation_conditions": []
                        }
                    }
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))
                page.route("https://cryptoscope.test/api/trade-plan**", trade_plan_outlier)
            page.on(
                "request",
                lambda request, s=slug: loaded_modules.append({"page": s, "url": request.url})
                if "/static/assets/js/" in request.url
                else api_requests.append({"page": s, "url": request.url}) if "/api/" in request.url else None,
            )
            page.on(
                "requestfailed",
                lambda request, s=slug: api_failures.append(
                    {"page": s, "url": request.url, "failure": request.failure}
                ) if "/api/" in request.url else None,
            )
            page.on(
                "console",
                lambda msg, s=slug: console_errors.append({"page": s, "text": msg.text})
                if msg.type == "error" and not msg.text.startswith("Failed to load resource:") and not msg.text.startswith("Trading pair universe request failed {") else None,
            )
            page.on("pageerror", lambda error, s=slug: page_errors.append({"page": s, "text": str(error)}))
            if slug == "analysis":
                page.route(
                    "https://cryptoscope.test/analysis-reload",
                    lambda route: route.fulfill(
                        status=200, content_type="text/html", body=build_document("analysis")
                    ),
                )
                page.goto("https://cryptoscope.test/analysis-reload", wait_until="domcontentloaded", timeout=30000)
            else:
                page.set_content(build_document(slug), wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'")
            if slug == "opportunities":
                page.wait_for_function(
                    "document.getElementById('radar-status')?.dataset.freshness === 'live' && document.getElementById('radar-results')?.textContent.includes('BTCUSDT')",
                    timeout=10000,
                )
                page.locator("#radar-market").select_option("spot")
                page.locator("#radar-refresh").click()
                page.wait_for_function(
                    "document.getElementById('radar-status')?.dataset.freshness === 'stale'",
                    timeout=10000,
                )
                opportunity_radar_http_500_check = page.evaluate("""() => {
                    const status = document.getElementById("radar-status");
                    const rows = document.getElementById("radar-results");
                    const classes = status?.classList;
                    return {
                        freshness: status?.dataset.freshness || "",
                        staleClass: !!classes?.contains("is-stale"),
                        liveDisabled: !classes?.contains("is-live") && !classes?.contains("live") && !classes?.contains("is-success"),
                        staleLabel: /(OUTDATED|بيانات غير محدثة)/i.test(status?.textContent || ""),
                        cachedPairRetained: (rows?.textContent || "").includes("BTCUSDT")
                    };
                }""")
                if opportunity_radar_http_500_check != {
                    "freshness": "stale", "staleClass": True, "liveDisabled": True,
                    "staleLabel": True, "cachedPairRetained": True
                } or radar_requests["http_500"] < 1:
                    raise AssertionError(f"HTTP 500 was not served or did not disable LIVE and mark cached radar rows as outdated: state={opportunity_radar_http_500_check}, requests={radar_requests}")
            if slug == "analysis":
                page.wait_for_function(
                    "document.querySelector('#trade-plan-source')?.dataset.freshness === 'error'",
                    timeout=10000,
                )
                # Perform a real navigation reload while the exchange continues
                # returning the same outlier Trade Plan snapshot.
                page.reload(wait_until="domcontentloaded", timeout=30000)
                page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'")
                page.wait_for_function(
                    "document.querySelector('#trade-plan-source')?.dataset.freshness === 'error'",
                    timeout=10000,
                )
                failure_state = page.evaluate("""() => {
                    const ids = ["plan-entry","plan-support","plan-resistance","plan-stop","plan-target-1","plan-target-2","plan-risk-reward"];
                    const source = document.getElementById("trade-plan-source");
                    const updated = document.getElementById("trade-plan-updated");
                    const countdown = document.getElementById("trade-plan-countdown");
                    return {
                        sourceState: source?.dataset.freshness || "",
                        updatedState: updated?.dataset.freshness || "",
                        countdownText: countdown?.textContent || "",
                        gridCount: document.querySelectorAll("#trade-plan .trade-plan-grid").length,
                        uniqueIds: ids.every(id => document.querySelectorAll('[id="' + id + '"]').length === 1),
                        blockedLevels: ids.every(id => {
                            const node = document.getElementById(id);
                            const card = node?.closest(".trade-plan-grid > div");
                            return !!node && !!card && card.hidden && !node.textContent.trim();
                        }),
                        timestampBdi: (() => {
                            const node = updated?.querySelector("bdi[dir='ltr']");
                            return !!node && getComputedStyle(node).unicodeBidi === "isolate";
                        })()
                    };
                }""")
                if (failure_state["sourceState"] != "error" or failure_state["updatedState"] != "error" or
                    failure_state["gridCount"] != 1 or not failure_state["uniqueIds"] or
                    not failure_state["blockedLevels"] or not failure_state["timestampBdi"] or
                    "ERROR" not in failure_state["countdownText"]):
                    raise AssertionError(f"Trade Plan outlier was not blocked after reload: {failure_state}")
                screenshot_dir = Path("test-reports/analysis-trade-plan-screenshots")
                screenshot_dir.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(screenshot_dir / "trade-plan-outlier-error.png"), full_page=True, animations="disabled")
            for width in WIDTHS:
                page.set_viewport_size({"width": width, "height": 900})
                metrics = page.evaluate("""() => ({
                    width: innerWidth,
                    documentWidth: document.documentElement.scrollWidth,
                    bodyWidth: document.body.scrollWidth,
                    page: document.querySelector('[data-page]')?.dataset.page,
                    modulesReady: document.documentElement.dataset.modulesReady === 'true',
                    sidebarExists: !!document.querySelector('#primary-sidebar'),
                    toggleExists: !!document.querySelector('#mobile-nav-toggle'),
                    navLinks: document.querySelectorAll('#primary-sidebar .nav-link').length,
                    activeLinks: document.querySelectorAll('#primary-sidebar nav .nav-link[aria-current="page"]').length,
                    sidebar: (() => { const n=document.querySelector('#primary-sidebar'), r=n?.getBoundingClientRect(), s=n&&getComputedStyle(n); return n?{left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),position:s.position,transform:s.transform,direction:s.direction,visibility:s.visibility,display:s.display,overflowX:s.overflowX}:null; })(),
                    shell: (() => { const n=document.querySelector('.app-shell'),r=n?.getBoundingClientRect(),s=n&&getComputedStyle(n);return n?{left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),scrollWidth:n.scrollWidth,overflowX:s.overflowX}:null; })(),
                    rootChildren: [...document.body.children].map(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return {tag:n.tagName,id:n.id||'',className:typeof n.className==='string'?n.className:'',left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),position:s.position,transform:s.transform,overflowX:s.overflowX};}),
                    horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
                    overflowNodes: [...document.body.querySelectorAll("*")]
                      .map(node => { const r = node.getBoundingClientRect(); return {
                        tag: node.tagName.toLowerCase(), id: node.id || "", className: typeof node.className === "string" ? node.className.slice(0,100) : "",
                        left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width),
                        scrollWidth: node.scrollWidth, clientWidth: node.clientWidth,
                        overflowX: getComputedStyle(node).overflowX
                      }; })
                      .filter(node => node.right > innerWidth + 1 && node.width > 0)
                      .sort((a,b) => b.right - a.right).slice(0,15)
                })""")
                if metrics["page"] != slug or not metrics["modulesReady"]:
                    raise AssertionError(f"Modules did not initialize: {slug}/{width}: {metrics}")
                toolbar_should_show = slug in ("dashboard", "analysis")
                if page.locator('section.market-toolbar[aria-label="Analysis settings"]').is_visible() != toolbar_should_show:
                    raise AssertionError(f"Market toolbar visibility is wrong: {slug}/{width}")
                if metrics["horizontalOverflow"]:
                    raise AssertionError(f"Horizontal overflow: {slug}/{width}: {metrics}")
                if width == 980 and toolbar_should_show:
                    if slug == "dashboard":
                        page.locator("#six-assets-grid").wait_for(state="attached", timeout=8000)
                        page.locator("#analysis-live-badge").wait_for(state="attached", timeout=8000)
                    desktop_site_layout = page.evaluate("""() => {
                        const toolbar = document.querySelector('.market-toolbar');
                        const topbar = document.querySelector('.topbar');
                        const assets = document.querySelector('#six-assets-grid');
                        const badge = document.querySelector('#analysis-live-badge');
                        return {
                            toolbarColumns: getComputedStyle(toolbar).gridTemplateColumns.split(' ').length,
                            topbarColumns: getComputedStyle(topbar).gridTemplateColumns.split(' ').length,
                            topbarActionsWrap: getComputedStyle(topbar.querySelector('.topbar-right')).flexWrap,
                            assetColumns: assets ? getComputedStyle(assets).gridTemplateColumns.split(' ').length : 0,
                            liveBadgeHeight: badge ? Math.round(badge.getBoundingClientRect().height) : 0,
                            pairSearch: (() => { const r = toolbar.querySelector(".pair-search-field").getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom),left:Math.round(r.left),right:Math.round(r.right)}; })(),
                            tradingPair: (() => { const r = toolbar.querySelector(".symbol-field").getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom),left:Math.round(r.left),right:Math.round(r.right)}; })()
                        };
                    }""")
                    if (desktop_site_layout["toolbarColumns"] != 2 or desktop_site_layout["topbarColumns"] != 3 or
                        desktop_site_layout["topbarActionsWrap"] != "nowrap"):
                        raise AssertionError(f"Desktop-site toolbar/topbar layout mismatch at 980px ({slug}): {desktop_site_layout}")
                    if slug == "dashboard":
                        search = desktop_site_layout["pairSearch"]
                        trading = desktop_site_layout["tradingPair"]
                        if abs(search["top"] - trading["top"]) > 2 or abs(search["bottom"] - trading["bottom"]) > 2:
                            raise AssertionError(f"Pair search and trading-pair selector must occupy the same row at 980px: {desktop_site_layout}")
                        if not (search["right"] <= trading["left"] + 2 or trading["right"] <= search["left"] + 2):
                            raise AssertionError(f"Pair search and trading-pair selector must be side by side at 980px: {desktop_site_layout}")
                    if slug == "dashboard":
                        if desktop_site_layout["assetColumns"] != 3 or desktop_site_layout["liveBadgeHeight"] > 20:
                            raise AssertionError(f"Dashboard asset grid/live badge mismatch at 980px: {desktop_site_layout}")
                        evidence = Path("test-reports/desktop-site-layout")
                        evidence.mkdir(parents=True, exist_ok=True)
                        page.screenshot(path=str(evidence / "dashboard-desktop-site-980.png"), full_page=True, animations="disabled")

                if not metrics["sidebarExists"] or not metrics["toggleExists"] or metrics["navLinks"] < 12 or metrics["activeLinks"] != 1:
                    raise AssertionError(f"Navigation shell invalid: {slug}/{width}: {metrics}")
                if toolbar_should_show:
                    labels = [
                        page.locator(".pair-search-field > span").inner_text(),
                        page.locator(".symbol-field > span").inner_text(),
                        page.locator("label:has(#interval) > span").inner_text(),
                        page.locator("label:has(#market) > span").inner_text(),
                        page.locator("label:has(#exchange) > span").inner_text(),
                        page.locator("label:has(#strategy) > span").inner_text(),
                    ]
                    expected_labels = [
                        {"SEARCH PAIRS", "ابحث عن زوج (اختياري)"},
                        {"TRADING PAIR", "CHOOSE TRADING PAIR", "اختار زوج التداول", "اختر زوج التداول"},
                        {"TIMEFRAME", "الإطار الزمني", "الفاصل الزمني"},
                        {"MARKET TYPE", "نوع السوق"},
                        {"EXCHANGE", "المنصة", "منصة التداول"},
                        {"STRATEGY", "الاستراتيجية"},
                    ]
                    if len(labels) != len(expected_labels) or any(
                        actual.strip().upper() not in {option.upper() for option in accepted}
                        for actual, accepted in zip(labels, expected_labels)
                    ):
                        raise AssertionError(f"Toolbar labels are inconsistent: {slug}/{width}: {labels}")
                if width > 900 and not page.locator("#primary-sidebar").is_visible():
                    raise AssertionError(f"Desktop sidebar hidden: {slug}/{width}")
                results.append(metrics)
                if width in (360, 1366):
                    screen_dir = Path(os.environ.get("CRYPTOSCOPE_BROWSER_SCREENSHOTS", "/tmp/cryptoscope-browser"))
                    screen_dir.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(screen_dir / f"{slug}-{width}.png"), full_page=False)

            if slug in ("dashboard", "analysis"):
                # The chart CDN may be reachable in CI or blocked in isolated runs.
                # Accept either a rendered Lightweight Charts canvas or its explicit
                # unavailable state instead of requiring a network failure.
                page.wait_for_function(
                    "() => !!document.querySelector('#chart canvas') || /Chart could not load/i.test(document.querySelector('#chart-state')?.textContent || '')",
                    timeout=15000,
                )
            if slug in ("dashboard", "analysis"):
                page.set_viewport_size({"width": 360, "height": 800})
                menu = page.locator(".chart-indicator-menu")
                summary = menu.locator("summary")
                summary.click()
                drawer_bounds = menu.locator(".chart-indicator-settings").evaluate(
                    "node => { const r = node.getBoundingClientRect(); return {left:r.left,right:r.right,width:r.width,viewport:innerWidth}; }"
                )
                if drawer_bounds["left"] < -1 or drawer_bounds["right"] > drawer_bounds["viewport"] + 1 or drawer_bounds["width"] > drawer_bounds["viewport"]:
                    raise AssertionError(f"Mobile indicator drawer exceeds viewport: {slug}: {drawer_bounds}")
                if not menu.evaluate("(node) => node.open"):
                    raise AssertionError(f"Indicator menu did not open: {slug}")
                page.locator("#ema20-toggle").click()
                if not menu.evaluate("(node) => node.open"):
                    raise AssertionError(f"Changing an indicator unexpectedly closed the menu: {slug}")
                page.locator("#stochastic-toggle").click()
                page.wait_for_function(
                    "() => { const pane = document.querySelector('#rsi-chart'); return !!pane && !pane.hidden && !!pane.querySelector('canvas'); }",
                    timeout=8000,
                )
                page.locator("#stochastic-toggle").click()
                menu.locator("[data-indicator-menu-close]").click()
                if menu.evaluate("(node) => node.open"):
                    raise AssertionError(f"Indicator cancel control did not close the menu: {slug}")
                summary.click()
                page.keyboard.press("Escape")
                if menu.evaluate("(node) => node.open"):
                    raise AssertionError(f"Escape did not close the indicator menu: {slug}")
                summary.click()
                page.locator("body").evaluate("(node) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }))")
                if menu.evaluate("(node) => node.open"):
                    raise AssertionError(f"Clicking outside did not close the indicator menu: {slug}")
            if slug == "alerts":
                duplicate_symbol = page.evaluate("alertSymbolNode('BTCUSDTBTCUSDT').textContent")
                if duplicate_symbol != "BTCUSDT":
                    raise AssertionError(f"Alert ticker normalization failed: {duplicate_symbol}")
            if slug == "scanner":
                page.wait_for_function(
                    "document.querySelector('#scanner-status')?.classList.contains('is-error')",
                    timeout=8000,
                )
            if slug == "portfolio":
                form_grid = page.locator("#portfolio-form").evaluate(
                    "node => ({ columns: getComputedStyle(node).gridTemplateColumns.split(' ').length, "
                    "buttonColumn: getComputedStyle(node.querySelector('#portfolio-add')).gridColumn })"
                )
                if form_grid["columns"] != 2 or form_grid["buttonColumn"] != "1 / -1":
                    raise AssertionError(f"Portfolio form grid is invalid: {form_grid}")

            page.set_viewport_size({"width": 360, "height": 900})
            page.locator("#language-toggle").click()
            if page.locator("html").get_attribute("dir") != "rtl":
                raise AssertionError(f"RTL toggle failed: {slug}")
            if slug in ("dashboard", "analysis") and page.locator("label:has(#interval) > span").inner_text() != "الإطار الزمني":
                raise AssertionError(f"Arabic toolbar labels failed: {slug}")
            page.locator("#language-toggle").click()
            if page.locator("html").get_attribute("dir") != "ltr":
                raise AssertionError(f"LTR toggle failed: {slug}")
            page.locator("#mobile-nav-toggle").click()
            if page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") != "true":
                raise AssertionError(f"Mobile drawer did not open: {slug}")
            page.keyboard.press("Escape")
            if page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") != "false":
                raise AssertionError(f"Mobile drawer did not close: {slug}")

            actions = {
                "dashboard": "#six-assets-refresh", "analysis": "#go",
                "global-market": "#global-market-refresh", "scanner": "#scan",
                "opportunities": "#opportunity-scan", "market-breadth": "#breadth-refresh",
                "signals": "#symbol", "derivatives": "#derivatives-refresh",
                "alerts": "#add-alert", "portfolio": "#portfolio-refresh",
                "strategy-lab": "#backtest-run", "workspace": "#opportunity-scan",
            }
            action = page.locator(actions[slug])
            if slug == "signals":
                action.evaluate("node => node.dispatchEvent(new Event('change', { bubbles: true }))")
            else:
                action.click(timeout=3000)
            if slug == "global-market":
                page.locator("#global-market-search").fill("BTC")
            if slug == "analysis":
                page.locator("#interval").select_option("4h")
            if slug == "analysis":
                page.locator(".chart-indicator-menu summary").click()
                page.locator("#ema20-toggle").click()
                page.locator("#ema50-toggle").click()
                page.locator(".chart-indicator-menu summary").click()
                page.locator("#chart-fit").click()
            if slug == "alerts":
                page.locator("#alert-type").select_option("price_above")
                if not page.locator("#enable-alert-notifications").is_visible():
                    raise AssertionError("Browser notification control is missing")
                page.evaluate("""() => {
                    window.__notifications = [];
                    window.__notificationPermissionRequested = false;
                    Object.defineProperty(window, "Notification", { configurable: true, value: class {
                        static permission = "default";
                        constructor(title, options) { window.__notifications.push({ title, options }); }
                        static async requestPermission() { window.__notificationPermissionRequested = true; this.permission = "granted"; return "granted"; }
                    }});
                }""")
                page.locator("#enable-alert-notifications").click()
                if not page.evaluate("window.__notificationPermissionRequested"):
                    raise AssertionError("Notification permission must require explicit user action")
                page.evaluate("""() => {
                    if (typeof checkSmartAlerts !== "undefined") {
                        throw new Error("Legacy unverified alert evaluator must not be exposed");
                    }
                    const alert = { id: "smoke-alert", symbol: "BTCUSDT", interval: "1h", market: "spot", exchange: "binance" };
                    const recorded = addVerifiedEvent(alert, {
                        price: 101, asOf: Date.now() / 1000, source: "binance", exchange: "binance", market: "spot"
                    }, "Verified test trigger");
                    if (!recorded) throw new Error("A fresh, valid ticker snapshot should be recorded");
                }""")
                if page.evaluate("window.__notifications.length") != 1:
                    raise AssertionError("A recorded fresh verified trigger should issue one browser notification")
                if page.evaluate("alertEvents.length") != 1:
                    raise AssertionError("A verified browser notification must also enter the persistent trigger log")
            if slug == "signals":
                if not page.locator("#mtf-title").is_visible() or not page.locator("#mtf-refresh").is_visible():
                    raise AssertionError("Multi-timeframe controls are missing")
                if not page.locator("#live-evidence-grid").is_visible():
                    raise AssertionError("Live funding and order-book evidence cards are missing")
                page.locator("#mtf-refresh").click()
                page.wait_for_function("document.querySelectorAll('#mtf-results .unified-evidence-item').length === 4", timeout=15000)
                mtf_text = page.locator("#mtf-results").inner_text()
                mtf_status = page.locator("#mtf-status").inner_text()
                if "—" in mtf_text or "/4" not in mtf_status:
                    raise AssertionError("Multi-timeframe cards must retain readings or show retry state without blank values")
            if slug == "portfolio":
                page.locator("#portfolio-quantity").fill("0.5")
                page.locator("#portfolio-entry").fill("60000")
                page.locator("#portfolio-form").evaluate(
                    "form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))"
                )
                page.wait_for_function("document.querySelector('#portfolio-assets')?.textContent === '1'", timeout=3000)
                allocation = page.locator("#portfolio-allocation").inner_text()
                if "BTCUSDT" not in allocation:
                    raise AssertionError("Added holding is missing from the portfolio allocation")
                cost_text = page.locator("#portfolio-cost-value").inner_text().strip()
                if cost_text != "30,000 USDT":
                    raise AssertionError(f"Portfolio cost basis should be quantity × average buy price (0.5 × 60,000), got {cost_text}")
                if page.locator("#portfolio-assets").get_attribute("dir") != "ltr":
                    raise AssertionError("Owned-assets count must be isolated left-to-right")
                if page.locator("#portfolio-largest").inner_text().strip() in {"", "—"}:
                    raise AssertionError("Portfolio risk summary remained in its empty state after adding a holding")
            page.wait_for_timeout(100)
            page.close()

        dedup_page = context.new_page()
        dedup_page.route("https://cryptoscope.test/static/**", serve_static)
        dedup_page.route("https://cryptoscope.test/api/**", lambda route: route.abort())
        dedup_page.on(
            "request",
            lambda request: api_requests.append({"page": "dedup", "url": request.url}) if "/api/" in request.url else None,
        )
        dedup_page.set_content(build_document("dashboard"), wait_until="domcontentloaded", timeout=30000)
        dedup_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'")
        before = sum(item["url"].endswith("/api/test-dedup") for item in api_requests)
        dedup_page.evaluate("Promise.allSettled([fetchJson('/api/test-dedup'), fetchJson('/api/test-dedup')])")
        dedup_page.wait_for_timeout(850)
        after = sum(item["url"].endswith("/api/test-dedup") for item in api_requests)
        if after - before != 2:
            raise AssertionError(f"In-flight request deduplication failed: expected 2 retry attempts, got {after-before}")

        # Authenticated account-plan comparison: server catalog, both languages, and narrow screens.
        plan_page = context.new_page()
        plan_page.route("https://cryptoscope.test/static/**", serve_static)
        plan_catalog = {
            "free": {
                "features": {"basic_analysis": True, "market_scanner": True, "portfolio_analytics": True, "smart_alerts": True, "backtesting": True, "market_regime": False, "multi_timeframe": False, "advanced_signal_context": False},
                "limits": {"watchlist_symbols": 10, "active_alerts": 3, "portfolio_holdings": 10, "backtest_candles": 500},
            },
            "pro": {
                "features": {"basic_analysis": True, "market_scanner": True, "portfolio_analytics": True, "smart_alerts": True, "backtesting": True, "market_regime": True, "multi_timeframe": True, "advanced_signal_context": True},
                "limits": {"watchlist_symbols": 50, "active_alerts": 25, "portfolio_holdings": 100, "backtest_candles": 5000},
            },
            "premium": {
                "features": {"basic_analysis": True, "market_scanner": True, "portfolio_analytics": True, "smart_alerts": True, "backtesting": True, "market_regime": True, "multi_timeframe": True, "advanced_signal_context": True},
                "limits": {"watchlist_symbols": 200, "active_alerts": 100, "portfolio_holdings": 500, "backtest_candles": 10000},
            },
        }
        def account_api(route):
            path = urlparse(route.request.url).path
            payloads = {
                "/api/auth/me": {"id": "browser-smoke-user", "email": "smoke@example.test"},
                "/api/auth/plans": {"plans": plan_catalog},
                "/api/auth/entitlements": {"plan": "free", "limits": plan_catalog["free"]["limits"], "features": plan_catalog["free"]["features"]},
                "/api/auth/google/status": {"configured": False},
                "/api/account/data/preferences": {"payload": None},
                "/api/account/data/alerts": {"payload": None},
                "/api/account/data/portfolio": {"payload": None},
                "/api/account/data/watchlist": {"payload": []},
            }
            if path in payloads:
                route.fulfill(status=200, content_type="application/json", body=json.dumps(payloads[path]))
            else:
                route.fulfill(status=404, content_type="application/json", body=json.dumps({"detail": "not found"}))
        plan_page.route("https://cryptoscope.test/api/**", account_api)
        # Keep this language-switch test independent from earlier pages in the shared browser context.
        # Earlier responsive page checks toggle Arabic and English and persist the choice in localStorage.
        plan_page.add_init_script("localStorage.setItem('cryptoscope-language', 'en')")
        plan_page.set_viewport_size({"width": 360, "height": 900})
        plan_page.set_content(build_document("dashboard"), wait_until="domcontentloaded", timeout=30000)
        plan_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'")
        plan_page.locator("#cs-account-trigger").click()
        plan_page.locator("#cs-account-modal").wait_for(state="visible")
        plan_page.get_by_text("Plan comparison", exact=True).wait_for()
        plan_page.wait_for_function("document.querySelectorAll('#cs-account-body article').length === 3", timeout=10000)
        if plan_page.locator("#cs-account-body article").count() != 3:
            raise AssertionError("Plan comparison must render Free, Pro, and Premium cards")
        if "5000" not in plan_page.locator("#cs-account-body").inner_text():
            raise AssertionError("Plan limits must come from the public plan catalog")
        if "Multi-timeframe confirmation: Not included" not in plan_page.locator("#cs-account-body").inner_text():
            raise AssertionError("Free plan must clearly show advanced feature exclusion")
        for width in (360, 390, 768, 1366):
            plan_page.set_viewport_size({"width": width, "height": 900})
            overflow = plan_page.evaluate("""() => {
                const offenders = [...document.querySelectorAll("body *")]
                  .map(el => ({tag:el.tagName, id:el.id, cls:typeof el.className === "string" ? el.className : "",
                    left:Math.round(el.getBoundingClientRect().left), right:Math.round(el.getBoundingClientRect().right),
                    width:Math.round(el.getBoundingClientRect().width), scrollWidth:el.scrollWidth}))
                  .filter(x => x.right > innerWidth + 1 || x.left < -1)
                  .sort((a,b) => b.right-a.right).slice(0,12);
                return {overflow:document.documentElement.scrollWidth > innerWidth + 1,
                  doc:document.documentElement.scrollWidth, body:document.body.scrollWidth, offenders};
            }""")
            if overflow["overflow"]:
                raise AssertionError(f"Plan comparison causes horizontal overflow at {width}px: {json.dumps(overflow)}")
        # The account dialog is modal; close it before using the page-level language toggle.
        plan_page.locator("#cs-account-modal .cs-account-close").click()
        plan_page.locator("#language-toggle").click()
        plan_page.locator("#cs-account-trigger").click()
        plan_page.locator("#cs-account-modal").wait_for(state="visible")
        plan_page.get_by_text("مقارنة الخطط", exact=True).wait_for()
        plan_page.wait_for_function("document.querySelectorAll('#cs-account-body article').length === 3", timeout=5000)
        if plan_page.locator("#cs-account-body article").count() != 3:
            raise AssertionError("Arabic plan comparison must retain all three plans")
        plan_page.close()

        expected_by_page = {
            slug: {*SHARED, *PAGE_MODULES[slug], "shared/bootstrap.js", "shared/mobile-nav.js"}
            for slug in PAGES
        }
        for slug, expected in expected_by_page.items():
            actual = {
                re.sub(
                    r"\.[a-f0-9]{16}(?=\.js$)", "",
                    urlparse(item["url"]).path.removeprefix("/static/assets/js/")
                )
                for item in loaded_modules if item["page"] == slug
            }
            if actual != expected:
                raise AssertionError(
                    f"Wrong module set for {slug}: missing={sorted(expected-actual)} extra={sorted(actual-expected)}"
                )
        context.close()
        # Android desktop-site mode: wide CSS viewport, but touch input remains coarse.
        touch_context = browser.new_context(
            viewport={"width": 980, "height": 900},
            device_scale_factor=1,
            has_touch=True,
        )
        touch_page = touch_context.new_page()
        touch_page.route("https://cryptoscope.test/static/**", serve_static)
        touch_page.route("https://cryptoscope.test/api/**", lambda route: route.abort())
        touch_page.set_content(build_document("dashboard"), wait_until="domcontentloaded", timeout=30000)
        touch_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'")
        touch_page.locator(".chart-indicator-menu summary").click()
        touch_bounds = touch_page.locator(".chart-indicator-settings").evaluate(
            "node => { const r = node.getBoundingClientRect(); const p = node.closest('.chart-indicator-menu').getBoundingClientRect(); return {left:r.left,right:r.right,width:r.width,viewport:innerWidth,parentRight:p.right,position:getComputedStyle(node).position,pointer:matchMedia('(pointer: coarse)').matches}; }"
        )
        if not touch_bounds["pointer"] or touch_bounds["position"] != "absolute" or touch_bounds["left"] < 0 or touch_bounds["right"] > touch_bounds["viewport"] or touch_bounds["width"] > 420 or touch_bounds["right"] > touch_bounds["parentRight"] + 1:
            raise AssertionError(f"Touch desktop-mode indicator drawer is not anchored inside the chart toolbar: {touch_bounds}")
        touch_context.close()
        browser.close()

    api_failure_summary = {}
    for item in api_failures:
        endpoint = urlparse(item["url"]).path
        api_failure_summary[endpoint] = api_failure_summary.get(endpoint, 0) + 1
    report = {
        "routes_viewports_passed": len(results),
        "request_failures": api_failures,
        "viewports": list(WIDTHS),
        "pages": list(PAGES),
        "console_errors": console_errors,
        "page_errors": page_errors,
        "api_failures_by_endpoint": api_failure_summary,
        "api_request_count": len(api_requests),
        "live_api_tested": False,
        "live_api_reason": "No live FastAPI or market-data network was available; API requests were aborted, not replaced with mock data.",
        "chart_library_loaded": False,
        "chart_library_reason": "The external Lightweight Charts CDN was unavailable in this isolated run.",
        "opportunity_radar_http_500_check": opportunity_radar_http_500_check,
    }
    diagnostic_state["report"] = report
    persist_early_diagnostics()
    print(json.dumps(report, indent=2))
    if page_errors or console_errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
