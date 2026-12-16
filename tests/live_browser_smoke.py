"""Real-browser smoke test against a running FastAPI origin (no API interception)."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.getenv("CRYPTOSCOPE_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
PAGES = ("dashboard", "analysis", "global-market", "scanner", "opportunities",
         "market-breadth", "signals", "derivatives", "alerts", "portfolio",
         "strategy-lab", "workspace")
WIDTHS = (360, 768, 1366)


def main():
    report = {"base_url": BASE, "pages": [], "http_errors": [], "request_failures": [],
              "console_errors": [], "page_errors": [], "api_responses": [],
              "api_responses_are_live": True}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        context = browser.new_context(viewport={"width": 360, "height": 900})
        for slug in PAGES:
            page = context.new_page()
            # CI runners can be region-blocked by Binance/Bybit. Select the
            # independently verified OKX feed before page modules initialize;
            # this changes only the test browser, never the app's default.
            page.add_init_script("""const chooseReachableVenue = () => {
                const exchange = document.getElementById('exchange');
                if (exchange && [...exchange.options].some(option => option.value === 'okx')) {
                    exchange.value = 'okx';
                }
            };
            if (document.readyState === 'loading') {
                document.addEventListener('readystatechange', () => {
                    if (document.readyState === 'interactive') chooseReachableVenue();
                }, { once: true });
            } else {
                chooseReachableVenue();
            }""")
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
            page.set_viewport_size({"width": 360, "height": 900})
            page.locator("#language-toggle").click()
            if page.locator("html").get_attribute("dir") != "rtl":
                raise AssertionError(f"RTL toggle failed: {slug}")
            page.locator("#language-toggle").click()
            page.locator("#mobile-nav-toggle").click()
            if page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") != "true":
                raise AssertionError(f"Mobile navigation failed: {slug}")
            nav_links = page.locator("#primary-sidebar .nav-link")
            if nav_links.count() < 11:
                raise AssertionError(f"Expected all workspace links on {slug}; found {nav_links.count()}")
            if slug == "analysis":
                page.locator("#mobile-nav-toggle").click()
                page.wait_for_function("() => !!document.querySelector('#chart canvas, #chart svg')", timeout=20000)
                page.locator("#go").click()
                page.wait_for_function("() => { const e=document.querySelector('#error'); return e && !e.classList.contains('is-error') && /updated|تم تحديث/i.test(e.textContent); }", timeout=30000)
            report["pages"].append({"path": f"/{slug}", "status": response.status, "viewports": list(WIDTHS)})
            page.close()
        browser.close()
    report_path = Path(os.getenv("CRYPTOSCOPE_LIVE_BROWSER_REPORT", "test-reports/live-browser-report.json"))
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in report.items()}, indent=2))
    if report["http_errors"] or report["page_errors"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
