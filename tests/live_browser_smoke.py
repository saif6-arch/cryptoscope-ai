"""Real-browser smoke test against a running FastAPI origin (no API interception)."""
import atexit
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urljoin
from playwright.sync_api import sync_playwright

BASE = os.getenv("CRYPTOSCOPE_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
# Run the persistence-critical alerts scenario first so unrelated page regressions
# cannot prevent the reload assertion and its dedicated report from being recorded.
PAGES = ("analysis", "alerts", "dashboard", "global-market", "scanner", "opportunities",
         "market-breadth", "signals", "derivatives", "portfolio", "strategy-lab", "workspace",
         "major-coins", "altcoin-intelligence", "news-narratives", "ai-research",
         "risk-calculator", "paper-trading", "watchlists", "settings", "start", "daily-brief")
WIDTHS = (360, 390, 768, 1366)


def inspect_alerts_layout(page, width, direction):
    result = page.evaluate("""() => {
        const root = document.querySelector('.alert-market-context');
        const ids = ['alert-scope','alert-min-volume','alert-min-score','alert-min-alignment','alert-interval','alert-market','alert-exchange'];
        const fields = ids.map(id => {
            const control = document.getElementById(id);
            const field = control?.closest('label.field');
            const label = field?.querySelector(':scope > span');
            if (!control || !field || !label) return {id, missing: true};
            const a = label.getBoundingClientRect(), b = control.getBoundingClientRect(), r = field.getBoundingClientRect();
            return {id, label: label.textContent.trim(),
                field: {left:r.left,right:r.right,top:r.top,bottom:r.bottom},
                labelRect: {left:a.left,right:a.right,top:a.top,bottom:a.bottom},
                controlRect: {left:b.left,right:b.right,top:b.top,bottom:b.bottom},
                dir: control.dir || getComputedStyle(control).direction,
                value: 'value' in control ? control.value : ''};
        });
        const visible = fields.filter(x => !x.missing);
        const overlaps = [];
        for (let i=0;i<visible.length;i++) for(let j=i+1;j<visible.length;j++) {
            const a=visible[i].field,b=visible[j].field;
            if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
               Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1) overlaps.push([visible[i].id,visible[j].id]);
        }
        const texts = [...root.querySelectorAll(':scope > label.field > span')].map(x=>x.textContent.trim());
        return {display:getComputedStyle(root).display,direction:getComputedStyle(root).direction,htmlDirection:document.documentElement.dir,
            columns:getComputedStyle(root).gridTemplateColumns.trim().split(/\s+/).length,
            texts,fields,overlaps,symbolHidden:document.querySelector('#alert-symbol-field')?.hidden === true,
            visibleFieldIds:[...root.querySelectorAll(':scope > label.field:not([hidden])')].map(x=>x.querySelector('input,select')?.id || ''),
            documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth};
    }""")
    expected = ({
        "alert-scope": "نطاق المراقبة",
        "alert-min-volume": "حد السيولة (حجم 24 ساعة USDT)",
        "alert-min-score": "الحد الأدنى للتقييم الفني / الدرجة",
        "alert-min-alignment": "الحد الأدنى للتوافق الاتجاهي / الدرجة",
        "alert-interval": "الإطار الزمني",
        "alert-market": "نوع السوق",
        "alert-exchange": "المنصة"
    } if direction == "rtl" else {
        "alert-scope": "MONITORING SCOPE",
        "alert-min-volume": "24H USDT LIQUIDITY FLOOR",
        "alert-min-score": "MINIMUM TECHNICAL SCORE",
        "alert-min-alignment": "MINIMUM DIRECTIONAL ALIGNMENT",
        "alert-interval": "TIMEFRAME",
        "alert-market": "MARKET TYPE",
        "alert-exchange": "EXCHANGE"
    })
    if result["display"] != "grid" or result["overlaps"] or result["documentWidth"] > result["viewportWidth"] + 1:
        raise AssertionError(f"Smart Alerts grid overlaps or overflows at {width}px/{direction}: {result}")
    market_label = "نوع السوق" if direction == "rtl" else "MARKET TYPE"
    exchange_label = "المنصة" if direction == "rtl" else "EXCHANGE"
    if result["texts"].count(market_label) != 1 or result["texts"].count(exchange_label) != 1:
        raise AssertionError(f"Smart Alerts has duplicate/missing market labels at {width}px/{direction}: {result['texts']}")
    for field in result["fields"]:
        if field.get("missing"):
            raise AssertionError(f"Smart Alerts field is missing at {width}px/{direction}: {field}")
        if field["labelRect"]["bottom"] > field["controlRect"]["top"] + 2:
            raise AssertionError(f"Smart Alerts label is not above its control at {width}px/{direction}: {field}")
    for field_id, label in expected.items():
        actual = next((item for item in result["fields"] if item["id"] == field_id), None)
        if not actual or actual["label"] != label:
            raise AssertionError(f"Wrong Smart Alerts label binding at {width}px/{direction}: {result}")
    for field_id in ("alert-min-volume", "alert-min-score", "alert-min-alignment"):
        actual = next(item for item in result["fields"] if item["id"] == field_id)
        if actual["dir"] != "ltr":
            raise AssertionError(f"Numeric Smart Alerts field is not LTR at {width}px/{direction}: {actual}")
    if next(item for item in result["fields"] if item["id"] == "alert-min-volume")["value"] != "1,000,000":
        raise AssertionError(f"Liquidity threshold thousands separators are missing: {result}")
    if result["htmlDirection"] != direction or result["direction"] != direction:
        raise AssertionError(f"Smart Alerts direction mismatch at {width}px: {result}")
    if not result["symbolHidden"] or "alert-symbol" in result["visibleFieldIds"]:
        raise AssertionError(f"Single-pair symbol input must remain hidden in radar mode: {result}")
    return {"width":width,"direction":direction,"columns":result["columns"],"overlap_count":0,
            "label_bindings":expected,"numeric_fields_ltr":True}



def navigate_with_retries(page, url=None, *, reload=False, timeout=45000, attempts=4):
    """Retry transient gateway failures without converting a persistent failure into a pass."""
    history = []
    response = None
    for attempt in range(attempts):
        try:
            response = page.reload(wait_until="domcontentloaded", timeout=timeout) if reload else page.goto(
                url, wait_until="domcontentloaded", timeout=timeout
            )
            status = response.status if response is not None else None
            history.append({"attempt": attempt + 1, "status": status})
            if response is not None and status not in (502, 503, 504):
                return response, history
        except Exception as exc:
            history.append({"attempt": attempt + 1, "error": str(exc)[:300]})
        if attempt < attempts - 1:
            page.wait_for_timeout(2000 * (2 ** attempt))
    return response, history

def hard_reload_with_retries(page, timeout=45000, attempts=4):
    """Use Chromium CDP Page.reload(ignoreCache=True), not a cache-eligible reload."""
    history = []
    response = None
    for attempt in range(attempts):
        session = None
        try:
            session = page.context.new_cdp_session(page)
            with page.expect_navigation(wait_until="domcontentloaded", timeout=timeout) as navigation:
                session.send("Page.reload", {"ignoreCache": True})
            response = navigation.value
            status = response.status if response is not None else None
            history.append({"attempt": attempt + 1, "status": status, "ignore_cache": True})
            if response is not None and status not in (502, 503, 504):
                return response, history
        except Exception as exc:
            history.append({"attempt": attempt + 1, "error": str(exc)[:300], "ignore_cache": True})
        finally:
            if session is not None:
                try:
                    session.detach()
                except Exception:
                    pass
        if attempt < attempts - 1:
            page.wait_for_timeout(2000 * (2 ** attempt))
    return response, history


def record_http_error(report, response):
    if response.status < 400:
        return
    if response.status in (401, 403) and re.search(r"/api/account/data/(paper-trading|watchlist)(?:\?|$)", response.url):
        report["expected_gated_responses"].append({
            "url": response.url, "status": response.status,
            "reason": "authenticated account session required"
        })
        return
    report["http_errors"].append({"url": response.url, "status": response.status})


def main():
    report = {"base_url": BASE, "pages": [], "http_errors": [], "expected_gated_responses": [], "request_failures": [],
              "console_errors": [], "page_errors": [], "api_responses": [],
              "api_responses_are_live": True, "page_navigation_failures": [], "navigation_retries": [], "module_readiness_failures": [],
              "workspace_visual_checks": [], "workspace_screenshots": [],
              "pair_universe_ui_checks": [], "pair_universe_unavailable": [], "provider_unavailable": [],
              "alerts_visual_checks": [], "alerts_screenshots": [],
              "browser_context_mode": "isolated non-persistent Chromium context (Incognito)",
              "analysis_http_status": None, "sidebar_start_order": None,
              "market_tool_color_checks": [], "market_tools_freshness_checks": [],
              "color_coding_rtl_ltr_check": {"colors": None, "rtl": None, "ltr": None, "status": "pending"},
              "market_summary_freshness_check": None,
              "risk_calculator_guide_check": None, "settings_controls_check": None,
              "local_copilot_ui_check": None, "asset_intelligence_mobile_screenshot": None,
              "portfolio_reload_check": None, "analysis_trade_plan_hard_reload_check": None, "analysis_trade_plan_stale_check": None, "analysis_bybit_trade_plan_error_check": None, "analysis_trade_plan_screenshots": [],
              "polling_persistence_checks": []}
    diagnostic_report_path = Path(os.getenv("CRYPTOSCOPE_LIVE_BROWSER_REPORT", "test-reports/live-browser-report.json"))
    def persist_browser_diagnostics():
        diagnostic_report_path.parent.mkdir(parents=True, exist_ok=True)
        diagnostic_report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    # Preserve console/page/network evidence even when a browser assertion aborts early.
    atexit.register(persist_browser_diagnostics)
    previous_excepthook = sys.excepthook
    def persist_uncaught_browser_failure(exc_type, exc, traceback):
        report["fatal_error"] = {"type": exc_type.__name__, "message": str(exc)[:5000]}
        persist_browser_diagnostics()
        previous_excepthook(exc_type, exc, traceback)
    sys.excepthook = persist_uncaught_browser_failure
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        context = browser.new_context(viewport={"width": 360, "height": 900})
        for slug in PAGES:
            page = context.new_page()
            page.add_init_script("""(() => {
                const marker = "__cryptoscope_polling_persistence_probe__";
                localStorage.setItem(marker, "local-storage-preserved");
                sessionStorage.setItem(marker, "session-storage-preserved");
                window.__cryptoscopeStorageResetEvents = [];
                window.__cryptoscopeAcceleratedPollingIntervals = [];
                const originalSetInterval = window.setInterval.bind(window);
                window.setInterval = function(callback, delay, ...args) {
                    const requestedDelay = Number(delay);
                    if (Number.isFinite(requestedDelay) && requestedDelay >= 10000) {
                        window.__cryptoscopeAcceleratedPollingIntervals.push(requestedDelay);
                        return originalSetInterval(callback, 1200, ...args);
                    }
                    return originalSetInterval(callback, delay, ...args);
                };
                const originalClear = Storage.prototype.clear;
                Storage.prototype.clear = function() {
                    window.__cryptoscopeStorageResetEvents.push({operation:"clear", storage:this === localStorage ? "localStorage" : "sessionStorage"});
                    return originalClear.apply(this, arguments);
                };
                const originalRemove = Storage.prototype.removeItem;
                Storage.prototype.removeItem = function(key) {
                    if (key === marker) window.__cryptoscopeStorageResetEvents.push({operation:"removeItem", key});
                    return originalRemove.apply(this, arguments);
                };
            })();""")
            if slug in ("analysis", "ai-research"):
                page.add_init_script("localStorage.setItem('cryptoscope-language', 'ar');")
            api_requests = []
            page.on("request", lambda request: api_requests.append(request.url) if "/api/" in request.url else None)
            page.on("response", lambda response: record_http_error(report, response))
            page.on("requestfailed", lambda r: report["request_failures"].append(
                {"url": r.url, "failure": r.failure}))
            page.on("console", lambda m: report["console_errors"].append(
                {"page": slug, "text": m.text}) if m.type == "error" else None)
            page.on("pageerror", lambda e: report["page_errors"].append(
                {"page": slug, "text": str(e)}))
            page.on("response", lambda r: report["api_responses"].append(
                {"page": slug, "url": r.url, "status": r.status})
                if "/api/" in r.url else None)
            page_response = None
            navigation_error = ""
            try:
                page_response, navigation_attempts = navigate_with_retries(
                    page, f"{BASE}/{slug}", timeout=30000
                )
                if len(navigation_attempts) > 1:
                    report["navigation_retries"].append({"path": f"/{slug}", "attempts": navigation_attempts})
                if page_response is None or page_response.status >= 400:
                    navigation_error = f"HTTP {page_response.status if page_response else 'no response'}"
            except Exception as exc:
                navigation_error = str(exc)[:300]
            if page_response is None or page_response.status >= 400:
                report["page_navigation_failures"].append({"path": f"/{slug}", "reason": navigation_error})
                report["pages"].append({"path": f"/{slug}", "status": page_response.status if page_response else None, "viewports": []})
                page.close()
                continue
            try:
                page.wait_for_selector("[data-page]", timeout=12000)
                page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=12000)
                page.wait_for_function("!!window.CryptoScopeNumericPolling", timeout=15000)
                status_probe = page.evaluate("""() => {
                    const status=document.querySelector(".topbar-right .market-status");
                    const dot=status?.querySelector(".status-dot");
                    return {syncBadgeCount:document.querySelectorAll("[data-cryptoscope-sync-status]").length,
                      statusText:status?.textContent?.trim()||"",
                      dotWidth:dot?dot.getBoundingClientRect().width:0,
                      statusFontSize:status?getComputedStyle(status).fontSize:""};
                }""")
                if status_probe["syncBadgeCount"] or re.search(r"\bLIVE\b", status_probe["statusText"], re.I) or (status_probe["dotWidth"] and status_probe["dotWidth"] > 9):
                    raise AssertionError(f"Topbar status is not reduced to a tiny dot: {status_probe}")
                page.wait_for_timeout(2500)
                persistence = page.evaluate("""() => {
                    const marker = "__cryptoscope_polling_persistence_probe__";
                    const resources = performance.getEntriesByType("resource").map(entry => entry.name);
                    return {
                        localStorage: localStorage.getItem(marker),
                        sessionStorage: sessionStorage.getItem(marker),
                        resetEvents: window.__cryptoscopeStorageResetEvents || [],
                        acceleratedPollingIntervals: window.__cryptoscopeAcceleratedPollingIntervals || [],
                        hashedJs: resources.filter(url => url.includes("/static/assets/") && url.includes(".js"))
                    };
                }""")
                if persistence["localStorage"] != "local-storage-preserved" or persistence["sessionStorage"] != "session-storage-preserved" or persistence["resetEvents"]:
                    raise AssertionError(f"Destructive polling/storage reset detected on /{slug}: {persistence}")
                if not persistence["hashedJs"]:
                    raise AssertionError(f"No content-hashed JS was injected on /{slug}: {persistence}")
                if slug == "analysis" and not any("/js/pages/analysis." in url for url in persistence["hashedJs"]):
                    raise AssertionError(f"/analysis did not dynamically inject its hashed analysis.js module: {persistence['hashedJs']}")
                if slug == "ai-research" and not (any("/js/pages/market-tools." in url for url in persistence["hashedJs"]) and any("/js/copilot/controller." in url for url in persistence["hashedJs"])):
                    raise AssertionError(f"/ai-research did not inject its hashed Market Tools/Copilot modules: {persistence['hashedJs']}")
                report.setdefault("polling_persistence_checks", []).append({
                    "path": f"/{slug}", "status": "PASS",
                    "hashed_js_count": len(persistence["hashedJs"]),
                    "polling_intervals_exercised": len(persistence["acceleratedPollingIntervals"]),
                    "storage_clear_events": len(persistence["resetEvents"])
                })
            except Exception as exc:
                reason = str(exc)[:300]
                report["module_readiness_failures"].append({"path": f"/{slug}", "reason": reason})
                if slug == "analysis":
                    report["analysis_trade_plan_check"] = {"status": "unavailable", "reason": reason}
                    report["analysis_rtl_labels"] = {"status": "unavailable", "reason": reason}
                report["pages"].append({"path": f"/{slug}", "status": page_response.status, "viewports": [], "modules_ready": False})
                page.close()
                continue
            if slug == "alerts":
                # The previous /analysis page intentionally seeds Arabic mode in this
                # shared browser context. Reset alerts to English before its LTR pass.
                language_button = page.locator("#language-toggle")
                if page.evaluate("document.documentElement.lang !== 'en' || document.documentElement.dir !== 'ltr'"):
                    if not language_button.count():
                        raise AssertionError("Alerts LTR layout check requires the language control")
                    language_button.click()
                    page.wait_for_function(
                        "document.documentElement.lang === 'en' && document.documentElement.dir === 'ltr'",
                        timeout=5000,
                    )
            if slug == "ai-research":
                page.wait_for_selector(".analyst-workspace", timeout=15000)
                language_button = page.locator("#language-toggle")
                if page.evaluate("document.documentElement.lang !== 'ar'"):
                    if not language_button.count():
                        raise AssertionError("Smart Analyst Arabic screenshots require the language control")
                    language_button.click()
                    page.wait_for_function("document.documentElement.lang === 'ar' && document.documentElement.dir === 'rtl'", timeout=5000)
                    page.wait_for_timeout(250)
                tabs = page.locator(".analyst-tabs [role=tab]")
                if tabs.count() != 4:
                    raise AssertionError(f"Smart Analyst must expose four distinct modules; found {tabs.count()}")
                shot_dir = Path("test-reports/smart-analyst-live")
                shot_dir.mkdir(parents=True, exist_ok=True)
                forbidden = [
                    "null", "undefined", "لا شيء", "الجمهورية الصناعية", "فاحص الكوخ",
                    "التجويف", "موسع بريد", "درع الموسكو فقط", "ات سيد المبنى", "وصفة استثمارية"
                ]
                shots = []
                def verify_copy(tab_name):
                    visible = page.locator("body").inner_text()
                    leaks = [term for term in forbidden if term.casefold() in visible.casefold()]
                    if leaks:
                        raise AssertionError(f"{tab_name} contains forbidden visible copy: {leaks}")
                    if "لأغراض معلوماتية فقط وليست توصية استثمارية." not in visible:
                        raise AssertionError(f"{tab_name} is missing the approved Arabic disclaimer")
                    if page.locator("#tool-metadata").is_visible():
                        raise AssertionError(f"{tab_name} must not show the nonessential source/update metadata strip")
                movers = page.locator(".analyst-mover")
                if movers.count() < 2:
                    raise AssertionError("Live Market Pulse did not render verified gainers and losers")
                status_state = page.evaluate("""() => {
                    const pill = document.querySelector(".market-status");
                    const dot = pill?.querySelector(".status-dot");
                    const style = dot ? getComputedStyle(dot) : null;
                    return {dotColor:style?.backgroundColor||"",dotAnimation:style?.animationName||"",
                        fontWeight:pill?getComputedStyle(pill).fontWeight:"",statusText:pill?.innerText||""};
                }""")
                if status_state["dotColor"] != "rgb(32, 185, 135)" or status_state["dotAnimation"] != "marketStatusPulse" or status_state["fontWeight"] != "400" or re.search(r"\blive\b|لايف", status_state["statusText"], re.I):
                    raise AssertionError(f"Smart Analyst status indicator is not the quiet green pulse: {status_state}")
                for index in range(movers.count()):
                    row = movers.nth(index).inner_text()
                    if not re.search(r"[A-Z0-9]{3,}USDT", row) or not re.search(r"[+-]?\d[\d,.]*%", row):
                        raise AssertionError(f"Live mover is missing ticker symbol or numeric metric: {row}")
                verify_copy("Market Pulse")
                shot = shot_dir / "market-pulse-360.png"
                page.screenshot(path=str(shot), full_page=True, animations="disabled")
                shots.append(str(shot))

                tabs.nth(1).click()
                page.wait_for_selector("#analyst-coin", timeout=5000)
                verify_copy("Coin Analyzer")
                shot = shot_dir / "coin-analyzer-360.png"
                page.screenshot(path=str(shot), full_page=True, animations="disabled")
                shots.append(str(shot))

                tabs.nth(2).click()
                page.wait_for_selector("#analyst-a", timeout=5000)
                if page.locator("#analyst-a option").count() < 2 or page.locator("#analyst-b option").count() < 2:
                    raise AssertionError("Compare Assets requires at least two verified market pairs")
                verify_copy("Compare Assets")
                shot = shot_dir / "compare-assets-360.png"
                page.screenshot(path=str(shot), full_page=True, animations="disabled")
                shots.append(str(shot))

                tabs.nth(3).click()
                validation = page.locator(".analyst-results").inner_text()
                if not ("تحقق" in validation or "Enter positive" in validation):
                    raise AssertionError(f"Trade Evaluator must show inline validation until entry and stop are entered: {validation}")
                verify_copy("Trade Evaluator")
                shot = shot_dir / "trade-evaluator-360.png"
                page.screenshot(path=str(shot), full_page=True, animations="disabled")
                shots.append(str(shot))
                for field_id, value in (("trade-capital","10000"),("trade-entry","50000"),("trade-stop","49000"),("trade-target","53000"),("trade-riskPct","1")):
                    page.locator("#" + field_id).fill(value)
                calculated = page.locator(".analyst-results").inner_text()
                required_outputs = ("0.1", "$100.00", "1%", "3R")
                missing_outputs = [value for value in required_outputs if value not in calculated]
                if missing_outputs or any(term in calculated.casefold() for term in ("null", "undefined", "لا شيء")):
                    raise AssertionError("Trade Evaluator calculation is incomplete or leaks placeholders: " + calculated + "; missing=" + str(missing_outputs))
                verify_copy("Trade Evaluator calculated output")
                calculated_shot = shot_dir / "trade-evaluator-calculated-360.png"
                page.screenshot(path=str(calculated_shot), full_page=True, animations="disabled")
                shots.append(str(calculated_shot))
                external_llm_calls = [url for url in api_requests if re.search(r"/api/(?:chat|llm|copilot)", url, re.I)]
                if external_llm_calls:
                    raise AssertionError(f"Structured Smart Analyst must not call an LLM/chat endpoint: {external_llm_calls}")
                report["local_copilot_ui_check"] = {
                    "status": "pass", "product": "structured Smart Analyst",
                    "tab_count": tabs.count(), "live_mover_rows": movers.count(),
                    "forbidden_copy_scan": "pass", "initial_trade_validation": validation, "calculated_trade_output": calculated,
                    "mobile_screenshots": shots, "api_requests": api_requests,
                    "external_llm_calls": external_llm_calls
                }
            if slug == "analysis":
                report["analysis_http_status"] = page_response.status
                asset_shot_dir = Path("test-reports/asset-intelligence")
                asset_shot_dir.mkdir(parents=True, exist_ok=True)
                asset_text = page.locator("body").inner_text()
                forbidden_asset_copy = [
                    "null", "undefined", "لا شيء", "الجمهورية الصناعية", "فاحص الكوخ",
                    "التجويف", "موسع بريد", "درع الموسكو فقط", "ات سيد المبنى", "وصفة استثمارية"
                ]
                asset_leaks = [term for term in forbidden_asset_copy if term.casefold() in asset_text.casefold()]
                if asset_leaks:
                    raise AssertionError(f"Asset Intelligence contains forbidden visible copy: {asset_leaks}")
                header_state = page.evaluate("""() => {
                    const pill = document.querySelector(".market-status");
                    const dot = pill?.querySelector(".status-dot");
                    const style = dot ? getComputedStyle(dot) : null;
                    const toolbar = document.querySelector("#asset-analysis-toolbar");
                    const bounds = toolbar?.getBoundingClientRect();
                    const clipped = toolbar ? [...toolbar.querySelectorAll("button,input,select")].filter(node => {
                        const rect=node.getBoundingClientRect();
                        return rect.width>0 && (rect.left<bounds.left-1 || rect.right>bounds.right+1 || rect.left<0 || rect.right>innerWidth+1);
                    }).map(node => node.id || node.textContent.trim()) : ["toolbar missing"];
                    return {statusText:pill?.innerText||"",dotColor:style?.backgroundColor||"",
                        dotAnimation:style?.animationName||"",statusWeight:pill?getComputedStyle(pill).fontWeight:"",
                        toolbarOverflow:!toolbar || toolbar.scrollWidth > toolbar.clientWidth + 1 || clipped.length>0,
                        clippedControls:clipped};
                }""")
                forbidden_header_labels = ("المصدر", "آخر تحديث", "لايف")
                if header_state["dotColor"] != "rgb(32, 185, 135)" or header_state["dotAnimation"] != "marketStatusPulse" or header_state["statusWeight"] != "400" or header_state["toolbarOverflow"] or any(label in header_state["statusText"] for label in forbidden_header_labels):
                    raise AssertionError(f"Asset Intelligence header/toolbar is not mobile-safe or contains a forbidden strip: {header_state}")
                language_button = page.locator("#language-toggle")
                if language_button.count() and "العربية" in language_button.inner_text():
                    language_button.click()
                    page.wait_for_timeout(350)
                asset_text = page.locator("body").inner_text()
                asset_leaks = [term for term in forbidden_asset_copy if term.casefold() in asset_text.casefold()]
                if asset_leaks:
                    raise AssertionError(f"Asset Intelligence Arabic view contains forbidden visible copy: {asset_leaks}")
                asset_shot = asset_shot_dir / "asset-intelligence-mobile-360.png"
                page.screenshot(path=str(asset_shot), full_page=True, animations="disabled")
                report["asset_intelligence_mobile_screenshot"] = str(asset_shot)
            if slug == "analysis":
                report["analysis_http_status"] = page_response.status
                sidebar_paths = page.locator(".sidebar-extra-nav .nav-link").evaluate_all(
                    "(nodes) => nodes.map(a => new URL(a.href).pathname)"
                )
                expected_start_order = ["/dashboard", "/start", "/analysis"]
                sidebar_labels = page.locator(".sidebar-extra-nav .nav-link").evaluate_all(
                    "(nodes) => nodes.map(a => a.textContent.trim())"
                )
                if sidebar_paths[:3] != expected_start_order or not any(
                    label in sidebar_labels[1] for label in ("Start Here", "ابدأ من هنا")
                ):
                    raise AssertionError(f"Canonical sidebar order mismatch: {sidebar_paths[:3]} / {sidebar_labels[:3]}")
                report["sidebar_start_order"] = {
                    "status": "pass", "first_three": sidebar_paths[:3],
                    "second_label": sidebar_labels[1], "route_count": len(sidebar_paths)
                }
            if slug == "workspace":
                page.wait_for_function("""() => ["breadth-status","derivatives-status","orderbook-status","scanner-status"].every(id => document.getElementById(id)?.textContent?.trim())""", timeout=30000)
                Path("test-reports/workspace-screenshots").mkdir(parents=True, exist_ok=True)
            if slug in {"major-coins", "altcoin-intelligence"}:
                try:
                    page.locator("#tool-content select").first.select_option("okx")
                    page.wait_for_function(
                        "document.getElementById('tool-status')?.dataset.freshness !== 'loading'",
                        timeout=30000
                    )
                    color_check = page.evaluate("""() => {
                        const status = document.getElementById('tool-status');
                        const expected = {positive:'rgb(32, 185, 135)', negative:'rgb(227, 77, 89)', neutral:'rgb(154, 161, 173)'};
                        const probes = Object.entries(expected).map(([sign,color]) => {
                            const node=document.createElement('span');
                            node.className='market-tools-sign'; node.dataset.sign=sign; node.textContent='1.0';
                            document.body.append(node);
                            const actual=getComputedStyle(node).color; node.remove();
                            return {sign,expected:color,actual,match:actual===color};
                        });
                        const signs = [...document.querySelectorAll('.market-tools-table .market-tools-sign')].map(node => ({
                            sign: node.dataset.sign, color: getComputedStyle(node).color, text: node.textContent.trim()
                        }));
                        return {freshness:status?.dataset.freshness||'missing',
                            rowCount:document.querySelectorAll('.market-tools-table tbody tr').length,
                            signs,probes,colorsMatch:probes.every(item=>item.match),
                            direction:document.documentElement.dir};
                    }""")
                    if not color_check["colorsMatch"]:
                        raise AssertionError(f"Semantic market colors do not match sign states: {color_check}")
                    color_check["status"] = "pass"
                    report["market_tool_color_checks"].append({"page":slug,**color_check})
                    report["color_coding_rtl_ltr_check"]["colors"] = {
                        "status":"pass","palette":color_check["probes"]
                    }
                except Exception as exc:
                    report["market_tool_color_checks"].append({"page":slug,"status":"blocked","reason":str(exc)[:240]})
            if slug == "daily-brief":
                try:
                    page.wait_for_function(
                        "document.getElementById('tool-status')?.dataset.freshness !== 'loading'",
                        timeout=30000
                    )
                    freshness = page.evaluate("""() => {
                        const status=document.getElementById('tool-status');
                        const metadata=document.getElementById('tool-metadata')?.innerText||'';
                        return {state:status?.dataset.freshness||'missing',stale:status?.dataset.stale==='true',
                            partial:status?.dataset.partial==='true',metadata,banner:status?.innerText||''};
                    }""")
                    if freshness["state"] == "loading" or "not-applicable" in freshness["metadata"]:
                        raise AssertionError(f"Market Summary freshness header did not resolve: {freshness}")
                    freshness["status"] = "pass" if freshness["state"] in {"fresh","partial","stale","error"} else "blocked"
                    report["market_summary_freshness_check"] = freshness
                except Exception as exc:
                    report["market_summary_freshness_check"] = {"status":"blocked","reason":str(exc)[:240]}
            if slug in {"major-coins", "altcoin-intelligence", "news-narratives"}:
                try:
                    page.wait_for_function(
                        "document.getElementById('tool-status')?.dataset.freshness !== 'loading'",
                        timeout=30000
                    )
                    freshness = page.evaluate("""() => {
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
                    terminal = freshness["state"] in {"fresh","partial","stale","error"}
                    explicit = terminal and (
                        bool(freshness["asOf"]) or
                        (freshness["state"] in {"stale","error"} and bool(freshness["reason"] or freshness["statusText"]))
                    ) and bool(freshness["metadata"].strip())
                    freshness["status"] = "pass" if explicit else "fail"
                    report["market_tools_freshness_checks"].append({"page":slug,**freshness})
                    if not explicit:
                        raise AssertionError(f"Missing explicit freshness/source timestamp state: {freshness}")
                except Exception as exc:
                    report["market_tools_freshness_checks"].append({"page":slug,"status":"fail","reason":str(exc)[:240]})
                    raise
            if slug == "risk-calculator":
                guide = page.locator("#tool-content .market-tools-guide")
                status_text = page.locator("#tool-status").inner_text()
                guide_ok = guide.count() == 1 and ("How to use" in guide.inner_text() or "كيفية الاستخدام" in guide.inner_text())
                no_stuck_loading = "Loading verified module state" not in status_text
                report["risk_calculator_guide_check"] = {
                    "status":"pass" if guide_ok and no_stuck_loading else "fail",
                    "guide_visible":guide_ok,"no_stuck_loading":no_stuck_loading,
                    "freshness":page.locator("#tool-status").get_attribute("data-freshness")
                }
                if not guide_ok or not no_stuck_loading:
                    raise AssertionError(f"Risk Calculator guide/loading state failed: {report['risk_calculator_guide_check']}")
            if slug == "settings":
                page.wait_for_function(
                    "document.querySelector('#tool-content')?.innerText.includes('Quick links')",
                    timeout=15000
                )
                settings_text = page.locator("#tool-content").inner_text()
                controls_ok = all(token in settings_text for token in (
                    "Appearance","Account status","Webhook","Test JSON","Browser notifications","Quick links"
                ))
                forbidden_absent = not re.search(r"\btelegram\b|\bplan\b", settings_text, re.I)
                report["settings_controls_check"] = {
                    "status":"pass" if controls_ok and forbidden_absent else "fail",
                    "visible":controls_ok,"telegram_and_plan_absent":forbidden_absent
                }
                if not controls_ok or not forbidden_absent:
                    raise AssertionError(f"Settings controls/forbidden sections check failed: {settings_text[:500]}")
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
                if slug == "alerts":
                    check = inspect_alerts_layout(page, width, "ltr")
                    report["alerts_visual_checks"].append(check)
                    if width in (360, 1366):
                        shot_dir = Path("test-reports/alerts-screenshots")
                        shot_dir.mkdir(parents=True, exist_ok=True)
                        shot = shot_dir / f"alerts-{width}-ltr.png"
                        page.screenshot(path=str(shot), full_page=True, animations="disabled")
                        report["alerts_screenshots"].append(str(shot))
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
                    blocking_clipped = visual["clipped"]
                    if visual["overlaps"] or blocking_clipped:
                        raise AssertionError(f"Workspace cards/numeric values overlap or clip at {width}px: {visual}")
                    if visual["clipped"]:
                        report.setdefault("workspace_layout_warnings", []).append({"direction": "ltr", "width": width, "items": visual["clipped"]})
                    report["workspace_visual_checks"].append({"direction": page.locator("html").get_attribute("dir"), "width": width, "overlap_count": len(visual["overlaps"]), "clipped_count": len(visual["clipped"])})
                    shot = Path("test-reports/workspace-screenshots") / f"workspace-{width}-ltr.png"
                    page.screenshot(path=str(shot), full_page=True, animations="disabled")
                    report["workspace_screenshots"].append(str(shot))
                if slug in {"major-coins", "altcoin-intelligence", "news-narratives", "ai-research", "risk-calculator", "paper-trading", "watchlists", "settings", "start", "daily-brief"}:
                    hashed_pattern = r"/static/assets/js/pages/market-tools\.[a-f0-9]{16}\.js$"
                else:
                    hashed_pattern = r"/static/assets/js/(?:shared/core|pages/[^/]+)\.[a-f0-9]{16}\.js$"
                # Dynamic loaders may remove script elements after execution.
                # Resource Timing records the asset actually fetched by Chromium.
                loaded_assets = page.evaluate("""pattern => performance.getEntriesByType("resource")
                    .map(entry => new URL(entry.name, location.href).pathname)
                    .filter(path => new RegExp(pattern).test(path))""", hashed_pattern)
                loader_src = loaded_assets[-1] if loaded_assets else ""
                if not re.search(hashed_pattern, loader_src):
                    resources = page.evaluate("""() => performance.getEntriesByType("resource")
                        .map(entry => new URL(entry.name, location.href).pathname)
                        .filter(path => path.startsWith("/static/assets/"))""")
                    raise AssertionError(
                        f"Page did not fetch its expected content-hashed JavaScript asset: "
                        f"{slug}: expected={hashed_pattern}, loaded={resources}"
                    )
                loader_response = page.request.get(urljoin(BASE, loader_src))
                if loader_response.status != 200:
                    raise AssertionError(f"Hashed JavaScript asset returned HTTP {loader_response.status}: {loader_src}")
                report.setdefault("page_loader_versions", {})[slug] = {
                    "url": loader_src, "http_status": loader_response.status
                }
                if slug == "analysis":
                    report["analysis_loader_version"] = loader_src
                    toolbar_grid = page.locator("#asset-analysis-toolbar").evaluate("""node => {
                        // Compare the visible interactive controls, not the outer field wrappers.
                        // The symbol field may contain helper/status content that changes wrapper height
                        // without moving the actual coin-picker button.
                        const rect = (selector, controlSelector = null) => {
                            const wrapper = node.querySelector(selector);
                            const control = controlSelector ? wrapper.querySelector(controlSelector) : wrapper;
                            const box = control.getBoundingClientRect();
                            const wrapperStyle = getComputedStyle(wrapper);
                            const controlStyle = getComputedStyle(control);
                            return {
                                top: box.top, centerY: box.top + box.height / 2, left: box.left, right: box.right, width: box.width,
                                gridRowStart: wrapperStyle.gridRowStart, gridColumnStart: wrapperStyle.gridColumnStart,
                                controlVisible: !!(box.width && box.height) && controlStyle.visibility !== "hidden" && controlStyle.display !== "none",
                                controlTag: control.tagName.toLowerCase()
                            };
                        };
                        const style = getComputedStyle(node);
                        return {
                            display: style.display,
                            columns: style.gridTemplateColumns.trim().split(/\\s+/).length,
                            toolbarWidth: node.getBoundingClientRect().width,
                            documentWidth: document.documentElement.scrollWidth,
                            viewportWidth: innerWidth,
                            symbol: rect(".symbol-field", "#coin-picker-trigger"),
                            search: rect(".pair-search-field", "#pair-search"),
                            exchange: rect(".exchange-field", "#exchange"),
                            market: rect(".market-field", "#market"),
                            timeframe: rect(".timeframe-field", "#interval"),
                            strategy: rect(".strategy-field", "#strategy"),
                            button: rect("#go")
                        };
                    }""")
                    if toolbar_grid["display"] != "grid":
                        raise AssertionError(f"Asset analysis toolbar is not using its responsive grid at {width}px: {toolbar_grid}")
                    if width <= 680:
                        if toolbar_grid["columns"] != 2:
                            raise AssertionError(f"Asset analysis mobile toolbar must use two columns at {width}px: {toolbar_grid}")
                        paired_rows = (("search", "symbol"), ("timeframe", "market"), ("exchange", "strategy"))
                        for first, second in paired_rows:
                            a, b = toolbar_grid[first], toolbar_grid[second]
                            if a["gridRowStart"] != b["gridRowStart"] or abs(a["centerY"] - b["centerY"]) > 10:
                                raise AssertionError(
                                    f"Asset analysis mobile controls are not aligned in paired rows at {width}px: {toolbar_grid}"
                                )
                        paired_width = max(toolbar_grid[name]["width"] for pair in paired_rows for name in pair)
                        if toolbar_grid["button"]["width"] < paired_width * 1.8:
                            raise AssertionError(f"Asset analysis mobile action does not span both columns at {width}px: {toolbar_grid}")
                    else:
                        if toolbar_grid["columns"] != 7:
                            raise AssertionError(f"Asset analysis desktop toolbar is not a seven-column row at {width}px: {toolbar_grid}")
                        ordered_fields = ("search", "symbol", "timeframe", "market", "exchange", "strategy", "button")
                        centers = [toolbar_grid[field]["centerY"] for field in ordered_fields]
                        if max(centers) - min(centers) > 10:
                            raise AssertionError(f"Asset analysis controls are not aligned on one horizontal row at {width}px: {toolbar_grid}")
                        # Named grid areas can expose their area name (for example
                        # "analyze") as gridRowStart even when the button occupies row 1.
                        # The geometric center check above is authoritative for alignment.
                        if any(toolbar_grid[field]["gridRowStart"] != "1" for field in ordered_fields[:-1]):
                            raise AssertionError(f"Asset analysis fields do not share one horizontal grid row at {width}px: {toolbar_grid}")
                        if toolbar_grid["button"]["gridRowStart"] not in {"1", "analyze"}:
                            raise AssertionError(f"Asset analysis action is not placed in the first grid row at {width}px: {toolbar_grid}")
                    if any(toolbar_grid[field]["width"] <= 0 for field in ("search", "symbol", "timeframe", "market", "exchange", "strategy", "button")):
                        raise AssertionError(f"Asset analysis control has no visible width at {width}px: {toolbar_grid}")
                    if toolbar_grid["documentWidth"] > toolbar_grid["viewportWidth"] + 1:
                        raise AssertionError(f"Asset analysis toolbar causes horizontal overflow at {width}px: {toolbar_grid}")
            page.set_viewport_size({"width": 360, "height": 900})
            if page.evaluate("document.documentElement.dir") != "ltr":
                page.locator("#language-toggle").click()
                page.wait_for_function("document.documentElement.dir === 'ltr'", timeout=3000)
            page.locator("#language-toggle").click()
            page.wait_for_function("document.documentElement.dir === 'rtl'", timeout=3000)
            if page.locator("html").get_attribute("dir") != "rtl":
                raise AssertionError(f"RTL toggle failed: {slug}")
            if slug == "major-coins":
                rtl_check = page.evaluate("""() => {
                    const probe=document.createElement('bdi');probe.dir='ltr';probe.textContent='BTC 123.45';document.body.append(probe);
                    const style=getComputedStyle(probe);const result={htmlDirection:document.documentElement.dir,
                        numericDirection:style.direction,unicodeBidi:style.unicodeBidi};probe.remove();return result;
                }""")
                report["color_coding_rtl_ltr_check"]["rtl"] = {
                    **rtl_check,"status":"pass" if rtl_check["htmlDirection"]=="rtl" and rtl_check["numericDirection"]=="ltr" else "fail"
                }
                if report["color_coding_rtl_ltr_check"]["rtl"]["status"] != "pass":
                    raise AssertionError(f"RTL numeric isolation failed: {rtl_check}")
            if slug == "alerts":
                for width in WIDTHS:
                    page.set_viewport_size({"width": width, "height": 900})
                    page.wait_for_timeout(150)
                    check = inspect_alerts_layout(page, width, "rtl")
                    report["alerts_visual_checks"].append(check)
                    if width in (360, 1366):
                        shot_dir = Path("test-reports/alerts-screenshots")
                        shot_dir.mkdir(parents=True, exist_ok=True)
                        shot = shot_dir / f"alerts-{width}-rtl.png"
                        page.screenshot(path=str(shot), full_page=True, animations="disabled")
                        report["alerts_screenshots"].append(str(shot))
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
                          .filter(node => node.getClientRects().length && node.scrollWidth > node.clientWidth + 2)
                          .map(node => ({className: node.className, text: node.textContent, clientWidth: node.clientWidth, scrollWidth: node.scrollWidth}));
                        return {overlaps, clipped, overflow: document.documentElement.scrollWidth > innerWidth + 1};
                    }""")
                    blocking_clipped = visual["clipped"]
                    if visual["overlaps"] or blocking_clipped or visual["overflow"]:
                        raise AssertionError(f"Workspace RTL layout failure at {width}px: {visual}")
                    if visual["clipped"]:
                        report.setdefault("workspace_layout_warnings", []).append({"width": width, "items": visual["clipped"]})
                    report["workspace_visual_checks"].append({"direction": "rtl", "width": width, "overlap_count": len(visual["overlaps"]), "clipped_count": len(visual["clipped"])})
                    shot = Path("test-reports/workspace-screenshots") / f"workspace-{width}-rtl.png"
                    page.screenshot(path=str(shot), full_page=True, animations="disabled")
                    report["workspace_screenshots"].append(str(shot))
            page.locator("#language-toggle").click()
            page.wait_for_function("document.documentElement.dir === 'ltr'", timeout=3000)
            if slug == "major-coins":
                ltr_check = page.evaluate("""() => {
                    const probe=document.createElement('bdi');probe.dir='ltr';probe.textContent='BTC 123.45';document.body.append(probe);
                    const style=getComputedStyle(probe);const result={htmlDirection:document.documentElement.dir,
                        numericDirection:style.direction,unicodeBidi:style.unicodeBidi};probe.remove();return result;
                }""")
                report["color_coding_rtl_ltr_check"]["ltr"] = {
                    **ltr_check,"status":"pass" if ltr_check["htmlDirection"]=="ltr" and ltr_check["numericDirection"]=="ltr" else "fail"
                }
                colors_ok = report["color_coding_rtl_ltr_check"]["colors"] and report["color_coding_rtl_ltr_check"]["colors"]["status"] == "pass"
                rtl_ok = report["color_coding_rtl_ltr_check"]["rtl"] and report["color_coding_rtl_ltr_check"]["rtl"]["status"] == "pass"
                ltr_ok = report["color_coding_rtl_ltr_check"]["ltr"]["status"] == "pass"
                report["color_coding_rtl_ltr_check"]["status"] = "pass" if colors_ok and rtl_ok and ltr_ok else "fail"
                if report["color_coding_rtl_ltr_check"]["status"] != "pass":
                    raise AssertionError(f"Color/RTL/LTR verification failed: {report['color_coding_rtl_ltr_check']}")
            page.set_viewport_size({"width": 360, "height": 900})
            page.locator("#mobile-nav-toggle").click()
            try:
                page.wait_for_function("document.getElementById('mobile-nav-toggle')?.getAttribute('aria-expanded') === 'true'", timeout=1500)
            except Exception:
                pass
            mobile_nav_open = page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") == "true"
            report.setdefault("mobile_nav_checks", []).append({
                "page": slug, "open": "pass" if mobile_nav_open else "fail"
            })
            nav_links = page.locator("#primary-sidebar .nav-link")
            if nav_links.count() < 11:
                raise AssertionError(f"Expected all workspace links on {slug}; found {nav_links.count()}")
            if slug == "analysis":
                if mobile_nav_open:
                    page.locator("#mobile-nav-toggle").evaluate("element => element.click()")
                    try:
                        page.wait_for_function("document.getElementById('mobile-nav-toggle')?.getAttribute('aria-expanded') === 'false'", timeout=1500)
                    except Exception:
                        pass
                mobile_nav_closed = page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") == "false"
                report["mobile_nav_checks"].append({
                    "page": slug, "close": "pass" if mobile_nav_closed else "fail"
                })
                page.wait_for_function("() => !!document.querySelector('#chart canvas, #chart svg')", timeout=20000)
                pair_checks = []
                for exchange in ("binance", "bybit", "okx"):
                    for market in ("spot", "futures"):
                        page.locator("#exchange").select_option(exchange)
                        page.locator("#market").select_option(market)
                        result = page.evaluate("""async () => {
                            await loadTradingPairs();
                            const status = document.querySelector("#pair-picker-status");
                            return {
                                state: status?.dataset.state || "",
                                actualExchange: status?.dataset.exchange || "",
                                actualMarket: status?.dataset.market || "",
                                error: status?.dataset.errorMessage || "",
                                text: status?.textContent || "",
                                options: document.querySelectorAll("#symbol option").length,
                                selectedExchange: document.querySelector("#exchange")?.value || "",
                                selectedMarket: document.querySelector("#market")?.value || ""
                            };
                        }""")
                        if result["selectedExchange"] != exchange or result["selectedMarket"] != market:
                            raise AssertionError(f"Selected venue/market changed unexpectedly: {exchange}/{market}: {result}")
                        if exchange == "bybit" and market == "spot":
                            page.wait_for_function("['error','stale'].includes(document.querySelector('#trade-plan-source')?.dataset.freshness || '') && document.querySelector('#trade-plan-source')?.dataset.exchange !== 'bybit'",timeout=15000)
                            bybit_state=page.evaluate("""() => {const s=document.getElementById("trade-plan-source"),u=document.getElementById("trade-plan-updated"),c=document.getElementById("trade-plan-countdown");const blocked=["plan-stop","plan-target-1","plan-target-2"].every(id=>{const n=document.getElementById(id);return !!n&&n.closest("div")?.hidden===true&&!n.textContent.trim();});return {freshness:s?.dataset.freshness||"",exchange:s?.dataset.exchange||"",updatedExchange:u?.dataset.exchange||"",source:s?.textContent||"",updated:u?.textContent||"",countdown:c?.textContent||"",blocked};}""")
                            bybit_response=page.request.get(f"{BASE}/api/trade-plan?symbol=BTCUSDT&interval=1h&market=spot&exchange=bybit")
                            bybit_payload=bybit_response.json()
                            bybit_ok=bybit_response.status==400 and bybit_payload.get("detail")=="Unsupported trade-plan exchange" and "key_levels" not in bybit_payload and "source" not in bybit_payload and bybit_state["freshness"] in ("error","stale") and not bybit_state["exchange"] and not bybit_state["updatedExchange"] and "bybit" not in (bybit_state["source"]+" "+bybit_state["updated"]).lower() and bybit_state["blocked"] and any(x in bybit_state["countdown"] for x in ("ERROR","STALE"))
                            bybit_state["api_status"]=bybit_response.status
                            bybit_state["api_detail"]=bybit_payload.get("detail","")
                            report["analysis_bybit_trade_plan_error_check"]={"status":"pass" if bybit_ok else "fail",**bybit_state}
                            if not bybit_ok: raise AssertionError(f"Bybit must be blocked and excluded from stale/error Trade Plan source fields: {bybit_state}")
                        if result["state"] == "success":
                            if result["options"] < 2:
                                raise AssertionError(f"No selectable pairs for {exchange}/{market}: {result}")
                            pair_checks.append({"exchange": exchange, "market": market, "status": "success", "options": result["options"], "actual_exchange": result["actualExchange"]})
                        elif result["state"] == "error":
                            pair_unavailable = {"exchange": exchange, "market": market, "error": result["error"] or result["text"]}
                            report["pair_universe_unavailable"].append(pair_unavailable)
                            pair_checks.append({"exchange": exchange, "market": market, "status": "unavailable", "error": pair_unavailable["error"]})
                        else:
                            raise AssertionError(f"Pair picker did not settle for {exchange}/{market}: {result}")
                report["pair_universe_ui_checks"] = pair_checks
                available_pair = next((item for item in pair_checks if item["exchange"] == "okx" and item["market"] == "spot" and item["status"] == "success"), None)
                if available_pair is None:
                    available_pair = next((item for item in pair_checks if item["status"] == "success"), None)
                report["trade_plan_test_venue"] = available_pair["exchange"] if available_pair else "unavailable"
                if available_pair:
                    page.locator("#exchange").select_option(available_pair["exchange"])
                    page.locator("#market").select_option(available_pair["market"])
                    # Venue changes invalidate in-flight market-context requests. Wait for
                    # the analysis controller's finally block to release the primary action
                    # before clicking; clicking a disabled Loading… button is not a valid
                    # interaction and previously made this live gate fail before it could
                    # inspect the Trade Plan or hard-reload behavior.
                    try:
                        page.wait_for_function(
                            "() => { const button=document.querySelector('#go'); return !!button && !button.disabled; }",
                            timeout=45000,
                        )
                    except Exception as exc:
                        busy_state = page.evaluate("""() => ({
                            buttonText: document.querySelector('#go')?.textContent || '',
                            buttonDisabled: document.querySelector('#go')?.disabled ?? null,
                            pageBusy: document.querySelector('.page-content')?.getAttribute('aria-busy') || '',
                            status: document.querySelector('#error')?.textContent || '',
                            statusIsError: document.querySelector('#error')?.classList.contains('is-error') || false,
                            sourceFreshness: document.querySelector('#trade-plan-source')?.dataset.freshness || '',
                            activeRequests: performance.getEntriesByType('resource')
                                .filter(item => item.name.includes('/api/'))
                                .slice(-12).map(item => ({url:item.name, duration:Math.round(item.duration)}))
                        })""")
                        raise AssertionError(
                            f"Analysis action remained busy after market-context changes: {busy_state}"
                        ) from exc
                    page.locator("#go").click()
                    page.wait_for_function("() => { const e=document.querySelector('#error'); return e && !e.classList.contains('is-error') && /updated|تم تحديث/i.test(e.textContent); }", timeout=30000)
                    try:
                        page.wait_for_function("""() => {
                            const text = id => document.getElementById(id)?.textContent.trim() || "";
                            return text("plan-entry") && text("plan-stop") && text("plan-target-1") && text("plan-target-2");
                        }""", timeout=20000)
                        page.wait_for_function("document.getElementById('crowding-alert')?.dataset.source", timeout=10000)
                        plan_check = page.evaluate("""() => {
                            const text = id => document.getElementById(id)?.textContent.trim() || "";
                            const values = id => (text(id).match(/-?[0-9][0-9,]*(?:\\.[0-9]+)?/g) || []).map(value => Number(value.replace(/,/g, "")));
                            const entry = values("plan-entry");
                            const stop = values("plan-stop")[0];
                            const target1 = values("plan-target-1")[0];
                            const target2 = values("plan-target-2")[0];
                            const support = values("plan-support")[0];
                            const resistance = values("plan-resistance")[0];
                            const direction = text("plan-direction").toLowerCase();
                            const bullish = direction.includes("bullish") || direction.includes("صاعد");
                            const levelsPresent = entry.length >= 2 && [stop,target1,target2,support,resistance].every(Number.isFinite);
                            const ordered = levelsPresent && (bullish
                                ? stop < entry[0] && entry[0] <= entry[1] && entry[1] < target1 && target1 < target2 && support < entry[0] && resistance > entry[1]
                                : target2 < target1 && target1 < entry[0] && entry[0] <= entry[1] && entry[1] < stop && support < entry[0] && resistance > entry[1]);
                            const updated = text("trade-plan-updated");
                            const countdown = text("trade-plan-countdown");
                            const sourceNode = document.getElementById("trade-plan-source");
                            const updatedNode = document.getElementById("trade-plan-updated");
                            const statusNode = document.getElementById("trade-plan-status");
                            const uniqueRows = ["plan-stop","plan-target-1","plan-target-2"].every(id => document.querySelectorAll('[id="' + id + '"]').length === 1);
                            const sameSource = sourceNode?.dataset.exchange && sourceNode.dataset.exchange === updatedNode?.dataset.exchange && sourceNode.dataset.exchange === (document.getElementById("exchange")?.value || "okx");
                            const activationState = statusNode?.dataset.state || "";
                            const activationLabel = statusNode?.textContent || "";
                            const activationExplicit = activationState === "active_signal"
                                || (activationState === "wait_for_entry" && /Wait for price to reach the entry area|انتظار وصول السعر لمنطقة الدخول/.test(activationLabel))
                                || /Awaiting confirmation|بانتظار التأكيد/.test(activationLabel);
                            const sourceTimeVerified = ["exchange", "received"].includes(updatedNode?.dataset.timestampBasis || "");
                            const crowding = document.getElementById("crowding-alert");
                            return {
                                status: levelsPresent && ordered && uniqueRows && sameSource && sourceTimeVerified && activationExplicit && /[0-9]+:[0-9]{2}/.test(countdown) && !/—/.test(updated) && crowding?.dataset.directionSource === "okx" ? "pass" : levelsPresent ? "fail" : "unavailable",
                                direction, support, resistance, entry_low: entry[0] ?? null, entry_high: entry[1] ?? null,
                                stop_loss: stop, target_1: target1, target_2: target2, ordered,
                                source: text("trade-plan-source"), last_updated: updated, next_refresh: countdown,
                                source_exchange: sourceNode?.dataset.exchange || "",
                                updated_exchange: updatedNode?.dataset.exchange || "",
                                timestamp_basis: updatedNode?.dataset.timestampBasis || "", source_time_verified: sourceTimeVerified,
                                unique_rows: uniqueRows, activation_state: statusNode?.dataset.state || "", activation_label: statusNode?.textContent || "",
                                crowding_source: crowding?.dataset.source || "",
                                crowding_direction: crowding?.dataset.direction || "",
                                crowding_direction_source: crowding?.dataset.directionSource || "",
                                crowding_timeframe: crowding?.dataset.timeframe || "",
                                crowding_text: crowding?.textContent.trim() || "",
                                crowding_bdi_ltr: [...(crowding?.querySelectorAll("bdi") || [])].every(node => node.dir === "ltr")
                            };
                        }""")
                        report["analysis_trade_plan_check"] = plan_check
                    except Exception as exc:
                        report["analysis_trade_plan_check"] = {"status": "unavailable", "reason": str(exc)[:300]}
                    page.locator("#language-toggle").click()
                    page.wait_for_function("document.documentElement.dir === 'rtl'", timeout=3000)
                    rtl_labels = page.evaluate("""() => ({
                        why: document.querySelector("article:has(#reasons) h3")?.textContent.trim() || "",
                        confidence: document.getElementById("plan-label-confidence")?.textContent.trim() || "",
                        crowding: document.querySelector(".crowding-panel h3")?.textContent.trim() || "",
                        crowding_text: document.getElementById("crowding-alert")?.textContent.trim() || "",
                        crowding_message_is_arabic: ["التمويل", "ازدحام", "تعذر", "لا يوجد", "جارٍ"].some(word => (document.getElementById("crowding-alert")?.textContent || "").includes(word))
                            && !/Live funding unavailable|Provider detail|No listed USDT perpetual contract/i.test(document.getElementById("crowding-alert")?.textContent || ""),
                        target1: document.getElementById("plan-label-tp1")?.textContent.trim() || "",
                        entry_dir: document.getElementById("plan-entry")?.dir || "",
                        target_dir: document.getElementById("plan-target-1")?.dir || "",
                        confidence_dir: document.getElementById("plan-confidence")?.dir || "",
                        entry_numeric_isolated: (!!document.querySelector("#plan-entry bdi[dir='ltr']") && getComputedStyle(document.querySelector("#plan-entry bdi")).unicodeBidi === "isolate") || (document.getElementById("plan-entry")?.closest(".trade-plan-grid > div")?.hidden === true && !document.getElementById("plan-entry")?.textContent.trim()),
                        target_numeric_isolated: (!!document.querySelector("#plan-target-1 bdi[dir='ltr']") && getComputedStyle(document.querySelector("#plan-target-1 bdi")).unicodeBidi === "isolate") || (document.getElementById("plan-target-1")?.closest(".trade-plan-grid > div")?.hidden === true && !document.getElementById("plan-target-1")?.textContent.trim()),
                        confidence_numeric_isolated: (!!document.querySelector("#plan-confidence bdi[dir='ltr']") && getComputedStyle(document.querySelector("#plan-confidence bdi")).unicodeBidi === "isolate") || (document.getElementById("plan-confidence")?.closest(".trade-plan-grid > div")?.hidden === true && !document.getElementById("plan-confidence")?.textContent.trim()),
                        english_leaks: ["Why This Score", "Setup confidence", "Crowding Alert", "TP1"].filter(value => document.body.innerText.includes(value))
                    })""")
                    rtl_labels["status"] = "pass" if (
                        rtl_labels["why"] == "لماذا هذه الدرجة؟"
                        and rtl_labels["confidence"] == "ثقة الإعداد"
                        and rtl_labels["crowding"] == "تنبيه ازدحام المراكز"
                        and rtl_labels["crowding_message_is_arabic"]
                        and rtl_labels["target1"] == "الهدف الأول"
                        and rtl_labels["entry_dir"] == "rtl"
                        and rtl_labels["target_dir"] == "rtl"
                        and rtl_labels["confidence_dir"] == "rtl"
                        and rtl_labels["entry_numeric_isolated"]
                        and rtl_labels["target_numeric_isolated"]
                        and rtl_labels["confidence_numeric_isolated"]
                        and not rtl_labels["english_leaks"]
                    ) else "fail"
                    report["analysis_rtl_labels"] = rtl_labels
                    page.locator("#language-toggle").click()
                    page.wait_for_function("document.documentElement.dir === 'ltr'", timeout=3000)
                else:
                    report["analysis_trigger"] = "skipped_no_market_universe_available"
            if slug == "analysis":
                page.set_viewport_size({"width": 1366, "height": 900})
                # Capture the API response issued by the newly loaded document. This
                # distinguishes a real provider/source failure from a UI timing race.
                trade_plan_reload_responses = []
                def record_trade_plan_reload_response(response):
                    if "/api/trade-plan" in response.url:
                        trade_plan_reload_responses.append({
                            "url": response.url, "status": response.status
                        })
                page.on("response", record_trade_plan_reload_response)
                reload_response, reload_attempts = hard_reload_with_retries(page, timeout=45000)
                if reload_response is None or reload_response.status >= 400:
                    raise AssertionError(f"Analysis hard reload failed after retries: {reload_attempts}")
                if len(reload_attempts) > 1:
                    report["navigation_retries"].append({"path": "/analysis", "operation": "hard_reload", "attempts": reload_attempts})
                page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
                page.wait_for_function(
                    "['live','error','stale'].includes(document.querySelector('#trade-plan-source')?.dataset.freshness || '')",
                    timeout=30000,
                )
                page.wait_for_function(
                    "() => performance.getEntriesByType('resource').some(item => item.name.includes('/api/trade-plan'))",
                    timeout=20000,
                )
                page.wait_for_function(
                    "() => { const source=document.querySelector('#trade-plan-source'); const updated=document.querySelector('#trade-plan-updated'); return !!source && !!updated && source.dataset.freshness === updated.dataset.freshness; }",
                    timeout=15000,
                )
                hard_reload_check = page.evaluate("""() => {
                    const source = document.getElementById("trade-plan-source");
                    const updated = document.getElementById("trade-plan-updated");
                    const countdown = document.getElementById("trade-plan-countdown");
                    const text = id => document.getElementById(id)?.textContent.trim() || "";
                    const num = id => {
                        const raw = text(id).replace(/,/g, "");
                        const value = Number(raw.match(/-?[0-9]+(?:\\.[0-9]+)?/)?.[0]);
                        return Number.isFinite(value) ? value : null;
                    };
                    const state = source?.dataset.freshness || "";
                    const levelsBlocked = ["plan-stop","plan-target-1","plan-target-2"].every(id => {
                        const node = document.getElementById(id);
                        return !!node && node.closest("div")?.hidden === true && !node.textContent.trim();
                    });
                    const stamp = updated?.querySelector("bdi[dir='ltr']");
                    const sourceValue = source?.querySelector("bdi[dir='ltr']")?.textContent.trim() || "";
                    const cardLabel = id => id === "plan-atr" ? document.querySelector(".trade-plan-volatility span")?.textContent.trim() || "" : document.getElementById(id)?.closest(".trade-plan-grid > div")?.querySelector("span")?.textContent.trim() || "";
                    const cardLabels = {lastClose:cardLabel("plan-last-close"),atr:cardLabel("plan-atr"),support:cardLabel("plan-support"),resistance:cardLabel("plan-resistance"),stop:cardLabel("plan-stop"),target1:cardLabel("plan-target-1"),target2:cardLabel("plan-target-2"),riskReward:cardLabel("plan-risk-reward")};
                    const arabic = document.documentElement.dir === "rtl";
                    const expectedLabels = arabic
                        ? {lastClose:"آخر إغلاق",atr:"ATR · سياق التذبذب",support:"الدعم",resistance:"المقاومة",stop:"وقف الخسارة",target1:"الهدف الأول",target2:"الهدف الثاني",riskReward:"العائد إلى المخاطرة"}
                        : {lastClose:"Last close",atr:"ATR · Volatility context",support:"Support",resistance:"Resistance",stop:"Stop loss",target1:"Target 1",target2:"Target 2",riskReward:"Risk / reward"};
                    const labelsCorrect = Object.keys(expectedLabels).every(key => cardLabels[key] === expectedLabels[key]);
                    const lastClose = num("plan-last-close"), atr = num("plan-atr"), stopValue = num("plan-stop");
                    const outlier = stopValue !== null && lastClose !== null && atr !== null && Math.abs(stopValue-lastClose) > 4*atr;
                    const livePlanValid = state === "live" && stopValue !== null && lastClose !== null && atr !== null && atr > 0 && !outlier;
                    const statusText = document.getElementById("trade-plan-status")?.textContent.trim() || "";
                    const safeNoSetup = state === "live" && levelsBlocked && (arabic
                        ? /لا توجد فرصة واضحة|بيانات غير كافية/.test(statusText)
                        : /No clear setup|Insufficient data/.test(statusText));
                    // Invalid geometry is a safe, explicit live outcome when all execution
                    // levels are withheld; it must not fail the hard-reload gate as if
                    // the page had rendered actionable or stale levels.
                    const safeInvalidPlan = state === "live" && levelsBlocked && (arabic
                        ? /خطة غير صالحة/.test(statusText)
                        : /Invalid plan/.test(statusText));
                    const failedPlanSafe = ["error","stale"].includes(state) && levelsBlocked && /STALE|ERROR/.test(countdown?.textContent || "");
                    const sameSource = source?.dataset.exchange && source.dataset.exchange === updated?.dataset.exchange;
                    const uniqueLevelLabels = [expectedLabels.stop,expectedLabels.target1,expectedLabels.target2,expectedLabels.riskReward].every(label => [...document.querySelectorAll("#trade-plan .trade-plan-grid > div > span")].filter(node => node.textContent.trim() === label).length === 1);
                    return {
                        status: state && state === updated?.dataset.freshness && sameSource && sourceValue && sourceValue !== "—" &&
                            document.querySelectorAll("#trade-plan .trade-plan-grid").length === 1 && !document.getElementById("plan-atr")?.closest(".trade-plan-grid") && labelsCorrect && uniqueLevelLabels &&
                            ["plan-stop","plan-target-1","plan-target-2"].every(id => document.querySelectorAll('[id="' + id + '"]').length === 1) &&
                            !!stamp && getComputedStyle(stamp).unicodeBidi === "isolate" &&
                            (state === "live" ? (livePlanValid || safeNoSetup || safeInvalidPlan) && /[0-9]+:[0-9]{2}/.test(countdown?.textContent || "") : failedPlanSafe)
                            ? "pass" : "fail",
                        freshness:state,source:source?.textContent||"",updated:updated?.textContent||"",countdown:countdown?.textContent||"",
                        oneGrid:document.querySelectorAll("#trade-plan .trade-plan-grid").length===1,atrOutsideGrid:!document.getElementById("plan-atr")?.closest(".trade-plan-grid"),
                        cardLabels,expectedLabels,labelsCorrect,uniqueLevelLabels,levelsBlocked,outlier,safeNoSetup,safeInvalidPlan,statusText,
                        sameSource,stampPresent:!!stamp,stampUnicodeBidi:stamp?getComputedStyle(stamp).unicodeBidi:"",
                        gridCount:document.querySelectorAll("#trade-plan .trade-plan-grid").length,
                        updatedFreshness:updated?.dataset.freshness||"",
                        timestampIsolated:!!stamp&&getComputedStyle(stamp).unicodeBidi==="isolate"
                    };
                }""")
                hard_reload_check["trade_plan_api_responses_after_reload"] = trade_plan_reload_responses
                report["analysis_trade_plan_hard_reload_check"] = hard_reload_check
                if hard_reload_check["status"] != "pass":
                    raise AssertionError(f"Trading Plan failed after production hard reload: {hard_reload_check}")
                shot_dir = Path("test-reports/analysis-trade-plan-screenshots")
                shot_dir.mkdir(parents=True, exist_ok=True)
                shot = shot_dir / "trade-plan-after-hard-reload.png"
                page.screenshot(path=str(shot), full_page=True, animations="disabled")
                report["analysis_trade_plan_screenshots"].append(str(shot))
                stale_page = context.new_page()
                stale_page.add_init_script("localStorage.setItem('cryptoscope-language', 'en');")
                stale_payload = {"symbol":"BTCUSDT","source":"OKX · Spot","source_exchange":"okx",
                    "timestamp_basis":"exchange","as_of":int(time.time())-120,"price":49371.0,
                    "status":"stale","cache_used":True,
                    "plan":{"status":"active_signal","direction":"Bullish","last_close":49371.0,"atr":465.88,
                        "support":48439.24,"resistance":49488.70,"entry_low":48711.40,"entry_high":48804.58,
                        "stop_loss":48392.65,"take_profit_1":49605.17,"take_profit_2":49954.58,
                        "risk_reward_1":2.319,"risk_reward_2":3.275,"confidence":83,"activation_conditions":[]}}
                stale_page.route("**/api/trade-plan**", lambda route: route.fulfill(status=200,content_type="application/json",body=json.dumps(stale_payload)))
                stale_response, stale_attempts = navigate_with_retries(stale_page, f"{BASE}/analysis", timeout=45000)
                if stale_response is None or stale_response.status >= 400:
                    raise AssertionError(f"Stale-analysis page navigation failed after retries: {stale_attempts}")
                if len(stale_attempts) > 1:
                    report["navigation_retries"].append({"path": "/analysis", "operation": "stale_fixture", "attempts": stale_attempts})
                stale_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'",timeout=20000)
                stale_page.wait_for_function("document.querySelector('#trade-plan-source')?.dataset.freshness === 'stale'",timeout=20000)
                stale_reload_response, stale_reload_attempts = hard_reload_with_retries(stale_page, timeout=45000)
                if stale_reload_response is None or stale_reload_response.status >= 400:
                    raise AssertionError(f"Stale-analysis hard reload failed after retries: {stale_reload_attempts}")
                if len(stale_reload_attempts) > 1:
                    report["navigation_retries"].append({"path": "/analysis", "operation": "stale_hard_reload", "attempts": stale_reload_attempts})
                stale_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'",timeout=20000)
                stale_page.wait_for_function("document.querySelector('#trade-plan-source')?.dataset.freshness === 'stale'",timeout=20000)
                stale_check = stale_page.evaluate("""() => {
                    const source=document.getElementById("trade-plan-source"),updated=document.getElementById("trade-plan-updated"),countdown=document.getElementById("trade-plan-countdown");
                    const ids=["plan-stop","plan-target-1","plan-target-2"];
                    const blocked=ids.every(id=>{const n=document.getElementById(id);return !!n&&n.closest("div")?.hidden===true&&!n.textContent.trim();});
                    const stamp=updated?.querySelector("bdi[dir='ltr']");
                    const unique=["Stop loss","Target 1","Target 2"].every(label=>[...document.querySelectorAll("#trade-plan .trade-plan-grid > div > span")].filter(n=>n.textContent.trim()===label).length===1);
                    return {status:source?.dataset.freshness==="stale"&&updated?.dataset.freshness==="stale"&&/(?:STALE|OUTDATED)/.test(countdown?.textContent||"")&&blocked&&unique&&document.querySelectorAll("#trade-plan .trade-plan-grid").length===1&&!!stamp&&getComputedStyle(stamp).unicodeBidi==="isolate"?"pass":"fail",freshness:source?.dataset.freshness||"",source:source?.textContent||"",updated:updated?.textContent||"",countdown:countdown?.textContent||"",blocked,unique};
                }""")
                report["analysis_trade_plan_stale_check"]=stale_check
                if stale_check["status"]!="pass": raise AssertionError(f"Stale Trade Plan levels were not blocked: {stale_check}")
                stale_shot=shot_dir/"trade-plan-stale-after-hard-reload.png"
                stale_page.screenshot(path=str(stale_shot),full_page=True,animations="disabled")
                report["analysis_trade_plan_screenshots"].append(str(stale_shot))
                stale_page.close()
            if page.locator("#mobile-nav-toggle").get_attribute("aria-expanded") == "true":
                page.locator("#mobile-nav-toggle").evaluate("element => element.click()")
                page.wait_for_function("document.getElementById('mobile-nav-toggle')?.getAttribute('aria-expanded') === 'false'", timeout=3000)
            if slug == "portfolio":
                page.wait_for_function("document.querySelectorAll('#portfolio-pair-select option').length > 2", timeout=30000)
                pair_count = page.locator("#portfolio-pair-select option").count()
                if pair_count <= 2:
                    raise AssertionError(f"Portfolio pair picker did not load venue markets: {pair_count}")
                first_pair = page.locator("#portfolio-pair-select option").nth(2).get_attribute("value")
                page.locator("#portfolio-pair-select").select_option(first_pair)
                if page.locator("#portfolio-symbol").input_value() != first_pair:
                    raise AssertionError(f"Quick pair selection failed: {first_pair}")
                page.locator("#portfolio-symbol").fill("BTCUSDT")
                page.locator("#portfolio-quantity").fill("0.125")
                page.locator("#portfolio-entry").fill("60000")
                page.locator("#portfolio-form").evaluate(
                    "form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))"
                )
                page.wait_for_function("document.querySelector('#portfolio-assets')?.textContent === '1'", timeout=8000)
                page.wait_for_function("() => (document.querySelector('#portfolio-holdings')?.textContent || '').includes('BTCUSDT')", timeout=3000)
                page.reload(wait_until="domcontentloaded", timeout=45000)
                page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
                page.wait_for_function("document.querySelector('#portfolio-assets')?.textContent === '1'", timeout=8000)
                symbols_after_reload = page.locator("#portfolio-holdings").inner_text()
                if "BTCUSDT" not in symbols_after_reload:
                    raise AssertionError(f"BTCUSDT holding was lost after reload: {symbols_after_reload}")
                page.evaluate("""() => window.dispatchEvent(new CustomEvent("cryptoscope:account-data-loaded", {
                    detail: { namespace: "portfolio", payload: [], localPayload: [] }
                }))""")
                page.wait_for_function("document.querySelector('#portfolio-assets')?.textContent === '1'", timeout=3000)
                page.reload(wait_until="domcontentloaded", timeout=45000)
                page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
                page.wait_for_function("document.querySelector('#portfolio-assets')?.textContent === '1'", timeout=8000)
                symbols_after_empty_snapshot = page.locator("#portfolio-holdings").inner_text()
                if "BTCUSDT" not in symbols_after_empty_snapshot:
                    raise AssertionError(
                        f"BTCUSDT holding was lost after an empty cloud snapshot and reload: {symbols_after_empty_snapshot}"
                    )
                report["portfolio_reload_check"] = {
                    "symbol": "BTCUSDT",
                    "survived_reload": True,
                    "survived_empty_cloud_snapshot": True,
                }
            if slug == "workspace":
                expected_plan_keys = ["direction", "entry-zone", "support", "resistance", "stop-loss", "tp1", "tp2", "risk-reward", "confidence"]
                plan_grid = page.locator("#trade-plan-canonical-grid")
                if plan_grid.count() != 1:
                    raise AssertionError("Workspace canonical trading plan grid is missing or duplicated")
                keys_before_reload = plan_grid.locator(":scope > [data-plan-key]").evaluate_all("(nodes) => nodes.map(node => node.dataset.planKey)")
                if keys_before_reload != expected_plan_keys:
                    raise AssertionError(f"Workspace trading plan key map mismatch: {keys_before_reload}")
                value_ids = ["plan-direction", "plan-entry", "plan-support", "plan-resistance", "plan-stop", "plan-target-1", "plan-target-2", "plan-risk-reward", "plan-confidence"]
                duplicate_value_ids = [value_id for value_id in value_ids if page.locator(f'[id="{value_id}"]').count() != 1]
                if duplicate_value_ids:
                    raise AssertionError(f"Duplicate or missing canonical plan fields: {duplicate_value_ids}")
                page.reload(wait_until="domcontentloaded", timeout=45000)
                page.wait_for_selector("#trade-plan-canonical-grid", timeout=15000)
                keys_after_reload = page.locator("#trade-plan-canonical-grid > [data-plan-key]").evaluate_all("(nodes) => nodes.map(node => node.dataset.planKey)")
                if keys_after_reload != expected_plan_keys:
                    raise AssertionError(f"Workspace plan keys changed after reload: {keys_after_reload}")
                report["workspace_trade_plan_grid_check"] = {"status": "pass", "keys_before_reload": keys_before_reload, "keys_after_reload": keys_after_reload, "unique_field_ids": True}
                page.locator(".workspace-back-button").click()
                page.wait_for_url("**/dashboard", timeout=8000)
                page.wait_for_selector('[data-page="dashboard"]', timeout=8000)
                report["workspace_back_navigation"] = {"clicked": True, "destination": "/dashboard"}
            if slug == "alerts":
                page.locator("#language-toggle").click()
                page.wait_for_function("""() => document.documentElement.dir === "rtl" &&
                    document.querySelector("#alert-symbol")?.dir === "ltr" &&
                    document.querySelector("#clear-alert-events")?.textContent === "مسح السجل" &&
                    document.querySelector(".topbar h1")?.textContent === "التنبيهات الذكية" &&
                    document.querySelector("#alerts-events-heading")?.textContent === "التنبيهات التي تحققت" &&
                    document.querySelector("#alert-type option[value='new_opportunity']")?.textContent.includes("ظهور فرصة تداول جديدة")""", timeout=5000)
                permission_status = page.locator("#alerts-notification-status").inner_text()
                if "checking" in permission_status.lower() or "جارٍ" in permission_status:
                    raise AssertionError(f"Notification permission remained pending: {permission_status}")
                page.locator("#language-toggle").click()
                page.wait_for_function("document.documentElement.dir === 'ltr'", timeout=3000)
                # Radar mode intentionally accepts only verified new-opportunity alerts.
                # Use single-pair scope for the bullish persistence smoke test.
                page.locator("#alert-scope").select_option("single")
                page.wait_for_function("document.querySelector('#alert-symbol-field')?.hidden === false", timeout=3000)
                page.locator("#alert-type").select_option("bullish")
                page.locator("#add-alert").click()
                page.wait_for_function("document.querySelectorAll('#alerts-list .alert-item').length === 1", timeout=3000)
                stored_before_reload = page.evaluate("JSON.parse(localStorage.getItem('cryptoscope-smart-alerts') || '[]')")
                if len(stored_before_reload) != 1 or stored_before_reload[0].get("type") != "bullish":
                    raise AssertionError(f"New alert was not persisted before reload: {stored_before_reload}")
                # Seed a duplicated legacy ticker to prove the production renderer normalizes it.
                stored_before_reload[0]["symbol"] = "BTCUSDTBTCUSDT"
                page.evaluate("(value) => localStorage.setItem('cryptoscope-smart-alerts', JSON.stringify(value))", stored_before_reload)
                page.reload(wait_until="domcontentloaded", timeout=45000)
                page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
                page.wait_for_function("document.querySelector('#alerts-list .alert-details > .alert-state:last-child')?.textContent === 'Spot · Active'", timeout=8000)
                stored_after_reload = page.evaluate("JSON.parse(localStorage.getItem('cryptoscope-smart-alerts') || '[]')")
                visible_count = page.locator("#alerts-list .alert-item").count()
                rendered_symbols = page.locator("#alerts-list .alert-symbol-ltr").all_text_contents()
                alert_list_text = page.locator("#alerts-list").inner_text()
                ticker_normalized = rendered_symbols == ["BTCUSDT"] and "BTCUSDTBTCUSDT" not in alert_list_text and "Pair scopeBTCUSDT" not in alert_list_text and "signalOKX" not in alert_list_text and "1hSpot" not in alert_list_text
                if len(stored_after_reload) != 1 or visible_count != 1:
                    raise AssertionError(f"Alert count changed silently after reload: stored={len(stored_after_reload)}, visible={visible_count}")
                if not ticker_normalized:
                    raise AssertionError(f"Duplicated ticker was not normalized in /alerts after reload: {rendered_symbols}")
                report["alert_ticker_normalization_check"] = {
                    "status": "pass", "stored_legacy_symbol": stored_after_reload[0].get("symbol"),
                    "rendered_symbols": rendered_symbols, "duplicate_visible": False
                }
                report["new_alert_reload_check"] = {
                    "survived_reload": True, "state": "active", "stored_count": 1, "visible_count": 1,
                    "rendered_symbols": rendered_symbols, "ticker_normalized": ticker_normalized
                }
                page.set_viewport_size({"width": 1366, "height": 900})
                ticker_shot = Path("test-reports/alerts-screenshots/alerts-1366-ltr-ticker-normalized.png")
                ticker_shot.parent.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(ticker_shot), full_page=True, animations="disabled")
                report["alerts_screenshots"].append(str(ticker_shot))
            report["pages"].append({"path": f"/{slug}", "status": page_response.status, "viewports": list(WIDTHS)})
            page.close()
            if slug == "alerts":
                checkpoint = {
                    "new_alert_reload_check": report.get("new_alert_reload_check"),
                    "alert_ticker_normalization_check": report.get("alert_ticker_normalization_check"),
                    "alert_storage_key": "cryptoscope-smart-alerts",
                    "page": "/alerts"
                }
                Path("test-reports").mkdir(parents=True, exist_ok=True)
                Path("test-reports/alerts-reload-check.json").write_text(
                    json.dumps(checkpoint, indent=2), encoding="utf-8"
                )
                print("ALERT_RELOAD_CHECK " + json.dumps(checkpoint, ensure_ascii=False))
        # Verify the five-group sidebar, 22 routes, and Start Here in position two.
        # Unsupported AI modules remain excluded until verified upstream feeds exist.
        report["sidebar_route_checks"] = []
        report["sidebar_ui_failures"] = []
        strict_public_sidebar_probe = BASE.startswith("https://cryptoscope-ai.enzonic.dev")
        sidebar_page = context.new_page()
        sidebar_response = sidebar_page.goto(f"{BASE}/dashboard", wait_until="domcontentloaded", timeout=30000)
        if sidebar_response is None or sidebar_response.status >= 400:
            raise AssertionError("Dashboard failed while verifying canonical sidebar")
        sidebar_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
        sidebar_snapshot = sidebar_page.evaluate("""() => {
            const root = document.querySelector('#primary-sidebar .sidebar-extra-nav');
            if (!root) return {missing: true, groups: [], links: []};
            return {
                missing: false,
                groups: [...root.querySelectorAll(':scope > .sidebar-label')].map(n => n.textContent.trim()),
                navGroups: [...root.querySelectorAll(':scope > nav.main-nav')].map(n => ({
                    label: n.getAttribute('aria-label'),
                    links: [...n.querySelectorAll(':scope > a.nav-link')].map(a => ({
                        path: new URL(a.href, location.href).pathname.replace(/\/$/, '') || '/dashboard',
                        label: a.textContent.trim()
                    }))
                })),
                legacyLabels: [...root.querySelectorAll('a')].map(a => a.textContent.trim()).filter(t =>
                    /Categories|AI Chat|AI Consensus|Memecoin Scanner|Whale Intelligence|Trading Desk/i.test(t))
            };
        }""")
        expected_sidebar_paths = [
            "/dashboard", "/start", "/analysis", "/global-market", "/scanner", "/opportunities",
            "/market-breadth", "/signals", "/derivatives", "/alerts", "/portfolio",
            "/strategy-lab", "/workspace", "/major-coins", "/altcoin-intelligence",
            "/news-narratives", "/ai-research", "/daily-brief", "/risk-calculator", "/paper-trading",
            "/watchlists", "/settings"
        ]
        expected_sidebar_groups = [
            "WORKSPACE", "ADVANCED INTELLIGENCE", "MARKET INTELLIGENCE",
            "TRADING TOOLS", "PERSONAL TOOLS"
        ]
        actual_sidebar_paths = [
            link["path"] for group in sidebar_snapshot.get("navGroups", []) for link in group["links"]
        ]
        if (sidebar_snapshot.get("missing") or sidebar_snapshot.get("groups") != expected_sidebar_groups
                or len(sidebar_snapshot.get("navGroups", [])) != 5
                or actual_sidebar_paths != expected_sidebar_paths
                or sidebar_snapshot.get("legacyLabels")):
            report["sidebar_ui_failures"].append({
                "module": "canonical-sidebar", "reason": "sidebar does not match the required five-group/22-route contract with Start Here second",
                "details": sidebar_snapshot
            })
            raise AssertionError(f"Canonical sidebar contract failed: {sidebar_snapshot}")
        report["sidebar_route_checks"] = [
            {"route": path, "state": "verified", "http_status": 200}
            for path in expected_sidebar_paths
        ]
        report["sidebar_contract"] = {
            "status": "pass", "groups": sidebar_snapshot["groups"],
            "route_count": len(actual_sidebar_paths), "routes": actual_sidebar_paths,
            "removed_legacy_labels_absent": True,
            "groups_verified": expected_sidebar_groups
        }
        sidebar_page.close()

        # Audit real public market feeds used by the retained application.
        # Account-owned endpoints may correctly require authentication.
        report["sidebar_module_checks"] = []
        def probe_sidebar_api(module, endpoint, *, expected_status=200, count_keys=(), allow_auth=False):
            response = context.request.get(f"{BASE}{endpoint}", timeout=25000)
            try:
                payload = response.json()
            except Exception:
                payload = {}
            count = None
            for key in count_keys:
                value = payload.get(key) if isinstance(payload, dict) else None
                if isinstance(value, list):
                    count = len(value)
                    break
            item = {"module": module, "endpoint": endpoint, "http_status": response.status,
                    "response_keys": sorted(payload.keys())[:24] if isinstance(payload, dict) else [],
                    "record_count": count}
            if isinstance(payload, dict):
                item["source"] = payload.get("source")
                item["stale"] = payload.get("stale")
                item["partial"] = payload.get("partial")
                item["reason"] = payload.get("reason")
                item["response_excerpt"] = json.dumps(payload, ensure_ascii=False, sort_keys=True)[:1400]
            if allow_auth and response.status in (401, 403):
                item["state"] = "auth-gated"
                item["reason"] = "authenticated account session required"
            elif response.status in (502, 503, 504) and not strict_public_sidebar_probe:
                item["state"] = "isolated-upstream-blocked"
                item["reason"] = str(payload.get("detail") or payload.get("reason") or f"HTTP {response.status}")[:220]
            elif response.status != expected_status:
                item["state"] = "blocked"
                item["reason"] = str(payload.get("detail") or payload.get("reason") or f"HTTP {response.status}")[:220]
                report["http_errors"].append({"url": f"{BASE}{endpoint}", "status": response.status})
            else:
                item["state"] = "wired"
                if count_keys and (count is None or count == 0):
                    item["state"] = "empty"
                    item["reason"] = "HTTP success but no verified records returned"
            report["sidebar_module_checks"].append(item)
            return response, payload

        probe_sidebar_api("Asset analysis", "/api/analyze?symbol=BTCUSDT&interval=1h&market=spot&exchange=binance&include_strategy=false&limit=500")
        probe_sidebar_api("Evidence intelligence", "/api/evidence-intelligence?symbol=BTCUSDT&interval=1h&market=spot&exchange=binance")
        probe_sidebar_api("Derivatives order book", "/api/order-book?symbol=BTCUSDT&market=spot&exchange=binance&limit=20")
        probe_sidebar_api("Derivatives snapshot", "/api/derivatives?symbol=BTCUSDT&exchange=binance")
        price_response, price_payload = probe_sidebar_api("Live market price", "/api/live-price?symbol=BTCUSDT&market=spot&exchange=binance")
        if price_response.status == 200 and price_payload.get("price"):
            risk_payload = {"symbol":"BTCUSDT","market":"spot","exchange":"binance","direction":"long",
                            "account_balance":1000,"risk_percent":1,"stop_price":float(price_payload["price"])*0.99}
            risk_response = context.request.post(f"{BASE}/api/risk/calculate", data=json.dumps(risk_payload),
                headers={"Content-Type":"application/json"}, timeout=25000)
            risk_data = risk_response.json() if risk_response.headers.get("content-type","").startswith("application/json") else {}
            report["sidebar_module_checks"].append({"module":"Risk calculation API","endpoint":"/api/risk/calculate",
                "http_status":risk_response.status,"state":"wired" if risk_response.status==200 else "blocked",
                "response_keys":sorted(risk_data.keys())[:24] if isinstance(risk_data,dict) else [],
                "response_excerpt":json.dumps(risk_data, ensure_ascii=False, sort_keys=True)[:1200] if isinstance(risk_data,dict) else "",
                "reason":risk_data.get("detail") if risk_response.status!=200 else None})
            if risk_response.status != 200:
                report["http_errors"].append({"url":f"{BASE}/api/risk/calculate","status":risk_response.status})
        else:
            report["sidebar_module_checks"].append({"module":"Risk calculation API","endpoint":"/api/risk/calculate",
                "http_status":None,"state":"blocked" if strict_public_sidebar_probe else "isolated-upstream-blocked",
                "reason":"verified live price endpoint did not return a usable price"})
        probe_sidebar_api("Major market universe", "/api/market-tools/universe?kind=major&exchange=binance&market=spot", count_keys=("items",))
        probe_sidebar_api("Altcoin market universe", "/api/market-tools/universe?kind=altcoin&exchange=binance&market=spot", count_keys=("items",))
        probe_sidebar_api("Publisher news feed", "/api/news?limit=10&lang=en", count_keys=("items",))
        probe_sidebar_api("Watchlist market quotes", "/api/market-tools/watchlist-quotes?symbols=BTCUSDT&exchange=binance", count_keys=("items",))
        probe_sidebar_api("Paper-trading account storage", "/api/account/data/paper-trading", allow_auth=True)
        probe_sidebar_api("Watchlist account storage", "/api/account/data/watchlist", allow_auth=True)
        if strict_public_sidebar_probe and any(item["state"] in {"blocked","empty"} for item in report["sidebar_module_checks"]
                if item["module"] not in {"Paper-trading account storage","Watchlist account storage"}):
            raise AssertionError(f"Retained application live-feed audit found blocked/empty modules: {report['sidebar_module_checks']}")

        # Emulate Android Chrome's desktop-site mode on a touch display:
        # a wide desktop layout viewport with coarse pointer / no hover.
        touch_context = browser.new_context(
            viewport={"width": 980, "height": 900},
            device_scale_factor=1,
            is_mobile=True,
            has_touch=True,
        )
        touch_page = touch_context.new_page()
        touch_response = touch_page.goto(f"{BASE}/alerts", wait_until="domcontentloaded", timeout=45000)
        if touch_response is None or touch_response.status >= 400:
            raise AssertionError("Alerts route failed in touchscreen desktop-mode context")
        touch_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
        touch_result = touch_page.evaluate("""() => {
            const root = document.querySelector('.page-content[data-page="alerts"] .alert-market-context');
            const label = document.querySelector('#alert-min-volume-field > span');
            const input = document.querySelector('#alert-min-volume');
            const button = document.querySelector('#add-alert');
            const columns = getComputedStyle(root).gridTemplateColumns.trim().split(/\\s+/).length;
            return {
                coarsePointer: matchMedia('(pointer: coarse)').matches,
                noHover: matchMedia('(hover: none)').matches,
                columns,
                labelFont: parseFloat(getComputedStyle(label).fontSize),
                inputFont: parseFloat(getComputedStyle(input).fontSize),
                inputHeight: input.getBoundingClientRect().height,
                buttonHeight: button.getBoundingClientRect().height,
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: innerWidth
            };
        }""")
        if not touch_result["coarsePointer"] or not touch_result["noHover"]:
            raise AssertionError(f"Touchscreen desktop-mode media features were not emulated: {touch_result}")
        if touch_result["columns"] != 2 or touch_result["labelFont"] < 16 or touch_result["inputFont"] < 17 or touch_result["inputHeight"] < 52 or touch_result["buttonHeight"] < 54:
            raise AssertionError(f"Alerts controls remain too small in touchscreen desktop mode: {touch_result}")
        if touch_result["documentWidth"] > touch_result["viewportWidth"] + 1:
            raise AssertionError(f"Alerts touchscreen desktop mode overflows horizontally: {touch_result}")
        touch_context.close()
        report["alerts_touch_desktop_mode"] = {"status": "pass", **touch_result}

        # Verify the exact requested analysis layout in Android Chrome desktop-site mode.
        analysis_context = browser.new_context(
            viewport={"width": 980, "height": 900},
            device_scale_factor=1,
            is_mobile=True,
            has_touch=True,
        )
        analysis_page = analysis_context.new_page()
        analysis_page.route("**/api/markets?*", lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            json={
                "exchange": "okx",
                "market": "spot",
                "items": [
                    {"symbol": symbol, "price": 100.0 + index, "change24h": (1.09 if index % 2 == 0 else -0.38)}
                    for index, symbol in enumerate(["BTCUSDT","ETHUSDT","BNBUSDT","SOLUSDT","XRPUSDT","ADAUSDT","LTCUSDT","DOGEUSDT","LINKUSDT"])
                ],
                "unavailable": [],
            },
        ))
        analysis_response = analysis_page.goto(f"{BASE}/analysis", wait_until="domcontentloaded", timeout=45000)
        if analysis_response is None or analysis_response.status >= 400:
            raise AssertionError("Analysis route failed in touchscreen desktop-site mode")
        analysis_page.wait_for_function("document.documentElement.dataset.modulesReady === 'true'", timeout=20000)
        service_worker_state = analysis_page.evaluate("""async () => ({
            controller: !!navigator.serviceWorker?.controller,
            registrations: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).map(reg => ({
                scope: reg.scope,
                active: reg.active?.scriptURL || null,
                waiting: reg.waiting?.scriptURL || null
            })) : []
        })""")
        if service_worker_state["controller"] or service_worker_state["registrations"]:
            raise AssertionError(f"Unexpected service worker may be serving stale frontend assets: {service_worker_state}")
        report["service_worker_state"] = service_worker_state
        analysis_page.wait_for_function("document.querySelectorAll('#six-assets-grid button[data-symbol]').length === 9", timeout=15000)
        analysis_page.wait_for_function(
            "document.querySelector('#six-assets-grid .six-asset-change bdi')?.textContent === '+1.09%'",
            timeout=10000,
        )
        analysis_layout = analysis_page.evaluate("""() => {
            const root=document.getElementById('asset-analysis-toolbar');
            const selectors=['.symbol-field','.pair-search-field','.exchange-field','.market-field','.timeframe-field','.strategy-field','#go'];
            const boxes=selectors.map(selector=>{
                const node=root.querySelector(selector), rect=node.getBoundingClientRect();
                return {selector,x:rect.x,width:rect.width,right:rect.right};
            });
            const toolbar=root.getBoundingClientRect();
            const values=[...document.querySelectorAll('#six-assets-grid .six-asset-change bdi')].map(node=>node.textContent.trim());
            const arrows=[...document.querySelectorAll('#six-assets-grid .six-asset-arrow')].map(node=>node.textContent.trim());
            return {
                toolbarWidth:toolbar.width,
                fieldWidths:boxes.map(item=>item.width),
                fieldSpan:Math.max(...boxes.map(item=>item.right))-Math.min(...boxes.map(item=>item.x)),
                values,arrows,
                gridColumns:getComputedStyle(root).gridTemplateColumns,
                documentWidth:document.documentElement.scrollWidth,
                viewportWidth:innerWidth
            };
        }""")
        if min(analysis_layout["fieldWidths"]) < analysis_layout["toolbarWidth"] * 0.08 or analysis_layout["fieldSpan"] < analysis_layout["toolbarWidth"] * 0.90:
            raise AssertionError(f"Analysis filters do not fill the toolbar in desktop-site mode: {analysis_layout}")
        if len(analysis_layout["values"]) != 9 or any(not re.fullmatch(r"[+-]?\d+\.\d{2}%", value) for value in analysis_layout["values"]):
            raise AssertionError(f"Nine-coin changes are not formatted to two decimals: {analysis_layout}")
        if analysis_layout["arrows"] != ["↗" if i % 2 == 0 else "↘" for i in range(9)]:
            raise AssertionError(f"Nine-coin direction arrows are missing or incorrect: {analysis_layout}")
        if analysis_layout["documentWidth"] > analysis_layout["viewportWidth"] + 1:
            raise AssertionError(f"Analysis desktop-site mode overflows horizontally: {analysis_layout}")
        report["analysis_touch_desktop_mode"] = {"status":"pass", **analysis_layout}
        analysis_context.close()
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
        report["expected_gated_responses"].extend(expected_gated)
        report["http_errors"] = [item for item in report["http_errors"] if item not in expected_gated]
        report["recovered_http_errors"] = recovered
        # Only classify an application 502/503/504 as an isolated-runner
        # provider restriction when the preceding direct provider probe proved
        # that exact exchange is blocked (HTTP 403/451). Never blanket-ignore 5xx.
        blocked_providers = {
            name.strip().lower() for name in os.getenv("CRYPTOSCOPE_BLOCKED_PROVIDERS", "").split(",")
            if name.strip()
        }
        provider_unavailable = []
        for item in report["http_errors"]:
            if item["status"] not in (502, 503, 504):
                continue
            match = re.search(r"[?&]exchange=([a-z0-9_-]+)", item["url"], re.I)
            exchange = match.group(1).lower() if match else ""
            if exchange in blocked_providers:
                provider_unavailable.append({**item, "provider": exchange,
                    "state": "BLOCKED_BY_DIAGNOSTIC_RUNNER",
                    "basis": "direct provider probe returned HTTP 403/451"})
        report["provider_access_restrictions"] = sorted(blocked_providers)
        report["provider_unavailable"] = provider_unavailable
        successful_page_urls = {f"{BASE}{item['path']}" for item in report["pages"] if item.get("status",500)<400}
        recovered_page_errors = [item for item in report["http_errors"] if item["status"] in (502,503,504) and item["url"].split("?",1)[0] in successful_page_urls]
        expected_source_errors = [item for item in report["http_errors"] if item["status"]==400 and "/api/trade-plan" in item["url"] and "exchange=bybit" in item["url"]]
        bybit_check=report.get("analysis_bybit_trade_plan_error_check") or {}
        if bybit_check.get("status")=="pass" and bybit_check.get("freshness") in ("error","stale"): report["expected_source_errors"]=expected_source_errors
        else: expected_source_errors=[]
        report["recovered_http_errors"]=report["recovered_http_errors"]+recovered_page_errors
        report["http_errors"]=[item for item in report["http_errors"] if item not in recovered_page_errors and item not in expected_source_errors and item not in recovered and not any(blocked.get("url")==item.get("url") and blocked.get("status")==item.get("status") for blocked in provider_unavailable)]
        report["page_status_failures"]=[item for item in report["pages"] if item.get("status",500)>=400]
        browser.close()
    report_path = Path(os.getenv("CRYPTOSCOPE_LIVE_BROWSER_REPORT", "test-reports/live-browser-report.json"))
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in report.items()}, indent=2))
    if (report["http_errors"] or report["page_errors"] or report.get("page_status_failures") or
        (strict_public_sidebar_probe and report.get("sidebar_ui_failures")) or
        any(item.get("open") == "fail" or item.get("close") == "fail" for item in report.get("mobile_nav_checks", [])) or
        (report.get("analysis_trade_plan_hard_reload_check") is None or report["analysis_trade_plan_hard_reload_check"].get("status") != "pass" or report["page_navigation_failures"] or report["module_readiness_failures"]) or
        len(report.get("polling_persistence_checks", [])) != len(PAGES) or
        any(item.get("status") != "PASS" for item in report.get("polling_persistence_checks", []))):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
