"""Real Chromium responsive and interaction smoke tests for the 12 standalone pages.

The test intentionally aborts API requests: it verifies request paths and graceful failure
states without substituting fabricated market data. Run against a network-enabled deployment
separately to validate live exchange feeds and the external chart library.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "static"
WIDTHS = (360, 390, 430, 768, 1024, 1366)
PAGES = (
    "dashboard", "analysis", "global-market", "scanner", "opportunities",
    "market-breadth", "signals", "derivatives", "alerts", "portfolio",
    "strategy-lab", "workspace",
)
SHARED = (
    "shared/core.js", "shared/language-state.js", "shared/language-ui.js",
    "shared/account-ui.js",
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
    html = html.replace(
        '<link rel="stylesheet" href="/static/style.css?v=20261215-ui-rebuild1">',
        f"<style>{css}</style>",
    )
    html = html.replace(
        '<script defer src="https://unpkg.com/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js"></script>',
        "",
    )
    html = html.replace(
        '<script defer src="/static/config.js?v=20261214-portfolio1"></script>',
        '<script>window.CRYPTOSCOPE_API_BASE = "";</script>',
    )
    html = html.replace('<script defer src="/static/app.js?v=20261216-modules1"></script>', "")
    html = html.replace(
        "<head>",
        "<head><base href='https://cryptoscope.test/static/'>"
        "<script>const __store = new Map(); const __storage = {"
        "getItem: key => __store.has(key) ? __store.get(key) : null,"
        "setItem: (key, value) => __store.set(key, String(value)),"
        "removeItem: key => __store.delete(key), clear: () => __store.clear() };"
        "Object.defineProperty(window, 'localStorage', { value: __storage, configurable: true });"
        "Object.defineProperty(window, 'sessionStorage', { value: __storage, configurable: true });</script>",
    )
    loader = '<script src="https://cryptoscope.test/static/app.js?v=20261216-modules1"></script>'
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
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        context = browser.new_context(viewport={"width": 360, "height": 900}, device_scale_factor=1)
        for slug in PAGES:
            page = context.new_page()
            page.route("https://cryptoscope.test/static/**", serve_static)
            page.route("https://cryptoscope.test/api/**", lambda route: route.abort())
            page.on(
                "request",
                lambda request, s=slug: loaded_modules.append({"page": s, "url": request.url})
                if "/static/js/" in request.url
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
                if msg.type == "error" and not msg.text.startswith("Failed to load resource:") else None,
            )
            page.on("pageerror", lambda error, s=slug: page_errors.append({"page": s, "text": str(error)}))
            page.set_content(build_document(slug), wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'")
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
                    horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1
                })""")
                if metrics["page"] != slug or not metrics["modulesReady"]:
                    raise AssertionError(f"Modules did not initialize: {slug}/{width}: {metrics}")
                if metrics["horizontalOverflow"]:
                    raise AssertionError(f"Horizontal overflow: {slug}/{width}: {metrics}")
                if not metrics["sidebarExists"] or not metrics["toggleExists"] or metrics["navLinks"] < 12 or metrics["activeLinks"] != 1:
                    raise AssertionError(f"Navigation shell invalid: {slug}/{width}: {metrics}")
                labels = [
                    page.locator(".pair-search-field > span").inner_text(),
                    page.locator(".symbol-field > span").inner_text(),
                    page.locator("label:has(#interval) > span").inner_text(),
                    page.locator("label:has(#market) > span").inner_text(),
                    page.locator("label:has(#exchange) > span").inner_text(),
                    page.locator("label:has(#strategy) > span").inner_text(),
                ]
                expected = ["SEARCH PAIRS", "TRADING PAIR", "TIMEFRAME", "MARKET TYPE", "EXCHANGE", "STRATEGY"]
                if labels != expected:
                    raise AssertionError(f"Toolbar labels are inconsistent: {slug}/{width}: {labels}")
                if width > 900 and not page.locator("#primary-sidebar").is_visible():
                    raise AssertionError(f"Desktop sidebar hidden: {slug}/{width}")
                results.append(metrics)
                if width in (360, 1366):
                    screen_dir = Path(os.environ.get("CRYPTOSCOPE_BROWSER_SCREENSHOTS", "/tmp/cryptoscope-browser"))
                    screen_dir.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(screen_dir / f"{slug}-{width}.png"), full_page=False)

            page.set_viewport_size({"width": 360, "height": 900})
            page.locator("#language-toggle").click()
            if page.locator("html").get_attribute("dir") != "rtl":
                raise AssertionError(f"RTL toggle failed: {slug}")
            if page.locator("label:has(#interval) > span").inner_text() != "الإطار الزمني":
                raise AssertionError(f"Arabic toolbar labels failed: {slug}")
            if slug == "analysis":
                for width in (360, 1366):
                    page.set_viewport_size({"width": width, "height": 900})
                    layout = page.locator("#asset-analysis-toolbar").evaluate("""toolbar => {
                        const rect = selector => {
                            const node = toolbar.querySelector(selector);
                            const r = node.getBoundingClientRect();
                            return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width};
                        };
                        const style = getComputedStyle(toolbar);
                        return {
                            display:style.display,
                            columns:style.gridTemplateColumns.split(" ").length,
                            columnGap:style.columnGap,
                            rowGap:style.rowGap,
                            alignItems:style.alignItems,
                            symbol:rect(".symbol-field"),
                            timeframe:rect(".timeframe-field"),
                            market:rect(".market-field"),
                            exchange:rect(".exchange-field"),
                            strategy:rect(".strategy-field"),
                            search:rect(".pair-search-field"),
                            button:rect("#go"),
                            picker:rect("#coin-picker"),
                            status:rect("#pair-picker-status"),
                            width:toolbar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
                        };
                    }""")
                    if layout["display"] != "grid" or layout["columns"] != 2:
                        raise AssertionError(f"Analysis filters are not a two-column grid at {width}px: {layout}")
                    if layout["columnGap"] != "12px" or layout["rowGap"] != "12px" or layout["alignItems"] != "start":
                        raise AssertionError(f"Analysis filter spacing/alignment changed at {width}px: {layout}")
                    for first, second in (("symbol","timeframe"),("market","exchange"),("strategy","search")):
                        if abs(layout[first]["top"] - layout[second]["top"]) > 1:
                            raise AssertionError(f"Filter row mismatch at {width}px: {first}/{second}: {layout}")
                        if abs(layout[first]["left"] - layout[second]["left"]) < 1:
                            raise AssertionError(f"Filter columns overlap at {width}px: {first}/{second}: {layout}")
                    if layout["button"]["top"] < max(layout["strategy"]["bottom"], layout["search"]["bottom"]) - 1:
                        raise AssertionError(f"Analyze button is not below all filter fields at {width}px: {layout}")
                    if layout["button"]["width"] < layout["width"] - 2:
                        raise AssertionError(f"Analyze button does not span the full row at {width}px: {layout}")
                    if layout["status"]["top"] < layout["picker"]["bottom"] - 1:
                        raise AssertionError(f"Pair availability status is not below the Bitcoin selector: {layout}")
                page.evaluate("loadTradingPairs()")
                if page.locator("#symbol").input_value() != "BTCUSDT":
                    raise AssertionError("Bitcoin disappeared after the pair API fallback")
                cached = page.evaluate("JSON.parse(localStorage.getItem('cryptoscope:pair-options:v1') || '{}')")
                if not any(item.get("symbol") == "BTCUSDT" for values in cached.values() for item in values):
                    raise AssertionError(f"Default Bitcoin pair was not cached: {cached}")
                page.set_viewport_size({"width": 1366, "height": 900})
                page.evaluate("loadTradingPairs()")
                if "تعذر تحميل الأزواج" in page.locator("#pair-picker-status").inner_text():
                    raise AssertionError("Cached pair list showed an API error after switching to desktop width")
                if page.locator("#symbol").input_value() != "BTCUSDT":
                    raise AssertionError("Bitcoin disappeared after switching responsive modes")
                page.set_viewport_size({"width": 360, "height": 900})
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
            if slug in ("analysis", "scanner", "strategy-lab"):
                page.locator("#interval").select_option("4h")
            if slug == "analysis":
                page.locator("#ema20-toggle").click()
                page.locator("#ema50-toggle").click()
                page.locator("#chart-fit").click()
            if slug == "alerts":
                page.locator("#alert-type").select_option("price_above")
            if slug == "portfolio":
                page.locator("#portfolio-form").evaluate(
                    "form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))"
                )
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

        expected_by_page = {
            slug: {*SHARED, *PAGE_MODULES[slug], "shared/bootstrap.js", "shared/mobile-nav.js"}
            for slug in PAGES
        }
        for slug, expected in expected_by_page.items():
            actual = {
                urlparse(item["url"]).path.removeprefix("/static/js/")
                for item in loaded_modules if item["page"] == slug
            }
            if actual != expected:
                raise AssertionError(
                    f"Wrong module set for {slug}: missing={sorted(expected-actual)} extra={sorted(actual-expected)}"
                )
        context.close()
        browser.close()

    api_failure_summary = {}
    for item in api_failures:
        endpoint = urlparse(item["url"]).path
        api_failure_summary[endpoint] = api_failure_summary.get(endpoint, 0) + 1
    report = {
        "routes_viewports_passed": len(results),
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
    }
    report_path = Path(os.environ.get("CRYPTOSCOPE_BROWSER_REPORT", "/tmp/cryptoscope-browser-report.json"))
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    if page_errors or console_errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
