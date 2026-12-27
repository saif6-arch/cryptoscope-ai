/* Zero-cost Local Copilot: rules over visible, locally captured page state only. */
(() => {
  "use strict";
  const STORAGE_KEY = "cryptoscope-local-copilot-context-v1";
  const MARKET_PAGES = new Set(["major-coins", "altcoin-intelligence", "news-narratives"]);
  const SUPPORTED_CONTEXT_PAGES = new Set(["major-coins", "altcoin-intelligence", "news-narratives", "risk-calculator"]);
  const normalizeDigits = value => String(value ?? "").replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
  const numberFrom = value => {
    const match = normalizeDigits(value).replace(/,/g, "").match(/[+-]?\d+(?:\.\d+)?/);
    if (!match) return null;
    const number = Number(match[0]);
    return Number.isFinite(number) ? number : null;
  };
  const visible = element => {
    if (!element || element.hidden) return false;
    try {
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    } catch { return true; }
  };
  const cleanText = element => String(element?.innerText || element?.textContent || "").trim().replace(/\s+/g, " ");
  const readVisiblePage = () => {
    const root = document.querySelector("[data-page]");
    const page = root?.dataset.page || location.pathname.split("/").filter(Boolean).pop() || "unknown";
    const statusNode = document.getElementById("tool-status");
    const rows = [...document.querySelectorAll("#tool-content .market-tools-table tbody tr")]
      .filter(visible).map(row => {
        const cells = [...row.querySelectorAll("td")].map(cleanText);
        return { symbol: cells[0] || "", price: numberFrom(cells[1]), change24h: numberFrom(cells[2]), volume: numberFrom(cells[3]), asOf: cells[4] || "" };
      }).filter(row => row.symbol);
    const news = [...document.querySelectorAll("#tool-content .market-tools-list article")]
      .filter(visible).map(article => cleanText(article)).filter(Boolean).slice(0, 20);
    const form = {};
    const formNode = document.querySelector("#tool-content form.market-tools-form");
    if (formNode && visible(formNode)) {
      [...formNode.elements].forEach(control => {
        if (control.name && control.value !== undefined) form[control.name] = String(control.value).trim();
      });
    }
    const metrics = {};
    document.querySelectorAll("#tool-content .market-tools-metric > div").forEach(cell => {
      if (!visible(cell)) return;
      const label = cleanText(cell.querySelector("small"));
      const value = cleanText(cell.querySelector("strong, bdi") || cell);
      if (label) metrics[label.toLowerCase()] = value;
    });
    return {
      page,
      supportedPage: SUPPORTED_CONTEXT_PAGES.has(page),
      capturedAt: Date.now(),
      freshness: statusNode?.dataset.freshness || "unknown",
      stale: statusNode?.dataset.stale === "true",
      source: statusNode?.dataset.source || "",
      asOf: statusNode?.dataset.asOf || "",
      timeframe: statusNode?.dataset.timeframe || "",
      reason: statusNode?.dataset.reason || "",
      rows, news, form, metrics
    };
  };
  const readStoredSnapshots = () => {
    const read = storage => {
      try {
        const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
      } catch { return {}; }
    };
    const local = read(window.localStorage), session = read(window.sessionStorage);
    const merged = { ...local };
    Object.entries(session).forEach(([page, snapshot]) => {
      const previous = merged[page];
      if (!previous || Number(snapshot?.capturedAt || 0) >= Number(previous?.capturedAt || 0)) merged[page] = snapshot;
    });
    return merged;
  };
  const persistSnapshots = snapshots => {
    const serialized = JSON.stringify(snapshots);
    try { window.localStorage.setItem(STORAGE_KEY, serialized); } catch {}
    try { window.sessionStorage.setItem(STORAGE_KEY, serialized); } catch {}
  };
  const hydrateSnapshots = async () => {
    const snapshots = readStoredSnapshots();
    const endpoints = [
      ["major-coins", "/api/market-tools/universe?kind=major&exchange=binance&market=spot"],
      ["altcoin-intelligence", "/api/market-tools/universe?kind=altcoin&exchange=binance&market=spot"],
      ["news-narratives", "/api/news?limit=12&lang=" + (document.documentElement.lang === "ar" ? "ar" : "en")]
    ];
    const results = await Promise.allSettled(endpoints.map(async ([page, url]) => {
      const response = await fetch(url, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      const rows = (data.items || []).map(item => ({
        symbol: String(item.symbol || "").toUpperCase(),
        price: numberFrom(item.price),
        change24h: numberFrom(item.change24h),
        volume: numberFrom(item.volume),
        asOf: item.as_of || item.asOf || ""
      })).filter(item => item.symbol);
      const news = page === "news-narratives" ? (data.items || []).map(item => [item.title, item.summary].filter(Boolean).join(" — ")).filter(Boolean) : [];
      if (!rows.length && !news.length) throw new Error("No verified rows returned");
      snapshots[page] = {
        capturedAt: Date.now(), freshness: data.stale || data.partial ? "partial" : "fresh",
        stale: !!data.stale, source: (data.sources || []).join(", ") || data.source || (page === "news-narratives" ? "publisher RSS" : "verified exchange feed"),
        asOf: data.as_of || data.asOf || "", timeframe: data.timeframe || (page === "news-narratives" ? "news-feed" : "24h"),
        reason: data.reason || "", rows, news
      };
      return { page, count: rows.length || news.length };
    }));
    persistSnapshots(snapshots);
    return { snapshots, results: results.map((result, index) => result.status === "fulfilled"
      ? result.value : { page: endpoints[index][0], error: String(result.reason?.message || result.reason) }) };
  };
  const captureVisibleContext = () => {
    const current = readVisiblePage();
    const snapshots = readStoredSnapshots();
    if (MARKET_PAGES.has(current.page) && (current.rows.length || current.news.length)) {
      snapshots[current.page] = {
        capturedAt: current.capturedAt, freshness: current.freshness, stale: current.stale,
        source: current.source, asOf: current.asOf, timeframe: current.timeframe,
        reason: current.reason, rows: current.rows, news: current.news
      };
      persistSnapshots(snapshots);
    }
    if (current.page === "risk-calculator" && Object.keys(current.form).length) {
      snapshots["risk-calculator"] = {
        capturedAt: current.capturedAt, freshness: current.freshness, stale: current.stale,
        source: current.source, asOf: current.asOf, timeframe: current.timeframe,
        reason: current.reason,
        form: Object.fromEntries(["symbol", "exchange", "market", "direction", "account_balance", "risk_percent", "stop_price"].filter(key => current.form[key] !== undefined).map(key => [key, current.form[key]])),
        metrics: current.metrics
      };
      persistSnapshots(snapshots);
    }
    return current;
  };
  const readPageContext = () => {
    const current = readVisiblePage();
    const snapshots = readStoredSnapshots();
    if (MARKET_PAGES.has(current.page) && (current.rows.length || current.news.length)) snapshots[current.page] = current;
    if (current.page === "risk-calculator" && Object.keys(current.form).length) snapshots["risk-calculator"] = current;
    persistSnapshots(snapshots);
    const marketRows = ["major-coins", "altcoin-intelligence"].flatMap(page => snapshots[page]?.rows || []);
    const news = snapshots["news-narratives"]?.news || [];
    return { current, snapshots, marketRows, news, capturedAt: Date.now() };
  };
  const inferIntent = query => {
    const q = normalizeDigits(query).toLowerCase();
    if (/(ملخص|ملخص السوق|اتجاه السوق|السوق اليوم|market summary|summari[sz]e|market overview)/i.test(q)) return "market_summary";
    if (/(صفقت|مخاطر|حاسب|وقف الخسار|حجم المركز|risk|trade check|position size|stop.?loss)/i.test(q)) return "risk_check";
    if (/(حداث|تحديث|طاز|مصدر|وقت البيانات|آخر تحديث|freshness|data age|data fresh|last update|source time)/i.test(q)) return "freshness_check";
    if (/(سعر|بكام|كم|bitcoin|btc|ethereum|eth|ticker|price|quote)/i.test(q)) return "ticker_price";
    return null;
  };
  const disclaimer = arabic => arabic
    ? "تنبيه: هذه رؤى مبنية على قواعد وبيانات ظاهرة/محلية فقط، وليست ضمانًا للشراء أو البيع أو الربح."
    : "Disclaimer: rule-based insights from visible/local data only; never a buy/sell or profit guarantee.";
  const formatNumber = value => Number(value).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const summarizeMarket = (context, arabic) => {
    const rows = context.marketRows || [];
    const unique = [...new Map(rows.filter(row => row.symbol).map(row => [row.symbol, row])).values()];
    const valid = unique.filter(row => Number.isFinite(row.change24h));
    const up = valid.filter(row => row.change24h > 0).length;
    const down = valid.filter(row => row.change24h < 0).length;
    const flat = valid.length - up - down;
    const average = valid.length ? valid.reduce((sum, row) => sum + row.change24h, 0) / valid.length : null;
    const headlines = (context.news || []).slice(0, 3);
    if (!valid.length && !headlines.length) return arabic
      ? "لا توجد لقطة محفوظة بعد. اضغط «جلب لقطة السوق الآن» أعلى المساعد لجلب العملات والأخبار من مصادر المنصة دون مغادرة الصفحة."
      : "No saved snapshot yet. Click “Fetch market snapshot now” above to load verified coins and headlines without leaving this page.";
    const lines = [];
    if (valid.length) lines.push(arabic
      ? "ملخص اللقطة الظاهرة: " + valid.length + " زوجًا؛ صاعد " + up + "، هابط " + down + "، دون تغيير " + flat + "."
      : "Visible snapshot: " + valid.length + " pairs; advancing " + up + ", declining " + down + ", unchanged " + flat + ".");
    if (average !== null) lines.push((arabic ? "متوسط التغير المعروض: " : "Average displayed change: ") + (average > 0 ? "+" : "") + formatNumber(average) + "%.");
    if (headlines.length) lines.push((arabic ? "أبرز العناوين الظاهرة: " : "Visible headlines: ") + headlines.join(" | "));
    return lines.join("\n");
  };
  const queryValue = (query, patterns) => {
    const q = normalizeDigits(query).replace(/,/g, "");
    for (const pattern of patterns) {
      const match = q.match(new RegExp("(?:^|\\s|[,;])(?:" + pattern + ")\\s*(?:=|:|هو|هي)?\\s*([0-9]+(?:\\.[0-9]+)?)", "i"));
      if (match) return Number(match[1]);
    }
    return null;
  };
  const riskCheck = (context, query, arabic) => {
    const savedRisk = context.snapshots?.["risk-calculator"] || {};
    const form = context.current?.page === "risk-calculator" ? context.current.form : (savedRisk.form || {});
    const metrics = context.current?.page === "risk-calculator" ? context.current.metrics : (savedRisk.metrics || {});
    const balance = queryValue(query, ["balance", "رصيد(?:ي)?", "رأس المال"]) ?? numberFrom(form.account_balance);
    const riskPercent = queryValue(query, ["risk(?:\\s*%|\\s*percent)?", "مخاطر(?:ة)?(?:\\s*%)?", "نسبة المخاطرة"]) ?? numberFrom(form.risk_percent);
    const stop = queryValue(query, ["stop(?:\\s*price|\\s*loss)?", "وقف(?:\\s*الخسارة)?", "ستوب"]) ?? numberFrom(form.stop_price);
    const entry = queryValue(query, ["entry(?:\\s*price)?", "دخول", "سعر الدخول"]) ?? numberFrom(form.entry_price) ?? numberFrom(metrics["live entry"] || metrics["سعر الدخول"]);
    if (!(balance > 0) || !(riskPercent > 0) || riskPercent > 100) return arabic
      ? "لفحص الصفقة أدخل في رسالتك: رصيد 1000، مخاطرة 1%، وقف 65000، دخول 67000. لا أرسل أي أمر تداول."
      : "To check a trade, enter: balance 1000, risk 1%, stop 65000, entry 67000. No trade order is sent.";
    const riskAmount = balance * riskPercent / 100;
    let result = arabic
      ? "قيمة المخاطرة النظرية: " + formatNumber(riskAmount) + " USDT (" + formatNumber(riskPercent) + "% من الرصيد)."
      : "Theoretical risk amount: " + formatNumber(riskAmount) + " USDT (" + formatNumber(riskPercent) + "% of balance).";
    if (stop > 0 && entry > 0 && entry > stop) {
      result += arabic
        ? "\nحجم المركز النظري للشراء الفوري: " + formatNumber(riskAmount / (entry - stop)) + " وحدة؛ على أساس دخول " + formatNumber(entry) + " ووقف " + formatNumber(stop) + "."
        : "\nTheoretical spot-long size: " + formatNumber(riskAmount / (entry - stop)) + " units, using entry " + formatNumber(entry) + " and stop " + formatNumber(stop) + ".";
    } else {
      result += arabic
        ? "\nأدخل سعر دخول أعلى من وقف الخسارة لحساب حجم المركز. لم أستخدم سعرًا تقديريًا."
        : "\nEnter an entry price above the stop to calculate position size. No estimated price was used.";
    }
    return result;
  };
  const tickerPrice = (context, query, arabic) => {
    const q = normalizeDigits(query).toUpperCase();
    const aliases = [["BTC", /\bBTC\b|BITCOIN|البيتكوين|بيتكوين|بتكوين/], ["ETH", /\bETH\b|ETHEREUM|إيثريوم|ايثريوم/], ["BNB", /\bBNB\b|BINANCE COIN|بينانس/], ["SOL", /\bSOL\b|SOLANA|سولانا/], ["XRP", /\bXRP\b|RIPPLE|ريبل/]];
    const found = aliases.find(([, pattern]) => pattern.test(q));
    const base = found?.[0] || q.match(/\b[A-Z0-9]{2,12}(?=USDT\b)/)?.[0];
    if (!base) return arabic
      ? "حدد الرمز الذي تقصده (مثل BTC أو ETH). سأبحث في اللقطة المحفوظة، ولن أخمّن سعرًا."
      : "Name a ticker (such as BTC or ETH). I will check the saved snapshot and will not guess a price.";
    const rows = context.marketRows || [];
    const match = rows.find(row => String(row.symbol || "").replace(/[^A-Z0-9]/g, "").startsWith(base) && Number.isFinite(row.price));
    if (!match) return (arabic
      ? "لم أجد " + base + " في اللقطات المحفوظة، لذلك لا أستطيع تأكيد سعره الآن. يمكنك جلب لقطة السوق أو إدخال سعر الدخول والوقف ورأس المال لحساب المخاطرة."
      : "Ticker " + base + " is missing from saved snapshots, so I cannot verify its current price. Fetch a market snapshot or enter entry, stop, and capital for a risk calculation.")
      + "\n" + (arabic ? "لا يوجد سعر تقديري." : "No estimated price is shown.");
    return (arabic ? "السعر المحفوظ لـ " : "Saved snapshot price for ") + match.symbol + ": " + formatNumber(match.price)
      + (match.change24h !== null ? (arabic ? "؛ تغير 24 ساعة " : "; 24h change ") + formatNumber(match.change24h) + "%" : "")
      + (match.asOf ? (arabic ? "\nوقت المصدر: " : "\nSource time: ") + match.asOf : "")
      + (arabic ? "\nهذه لقطة محفوظة وليست سعرًا لحظيًا مضمونًا." : "\nThis is a cached snapshot, not a guaranteed live quote.");
  };
  const freshnessCheck = (context, arabic) => {
    const candidates = Object.entries(context.snapshots || {}).map(([page, data]) => ({ page, ...data }));
    if (context.current?.page !== "ai-research" && context.current?.freshness !== "idle" && (context.current?.source || context.current?.asOf)) candidates.push({ page: context.current.page, ...context.current });
    candidates.sort((a, b) => (Date.parse(b.asOf || "") || b.capturedAt || 0) - (Date.parse(a.asOf || "") || a.capturedAt || 0));
    const latest = candidates[0];
    if (!latest) return arabic
      ? "لا توجد بيانات مصدر محفوظة بعد. اضغط «جلب لقطة السوق الآن» لفحص الحداثة من داخل الصفحة."
      : "No saved source data yet. Click “Fetch market snapshot now” to check freshness here.";
    const state = latest.stale || ["stale", "error", "partial", "unknown", "idle"].includes(String(latest.freshness).toLowerCase())
      ? (arabic ? "قديمة أو جزئية أو غير متاحة" : "stale, partial, or unavailable")
      : (arabic ? "معلّمة كمحدثة في الصفحة" : "marked fresh by the page");
    return (arabic ? "حالة البيانات: " : "Data status: ") + state
      + (latest.source ? (arabic ? "\nالمصدر: " : "\nSource: ") + latest.source : "")
      + (latest.asOf ? (arabic ? "\nآخر طابع زمني: " : "\nLast timestamp: ") + latest.asOf : "")
      + (latest.timeframe ? (arabic ? "\nالإطار: " : "\nTimeframe: ") + latest.timeframe : "")
      + (latest.reason ? (arabic ? "\nالسبب: " : "\nReason: ") + latest.reason : "");
  };
  const runRule = (intent, context, query = "") => {
    const arabic = document.documentElement.lang === "ar" || document.documentElement.dir === "rtl";
    const selected = intent || inferIntent(query);
    let text;
    if (selected === "market_summary") text = summarizeMarket(context || readPageContext(), arabic);
    else if (selected === "risk_check") text = riskCheck(context || readPageContext(), query, arabic);
    else if (selected === "freshness_check") text = freshnessCheck(context || readPageContext(), arabic);
    else if (selected === "ticker_price") text = tickerPrice(context || readPageContext(), query, arabic);
    else text = arabic
      ? "أستطيع تنفيذ ثلاث مهام محلية: ملخص السوق، فحص صفقتك، وفحص حداثة البيانات. اختر زرًا أو اكتب سؤالك."
      : "I can run three local tasks: market summary, risk check, and data freshness. Choose a quick action or ask in the input.";
    return { intent: selected || "help", text: text + "\n\n" + disclaimer(arabic), tone: "neutral" };
  };
  window.CryptoScopeLocalCopilot = { readPageContext, captureVisibleContext, hydrateSnapshots, inferIntent, runRule };
})();