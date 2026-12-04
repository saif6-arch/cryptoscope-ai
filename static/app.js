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
    const query = new URLSearchParams({ symbol, interval: byId("interval").value, market: byId("market").value });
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
      byId("chart-state").textContent = `${data.symbol} · ${data.interval}`;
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
    const query = new URLSearchParams({ interval: byId("interval").value, market: byId("market").value, limit: "12" });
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
    ".site-header .eyebrow": "ذكاء الأسواق · تجريبي",
    ".hero .eyebrow": "تحليل ذكي قائم على البيانات",
    ".hero h1": "افهم السوق.<br><span>وتداول بوعي.</span>",
    ".hero-copy": "تحليل فني واضح لأسواق التداول الفوري والعقود الآجلة.",
    ".symbol-field span": "زوج التداول",
    ".controls .field:nth-child(2) span": "الإطار الزمني",
    ".controls .field:nth-child(3) span": "السوق",
    "#go": "حلّل السوق",
    ".metric-card:nth-child(1) .eyebrow": "آخر سعر",
    ".metric-card:nth-child(2) .eyebrow": "التقييم الفني",
    ".metric-card:nth-child(3) .eyebrow": "مستوى المخاطر",
    ".section-heading h2": "حركة السعر",
    'main > section:nth-of-type(7) .section-heading h2': "ماسح الأسواق",
    ".detail-grid article:first-child h2": "المؤشرات",
    ".detail-grid article:last-child h2": "المستويات الرئيسية",
    'main > section:nth-of-type(6) h2': "لماذا حصلنا على هذا التقييم؟",
    'main > section:nth-of-type(6) .eyebrow': "تفصيل التقييم",
    'main > section:nth-of-type(7) .eyebrow': "نظرة عامة على الأصول",
    '.detail-grid article:first-child .eyebrow': "الزخم والاتجاه",
    '.detail-grid article:last-child .eyebrow': "مستويات السعر",
    'main > section:nth-of-type(4) #chart-state': "الرسم البياني للشموع",
    '#market option[value="spot"]': "فوري",
    '#market option[value="futures"]': "العقود الآجلة",
    'thead th:nth-child(1)': "العملة",
    'thead th:nth-child(2)': "الاتجاه",
    'thead th:nth-child(3)': "التقييم",
    'thead th:nth-child(4)': "المخاطر",
    "#scan": "تحديث الماسح",
    "#bias": "في انتظار التحليل",
    "#indicators dt": "في انتظار البيانات",
    "#reasons li": "نفّذ تحليلًا لعرض الإشارات المؤثرة في التقييم.",
    ".table-wrap .muted": "لم يتم تشغيل الماسح بعد.",
    ".metric-card:nth-child(3) .muted": "مستوى المخاطر مستند إلى التقلبات",
    ".disclaimer": "تحليل تعليمي فقط، وليس نصيحة استثمارية. تعتمد التقييمات على توافق المؤشرات الفنية وفق قواعد محددة، ولا تمثل احتمالات للربح. لا توجد نتائج مضمونة. لا يتم احتساب تأثير الرافعة المالية أو التصفية في العقود الآجلة."
  },
  en: {
    ".site-header .eyebrow": "MARKET INTELLIGENCE · BETA",
    ".hero .eyebrow": "DATA-DRIVEN MARKET CONTEXT",
    ".hero h1": "Understand the market.<br><span>Trade with context.</span>",
    ".hero-copy": "Explainable technical analysis for Spot and Futures markets, powered by public market data.",
    ".symbol-field span": "Trading pair",
    ".controls .field:nth-child(2) span": "Timeframe",
    ".controls .field:nth-child(3) span": "Market",
    "#go": "Analyze market",
    ".metric-card:nth-child(1) .eyebrow": "LAST PRICE",
    ".metric-card:nth-child(2) .eyebrow": "TECHNICAL SCORE",
    ".metric-card:nth-child(3) .eyebrow": "RISK CONTEXT",
    ".section-heading h2": "Price action",
    'main > section:nth-of-type(7) .section-heading h2': "Market scanner",
    ".detail-grid article:first-child h2": "Indicators",
    ".detail-grid article:last-child h2": "Key levels",
    'main > section:nth-of-type(6) h2': "Why this score?",
    'main > section:nth-of-type(6) .eyebrow': "SCORING BREAKDOWN",
    'main > section:nth-of-type(7) .eyebrow': "MULTI-ASSET OVERVIEW",
    '.detail-grid article:first-child .eyebrow': "MOMENTUM & TREND",
    '.detail-grid article:last-child .eyebrow': "PRICE LEVELS",
    'main > section:nth-of-type(4) #chart-state': "Candlestick chart",
    '#market option[value="spot"]': "Spot",
    '#market option[value="futures"]': "Futures",
    'thead th:nth-child(1)': "Symbol",
    'thead th:nth-child(2)': "Bias",
    'thead th:nth-child(3)': "Score",
    'thead th:nth-child(4)': "Risk",
    "#scan": "Refresh scanner",
    "#bias": "Awaiting analysis",
    "#indicators dt": "Waiting for data",
    "#reasons li": "Run an analysis to see the contributing signals.",
    ".table-wrap .muted": "Scanner has not run yet.",
    ".metric-card:nth-child(3) .muted": "Volatility-based context",
    ".disclaimer": "Educational analysis only — not investment advice. Scores are rule-based technical confluence, not probabilities of profit. No outcome is guaranteed. Futures leverage and liquidation are not modeled."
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
