"""Real-browser smoke test against a running FastAPI origin (no API interception)."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.getenv("CRYPTOSCOPE_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
PAGES = ("dashboard", "analysis", "global-market", "scanner", "opportunities",
         "market-breadth", "signals", "derivatives", "alerts", "portfolio",
         "strategy-lab", "workspace")
WIDTHS = (360, 390, 768, 1366)


def main():
    report = {"base_url": BASE, "pages": [], "http_errors": [], "expected_gated_responses": [], "request_failures": [],
              "console_errors": [], "page_errors": [], "api_responses": [],
              "api_responses_are_live": True, "workspace_visual_checks": [], "workspace_screenshots": []}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        context = browser.new_context(viewport={"width": 360, "height": 900})
        for slug in PAGES:
            page = context.new_page()
            page.on("response", lambda r: report["http_errors"].append(
                {"url": r.url, "status": r.status}) if r.status >= 400 else None)
            page.on("requestfailed", lambda r: report["request_failures"].append(
                {"url": r.url, "failure": r.failure}))
            page.on("console", lambda m: report["console_errors"].append(
                {"page": slug, "text": m.text}) if m.type == "error" else None)
            page.on("pageerror", lambda e: report["page_errors"].append(
                {"page": slug, "text": str(e)}))
            page.on("response", lambda r: report["api_responses"].append(
                {"page": slug, "url": r.url, "status": r.status})
                if "/api/" in r.url else None)
            response = page.goto(f"{BASE}/{slug}", wait_until="domcontentloaded", timeout=45000)
            if response is None or response.status >= 400:
                raise AssertionError(f"Page route failed: /{slug}: {response.status if response else 'no response'}")
            page.wait_for_selector("[data-page]", timeout=20000)
            page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
            if slug == "workspace":
                page.wait_for_function("""() => ["breadth-status","derivatives-status","orderbook-status","scanner-status"].every(id => document.getElementById(id)?.textContent?.trim())""", timeout=30000)
                Path("test-reports/workspace-screenshots").mkdir(parents=True, exist_ok=True)
            for width in WIDTHS:
                page.set_viewport_size({"width": width, "height": 900})
                metrics = page.evaluate("""() => ({
                    width: innerWidth,
                    documentWidth: document.documentElement.scrollWidth,
                    page: document.querySelector('[data-page]')?.dataset.page,
                    modulesReady: document.documentElement.dataset.modulesReady === 'true',
                    horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1
                })""")
                if metrics["page"] != slug or not metrics["modulesReady"] or metrics["horizontalOverflow"]:
                    raise AssertionError(f"UI layout/module failure: {slug}: {metrics}")
                if slug == "workspace":
                    visual = page.evaluate("""() => {
                        const groups = [".breadth-metrics .metric-card", ".derivatives-metrics .metric-card", ".portfolio-metrics > *"];
                        const overlaps = [];
                        for (const selector of groups) {
                            const nodes = [...document.querySelectorAll(selector)].filter(node => node.getClientRects().length);
                            for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
                                const a = nodes[i].getBoundingClientRect(), b = nodes[j].getBoundingClientRect();
                                const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                                const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                                if (overlapX > 1 && overlapY > 1) overlaps.push({selector, a: i, b: j, overlapX, overlapY});
                            }
                        }
                        const clipped = [...document.querySelectorAll(".metric-card h3, .portfolio-holding-price, .portfolio-asset-details")]
                          .filter(node => node.getClientRects().length && node.scrollWidth > node.clientWidth + 2)
                          .map(node => ({className: node.className, text: node.textContent, clientWidth: node.clientWidth, scrollWidth: node.scrollWidth}));
                        return {overlaps, clipped, documentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth};
                    }""")
                    if visual["overlaps"] or visual["clipped"]:
                        raise AssertionError(f"Workspace cards/numeric values overlap or clip at {width}px: {visual}")
                    report["workspace_visual_checks"].append({"direction": page.locator("html").get_attribute("dir"), "width": width, "overlap_count": 0, "clipped_count": 0})
                    shot = Path("test-reports/workspace-screenshots") / f"workspace-{width}-ltr.png"
                    page.screenshot(path=str(shot), full_page=True, animations="disabled")
                    report["workspace_screenshots"].append(str(shot))
                if slug == "analysis":
                    toolbar_grid = page.locator("#asset-analysis-toolbar").evaluate("""node => {
                        const rect = selector => {
                            const element = node.querySelector(selector);
                            const box = element.getBoundingClientRect();
                            const itemStyle = getComputedStyle(element);
                            return {
                                top: box.top, left: box.left, right: box.right, width: box.width,
                                gridRowStart: itemStyle.gridRowStart, gridColumnStart: itemStyle.gridColumnStart,
                                gridColumnEnd: itemStyle.gridColumnEnd
                            };
                        };
                        const style = getComputedStyle(node);
                        return {
                            display: style.display,
                            columns: style.gridTemplateColumns.trim().split(/\\s+/).length,
                            toolbarWidth: node.getBoundingClientRect().width,
                            symbol: rect(".symbol-field"),
                            search: rect(".pair-search-field"),
                            exchange: rect(".exchange-field"),
                            market: rect(".market-field"),
                            timeframe: rect(".timeframe-field"),
                            strategy: rect(".strategy-field"),
                            button: rect("#go")
                        };
                    }""")
                    if toolbar_grid["display"] != "grid" or toolbar_grid["columns"] != 2:
                        raise AssertionError(f"Asset analysis toolbar is not a two-column grid at {width}px: {toolbar_grid}")
                    expected_placements = {
                        "symbol": ("1", "1"), "search": ("1", "2"),
                        "exchange": ("2", "1"), "market": ("2", "2"),
                        "timeframe": ("3", "1"), "strategy": ("3", "2")
                    }
                    for field, (expected_row, expected_column) in expected_placements.items():
                        actual = toolbar_grid[field]
                        if (actual["gridRowStart"], actual["gridColumnStart"]) != (expected_row, expected_column):
                            raise AssertionError(f"Asset analysis field has incorrect grid placement at {width}px ({field}): {toolbar_grid}")
                    if (toolbar_grid["button"]["gridRowStart"], toolbar_grid["button"]["gridColumnStart"],
                        toolbar_grid["button"]["gridColumnEnd"]) != ("4", "1", "3"):
                        raise AssertionError(f"Analyze button does not span the fourth grid row at {width}px: {toolbar_grid}")
                    for first, second in (("symbol", "search"), ("exchange", "market"), ("timeframe", "strategy")):
                        if abs(toolbar_grid[first]["top"] - toolbar_grid[second]["top"]) > 2:
                            raise AssertionError(f"Asset analysis fields are not horizontally paired at {width}px ({first}/{second}): {toolbar_grid}")
                    if toolbar_grid["button"]["width"] < toolbar_grid["toolbarWidth"] - 4:
                        raise AssertionError(f"Analyze button does not span both columns at {width}px: {toolbar_grid}")
            page.set_viewport_size({"width": 360, "height": 900})
            page.locator("#language-toggle").click()
            page.wait_for_function("document.documentElement.dir === 'rtl'", timeout=3000)
            if page.locator("html").get_attribute("dir") != "rtl":
                raise AssertionError(f"RTL toggle failed: {slug}")
            if slug == "workspace":
                for width in WIDTHS:
                    page.set_viewport_size({"width": width, "height": 900})
                    page.wait_for_timeout(150)
                    visual = page.evaluate("""() => {
                        const groups = [".breadth-metrics .metric-card", ".derivatives-metrics .metric-card", ".portfolio-metrics > *"];
                        const overlaps = [];
                        for (const selector of groups) {
                            const nodes = [...document.querySelectorAll(selector)].filter(node => node.getClientRects().length);
                            for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
                                const a = nodes[i].getBoundingClientRect(), b = nodes[j].getBoundingClientRect();
                                if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1) overlaps.push(selector);
                            }
                        }
                        const clipped = [...document.querySelectorAll(".metric-card h3, .portfolio-holding-price, .portfolio-asset-details")]
                          .filter(node => node.getClientRects().length && node.scrollWidth > node.clientWidth + 2).length;
                        return {overlaps, clipped, overflow: document.documentElement.scrollWidth > innerWidth + 1};
                    }""")
                    if visual["overlaps"] or visual["clipped"] or visual["overflow"]:
                        raise AssertionError(f"Workspace RTL layout failure at {width}px: {visual}")
                    report["workspace_visual_checks"].append({"direction": "rtl", "width": width, "overlap_count": 0, "clipped_count": 0})
                    shot = Path("test-reports/workspace-screenshots") / f"workspace-{width}-rtl.png"
                    page.screenshot(path=str(shot), full_page=True, animations="disabled")
                    report["workspace_screenshots"].append(str(shot))
            page.locator("#language-toggle").click()
            page.wait_for_function("document.documentElement.dir === 'ltr'", timeout=3000)
            page.locator("#mobile-nav-toggle").click()
            page.wait_for_function("document.getElementById('mobile-nav-toggle')?.getAttribute('aria-expanded') === 'true'", timeout=3000)
            if page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") != "true":
                raise AssertionError(f"Mobile navigation failed: {slug}")
            nav_links = page.locator("#primary-sidebar .nav-link")
            if nav_links.count() < 11:
                raise AssertionError(f"Expected all workspace links on {slug}; found {nav_links.count()}")
            if slug == "analysis":
                page.locator("#sidebar-backdrop").click(force=True)
                page.wait_for_function("document.getElementById('mobile-nav-toggle')?.getAttribute('aria-expanded') === 'false'", timeout=3000)
                if page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") != "false":
                    raise AssertionError("Mobile navigation did not close after backdrop dismissal")
                page.wait_for_function("() => !!document.querySelector('#chart canvas, #chart svg')", timeout=20000)
                pair_checks = []
                for exchange in ("binance", "bybit", "okx"):
                    for market in ("spot", "futures"):
                        if page.locator("#exchange").input_value() == exchange:
                            alternate_exchange = "bybit" if exchange != "bybit" else "binance"
                            page.locator("#exchange").select_option(alternate_exchange)
                            page.wait_for_timeout(75)
                        if page.locator("#market").input_value() == market:
                            alternate_market = "futures" if market == "spot" else "spot"
                            page.locator("#market").select_option(alternate_market)
                            page.wait_for_timeout(75)
                        page.evaluate("""() => {
                            try { fetchJsonCache.clear(); fetchJsonInFlight.clear(); } catch {}
                            for (let i = localStorage.length - 1; i >= 0; i--) {
                                const key = localStorage.key(i);
                                if (key && key.startsWith("cryptoscope-api-swr-v2:")) localStorage.removeItem(key);
                            }
                        }""")
                        with page.expect_response(lambda r, e=exchange, m=market: "/api/market-universe?" in r.url and f"exchange={e}" in r.url and f"market={m}" in r.url, timeout=40000) as pair_response:
                            page.locator("#exchange").select_option(exchange)
                            page.locator("#market").select_option(market)
                        response = pair_response.value
                        if response.status != 200:
                            raise AssertionError(f"Pair universe failed for {exchange}/{market}: HTTP {response.status}")
                        page.wait_for_function("""() => {
                            const s = document.querySelector('#pair-picker-status');
                            return s && s.dataset.state !== 'loading' && s.dataset.state !== '';
                        }""", timeout=40000)
                        state = page.locator("#pair-picker-status").get_attribute("data-state")
                        if state != "success":
                            detail = page.locator("#pair-picker-status").evaluate("(e) => ({text:e.textContent, error:e.dataset.errorMessage})")
                            raise AssertionError(f"Pair picker UI failed for {exchange}/{market}: {detail}")
                        option_count = page.locator("#symbol option").count()
                        if option_count < 2:
                            raise AssertionError(f"No selectable pairs for {exchange}/{market}: {option_count}")
                        pair_checks.append({"exchange": exchange, "market": market, "status": response.status, "options": option_count})
                report["pair_universe_ui_checks"] = pair_checks
                page.locator("#exchange").select_option("binance")
                page.locator("#market").select_option("spot")
                page.wait_for_function("() => document.querySelector('#pair-picker-status')?.dataset.state === 'success' && document.querySelector('#pair-picker-status')?.dataset.exchange === 'binance' && document.querySelector('#pair-picker-status')?.dataset.market === 'spot'", timeout=40000)
                page.locator("#go").click()
                page.wait_for_function("() => { const e=document.querySelector('#error'); return e && !e.classList.contains('is-error') && /updated|تم تحديث/i.test(e.textContent); }", timeout=30000)
            report["pages"].append({"path": f"/{slug}", "status": response.status, "viewports": list(WIDTHS)})
            page.close()
        # A transient gateway error is considered recovered only when the exact
        # same API URL subsequently returns a successful response during this run.
        successful_api_urls = {
            item["url"] for item in report["api_responses"] if item["status"] < 400
        }
        recovered = [
            item for item in report["http_errors"]
            if item["status"] in (502, 503, 504) and item["url"] in successful_api_urls
        ]
        expected_gated = [
            item for item in report["http_errors"]
            if item["status"] == 403 and "/api/unified-intelligence" in item["url"]
        ]
        report["expected_gated_responses"] = expected_gated
        report["http_errors"] = [item for item in report["http_errors"] if item not in expected_gated]
        report["recovered_http_errors"] = recovered
        report["http_errors"] = [
            item for item in report["http_errors"] if item not in recovered
        ]
        browser.close()
    report_path = Path(os.getenv("CRYPTOSCOPE_LIVE_BROWSER_REPORT", "test-reports/live-browser-report.json"))
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in report.items()}, indent=2))
    if report["http_errors"] or report["page_errors"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
