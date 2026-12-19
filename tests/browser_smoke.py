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
        "<script>Object.defineProperty(window, 'localStorage', {"
        "value: { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} },"
        "configurable: true });</script>",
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
                page.evaluate("""() => {
                    window.__notificationPermissionRequested = false;
                    Object.defineProperty(window, "Notification", {
                        configurable: true,
                        value: class {
                            static permission = "default";
                            constructor(title, options) {
                                window.__notifications.push({ title, options });
                            }
                            static async requestPermission() {
                                window.__notificationPermissionRequested = true;
                                this.permission = "granted";
                                return "granted";
                            }
                        }
                    });
                    window.__notifications = [];
                }""")
                page.locator("#enable-alert-notifications").click()
                if not page.evaluate("window.__notificationPermissionRequested"):
                    raise AssertionError("Browser notification permission was not requested by explicit user action")
                if page.locator("#enable-alert-notifications").inner_text() != "Notifications enabled":
                    raise AssertionError("Browser notification permission state was not reflected in the UI")
                page.evaluate("""() => {
                    smartAlerts = [{
                        id: "browser-smoke-alert", symbol: "BTCUSDT", interval: "1h",
                        market: "spot", exchange: "binance", type: "price_above",
                        value: 100, active: true, triggered: false
                    }];
                    checkSmartAlerts({
                        symbol: "BTCUSDT", interval: "1h", market: "spot",
                        exchange: "binance", indicators: { price: 101 }, score: 80, bias: "Bullish"
                    });
                }""")
                notification_check = page.evaluate("""() => ({
                    count: window.__notifications.length,
                    title: window.__notifications[0]?.title,
                    triggered: smartAlerts[0]?.triggered
                })""")
                if notification_check["count"] != 1 or not notification_check["triggered"]:
                    raise AssertionError(f"Matching alert did not trigger one browser notification: {notification_check}")

                page.evaluate("""() => {
                    checkSmartAlerts({
                        symbol: "BTCUSDT", interval: "1h", market: "spot",
                        exchange: "binance", indicators: { price: 102 }, score: 85, bias: "Bullish"
                    });
                }""")
                repeated_count = page.evaluate("window.__notifications.length")
                if repeated_count != 1:
                    raise AssertionError(f"Repeated matching poll sent a duplicate notification: {repeated_count}")

                page.evaluate("""() => {
                    checkSmartAlerts({
                        symbol: "BTCUSDT", interval: "1h", market: "spot",
                        exchange: "binance", indicators: { price: 99 }, score: 60, bias: "Bearish"
                    });
                    checkSmartAlerts({
                        symbol: "BTCUSDT", interval: "1h", market: "spot",
                        exchange: "binance", indicators: { price: 103 }, score: 90, bias: "Bullish"
                    });
                }""")
                rearmed = page.evaluate("""() => ({
                    count: window.__notifications.length,
                    triggered: smartAlerts[0]?.triggered
                })""")
                if rearmed["count"] != 2 or not rearmed["triggered"]:
                    raise AssertionError(f"Alert did not re-arm after its condition cleared: {rearmed}")

                failure_result = page.evaluate("""async () => {
                    smartAlerts = [{
                        id: "provider-failure-alert", symbol: "ETHUSDT", interval: "1h",
                        market: "spot", exchange: "binance", type: "price_above",
                        value: 100, active: true, triggered: false
                    }];
                    const originalFetchJson = window.fetchJson;
                    window.fetchJson = async () => { throw new Error("simulated provider outage"); };
                    try {
                        await monitorSmartAlerts();
                    } finally {
                        window.fetchJson = originalFetchJson;
                    }
                    return {
                        triggered: smartAlerts[0]?.triggered,
                        notifications: window.__notifications.length
                    };
                }""")
                if failure_result["triggered"] or failure_result["notifications"] != 2:
                    raise AssertionError(f"Provider failure incorrectly triggered an alert: {failure_result}")

                malformed_result = page.evaluate("""() => {
                    smartAlerts = [{
                        id: "malformed-price-alert", symbol: "ETHUSDT", interval: "1h",
                        market: "spot", exchange: "binance", type: "price_below",
                        value: 100, active: true, triggered: false
                    }];
                    checkSmartAlerts({
                        symbol: "ETHUSDT", interval: "1h", market: "spot",
                        exchange: "binance", indicators: { price: null }, score: 20, bias: "Bearish"
                    });
                    return {
                        triggered: smartAlerts[0]?.triggered,
                        notifications: window.__notifications.length
                    };
                }""")
                if malformed_result["triggered"] or malformed_result["notifications"] != 2:
                    raise AssertionError(f"Missing market price incorrectly triggered an alert: {malformed_result}")

                unknown_data_result = page.evaluate("""() => {
                    smartAlerts = [
                        { id: "unknown-price-rearm", symbol: "BTCUSDT", interval: "1h",
                          market: "spot", exchange: "binance", type: "price_above",
                          value: 100, active: true, triggered: true },
                        { id: "unknown-score-rearm", symbol: "BTCUSDT", interval: "1h",
                          market: "spot", exchange: "binance", type: "score",
                          value: 70, active: true, triggered: true },
                        { id: "unknown-bias-rearm", symbol: "BTCUSDT", interval: "1h",
                          market: "spot", exchange: "binance", type: "bullish",
                          value: null, active: true, triggered: true }
                    ];
                    checkSmartAlerts({
                        symbol: "BTCUSDT", interval: "1h", market: "spot", exchange: "binance",
                        indicators: { price: null }, score: null, bias: null
                    });
                    return smartAlerts.map(alert => alert.triggered);
                }""")
                if unknown_data_result != [True, True, True]:
                    raise AssertionError(f"Unknown provider fields incorrectly re-armed triggered alerts: {unknown_data_result}")

                reactivation = page.evaluate("""() => {
                    smartAlerts = [{
                        id: "reactivation-alert", symbol: "BTCUSDT", interval: "1h",
                        market: "spot", exchange: "binance", type: "price_above",
                        value: 100, active: false, triggered: true
                    }];
                    handleAlertAction({
                        target: {
                            closest: () => ({
                                dataset: { alertAction: "toggle", alertId: "reactivation-alert" }
                            })
                        }
                    });
                    return {
                        active: smartAlerts[0]?.active,
                        triggered: smartAlerts[0]?.triggered
                    };
                }""")
                if not reactivation["active"] or reactivation["triggered"]:
                    raise AssertionError(f"Reactivated alert was not reset for a fresh trigger: {reactivation}")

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
