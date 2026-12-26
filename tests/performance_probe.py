"""Measure real browser API TTFB and selection-to-data-paint latency."""
import json
import os
import statistics
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.getenv("CRYPTOSCOPE_BASE_URL", "https://cryptoscope-ai.enzonic.dev").rstrip("/")
REPORT = Path(os.getenv("CRYPTOSCOPE_PERF_REPORT", "test-reports/performance-probe.json"))
WIDTH = 1366
EXPECTED_ASSET_VERSION = os.getenv("CRYPTOSCOPE_EXPECTED_ASSET_VERSION", "").strip()
REQUIRE_SWR_CACHE = os.getenv("CRYPTOSCOPE_REQUIRE_SWR_CACHE") == "1"

PROBE = """() => {
  const root = document.querySelector('.page-content');
  if (!root) throw new Error('page content root missing');
  const ids = new Set(['price','score','bias','pair','plan-entry','plan-stop','plan-target-1']);
  window.__perfProbe = {startedAt: performance.now(), elapsedMs: null};
  const observer = new MutationObserver(records => {
    const changed = records.some(record => {
      const node = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      return node && (ids.has(node.id) || ids.has(node.closest?.('[id]')?.id));
    });
    if (!changed || window.__perfProbe.elapsedMs !== null) return;
    window.__perfProbe.elapsedMs = performance.now() - window.__perfProbe.startedAt;
    observer.disconnect();
  });
  observer.observe(root, {subtree:true, childList:true, characterData:true});
}"""

def percentile(values, p):
    if not values:
        return None
    ordered = sorted(values)
    index = min(len(ordered)-1, max(0, round((len(ordered)-1)*p)))
    return round(ordered[index], 2)

def main():
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    api_responses = []
    switches = []
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        page = browser.new_page(viewport={"width": WIDTH, "height": 900})
        page.on("response", lambda response: api_responses.append({"url":response.url,"status":response.status}) if "/api/" in response.url else None)
        page.on("requestfailed", lambda request: errors.append({"url":request.url,"error":request.failure}) if "/api/" in request.url else None)
        response = None
        loader_src = ""
        loader_sources = []
        attempts = 24 if EXPECTED_ASSET_VERSION else 1
        for attempt in range(attempts):
            response = page.goto(BASE + "/analysis", wait_until="domcontentloaded", timeout=45000)
            if response is None or response.status >= 400:
                raise RuntimeError(f"Analysis page unavailable: {response.status if response else 'no response'}")
            loader_sources = page.locator('script[src*="/static/app.js"]').evaluate_all(
                "(nodes) => nodes.map(node => node.getAttribute('src') || '')"
            )
            matching_loaders = [src for src in loader_sources if EXPECTED_ASSET_VERSION in src] if EXPECTED_ASSET_VERSION else loader_sources
            loader_src = matching_loaders[0] if matching_loaders else (loader_sources[0] if loader_sources else "")
            if not EXPECTED_ASSET_VERSION or matching_loaders:
                break
            if attempt + 1 < attempts:
                page.wait_for_timeout(5000)
        if EXPECTED_ASSET_VERSION and EXPECTED_ASSET_VERSION not in loader_src:
            raise RuntimeError(f"Production HTML did not expose expected cache-busted loader {EXPECTED_ASSET_VERSION}: {loader_sources}")
        page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
        page.wait_for_timeout(1200)
        cache_probe_available = page.evaluate("typeof window.getCryptoScopeApiCacheInfo === 'function'")
        # /api/analyze deliberately bypasses stale-while-revalidate caching so
        # symbol/timeframe-bound key levels cannot be replayed from an old report.
        # The probe function remains required, but analyze cache hits are not.
        for target in ("4h", "1h", "4h"):
            page.evaluate(PROBE)
            page.locator("#interval").select_option(target)
            try:
                page.wait_for_function("window.__perfProbe && window.__perfProbe.elapsedMs !== null", timeout=20000)
                switches.append(round(page.evaluate("window.__perfProbe.elapsedMs"), 2))
            except Exception:
                switches.append(None)
        timing = page.evaluate("""() => performance.getEntriesByType('resource')
          .filter(entry => entry.name.includes('/api/'))
          .map(entry => ({name: new URL(entry.name).pathname, ttfb: Math.max(0, entry.responseStart-entry.requestStart)}))
          .filter(entry => Number.isFinite(entry.ttfb) && entry.ttfb > 0)""")
        ttfb = [item["ttfb"] for item in timing]
        build = None
        try:
            build = page.evaluate("""async () => { const r=await fetch('/api/build/version',{cache:'no-store'}); return r.ok?await r.json():{status:r.status}; }""")
        except Exception:
            pass
        cache_probe = page.evaluate("""() => ({
          available: typeof window.getCryptoScopeApiCacheInfo === 'function',
          sync: typeof window.__CRYPTOSCOPE_SYNC_STATE__ === 'function' ? window.__CRYPTOSCOPE_SYNC_STATE__() : null,
          cache: typeof window.getCryptoScopeApiCacheInfo === 'function'
            ? window.getCryptoScopeApiCacheInfo('/api/analyze?' + new URLSearchParams({
                symbol:'BTCUSDT', interval:'4h', market:'spot', exchange:'okx',
                strategy:(document.getElementById('strategy')?.value||'all'),
                include_strategy:String(!document.getElementById('strategy-intelligence')),
                limit:'500'
              }))
            : null
        })""")
        report = {
            "base_url": BASE, "build": build, "http_page_status": response.status, "app_loader_src": loader_src,
            "app_loader_sources": loader_sources, "app_loader_count": len(loader_sources),
            "api_ttfb_ms": {"count":len(ttfb),"p50":percentile(ttfb,.50),"p95":percentile(ttfb,.95),"samples": [round(x,2) for x in ttfb]},
            "context_switch_to_data_paint_ms": {"samples":switches,"p50":percentile([x for x in switches if x is not None],.50),"p95":percentile([x for x in switches if x is not None],.95),"under_100ms": all(x is not None and x < 100 for x in switches)},
            "cache_probe": cache_probe, "api_responses":api_responses, "api_request_failures":errors
        }
        browser.close()
    REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    if REQUIRE_SWR_CACHE and not cache_probe["available"]:
        raise SystemExit("Production did not load the new SWR runtime; cache probe is unavailable.")
    if not switches or any(x is None for x in switches):
        raise SystemExit("Performance probe could not observe all selection-to-data paints.")
    # Record the measured latency without imposing the former SWR-cache
    # <100ms threshold on uncached /api/analyze requests.

if __name__ == "__main__":
    main()
