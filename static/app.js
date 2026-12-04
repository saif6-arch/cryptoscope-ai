"use strict";

const API_BASE = (window.CRYPTOSCOPE_API_BASE || "").replace(/\/+$/, "");
const apiUrl = (path) => `${API_BASE}${path}`;

const byId = (id) => document.getElementById(id);
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 });
const format = (value) => value == null || !Number.isFinite(Number(value)) ? "—" : numberFormat.format(Number(value));
let chart;
let candleSeries;
let resizeObserver;

function setStatus(message, isError = false) {
  const element = byId("error");
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function setLoading(button, loading, label) {
  button.disabled = loading;
  button.textContent = loading ? message(label === "Refreshing…" ? "Refreshing…" : "Loading…") : message(label);
}

function addDefinitionRow(list, label, value) {
  const row = document.createElement("div");
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  term.textContent = label;
  detail.textContent = format(value);
  row.append(term, detail);
  list.append(row);
}

function initChart() {
  const element = byId("chart");
  if (!window.LightweightCharts) {
    byId("chart-state").textContent = message("Chart library unavailable");
    return;
  }
  chart = window.LightweightCharts.createChart(element, {
    width: element.clientWidth,
    height: element.clientHeight,
    layout: { background: { color: "#111b29" }, textColor: "#91a0b4" },
    grid: { vertLines: { color: "#1c2a3b" }, horzLines: { color: "#1c2a3b" } },
    rightPriceScale: { borderColor: "#304057" },
    timeScale: { borderColor: "#304057", timeVisible: true },
  });
  candleSeries = chart.addCandlestickSeries({
    upColor: "#48d9a5", downColor: "#ff6978",
    wickUpColor: "#48d9a5", wickDownColor: "#ff6978",
    borderVisible: false,
  });
  if ("ResizeObserver" in window) {
    resizeObserver = new ResizeObserver(() => chart.applyOptions({ width: element.clientWidth }));
    resizeObserver.observe(element);
  }
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error("The server returned an invalid response."); }
  if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status}).`);
  return payload;
}

async function analyzeMarket() {
  const button = byId("go");
  const symbol = byId("symbol").value.trim().toUpperCase();
  if (!symbol) {
    setStatus(message("Enter a trading pair, for example BTCUSDT."), true);
    return;
  }
  setLoading(button, true, "Analyze market");
  setStatus(message("Loading market data…"));
  try {
    const query = new URLSearchParams({ symbol, interval: byId("interval").value, market: byId("market").value, exchange: byId("exchange").value });
    const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
    byId("pair").textContent = data.symbol;
    byId("price").textContent = format(data.indicators.price);
    byId("score").textContent = `${data.score}/100`;
    byId("bias").textContent = translated(data.bias);
    byId("bias").className = `score-bias ${data.bias.toLowerCase()}`;
    byId("risk").textContent = translated(data.risk);
    byId("explain").textContent = currentLanguage === "ar" ? `${data.symbol} لديه تقييم فني ${translated(data.bias)} (${data.score}/100). هذا التقييم ليس احتمالًا للربح.` : data.explanation;

    const indicators = byId("indicators");
    indicators.replaceChildren();
    Object.entries(data.indicators).forEach(([key, value]) => addDefinitionRow(indicators, indicatorLabel(key), value));

    const levels = byId("levels");
    levels.replaceChildren();
    addDefinitionRow(levels, translated("Support"), data.support);
    addDefinitionRow(levels, translated("Resistance"), data.resistance);
    addDefinitionRow(levels, translated("Upside reference"), data.scenarios.upside_reference);
    addDefinitionRow(levels, translated("Downside reference"), data.scenarios.downside_reference);

    const reasons = byId("reasons");
    reasons.replaceChildren();
    data.reasons.forEach((reason) => {
      const item = document.createElement("li");
      item.textContent = translated(reason);
      reasons.append(item);
    });
    if (!data.reasons.length) {
      const item = document.createElement("li");
      item.textContent = translated("No indicator signals were available for this candle set.");
      reasons.append(item);
    }

    if (candleSeries) {
      candleSeries.setData(data.candles);
      chart.timeScale().fitContent();
      byId("chart-state").textContent = `${data.symbol} · ${data.interval} · ${(data.exchange || "binance").toUpperCase()}`;
    }
    setStatus(message(`Analysis updated for ${data.symbol}.`));
  } catch (error) {
    setStatus(message(error.message || "Unable to analyze this market."), true);
  } finally {
    setLoading(button, false, "Analyze market");
  }
}

async function refreshScanner() {
  const button = byId("scan");
  setLoading(button, true, "Refreshing…");
  byId("scanner-status").textContent = message("Scanning selected markets…");
  try {
    const query = new URLSearchParams({ interval: byId("interval").value, market: byId("market").value, limit: "12", exchange: byId("exchange").value });
    const data = await fetchJson(apiUrl(`/api/scan?${query}`));
    const body = byId("scanner");
    body.replaceChildren();
    data.items.forEach((item) => {
      const row = document.createElement("tr");
      [item.symbol, translated(item.bias), `${item.score}/100`, translated(item.risk)].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      });
      body.append(row);
    });
    if (!data.items.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 4;
      cell.textContent = message("No market data could be loaded. Try again shortly.");
      row.append(cell);
      body.append(row);
    }
    byId("scanner-status").textContent = `${data.successful} of ${data.requested} markets loaded · ${data.failed} unavailable.`;
  } catch (error) {
    byId("scanner-status").textContent = message(error.message || "Scanner unavailable.");
  } finally {
    setLoading(button, false, "Refresh scanner");
  }
}

byId("go").addEventListener("click", analyzeMarket);
byId("scan").addEventListener("click", refreshScanner);
byId("symbol").addEventListener("keydown", (event) => {
  if (event.key === "Enter") analyzeMarket();
});
byId("interval").addEventListener("change", () => { analyzeMarket(); refreshScanner(); });
byId("market").addEventListener("change", () => { analyzeMarket(); refreshScanner(); });

window.addEventListener("DOMContentLoaded", () => {
  initChart();
  analyzeMarket();
  refreshScanner();
});

const languageButton = document.getElementById("language-toggle");
let currentLanguage = localStorage.getItem("cryptoscope-language") === "ar" ? "ar" : "en";

const uiTranslations = {
  ar: {
    ".sidebar-label:nth-of-type(1)": "مساحة العمل",
    ".sidebar-label:nth-of-type(2)": "الذكاء المتقدم",
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(1)': '<span>◫</span> نظرة عامة على السوق',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(2)': '<span>⌁</span> تحليل الأصول',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(3)': '<span>⌕</span> ماسح الأسواق الذكي',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(1)': '<span>◈</span> المشتقات',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(2)': '<span>♧</span> التنبيهات الذكية',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(3)': '<span>▤</span> المحفظة',
    ".system-status": '<span class="status-dot"></span> محرك التحليل جاهز',
    ".topbar .eyebrow": "منصة ذكاء الأسواق",
    ".topbar h1": "مركز ذكاء الأسواق",
    ".market-status": '<span class="status-dot"></span> بيانات السوق المباشرة',
    ".user-mode": "مساحة المحترفين",
    ".hero-banner .eyebrow": "رؤية السوق بالبيانات",
    ".hero-banner h2": "راقب السوق.<br><span>وافهم الإشارات.</span>",
    ".hero-content > p:last-child": "استكشف حركة السوق من خلال تحليل فني واضح وإشارات منظمة وسياق لإدارة المخاطر.",
    ".symbol-field span": "زوج التداول",
    ".market-toolbar .field:nth-of-type(2) span": "الإطار الزمني",
    ".market-toolbar .field:nth-of-type(3) span": "نوع السوق",
    ".market-toolbar .field:nth-of-type(4) span": "البورصة",
    "#go": "حلّل السوق",
    '.section-block[aria-label="Market overview"] .eyebrow': "ملخص السوق",
    '.section-block[aria-label="Market overview"] h2': "نظرة عامة على السوق",
    ".metric-card:nth-child(1) .eyebrow": "آخر سعر",
    ".metric-card:nth-child(2) .eyebrow": "التقييم الفني",
    ".metric-card:nth-child(3) .eyebrow": "سياق المخاطر",
    "#bias": "في انتظار التحليل",
    ".metric-card:nth-child(3) .muted": "مخاطر مستندة إلى تقلبات السوق",
    "#analysis .section-title .eyebrow": "تحليل الأصول",
    "#analysis .section-title h2": "التحليل الفني",
    "#analysis .section-caption": "هيكل السعر وسلوك السوق",
    "#analysis .section-heading .eyebrow": "هيكل السعر",
    "#analysis .section-heading h3": "حركة السعر",
    "#chart-state": "الرسم البياني للشموع",
    ".detail-grid article:first-child .eyebrow": "الزخم والاتجاه",
    ".detail-grid article:first-child h3": "المؤشرات الفنية",
    ".detail-grid article:last-child .eyebrow": "مستويات السعر",
    ".detail-grid article:last-child h3": "مستويات السوق الرئيسية",
    "#analysis > article .eyebrow": "ذكاء الإشارات",
    "#analysis > article h3": "لماذا حصلنا على هذا التقييم؟",
    "#analysis > article .section-description": "تعرف على العوامل الفنية التي ساهمت في التقييم الحالي.",
    "#scanner-section .section-heading .eyebrow": "تحليل عدة أصول",
    "#scanner-section .section-heading h2": "ماسح الأسواق الذكي",
    "#scan": "تحديث الماسح",
    "#scanner-section .section-description": "قارن الاتجاهات والتقييمات ومستويات المخاطر عبر الأسواق المختارة.",
    ".table-wrap th:nth-child(1)": "العملة",
    ".table-wrap th:nth-child(2)": "الاتجاه",
    ".table-wrap th:nth-child(3)": "التقييم",
    ".table-wrap th:nth-child(4)": "المخاطر",
    ".table-wrap .muted": "لم يتم تشغيل الماسح بعد.",
    "#derivatives .eyebrow": "بيانات السوق المتقدمة",
    "#derivatives h3": "ذكاء المشتقات",
    "#derivatives > p": "معدلات التمويل والفائدة المفتوحة والتصفية وسياق العقود الآجلة.",
    "#derivatives .module-status": "وحدة قيد التخطيط",
    "#alerts .eyebrow": "مراقبة الإشارات",
    "#alerts h3": "التنبيهات الذكية",
    "#alerts > p": "راقب ظروف السوق واحصل على تنبيهات عند تحقق الشروط المحددة.",
    "#alerts .module-status": "وحدة قيد التخطيط",
    "#portfolio .eyebrow": "إدارة المخاطر",
    "#portfolio h3": "ذكاء المحفظة",
    "#portfolio > p": "قوائم المراقبة وتتبع المحفظة الافتراضية وتحليل مخاطرها.",
    "#portfolio .module-status": "وحدة قيد التخطيط",
    "footer.disclaimer": "تحليل تعليمي فقط، وليس نصيحة استثمارية. التقييمات مبنية على توافق المؤشرات الفنية وفق قواعد محددة، ولا تمثل احتمالات للربح. لا توجد نتائج مضمونة. لا يتم احتساب تأثير الرافعة المالية أو التصفية في العقود الآجلة."
  },
  en: {
    ".sidebar-label:nth-of-type(1)": "WORKSPACE",
    ".sidebar-label:nth-of-type(2)": "INTELLIGENCE",
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(1)': '<span>◫</span> Market Overview',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(2)': '<span>⌁</span> Asset Intelligence',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(3)': '<span>⌕</span> Smart Scanner',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(1)': '<span>◈</span> Derivatives',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(2)': '<span>♧</span> Smart Alerts',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(3)': '<span>▤</span> Portfolio',
    ".system-status": '<span class="status-dot"></span> Analysis engine ready',
    ".topbar .eyebrow": "MARKET INTELLIGENCE PLATFORM",
    ".topbar h1": "Intelligence Terminal",
    ".market-status": '<span class="status-dot"></span> Live market data',
    ".user-mode": "PRO WORKSPACE",
    ".hero-banner .eyebrow": "DATA-DRIVEN MARKET CONTEXT",
    ".hero-banner h2": "See the market.<br><span>Understand the signal.</span>",
    ".hero-content > p:last-child": "Explore market behavior through explainable technical analysis, structured signals and risk context.",
    ".symbol-field span": "TRADING PAIR",
    ".market-toolbar .field:nth-of-type(2) span": "TIMEFRAME",
    ".market-toolbar .field:nth-of-type(3) span": "MARKET TYPE",
    ".market-toolbar .field:nth-of-type(4) span": "EXCHANGE",
    "#go": "Analyze market",
    '.section-block[aria-label="Market overview"] .eyebrow': "MARKET SNAPSHOT",
    '.section-block[aria-label="Market overview"] h2': "Market Overview",
    ".metric-card:nth-child(1) .eyebrow": "LAST PRICE",
    ".metric-card:nth-child(2) .eyebrow": "TECHNICAL SCORE",
    ".metric-card:nth-child(3) .eyebrow": "RISK CONTEXT",
    "#bias": "Awaiting analysis",
    ".metric-card:nth-child(3) .muted": "Volatility-based context",
    "#analysis .section-title .eyebrow": "ASSET INTELLIGENCE",
    "#analysis .section-title h2": "Technical Analysis",
    "#analysis .section-caption": "Price structure and market behavior",
    "#analysis .section-heading .eyebrow": "PRICE STRUCTURE",
    "#analysis .section-heading h3": "Price Action",
    "#chart-state": "Candlestick chart",
    ".detail-grid article:first-child .eyebrow": "MOMENTUM & TREND",
    ".detail-grid article:first-child h3": "Technical Indicators",
    ".detail-grid article:last-child .eyebrow": "PRICE LEVELS",
    ".detail-grid article:last-child h3": "Key Market Levels",
    "#analysis > article .eyebrow": "SIGNAL INTELLIGENCE",
    "#analysis > article h3": "Why This Score?",
    "#analysis > article .section-description": "Understand which technical factors contributed to the current assessment.",
    "#scanner-section .section-heading .eyebrow": "MULTI-ASSET INTELLIGENCE",
    "#scanner-section .section-heading h2": "Smart Market Scanner",
    "#scan": "Refresh scanner",
    "#scanner-section .section-description": "Compare technical bias, scores and risk context across selected markets.",
    ".table-wrap th:nth-child(1)": "Symbol",
    ".table-wrap th:nth-child(2)": "Bias",
    ".table-wrap th:nth-child(3)": "Score",
    ".table-wrap th:nth-child(4)": "Risk",
    ".table-wrap .muted": "Scanner has not run yet.",
    "#derivatives .eyebrow": "ADVANCED MARKET DATA",
    "#derivatives h3": "Derivatives Intelligence",
    "#derivatives > p": "Funding rates, open interest, liquidations and futures market context.",
    "#derivatives .module-status": "PLANNED MODULE",
    "#alerts .eyebrow": "SIGNAL MONITORING",
    "#alerts h3": "Smart Alerts",
    "#alerts > p": "Monitor market conditions and get notified when selected criteria are met.",
    "#alerts .module-status": "PLANNED MODULE",
    "#portfolio .eyebrow": "RISK MANAGEMENT",
    "#portfolio h3": "Portfolio Intelligence",
    "#portfolio > p": "Watchlists, virtual portfolio tracking and portfolio risk insights.",
    "#portfolio .module-status": "PLANNED MODULE",
    "footer.disclaimer": "Educational analysis only — not investment advice. Scores represent rule-based technical confluence, not probabilities of profit. No outcome is guaranteed. Futures leverage and liquidation are not modeled."
  }
};


const dynamicTranslations = {
  ar: {
    "Bullish": "صعودي",
    "Bearish": "هبوطي",
    "Neutral": "محايد",
    "High": "مرتفع",
    "Moderate": "متوسط",
    "Lower": "منخفض",
    "Elevated Futures risk — leverage/liquidation not modeled": "مخاطر العقود الآجلة مرتفعة — الرافعة والتصفية غير محسوبتين",
    "Price > EMA20 > EMA50.": "السعر أعلى من EMA20 وEMA50 بترتيب صعودي.",
    "Price < EMA20 < EMA50.": "السعر أقل من EMA20 وEMA50 بترتيب هبوطي.",
    "Price is above EMA20.": "السعر أعلى من EMA20.",
    "Price is below EMA20.": "السعر أقل من EMA20.",
    "Price is above EMA200.": "السعر أعلى من EMA200.",
    "Price is below EMA200.": "السعر أقل من EMA200.",
    "RSI indicates positive, not extreme momentum.": "مؤشر RSI يشير إلى زخم إيجابي غير مبالغ فيه.",
    "RSI is overbought.": "مؤشر RSI يشير إلى تشبع شرائي.",
    "RSI is oversold; bounce is unconfirmed.": "مؤشر RSI يشير إلى تشبع بيعي، والارتداد غير مؤكد.",
    "RSI is below its midpoint.": "مؤشر RSI أقل من نقطة المنتصف.",
    "MACD is above signal.": "مؤشر MACD أعلى من خط الإشارة.",
    "MACD is below signal.": "مؤشر MACD أقل من خط الإشارة.",
    "Volume is at least 1.5x its 20-candle average.": "حجم التداول يبلغ 1.5 مرة على الأقل من متوسط 20 شمعة.",
    "Volume is below 70% of its 20-candle average.": "حجم التداول أقل من 70% من متوسط 20 شمعة.",
    "No indicator signals were available for this candle set.": "لا توجد إشارات مؤشرات متاحة لهذه الشموع.",
    "Support": "الدعم",
    "Resistance": "المقاومة",
    "Upside reference": "المستوى المرجعي الصاعد",
    "Downside reference": "المستوى المرجعي الهابط",
    "price": "السعر",
    "ema20": "المتوسط المتحرك EMA20",
    "ema50": "المتوسط المتحرك EMA50",
    "ema200": "المتوسط المتحرك EMA200",
    "rsi14": "مؤشر RSI (14)",
    "macd": "مؤشر MACD",
    "macd_signal": "خط إشارة MACD",
    "atr14": "متوسط المدى الحقيقي ATR (14)",
    "volume_ratio": "نسبة حجم التداول"
  }
};

function translated(value) {
  if (currentLanguage !== "ar" || value == null) return value;
  return dynamicTranslations.ar[value] || value;
}

function message(key) {
  const messages = {
    ar: {
      "Analyze market": "حلّل السوق",
      "Loading…": "جارٍ التحميل…",
      "Loading market data…": "جارٍ تحميل بيانات السوق…",
      "Enter a trading pair, for example BTCUSDT.": "أدخل زوج تداول، مثل BTCUSDT.",
      "Unable to analyze this market.": "تعذر تحليل هذا السوق.",
      "Analysis updated": "تم تحديث التحليل",
      "Refreshing…": "جارٍ التحديث…",
      "Refresh scanner": "تحديث الماسح",
      "Scanning selected markets…": "جارٍ فحص الأسواق المحددة…",
      "No market data could be loaded. Try again shortly.": "تعذر تحميل بيانات السوق. حاول مرة أخرى بعد قليل.",
      "Scanner unavailable.": "الماسح غير متاح حاليًا.",
      "Chart library unavailable": "مكتبة الرسم البياني غير متاحة",
      "Candlestick chart": "الرسم البياني للشموع",
      "Awaiting analysis": "في انتظار التحليل",
      "Scanner has not run yet.": "لم يتم تشغيل الماسح بعد."
    },
    en: {}
  };
  if (currentLanguage !== "ar") return key;
  if (key.startsWith("Analysis updated for ")) {
    return `تم تحديث التحليل لـ ${key.slice(21).replace(/\\.$/, "")}.`;
  }
  return messages.ar[key] || key;
}

function indicatorLabel(key) {
  const normalized = key.toLowerCase();
  return currentLanguage === "ar"
    ? (dynamicTranslations.ar[normalized] || key.replaceAll("_", " ").toUpperCase())
    : key.replaceAll("_", " ").toUpperCase();
}

function applyLanguage(lang) {
  currentLanguage = lang;
  localStorage.setItem("cryptoscope-language", lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  Object.entries(uiTranslations[lang]).forEach(([selector, value]) => {
    const element = document.querySelector(selector);
    if (element) element.innerHTML = value;
  });
  languageButton.textContent = lang === "ar" ? "English" : "العربية";
}

applyLanguage(currentLanguage);
languageButton.addEventListener("click", () => {
  applyLanguage(currentLanguage === "en" ? "ar" : "en");
  byId("bias").textContent = message("Awaiting analysis");
  byId("chart-state").textContent = message("Candlestick chart");
  analyzeMarket();
  refreshScanner();
});
