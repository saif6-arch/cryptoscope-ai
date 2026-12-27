"""Mobile Chromium regression for the structured Smart Analyst workspace."""
from __future__ import annotations
import json
import re
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
REPORT = Path("test-reports/smart-analyst-mobile.json")
SCREENSHOTS = {
    "pulse": Path("test-reports/smart-analyst-mobile-pulse.png"),
    "coin": Path("test-reports/smart-analyst-mobile-coin.png"),
    "compare": Path("test-reports/smart-analyst-mobile-compare.png"),
    "trade": Path("test-reports/smart-analyst-mobile-trade.png"),
}


def main():
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
        page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1)
        html = (ROOT / "static/market-tools.html").read_text(encoding="utf-8")
        stylesheet = re.compile(
            r"""<link\b(?=[^>]*\brel=["']stylesheet["'])(?=[^>]*\bhref=["'](?P<href>/static/[^"']+\.css(?:\?[^"']*)?)["'])[^>]*>""",
            re.I,
        )
        match = stylesheet.search(html)
        if match is None:
            raise AssertionError("Expected one stylesheet link to inline for offline Chromium evidence")
        stylesheet_href = match.group("href").split("?", 1)[0]
        stylesheet_path = ROOT / "static" / stylesheet_href.removeprefix("/static/")
        if not stylesheet_path.is_file():
            raise AssertionError(f"Referenced stylesheet does not exist after asset hashing: {stylesheet_href}")
        css = stylesheet_path.read_text(encoding="utf-8")
        html = html[:match.start()] + "<style>" + css + "</style>" + html[match.end():]
        html = re.sub(r"""<script[^>]+src=["'][^"']+["'][^>]*></script>""", "", html)
        page.route("https://analyst.test/ai-research", lambda r: r.fulfill(
            status=200, content_type="text/html; charset=utf-8", body=html
        ))
        page_errors = []
        route_hits = []
        api_responses = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.on("response", lambda response: api_responses.append({"url": response.url, "status": response.status}) if "/api/" in response.url else None)

        def market(route):
            url = route.request.url
            route_hits.append(url)
            ticker_as_of = int(time.time() * 1000)
            if "kind=major" in url:
                data = {"source": "Binance spot", "as_of": ticker_as_of, "items": [
                    {"symbol": "BTCUSDT", "price": 90000, "change24h": 1.25, "volume": 1000, "high24h": 92000, "low24h": 88000, "tickerAsOf": ticker_as_of},
                    {"symbol": "ETHUSDT", "price": 3000, "change24h": -0.4, "volume": 800, "high24h": 3100, "low24h": 2900, "tickerAsOf": ticker_as_of},
                    {"symbol": "BNBUSDT", "price": 600, "change24h": 0.8, "volume": 700, "high24h": 620, "low24h": 580, "tickerAsOf": ticker_as_of},
                    {"symbol": "XRPUSDT", "price": 2.1, "change24h": -1.1, "volume": 600, "high24h": 2.2, "low24h": 2.0, "tickerAsOf": ticker_as_of},
                    {"symbol": "ADAUSDT", "price": 0.8, "change24h": 0.35, "volume": 500, "high24h": 0.82, "low24h": 0.78, "tickerAsOf": ticker_as_of},
                    {"symbol": "DOGEUSDT", "price": 0.15, "change24h": -0.65, "volume": 450, "high24h": 0.16, "low24h": 0.14, "tickerAsOf": ticker_as_of}
                ]}
            else:
                data = {"source": "Binance spot", "as_of": ticker_as_of, "items": [
                    {"symbol": "SOLUSDT", "price": 130, "change24h": 2.1, "volume": 400, "tickerAsOf": ticker_as_of}
                ]}
            route.fulfill(status=200, content_type="application/json", body=json.dumps(data))
        def news(route):
            route_hits.append(route.request.url)
            data = {"source": "Publisher RSS", "as_of": int(time.time() * 1000), "items": [
                {"title": "Bitcoin market update", "summary": "BTC liquidity and market structure",
                 "url": "https://news.example/btc"}
            ]}
            route.fulfill(status=200, content_type="application/json", body=json.dumps(data))
        page.route("**/api/market-tools/universe**", market)
        page.route("**/api/news**", news)
        page.goto("https://analyst.test/ai-research", wait_until="domcontentloaded")
        page.evaluate("""() => { document.documentElement.lang='ar'; document.documentElement.dir='rtl'; }""")
        page.wait_for_function("""() => {
            const sidebar = document.querySelector("#primary-sidebar");
            return sidebar && sidebar.getBoundingClientRect().left >= innerWidth - 1 &&
                !document.body.classList.contains("sidebar-open");
        }""", timeout=3000)
        shell_style = page.evaluate("""() => ({
            bodyBackground: getComputedStyle(document.body).backgroundColor,
            sidebarPosition: getComputedStyle(document.querySelector('.sidebar')).position,
            navDecoration: getComputedStyle(document.querySelector('.nav-link')).textDecorationLine
        })""")
        if shell_style["bodyBackground"] not in {"rgb(8, 9, 12)", "rgb(5, 5, 5)"} or shell_style["sidebarPosition"] != "fixed" or shell_style["navDecoration"] != "none":
            raise AssertionError(f"Global terminal stylesheet did not load into mobile evidence: {shell_style}")

        controller = (ROOT / "static/js/copilot/controller.js").read_text(encoding="utf-8")
        instrumentation = """(() => {
          const originalCatch = Promise.prototype.catch;
          Promise.prototype.catch = function(onRejected) {
            return originalCatch.call(this, function(error) {
              window.__analystLoadError = String(error?.stack || error);
              if (typeof onRejected === "function") return onRejected.call(this, error);
              throw error;
            });
          };
        })();"""
        page.add_script_tag(content=instrumentation + controller)
        try:
            page.wait_for_selector(".analyst-tabs [role=tab]", timeout=10000)
            page.wait_for_selector(".analyst-mover-row", timeout=10000)
        except Exception as exc:
            debug = page.evaluate("""() => ({page: document.getElementById('market-tools')?.dataset.page, host: document.getElementById('tool-content')?.innerHTML, status: document.getElementById('tool-status')?.textContent, loadError: window.__analystLoadError})""")
            raise AssertionError(f"Analyst bootstrap failed: {exc}; page_errors={page_errors}; route_hits={route_hits}; api_responses={api_responses}; debug={debug}") from exc

        tabs = page.locator(".analyst-tabs [role=tab]")
        if tabs.count() != 4:
            raise AssertionError(f"Expected four analyst modules, found {tabs.count()}")

        forbidden = [
            "null", "undefined", "لا شيء", "الجمهورية الصناعية", "فاحص الكوخ",
            "التجويف", "موسع بريد", "درع الموسكو فقط", "ات سيد المبنى", "وصفة استثمارية"
        ]
        def assert_clean(label):
            visible = page.locator("body").inner_text()
            leaks = [term for term in forbidden if term.casefold() in visible.casefold()]
            if leaks:
                raise AssertionError(f"{label} contains forbidden visible copy: {leaks}; text={visible}")
        pulse_rows = page.locator(".analyst-mover-row")
        if pulse_rows.count() < 6:
            raise AssertionError(f"Expected real ticker rows for both gainers and losers, got {pulse_rows.count()}")
        for index in range(pulse_rows.count()):
            row_text = pulse_rows.nth(index).inner_text()
            if not re.search(r"[A-Z0-9]{3,}USDT", row_text) or not re.search(r"[+-]?\d[\d,.]*%", row_text):
                raise AssertionError(f"Ticker row is missing a symbol or numeric 24h metric: {row_text}")
        assert_clean("Market Pulse")
        page.screenshot(path=str(SCREENSHOTS["pulse"]), full_page=True)

        tabs.nth(1).click()
        page.locator("#analyst-coin").select_option("BTCUSDT")
        page.get_by_text("90,000", exact=True).first.wait_for()
        assert_clean("Coin Analyzer")
        page.screenshot(path=str(SCREENSHOTS["coin"]), full_page=True)

        tabs.nth(2).click()
        page.locator("#analyst-a").select_option("BTCUSDT")
        page.locator("#analyst-b").select_option("ETHUSDT")
        comparison = page.evaluate("""() => ({
            first: document.querySelector("#analyst-a")?.value,
            second: document.querySelector("#analyst-b")?.value,
            firstOptions: [...(document.querySelector("#analyst-a")?.options || [])].map(x => x.value),
            secondOptions: [...(document.querySelector("#analyst-b")?.options || [])].map(x => x.value),
            html: document.querySelector(".analyst-compare")?.innerHTML,
            panelHidden: document.querySelector("#analyst-a")?.closest(".analyst-pane")?.hidden,
            pageErrors: window.__analystLoadError || null
        })""")
        if comparison["first"] != "BTCUSDT" or comparison["second"] != "ETHUSDT" or comparison["html"].count("analyst-card") < 2 or comparison["panelHidden"]:
            raise AssertionError(f"Compare interaction failed: {comparison}")
        assert_clean("Compare Assets")
        page.screenshot(path=str(SCREENSHOTS["compare"]), full_page=True)

        tabs.nth(3).click()
        initial_validation = page.locator(".analyst-results").inner_text()
        if "تحقق" not in initial_validation and "Enter positive" not in initial_validation:
            raise AssertionError(f"Trade Evaluator must show inline validation before entry and stop are supplied: {initial_validation}")
        for field, value in {
            "capital": "500", "entry": "90000", "stop": "88000",
            "target": "94000", "riskPct": "1"
        }.items():
            page.locator(f"#trade-{field}").fill(value)
        page.get_by_role("button", name=re.compile("احسب الصفقة")).click()
        result = page.locator(".analyst-results").inner_text()
        expected_trade_values = ("0.0025 وحدة", "$5.00", "1%", "2R")
        missing_trade_values = [value for value in expected_trade_values if value not in result]
        if missing_trade_values or any(token in result.casefold() for token in ("null", "undefined", "لا شيء")):
            raise AssertionError(f"Trade sizing, dollar risk, risk percent or reward/risk output is incomplete: missing={missing_trade_values}; result={result}")
        assert_clean("Trade Evaluator")
        page.screenshot(path=str(SCREENSHOTS["trade"]), full_page=True)

        layout = page.evaluate("""() => ({
            width: innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
            tabCount: document.querySelectorAll('.analyst-tabs [role=tab]').length,
            activePanel: [...document.querySelectorAll('.analyst-pane')].findIndex(x => !x.hidden),
            direction: document.querySelector('.analyst-workspace').dir,
            overflowNodes: [...document.querySelectorAll('body *')].map(node => {
                const rect=node.getBoundingClientRect();
                return {tag:node.tagName,id:node.id,className:typeof node.className==='string'?node.className:'',
                    left:Math.round(rect.left*10)/10,right:Math.round(rect.right*10)/10,
                    scrollWidth:node.scrollWidth,clientWidth:node.clientWidth,
                    boxSizing:getComputedStyle(node).boxSizing,padding:getComputedStyle(node).padding,
                    position:getComputedStyle(node).position,transform:getComputedStyle(node).transform};
            }).filter(node => node.right>innerWidth+0.5 || node.left < -0.5 || node.scrollWidth>node.clientWidth+1).slice(0,20)
        })""")
        if layout["overflow"] or layout["activePanel"] != 3 or layout["direction"] != "rtl":
            raise AssertionError(f"Mobile analyst layout failed: {layout}")
        report = {"status": "PASS", "viewport": 390, "trade_result": result, "layout": layout,
                  "screenshots": {name: str(path) for name, path in SCREENSHOTS.items()},
                  "forbidden_copy_scan": "PASS", "mover_symbol_and_metric_scan": "PASS",
                  "initial_trade_validation": initial_validation, "visual_shell": shell_style}
        REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        browser.close()
        print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
