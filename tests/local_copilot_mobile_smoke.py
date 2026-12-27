"""Mobile Chromium regression for conversational Local Copilot."""
from __future__ import annotations
import json
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
REPORT = Path("test-reports/local-copilot-mobile.json")
SCREENSHOT = Path("test-reports/local-copilot-mobile.png")


def main():
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
        page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1)
        html = (ROOT / "static/market-tools.html").read_text(encoding="utf-8")
        css = (ROOT / "static/style.css").read_text(encoding="utf-8")
        html = html.replace('<link rel="stylesheet" href="/static/style.css">', "<style>"+css+"</style>")
        html = re.sub(r"""<script[^>]+src=["'][^"']+["'][^>]*></script>""", "", html)
        html = html.replace('data-page="market-tools"', 'data-page="ai-research"')
        page.add_init_script("localStorage.setItem('cryptoscope-language','ar')")
        page.route("https://copilot.test/ai-research", lambda r: r.fulfill(status=200, content_type="text/html; charset=utf-8", body=html))
        page.goto("https://copilot.test/ai-research", wait_until="domcontentloaded")
        page.add_script_tag(path=str(ROOT / "static/js/pages/market-tools.js"))
        page.evaluate("document.querySelector('[data-page]').dataset.page = 'ai-research'")
        page.add_script_tag(path=str(ROOT / "static/js/copilot/engine.js"))
        if page.evaluate("typeof window.CryptoScopeLocalCopilot") != "object":
            raise AssertionError("Local Copilot reasoning engine did not initialize")
        page.add_script_tag(path=str(ROOT / "static/js/copilot/controller.js"))
        # Ensure the controller's DOM-ready initializer runs in this synthetic harness.
        page.evaluate("document.dispatchEvent(new Event('DOMContentLoaded'))")
        page.wait_for_selector("#local-copilot-thread", timeout=10000)
        def mock(route):
            url = route.request.url
            if "kind=major" in url:
                data = {"source":"Binance spot","as_of":"2026-12-27T17:00:00Z","items":[
                    {"symbol":"BTCUSDT","price":90000,"change24h":1.25,"volume":1000},
                    {"symbol":"ETHUSDT","price":3000,"change24h":-0.4,"volume":800}]}
            elif "kind=altcoin" in url:
                data = {"source":"Binance spot","as_of":"2026-12-27T17:00:00Z","items":[
                    {"symbol":"SOLUSDT","price":130,"change24h":2.1,"volume":400}]}
            else:
                data = {"source":"Publisher RSS","as_of":"2026-12-27T17:00:00Z","items":[
                    {"title":"Bitcoin market update","summary":"BTC liquidity and market structure","url":"https://news.example/btc"}]}
            route.fulfill(status=200, content_type="application/json", body=json.dumps(data))
        page.route("**/api/market-tools/universe**", mock)
        page.route("**/api/news**", mock)
        page.locator(".local-copilot-fetch").click()
        page.wait_for_function("document.querySelectorAll('.local-copilot-message.assistant').length >= 2")
        query = page.locator("#local-copilot-input")
        query.fill("حلل BTC")
        page.locator("#local-copilot-send").click()
        page.get_by_text("BTCUSDT", exact=True).first.wait_for()
        btc = page.locator("#local-copilot-thread").inner_text()
        if "90,000" not in btc and "90000" not in btc:
            raise AssertionError(f"BTC price was not resolved: {btc}")
        query.fill("طيب والمخاطرة؟")
        page.locator("#local-copilot-send").click()
        page.get_by_text("مخاطر السوق لـ BTCUSDT", exact=False).wait_for()
        query.fill("قارن BTC بـ ETH")
        page.locator("#local-copilot-send").click()
        page.get_by_text("مقارنة BTCUSDT وETHUSDT", exact=False).wait_for()
        query.fill("معايا 500 دولار دخول 90000 وقف 88000 هدف 94000")
        page.locator("#local-copilot-send").click()
        page.get_by_text("فحص مخاطرة الصفقة", exact=False).wait_for()
        trade = page.locator("#local-copilot-thread").inner_text()
        if "5 USD" not in trade or "2R" not in trade:
            raise AssertionError(f"Natural-language trade math missing expected risk/RR: {trade}")
        layout = page.evaluate("""() => ({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
            overflow:document.documentElement.scrollWidth>innerWidth+1,
            threadHeight:document.querySelector('#local-copilot-thread').clientHeight,
            scrollable:getComputedStyle(document.querySelector('#local-copilot-thread')).overflowY})""")
        if layout["overflow"] or layout["scrollable"] not in ("auto","scroll"):
            raise AssertionError(f"Mobile chat layout failed: {layout}")
        page.screenshot(path=str(SCREENSHOT), full_page=True)
        report = {"status":"PASS","viewport":390,"btc_analysis":btc,"trade_check":trade,"layout":layout}
        REPORT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
        browser.close()
        print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__ == "__main__":
    main()
