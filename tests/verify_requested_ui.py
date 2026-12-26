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


def main():
    report = {"base_url": BASE, "checks": {}}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width":1366,"height":900}, device_scale_factor=1)
        page = context.new_page()
        checks = [
            ("sidebar_start_here_second", lambda: sidebar_check(page)),
            ("settings_no_telegram_or_plan", lambda: settings_check(page)),
            ("risk_calculator_how_to_use", lambda: risk_guide_check(page)),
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
