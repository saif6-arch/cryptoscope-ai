"""Real mobile Chromium regression for the Local Copilot UX and first-party snapshot fallback."""
from __future__ import annotations

import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "static/js/copilot/engine.js"
CONTROLLER = ROOT / "static/js/copilot/controller.js"
REPORT = Path("test-reports/local-copilot-mobile.json")
SCREENSHOT = Path("test-reports/local-copilot-mobile.png")


def main():
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
        page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1)
        import re
        market_tools_html = (ROOT / "static/market-tools.html").read_text(encoding="utf-8")
        stylesheet = (ROOT / "static/style.css").read_text(encoding="utf-8")
        document_html = market_tools_html.replace(
            '<link rel="stylesheet" href="/static/style.css">',
            "<style>" + stylesheet + "</style>",
        )
        document_html = re.sub(r'<script[^>]+src=["\'][^"\']+["\'][^>]*></script>', "", document_html)
        document_html = document_html.replace('data-page="market-tools"', 'data-page="ai-research"')
        page.add_init_script("localStorage.setItem('cryptoscope-language', 'ar')")
        page.route("https://copilot.test/ai-research", lambda route: route.fulfill(status=200, content_type="text/html; charset=utf-8", body=document_html))
        page.goto("https://copilot.test/ai-research", wait_until="domcontentloaded")
        page.add_script_tag(path=str(ROOT / "static/js/pages/market-tools.js"))
        page.add_script_tag(path=str(ENGINE))
        page.add_script_tag(path=str(CONTROLLER))
        page.wait_for_selector("#local-copilot")
        page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'")
        toolbar = page.evaluate("""() => {
            const nodes = [...document.querySelectorAll('.topbar-right > *')].filter(node => getComputedStyle(node).display !== 'none');
            const rects = nodes.map(node => { const r=node.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; });
            const overlap = rects.some((a,i)=>rects.slice(i+1).some(b=>a.left < b.right-1 && a.right > b.left+1 && a.top < b.bottom-1 && a.bottom > b.top+1));
            const metadata = document.querySelector('#tool-metadata bdi.meta-value');
            return {overflow:document.documentElement.scrollWidth>innerWidth+1,overlap,metadataIsolated:!!metadata && getComputedStyle(metadata).unicodeBidi==='isolate',metadataGap:getComputedStyle(document.querySelector('#tool-metadata')).columnGap};
        }""")
        if toolbar["overflow"] or toolbar["overlap"] or not toolbar["metadataIsolated"]:
            raise AssertionError(f"Mobile toolbar or source metadata layout failed: {toolbar}")
        initial = page.locator("#local-copilot-output").inner_text()
        fetch_action = page.locator('[data-testid="copilot-fetch-snapshot"]')
        if fetch_action.count() != 1 or "لقطة السوق" not in fetch_action.inner_text():
            raise AssertionError("Empty state does not expose the one-click Arabic snapshot action")
        page.screenshot(path=str(SCREENSHOT), full_page=True)

        def snapshot(route):
            url = route.request.url
            if "kind=major" in url:
                payload = {"source": "Binance spot", "as_of": "2026-12-27T00:00:00Z", "timeframe": "24h",
                           "items": [{"symbol": "BTCUSDT", "price": 87420.5, "change24h": 1.25, "volume": 1000},
                                     {"symbol": "ETHUSDT", "price": 2920, "change24h": -0.4, "volume": 800}]}
            elif "kind=altcoin" in url:
                payload = {"source": "Binance spot", "as_of": "2026-12-27T00:00:00Z", "timeframe": "24h",
                           "items": [{"symbol": "SOLUSDT", "price": 126.4, "change24h": 2.1, "volume": 400}]}
            else:
                payload = {"source": "publisher RSS", "as_of": "2026-12-27T00:00:00Z",
                           "items": [{"title": "Bitcoin market update", "summary": "Verified publisher context"}]}
            route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))

        page.route("**/api/market-tools/universe**", snapshot)
        page.route("**/api/news**", snapshot)
        page.locator(".local-copilot-fetch").click()
        page.wait_for_function("document.querySelector('#local-copilot-output')?.textContent.includes('4')")
        page.locator("button", has_text="ملخص السوق").click()
        summary = page.locator("#local-copilot-output").inner_text()
        if "3" not in summary or "صاعد" not in summary:
            raise AssertionError(f"Market summary did not use fetched snapshots: {summary}")
        query = page.locator(".local-copilot-form input")
        query.fill("كم سعر البيتكوين الان")
        page.locator(".local-copilot-form button").click()
        ticker = page.locator("#local-copilot-output").inner_text()
        source_meta = page.locator(".local-copilot-context-meta")
        if "المصدر:" not in source_meta.inner_text() or source_meta.locator("bdi[dir='ltr']").count() < 2:
            raise AssertionError("Source label and LTR source/timestamp values are not separated")
        if "87,420.5" not in ticker and "87420.5" not in ticker:
            raise AssertionError(f"BTC query did not resolve from cached snapshot: {ticker}")
        if page.evaluate("localStorage.getItem('cryptoscope-local-copilot-context-v1')") is None:
            raise AssertionError("Snapshot was not persisted to localStorage")
        page.locator(".local-copilot-risk-grid input[name='capital']").fill("10000")
        page.locator(".local-copilot-risk-grid input[name='entry']").fill("100")
        page.locator(".local-copilot-risk-grid input[name='stop']").fill("95")
        page.locator(".local-copilot-quick-risk button").click()
        risk = page.locator(".local-copilot-quick-risk p").inner_text()
        if "5.00%" not in risk:
            raise AssertionError(f"Inline risk calculation failed: {risk}")
        page.screenshot(path=str(SCREENSHOT), full_page=True)
        report = {"status": "PASS", "viewport": {"width": 390, "height": 844},
                  "initial_empty_state": initial, "market_summary": summary,
                  "ticker_answer": ticker, "source_metadata": source_meta.inner_text(),
                  "quick_risk": risk,
                  "persistent_snapshot": True, "screenshot": str(SCREENSHOT)}
        REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        browser.close()
        print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
