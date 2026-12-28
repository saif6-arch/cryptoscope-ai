from __future__ import annotations

from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
POLLER = ROOT / "static" / "js" / "shared" / "numeric-polling.js"


def test_shared_numeric_poller_is_non_destructive_and_discards_stale_responses():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page()
        page.set_content("""
          <main id="market-poll" data-numeric-poll-url="/api/market" data-numeric-key="symbol">
            <bdi id="btc-price" dir="ltr" data-poll-symbol="BTCUSDT" data-poll-field="price">old-btc</bdi>
            <bdi id="eth-price" dir="ltr" data-poll-symbol="ETHUSDT" data-poll-field="price">old-eth</bdi>
          </main>
        """)
        page.evaluate("""() => {
          window.__pollPayload = {items:[
            {symbol:'BTCUSDT',price:50000.25},
            {symbol:'ETHUSDT',price:2500.5}
          ]};
          window.fetch = async () => ({ok:true,status:200,json:async()=>window.__pollPayload});
        }""")
        page.add_script_tag(path=str(POLLER))
        page.wait_for_function("document.getElementById('btc-price').textContent === '50,000.25'")
        assert page.locator("#eth-price").inner_text() == "2,500.5"
        assert page.locator("#btc-price").get_attribute("dir") == "ltr"

        page.evaluate("""async () => {
          const root=document.getElementById('market-poll');
          window.__pollPayload={items:[
            {symbol:'BTCUSDT',price:null},
            {symbol:'ETHUSDT',price:''},
            {symbol:'XRPUSDT',price:'NaN'}
          ]};
          await window.CryptoScopeNumericPolling.tick(root);
        }""")
        assert page.locator("#btc-price").inner_text() == "50,000.25"
        assert page.locator("#eth-price").inner_text() == "2,500.5"

        page.evaluate("""async () => {
          const root=document.getElementById('market-poll');
          window.__pollPayload=[];
          await window.CryptoScopeNumericPolling.tick(root);
        }""")
        assert page.locator("#btc-price").inner_text() == "50,000.25"

        page.evaluate("""async () => {
          const root=document.getElementById('market-poll');
          const pending=[];
          window.fetch=()=>new Promise(resolve=>pending.push(resolve));
          const stale=window.CryptoScopeNumericPolling.tick(root);
          const current=window.CryptoScopeNumericPolling.tick(root);
          pending[1]({ok:true,status:200,json:async()=>({items:[{symbol:'BTCUSDT',price:50123.45}]})});
          await current;
          pending[0]({ok:true,status:200,json:async()=>({items:[{symbol:'BTCUSDT',price:49999}]})});
          await stale;
        }""")
        assert page.locator("#btc-price").inner_text() == "50,123.45"

        page.evaluate("""async () => {
          const root=document.getElementById('market-poll');
          window.fetch=(_url,{signal})=>new Promise((_resolve,reject)=>{
            signal.addEventListener('abort',()=>{const error=new Error('aborted');error.name='AbortError';reject(error);},{once:true});
          });
          await window.CryptoScopeNumericPolling.tick(root);
        }""")
        assert page.locator("#btc-price").inner_text() == "50,123.45"
        assert page.evaluate("window.CryptoScopeNumericPolling.intervalMs") == 5000
        assert "innerHTML" not in POLLER.read_text(encoding="utf-8")
        page.evaluate("window.CryptoScopeNumericPolling.stop(document.getElementById('market-poll'))")
        browser.close()


def test_silent_background_tick_restores_status_and_keeps_last_numeric_value():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page()
        page.set_content("""
          <main id="market-poll" data-numeric-poll-url="/api/market" data-numeric-key="symbol">
            <p id="market-status" class="status-message">Live snapshot</p>
            <bdi id="btc-price" dir="ltr">50,000.25</bdi>
          </main>
        """)
        page.add_script_tag(path=str(POLLER))
        page.evaluate("""async () => {
          await window.CryptoScopeNumericPolling.runSilently(async () => {
            document.getElementById('market-status').textContent = 'Updating…';
            document.getElementById('btc-price').textContent = '—';
            if (document.documentElement.dataset.silentPolling !== 'true') throw new Error('silent flag missing');
          });
        }""")
        assert page.locator("#market-status").inner_text() == "Live snapshot"
        assert page.locator("#btc-price").inner_text() == "50,000.25"
        assert page.evaluate("window.CryptoScopeNumericPolling.intervalMs") == 5000
        assert page.evaluate("typeof window.CryptoScopeNumericPolling.schedule") == "function"
        page.evaluate("window.CryptoScopeNumericPolling.stop(document.getElementById('market-poll'))")
        browser.close()
