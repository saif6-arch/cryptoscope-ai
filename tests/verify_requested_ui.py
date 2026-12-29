#!/usr/bin/env python3
"""Focused Chromium verification for the five release-gate UI requirements."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from urllib.parse import urljoin

from playwright.sync_api import sync_playwright

BASE = os.getenv("CRYPTOSCOPE_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
REPORT_PATH = Path(os.getenv("CRYPTOSCOPE_UI_REPORT", "test-reports/targeted-ui-report.json"))


def navigate(page, slug: str):
    response = page.goto(f"{BASE}/{slug}", wait_until="domcontentloaded", timeout=45000)
    if response is None or response.status != 200:
        raise AssertionError(f"/{slug} returned HTTP {response.status if response else 'no response'}")
    page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=25000)
    page.wait_for_timeout(250)


def sidebar_check(page):
    navigate(page, "analysis")
    links = page.locator(".sidebar-extra-nav .nav-link").evaluate_all(
        """nodes => nodes.map(a => ({
            path: new URL(a.href, location.href).pathname.replace(/\\/$/, '') || '/dashboard',
            label: a.textContent.trim()
        }))"""
    )
    expected = ["/dashboard", "/start", "/analysis"]
    if [item["path"] for item in links[:3]] != expected:
        raise AssertionError(f"Sidebar route order is {links[:3]}")
    if not any(label in links[1]["label"] for label in ("Start Here", "ابدأ من هنا")):
        raise AssertionError(f"Second sidebar label is not Start Here: {links[1]}")
    return {"status": "PASS", "first_three": links[:3], "second_label": links[1]["label"]}


def settings_check(page):
    navigate(page, "settings")
    content = page.locator("#tool-content").inner_text()
    forbidden = re.search(r"\btelegram\b|\bplan\b", content, re.I)
    if forbidden:
        raise AssertionError(f"Settings contains forbidden section text: {forbidden.group(0)}")
    return {"status": "PASS", "telegram_absent": True, "plan_absent": True}


def risk_guide_check(page):
    navigate(page, "risk-calculator")
    guide = page.locator("#tool-content .market-tools-guide")
    if guide.count() != 1 or not guide.is_visible():
        raise AssertionError("Risk Calculator 'How to use / كيفية الاستخدام' guide is not visible")
    text = guide.inner_text()
    if not any(token in text.lower() for token in ("how to use", "كيفية الاستخدام", "طريقة الاستخدام")):
        raise AssertionError("Risk Calculator guide has no usage heading")
    return {"status": "PASS", "guide_visible": True, "heading": text.splitlines()[0][:120]}


def color_rtl_ltr_check(page):
    navigate(page, "major-coins")
    palette = page.evaluate("""() => {
        const expected = {positive:'rgb(32, 185, 135)', negative:'rgb(227, 77, 89)', neutral:'rgb(154, 161, 173)'};
        return Object.entries(expected).map(([sign, color]) => {
            const node = document.createElement('bdi');
            node.className = 'market-tools-sign';
            node.dataset.sign = sign;
            node.textContent = '123.45';
            document.body.append(node);
            const actual = getComputedStyle(node).color;
            node.remove();
            return {sign, expected:color, actual, match:actual===color};
        });
    }""")
    if not all(item["match"] for item in palette):
        raise AssertionError(f"Semantic sign colors are wrong: {palette}")
    if page.evaluate("document.documentElement.dir") != "ltr":
        page.locator("#language-toggle").click()
        page.wait_for_function("document.documentElement.dir === 'ltr'", timeout=5000)
    page.locator("#language-toggle").click()
    page.wait_for_function("document.documentElement.dir === 'rtl'", timeout=5000)
    rtl = page.evaluate("""() => {
        const probe=document.createElement('bdi');probe.dir='ltr';probe.textContent='BTC 123.45';document.body.append(probe);
        const style=getComputedStyle(probe);const result={html:document.documentElement.dir,numeric:style.direction,bidi:style.unicodeBidi};probe.remove();return result;
    }""")
    if rtl["html"] != "rtl" or rtl["numeric"] != "ltr" or rtl["bidi"] != "isolate":
        raise AssertionError(f"RTL numeric isolation failed: {rtl}")
    page.locator("#language-toggle").click()
    page.wait_for_function("document.documentElement.dir === 'ltr'", timeout=5000)
    ltr = page.evaluate("""() => {
        const probe=document.createElement('bdi');probe.dir='ltr';probe.textContent='BTC 123.45';document.body.append(probe);
        const style=getComputedStyle(probe);const result={html:document.documentElement.dir,numeric:style.direction,bidi:style.unicodeBidi};probe.remove();return result;
    }""")
    if ltr["html"] != "ltr" or ltr["numeric"] != "ltr" or ltr["bidi"] != "isolate":
        raise AssertionError(f"LTR numeric isolation failed: {ltr}")
    return {"status":"PASS","palette":palette,"rtl":rtl,"ltr":ltr}


def freshness_check(page):
    results = []
    for slug in ("news-narratives", "altcoin-intelligence", "major-coins"):
        navigate(page, slug)
        page.wait_for_function(
            "['fresh','partial','stale','error'].includes(document.getElementById('tool-status')?.dataset.freshness || '')",
            timeout=30000,
        )
        item = page.evaluate("""() => {
            const status=document.getElementById('tool-status');
            const metadata=document.getElementById('tool-metadata');
            return {
                state:status?.dataset.freshness||'missing',
                source:status?.dataset.source||'',
                asOf:status?.dataset.asOf||'',
                reason:status?.dataset.reason||'',
                metadata:metadata?.innerText||'',
                statusText:status?.innerText||''
            };
        }""")
        explicit = bool(item["source"]) and bool(item["metadata"].strip()) and (
            bool(item["asOf"]) or (item["state"] in ("stale","error") and bool(item["reason"] or item["statusText"]))
        )
        if not explicit:
            raise AssertionError(f"{slug} has no explicit source/freshness timestamp or failure state: {item}")
        results.append({"page":slug,"status":"PASS","freshness":item["state"],"source":item["source"],"as_of":item["asOf"]})
    return {"status":"PASS","pages":results}



def breadth_partial_check(page):
    def market_response(route):
        route.fulfill(status=200, content_type="application/json", json={
            "exchange":"binance","requested_exchange":"binance","market":"spot",
            "asOf":1700000000,"universeSize":10,"discoveredUniverseSize":12,
            "missingTickerCount":2,"partial":True,"advancing":6,"declining":3,
            "unchanged":1,"advanceDeclineRatio":2.0,"averageChange24h":0.8,
            "totalQuoteVolume24h":1250000,"leaders":[],"laggards":[],
            "source":"binance","source_fallback":None,
            "method":"Equal-weight average of listed active USDT pairs."
        })
    page.route("**/api/market-intelligence?*", market_response)
    navigate(page, "market-breadth")
    page.wait_for_function("document.getElementById('breadth-status')?.dataset.freshness === 'live' || document.getElementById('breadth-status')?.innerText.includes('LIVE')", timeout=15000)
    status = page.locator("#breadth-status").inner_text()
    if re.search(r"PARTIAL|بيانات جزئية", status, re.I):
        raise AssertionError(f"Partial-coverage banner remained after core data loaded: {status}")
    return {"status":"PASS","core_data_loaded":True,"partial_banner_hidden":True}


def analyst_trade_and_news_check(page):
    page.add_init_script("localStorage.setItem('cryptoscope-language','ar')")
    def api_response(route):
        url = route.request.url
        if "/api/market-tools/universe" in url:
            route.fulfill(status=200, content_type="application/json", json={"items":[{
                "symbol":"BTCUSDT","name":"Bitcoin","price":50000,"change24h":1.5,
                "volume":1000000,"highPrice":51000,"lowPrice":49000
            }],"partial":False})
        else:
            route.fulfill(status=200, content_type="application/json", json={"items":[{
                "title":"Bitcoin market rises","titleAr":"ارتفاع سوق بيتكوين",
                "summary":"BTCUSDT market update","summaryAr":"ملخص سوق بيتكوين",
                "translationStatus":"translated","url":"https://publisher.example/news/bitcoin",
                "source":"Publisher","publishedAt":"2026-12-27T12:00:00Z"
            }],"partial":False,"stale":False})
    page.route("**/api/market-tools/universe?*", api_response)
    page.route("**/api/news?*", api_response)
    navigate(page, "ai-research")
    page.wait_for_selector(".analyst-workspace [role='tab']", timeout=20000)
    page.set_viewport_size({"width":390,"height":844})
    page.wait_for_function("""() => {
        const root=document.querySelector('.analyst-workspace');
        return !!root && root.getBoundingClientRect().width <= window.innerWidth + 1 &&
            document.querySelectorAll('.analyst-workspace [role=tab]').length === 4;
    }""", timeout=10000)
    page.get_by_role("tab", name=re.compile("مقيّم الصفقة|Trade Evaluator")).click()
    page.wait_for_selector("#trade-entry")
    if page.locator(".analyst-error").count():
        raise AssertionError("Trade Evaluator shows a premature validation error on clean defaults")
    hint = page.locator(".analyst-hint").inner_text()
    if "تحقق" not in hint:
        raise AssertionError(f"Trade Evaluator must show inline entry/stop guidance: {hint}")
    defaults = page.evaluate("""() => ({
        capital:document.getElementById('trade-capital')?.value,
        entry:document.getElementById('trade-entry')?.value,
        stop:document.getElementById('trade-stop')?.value,
        risk:document.getElementById('trade-riskPct')?.value,
        errors:document.querySelectorAll('.analyst-error').length
    })""")
    if defaults != {"capital":"1000","entry":"","stop":"","risk":"1","errors":0}:
        raise AssertionError(f"Trade Evaluator defaults are not clean: {defaults}")
    page.locator("#trade-entry").fill("50000")
    page.locator("#trade-stop").fill("49000")
    if page.locator(".analyst-error").count():
        raise AssertionError("Trade Evaluator reports an error for valid entered levels")
    page.get_by_role("tab", name=re.compile("فاحص العملة|Coin Analyzer")).click()
    page.wait_for_selector(".analyst-news a", timeout=10000)
    headline = page.locator(".analyst-news a").first.inner_text()
    if headline != "ارتفاع سوق بيتكوين":
        raise AssertionError(f"Arabic analyst news did not use the translated publisher headline: {headline}")
    # A source outage must not leave the page as an empty black panel.
    outage = page.context.new_page()
    outage.set_viewport_size({"width":390,"height":844})
    outage.route("**/api/market-tools/universe?*", lambda route: route.abort())
    outage.route("**/api/news?*", lambda route: route.abort())
    navigate(outage, "ai-research")
    outage.wait_for_selector(".analyst-workspace [role='tab']", timeout=15000)
    outage.get_by_role("tab", name=re.compile("مقيّم الصفقة|Trade Evaluator")).click()
    outage.wait_for_selector("#trade-capital", timeout=5000)
    outage_state = outage.locator("#tool-status").get_attribute("data-freshness")
    if outage_state != "error":
        raise AssertionError(f"Market outage was not disclosed: {outage_state}")
    if outage.locator(".analyst-workspace").count() != 1:
        raise AssertionError("Analyst workspace disappeared during source outage")
    outage.close()
    return {"status":"PASS","trade_defaults":defaults,"arabic_headline":headline,"mobile_width":390,"outage_fallback":"PASS"}


def account_login_first_check(page):
    response = page.goto(f"{BASE}/workspace#account", wait_until="domcontentloaded", timeout=45000)
    if response is None or response.status != 200:
        raise AssertionError(f"/workspace#account returned HTTP {response.status if response else 'no response'}")
    page.wait_for_selector("#cs-account-modal:not([hidden])", timeout=15000)
    page.wait_for_selector("#cs-account-body input[type='email']", timeout=10000)
    if not page.locator("#cs-account-body input[type='password']").is_visible():
        raise AssertionError("Account deep link did not land on the sign-in form first")
    return {"status":"PASS","deep_link":"/workspace#account","sign_in_form_visible":True}


def source_cleanup_check():
    root = Path(__file__).resolve().parents[1]
    main = (root / "app" / "main.py").read_text(encoding="utf-8")
    analysis = (root / "static" / "js" / "pages" / "analysis.js").read_text(encoding="utf-8")
    market_tools = (root / "static" / "js" / "pages" / "market-tools.js").read_text(encoding="utf-8")
    language = (root / "static" / "js" / "shared" / "language-state.js").read_text(encoding="utf-8")
    if "?v=" in main:
        raise AssertionError("app/main.py still contains query-string cache-busting logic")
    # Status timers keep accessible Arabic wording (aria-labels); only source
    # attribution and empty-state copy are prohibited in the visible analysis UI.
    forbidden_analysis = [term for term in ("المصدر", "مصدر غير متاح", "لا شيء") if term in analysis]
    if forbidden_analysis:
        raise AssertionError(f"analysis.js retains forbidden source/empty-state labels: {forbidden_analysis}")
    if 'ar()?"المصدر":"Source"' in market_tools or 'ar()?"التحديث":"Updated"' in market_tools:
        raise AssertionError("market-tools.js still renders source/update metadata labels")
    if "المصدر" in language or "مصادر" in language:
        raise AssertionError("language-state.js still contains Arabic source wording")
    return {"status":"PASS","cache_busting_absent":True,"arabic_labels_clean":True}



def dashboard_toolbar_watchlist_check(page):
    results = {}
    for slug, selector in (("dashboard", ".main-content > .market-toolbar"), ("analysis", ".main-content > #asset-analysis-toolbar")):
        page.set_viewport_size({"width": 980, "height": 844})
        navigate(page, slug)
        page.wait_for_selector(selector, timeout=10000)
        layout = page.locator(selector).evaluate("""node => {
            const children=[...node.children].filter(el=>el.matches('.field,#go'));
            const rects=children.map(el=>el.getBoundingClientRect());
            const search=node.querySelector('.pair-search-field')?.getBoundingClientRect();
            const symbol=node.querySelector('.symbol-field')?.getBoundingClientRect();
            return {
                count:children.length,
                rowSpread:rects.length?Math.max(...rects.map(r=>r.top))-Math.min(...rects.map(r=>r.top)):999,
                pairRowSpread:search&&symbol?Math.abs(search.top-symbol.top):999,
                pairSearch:search?{left:search.left,right:search.right,top:search.top}:null,
                tradingPair:symbol?{left:symbol.left,right:symbol.right,top:symbol.top}:null,
                toolbarWidth:node.clientWidth,
                contentWidth:node.scrollWidth,
                columns:getComputedStyle(node).gridTemplateColumns
            };
        }""")
        if layout["count"] != 7 or layout["contentWidth"] > layout["toolbarWidth"] + 1:
            raise AssertionError(f"{slug} toolbar controls overflow or are missing: {layout}")
        if slug == "dashboard":
            search, symbol = layout["pairSearch"], layout["tradingPair"]
            adjacent = search and symbol and layout["pairRowSpread"] <= 3 and (
                search["right"] <= symbol["left"] + 2 or symbol["right"] <= search["left"] + 2
            )
            if not adjacent:
                raise AssertionError(f"Dashboard pair search and trading-pair selector must share one row: {layout}")
        elif layout["rowSpread"] > 3:
            raise AssertionError(f"{slug} analysis toolbar is not a single compact row: {layout}")
        results[slug] = layout
    page.set_viewport_size({"width": 980, "height": 844})
    navigate(page, "dashboard")
    page.wait_for_function("document.querySelectorAll('#six-assets-grid .six-asset-card').length === 9", timeout=20000)
    cards = page.locator("#six-assets-grid .six-asset-card").evaluate_all("""nodes => nodes.map(card => {
        const change=card.querySelector('.six-asset-change');
        const arrow=change?.querySelector('.six-asset-arrow');
        const value=change?.querySelector('bdi')?.textContent || '';
        return {symbol:card.dataset.symbol,value,arrow:arrow?.textContent||'',hasArrow:!!arrow,
            validPercent:/^[+-]?\\d+\\.\\d{2}%$/.test(value)};
    })""")
    if len(cards) != 9 or any(c["hasArrow"] or not c["validPercent"] for c in cards):
        raise AssertionError(f"Nine-asset watchlist must show nine clean two-decimal percentage cards without decorative arrows: {cards}")
    results["watchlist"] = {"status":"PASS","cards":cards}
    return {"status":"PASS","viewport":980,"dashboard":results["dashboard"],"analysis":results["analysis"],"watchlist":results["watchlist"]}


def main():
    report = {"base_url": BASE, "checks": {}}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width":1366,"height":900}, device_scale_factor=1)
        page = context.new_page()
        checks = [
            ("source_label_cleanup", source_cleanup_check),
            ("dashboard_toolbar_and_nine_asset_watchlist", lambda: dashboard_toolbar_watchlist_check(page)),
            ("sidebar_start_here_second", lambda: sidebar_check(page)),
            ("settings_no_telegram_or_plan", lambda: settings_check(page)),
            ("account_deep_link_login_first", lambda: account_login_first_check(page)),
            ("risk_calculator_how_to_use", lambda: risk_guide_check(page)),
            ("smart_analyst_trade_defaults_and_arabic_news", lambda: analyst_trade_and_news_check(page)),
            ("market_breadth_partial_banner", lambda: breadth_partial_check(page)),
            ("color_coding_and_rtl_ltr", lambda: color_rtl_ltr_check(page)),
            ("news_altcoins_main_coins_freshness", lambda: freshness_check(page)),
        ]
        for name, run in checks:
            try:
                report["checks"][name] = run()
            except Exception as exc:
                report["checks"][name] = {"status":"FAIL","reason":str(exc)[:500]}
        context.close()
        browser.close()
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))
    if any(value.get("status") != "PASS" for value in report["checks"].values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
