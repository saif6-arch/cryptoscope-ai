"use strict";

const API_BASE = (window.CRYPTOSCOPE_API_BASE || "").replace(/\/+$/, "");
const apiUrl = (path) => `${API_BASE}${path}`;

const byId = (id) => document.getElementById(id);
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 });
const format = (value) => value == null || !Number.isFinite(Number(value)) ? "—" : numberFormat.format(Number(value));
let chart;
let candleSeries;
let ema20Series;
let ema50Series;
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
  ema20Series = chart.addLineSeries({
    color: "#f5c451",
    lineWidth: 2,
    crosshairMarkerVisible: false,
    lastValueVisible: true,
    priceLineVisible: false,
  });
  ema50Series = chart.addLineSeries({
    color: "#54a8ff",
    lineWidth: 2,
    crosshairMarkerVisible: false,
    lastValueVisible: true,
    priceLineVisible: false,
  });
  if ("ResizeObserver" in window) {
    resizeObserver = new ResizeObserver(() => chart.applyOptions({ width: element.clientWidth }));
    resizeObserver.observe(element);
  }
}


function calculateEMA(candles, period) {
  if (!Array.isArray(candles) || candles.length < period) return [];
  const multiplier = 2 / (period + 1);
  let previous = candles.slice(0, period)
    .reduce((sum, candle) => sum + Number(candle.close), 0) / period;

  const result = [{ time: candles[period - 1].time, value: previous }];

  for (let i = period; i < candles.length; i++) {
    const close = Number(candles[i].close);
    previous = (close - previous) * multiplier + previous;
    result.push({ time: candles[i].time, value: previous });
  }
  return result;
}

function updateChartIndicators(candles) {
  if (!ema20Series || !ema50Series) return;
  ema20Series.setData(calculateEMA(candles, 20));
  ema50Series.setData(calculateEMA(candles, 50));
  ema20Series.applyOptions({
    visible: byId("ema20-toggle").classList.contains("active"),
  });
  ema50Series.applyOptions({
    visible: byId("ema50-toggle").classList.contains("active"),
  });
}

async function fetchJson(url) {
  const retryableStatuses = new Set([502, 503, 520, 521, 522, 523, 524]);
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    try {
      response = await fetch(url, { headers: { Accept: "application/json" } });
    } catch {
      if (attempt === 0) {
        await new Promise(resolve => window.setTimeout(resolve, 700));
        continue;
      }
      throw new Error(message("Market data service is temporarily unavailable. Please try again."));
    }
    let payload = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try { payload = await response.json(); } catch { payload = null; }
    }
    if (response.ok && payload !== null) return payload;
    if (attempt === 0 && retryableStatuses.has(response.status)) {
      await new Promise(resolve => window.setTimeout(resolve, 900));
      continue;
    }
    if (payload?.detail && response.status < 500) throw new Error(payload.detail);
    if (retryableStatuses.has(response.status) || !payload) {
      throw new Error(message("Market data service is temporarily unavailable. Please try again."));
    }
    throw new Error(message("The server could not complete this request. Please try again."));
  }
  throw new Error(message("Market data service is temporarily unavailable. Please try again."));
}

function renderConfluence(data) {
  const ar = currentLanguage === "ar";
  const labels = ar
    ? {trend:"الاتجاه", momentum:"الزخم", volume:"الحجم", volatility:"التذبذب", structure:"هيكل السعر"}
    : {trend:"Trend", momentum:"Momentum", volume:"Volume", volatility:"Volatility", structure:"Structure"};
  const components = data.score_breakdown?.components || {};
  const grid = byId("confluence-grid");
  grid.replaceChildren();
  Object.entries(labels).forEach(([key, label]) => {
    const value = Math.max(0, Math.min(100, Number(components[key] ?? 50)));
    const item = document.createElement("div");
    item.className = "confluence-item";
    const heading = document.createElement("div");
    heading.className = "confluence-heading";
    const name = document.createElement("span");
    name.textContent = label;
    const score = document.createElement("strong");
    score.textContent = `${Math.round(value)}/100`;
    heading.append(name, score);
    const track = document.createElement("div");
    track.className = "confluence-track";
    const fill = document.createElement("i");
    fill.style.width = `${value}%`;
    fill.className = value >= 60 ? "positive-fill" : value <= 40 ? "negative-fill" : "";
    track.append(fill);
    item.append(heading, track);
    grid.append(item);
  });
  const context = data.market_context || {};
  const metrics = [
    [ar ? "ATR / السعر" : "ATR / Price", `${context.atr_percent ?? "—"}%`],
    [ar ? "موضع النطاق" : "Range Position", `${context.range_position ?? "—"}%`],
    [ar ? "قوة الاتجاه" : "Trend Strength", ar
      ? (context.trend_strength === "Strong" ? "قوي" : "نامٍ")
      : (context.trend_strength || "—")]
  ];
  const strip = byId("market-context");
  strip.replaceChildren();
  metrics.forEach(([label, value]) => {
    const cell = document.createElement("div");
    const caption = document.createElement("span");
    const strong = document.createElement("strong");
    caption.textContent = label;
    strong.textContent = value;
    cell.append(caption, strong);
    strip.append(cell);
  });
  byId("model-context").textContent = ar
    ? "ترجيح متعدد العوامل · ليس احتمالًا للربح"
    : "Weighted technical context · Not a probability";
}

function renderMarketConfluence(data) {
  const ar = currentLanguage === "ar";
  const model = data.confluence || {};
  const score = Number(model.score);
  const validScore = Number.isFinite(score);
  byId("confluence-score").textContent = validScore ? `${Math.round(score)}` : "—";
  byId("confluence-direction").textContent = validScore
    ? (ar ? ({Bullish:"ميل صاعد", Bearish:"ميل هابط", Neutral:"محايد"}[model.direction] || "محايد") : model.direction)
    : (ar ? "في انتظار التحليل" : "Awaiting analysis");
  byId("confluence-technical").textContent = model.technicalScore == null ? "—" : `${model.technicalScore}/100`;
  byId("confluence-orderbook").textContent = model.orderBookScore == null ? "—" : `${model.orderBookScore}/100`;
  const funding = model.fundingRate;
  byId("confluence-funding").textContent = funding == null
    ? "—"
    : `${(Number(funding) * 100).toFixed(4)}% · ${model.fundingContext || "context"}`;
  byId("confluence-coverage").textContent = model.coverage === "multi_factor"
    ? (ar ? "تغطية متعددة العوامل" : "Multi-factor coverage")
    : (ar ? "التحليل الفني فقط" : "Technical only");
  byId("confluence-description").textContent = model.coverage === "multi_factor"
    ? (ar ? "تمت مقارنة التقييم الفني مع اختلال عمق دفتر أوامر مقوّم بـ USDT." : "Technical score cross-checked with USDT-denominated order-book depth.")
    : (ar ? "التقييم الفني متاح؛ لم تتوفر بيانات دفتر أوامر موثوقة لإضافتها إلى الدرجة." : "Technical analysis is available; no validated order-book input was available for the composite score.");
  byId("confluence-caveat").textContent = ar
    ? "معدل التمويل سياق للازدحام فقط، وليس إشارة شراء أو بيع. الدرجة ليست احتمالًا للربح."
    : "Funding is positioning context, not a buy/sell trigger. The score is not a probability of profit.";
  // CRYPTO_SCOPE_UNIFIED_WORKSPACE_V1: render engine evidence without inventing signals.
  const unified = model.unified || {};
  const risk = unified.risk_assessment || {};
  const evidenceRoot = byId("unified-evidence");
  const conflictsRoot = byId("unified-conflicts");
  const setUnifiedText = (id, value) => { const node=byId(id); if(node) node.textContent=value==null||value===""?"—":String(value); };
  const directionLabel = (v) => (ar ? ({Bullish:"صاعد",Bearish:"هابط",Neutral:"محايد",Mixed:"مختلط"}[v]||v||"—") : (v||"—"));
  const statusLabel = (v) => ar ? ({available:"متاح",context_only:"سياقي فقط",normalized:"وحدات موثّقة",unavailable_or_unverified_units:"غير متاح أو وحدة غير موثّقة",unavailable:"غير متاح"}[v]||v||"—") : ({available:"Available",context_only:"Context only",normalized:"Units verified",unavailable_or_unverified_units:"Unavailable / unverified units",unavailable:"Unavailable"}[v]||v||"—");
  setUnifiedText("unified-assessment",directionLabel(unified.overall_assessment));
  setUnifiedText("unified-alignment",Number.isFinite(Number(unified.directional_alignment_percent))?`${Math.round(Number(unified.directional_alignment_percent))}%`:"—");
  setUnifiedText("unified-data-quality",unified.data_quality||"—");
  setUnifiedText("unified-risk-level",risk.level||"—");
  setUnifiedText("unified-quality",unified.data_quality?`${unified.available_modules??0}/${unified.modules_expected??3} ${ar?"وحدات":"modules"}`:(ar?"في انتظار البيانات":"Awaiting data"));
  if(evidenceRoot){
    evidenceRoot.replaceChildren();
    const rows=Array.isArray(unified.evidence)?unified.evidence:[];
    if(!rows.length){const p=document.createElement("p");p.className="muted";p.textContent=ar?"لا توجد أدلة موحّدة متاحة لهذا التحليل.":"No unified evidence available for this analysis.";evidenceRoot.append(p);}
    rows.forEach(item=>{
      const row=document.createElement("div");row.className="unified-evidence-item";
      const title=document.createElement("strong"),detail=document.createElement("span");
      const names=ar?{technical:"التحليل الفني",funding:"معدل التمويل",open_interest:"الفائدة المفتوحة",order_book:"دفتر الأوامر"}:{technical:"Technical",funding:"Funding",open_interest:"Open interest",order_book:"Order book"};
      title.textContent=names[item.module]||item.module||"Evidence";
      const bits=[statusLabel(item.status)];if(item.direction)bits.push(directionLabel(item.direction));
      if(item.imbalance!=null&&Number.isFinite(Number(item.imbalance)))bits.push(`${ar?"اختلال":"Imbalance"} ${(Number(item.imbalance)*100).toFixed(1)}%`);
      if(item.funding_rate!=null)bits.push(`${ar?"تمويل":"Funding"} ${(Number(item.funding_rate)*100).toFixed(4)}%`);
      if(item.open_interest!=null)bits.push(`${ar?"فائدة مفتوحة":"OI"} ${item.open_interest} ${item.open_interest_unit||""}`.trim());
      if(item.depth_unit)bits.push(`${ar?"وحدة العمق":"Depth"}: ${item.depth_unit}`);
      detail.textContent=bits.join(" · ");row.append(title,detail);evidenceRoot.append(row);
    });
  }
  if(conflictsRoot){
    conflictsRoot.replaceChildren();const entries=[];
    (Array.isArray(unified.conflicts)?unified.conflicts:[]).forEach(v=>entries.push({kind:"conflict",text:typeof v==="string"?v:JSON.stringify(v)}));
    (Array.isArray(risk.flags)?risk.flags:[]).forEach(v=>entries.push({kind:"risk",text:typeof v==="string"?v:JSON.stringify(v)}));
    if(!entries.length){const p=document.createElement("p");p.className="muted";p.textContent=ar?"لا توجد تعارضات أو تحذيرات مسجلة.":"No conflicts or risk flags reported.";conflictsRoot.append(p);}
    entries.forEach(e=>{const p=document.createElement("p");p.className=`unified-flag ${e.kind}`;p.textContent=`${e.kind==="risk"?(ar?"مخاطر":"RISK"):(ar?"تعارض":"CONFLICT")}: ${e.text}`;conflictsRoot.append(p);});
  }
  const method=byId("unified-method");if(method){const notes=Array.isArray(unified.notes)?unified.notes:[];method.textContent=notes.length?notes.join(" · "):(ar?"التمويل والفائدة المفتوحة سياق فقط. لا يدخل عمق دفتر الأوامر في الاتجاه إلا بعد توثيق وحدة القياس.":"Funding and open-interest snapshots are context only. Order-book depth affects direction only when its units are verified.");}

  const ring = byId("confluence-score-ring");
  ring.style.setProperty("--score-angle", `${validScore ? Math.max(0, Math.min(100, score)) * 3.6 : 0}deg`);
  ring.dataset.bias = model.direction || "Neutral";
}


let latestStrategyAnalysis = null;

function renderStrategyAnalysis(analysis) {
  latestStrategyAnalysis = analysis;
  const root = byId("strategy-cards");
  if (!root) return;

  const ar = currentLanguage === "ar";
  const t = ar ? {
    empty: "شغّل التحليل لعرض النتائج.",
    score: "تقييم الأدلة",
    direction: "الاتجاه",
    timeframe: "توافق الإطار الزمني",
    yes: "متوافق",
    no: "غير متوافق",
    components: "مكونات التقييم",
    blockers: "أسباب عدم الجاهزية",
    warnings: "تنبيهات التأكيد",
    missing: "مدخلات ناقصة",
    risks: "تحذيرات المخاطر",
    disclaimer: "التقييمات تقيس توافق الأدلة وليست احتمالات ربح أو تعليمات تداول.",
    watchlist_candidate: "مرشح لقائمة المراقبة",
    not_ready: "غير جاهزة",
    no_directional_setup: "لا يوجد إعداد اتجاهي",
    insufficient_data: "بيانات غير كافية",
    Bullish: "صعودي", Bearish: "هبوطي", Neutral: "محايد",
    trend: "الاتجاه", momentum: "الزخم", volume: "الحجم",
    structure: "هيكل السعر", volatility: "التذبذب",
    atr: "تذبذب ATR"
  } : {
    empty: "Run an analysis to evaluate the strategies.",
    score: "Evidence score",
    direction: "Direction",
    timeframe: "Timeframe fit",
    yes: "Compatible",
    no: "Not compatible",
    components: "Score components",
    blockers: "Readiness blockers",
    warnings: "Confirmation warnings",
    missing: "Missing inputs",
    risks: "Risk warnings",
    disclaimer: "Scores assess evidence alignment, not profit probabilities or trade instructions.",
    watchlist_candidate: "Watchlist candidate",
    not_ready: "Not ready",
    no_directional_setup: "No directional setup",
    insufficient_data: "Insufficient data",
    Bullish: "Bullish", Bearish: "Bearish", Neutral: "Neutral",
    trend: "Trend", momentum: "Momentum", volume: "Volume",
    structure: "Price structure", volatility: "Volatility",
    atr: "ATR volatility"
  };

  byId("strategy-disclaimer").textContent =
    ar ? t.disclaimer : (analysis?.disclaimer || t.disclaimer);
  root.replaceChildren();

  let entries = [];
  if (analysis?.strategies) {
    entries = Object.entries(analysis.strategies);
  } else if (analysis?.selected && analysis?.result) {
    entries = [[analysis.selected, analysis.result]];
  }

  if (!entries.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = t.empty;
    root.append(p);
    return;
  }

  for (const [key, item] of entries) {
    const card = document.createElement("article");
    card.className = "panel strategy-card";

    const heading = document.createElement("div");
    heading.className = "strategy-card-heading";

    const name = document.createElement("h3");
    const strategyNames = ar ? {scalping:"المضاربة السريعة",intraday:"التداول اليومي",swing:"التداول متوسط المدى"} : {scalping:"Scalping",intraday:"Intraday",swing:"Swing"};
    name.textContent = strategyNames[key] || item.name || key;
    heading.append(name);

    const status = document.createElement("span");
    status.className = "strategy-status " + (item.status || "");
    status.textContent = t[item.status] || item.status || "—";
    heading.append(status);
    card.append(heading);

    if (item.score != null) {
      const row = document.createElement("div");
      row.className = "strategy-score-row";
      const label = document.createElement("span");
      label.textContent = t.score;
      const value = document.createElement("strong");
      value.textContent = `${item.score}/100`;
      row.append(label, value);
      card.append(row);

      const track = document.createElement("div");
      track.className = "strategy-score-track";
      const fill = document.createElement("div");
      fill.className = "strategy-score-fill";
      fill.style.width = `${Math.max(0, Math.min(100, Number(item.score) || 0))}%`;
      track.append(fill);
      card.append(track);
    }

    if (item.direction) {
      const p = document.createElement("p");
      p.textContent = `${t.direction}: ${t[item.direction] || item.direction}`;
      card.append(p);
    }

    if (item.timeframe_fit !== undefined) {
      const p = document.createElement("p");
      p.textContent = `${t.timeframe}: ${item.timeframe_fit ? t.yes : t.no}`;
      card.append(p);
    }

    if (item.components) {
      const h = document.createElement("h4");
      h.textContent = t.components;
      card.append(h);
      const ul = document.createElement("ul");
      ul.className = "strategy-detail-list";
      for (const key of ["trend", "momentum", "volume", "structure", "volatility"]) {
        if (item.components[key] === undefined) continue;
        const li = document.createElement("li");
        li.textContent = `${t[key]}: ${item.components[key]}/100`;
        ul.append(li);
      }
      card.append(ul);
    }

    const translateStrategyReason = (value) => {
      if (!ar) return String(value);
      const exact = {
        "Timeframe is outside this strategy's preferred intervals.": "الإطار الزمني الحالي خارج الفترات المناسبة لهذه الاستراتيجية. اختر إطارًا متوافقًا معها.",
        "Volume confirmation is missing or below the profile threshold.": "تأكيد حجم التداول غير متاح أو أضعف من الحد المطلوب. نحتاج إلى نشاط تداول أوضح قبل اعتبار الاستراتيجية جاهزة.",
        "Volatility is unavailable or above the profile threshold.": "بيانات التذبذب غير متاحة أو أن مستوى التذبذب أعلى من الحد المقبول لهذه الاستراتيجية.",
        "Valid price is unavailable.": "سعر صالح للتحليل غير متاح حاليًا.",
        "Leverage and liquidation risk are not modeled.": "مخاطر الرافعة المالية والتصفية غير محسوبة في هذا التقييم.",
        "High observed ATR volatility.": "التذبذب المقاس بمؤشر ATR مرتفع."
      };
      if (exact[String(value)]) return exact[String(value)];
      const directional = String(value).match(/^Directional evidence is incomplete: (.+)\\.$/);
      if (directional) {
        const names = {trend:"الاتجاه", momentum:"الزخم", structure:"هيكل السعر"};
        const missing = directional[1].split(", ").map(name => names[name] || name);
        return `الأدلة الاتجاهية غير مكتملة؛ البيانات الناقصة: ${missing.join("، ")}. لذلك لا يمكن تأكيد اتجاه واضح.`;
      }
      const inputs = {
        price:"السعر", ema200:"المتوسط المتحرك EMA200", adx14:"مؤشر قوة الاتجاه ADX",
        "ema20/ema50":"المتوسطان المتحركان EMA20 وEMA50", rsi14:"مؤشر RSI",
        macd:"مؤشر MACD", volume_ratio:"نسبة حجم التداول", structure:"هيكل السعر",
        atr14:"مؤشر متوسط المدى الحقيقي ATR"
      };
      return inputs[String(value)] || String(value);
    };

    const addList = (title, values) => {
      if (!Array.isArray(values) || !values.length) return;
      const h = document.createElement("h4");
      h.textContent = title;
      card.append(h);
      const ul = document.createElement("ul");
      ul.className = "strategy-detail-list";
      values.forEach(value => {
        const li = document.createElement("li");
        li.textContent = translateStrategyReason(value);
        ul.append(li);
      });
      card.append(ul);
    };

    addList(t.blockers, item.blockers);
    addList(t.warnings, item.warnings);
    addList(t.missing, item.missing_inputs);

    if (item.risk?.atr_percent != null) {
      const p = document.createElement("p");
      p.textContent = `${t.atr}: ${item.risk.atr_percent}%`;
      card.append(p);
    }
    addList(t.risks, item.risk?.flags);
    root.append(card);
  }
}

let liveTickerTimer = null;
let liveAnalysisTimer = null;
let liveTickerInFlight = false;

function formatMarketTimestamp(timestamp) {
  const date = new Date(Number(timestamp) * 1000);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleTimeString(currentLanguage === "ar" ? "ar-EG" : undefined, {
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });
}

async function refreshLiveTicker() {
  if (liveTickerInFlight || document.hidden) return;
  liveTickerInFlight = true;
  const symbol = byId("symbol").value.trim().toUpperCase();
  const exchange = byId("exchange").value;
  const market = byId("market").value;
  try {
    const query = new URLSearchParams({ symbol, exchange, market });
    const data = await fetchJson(apiUrl(`/api/ticker?${query}`));
    if (data.symbol !== byId("symbol").value.trim().toUpperCase()
      || data.exchange !== byId("exchange").value
      || data.market !== byId("market").value) return;
    byId("price").textContent = format(data.price);
    byId("pair").textContent = data.symbol;
    const stamp = formatMarketTimestamp(data.asOf);
    const status = byId("price-live-status");
    if (status) status.textContent = currentLanguage === "ar"
      ? `مباشر · ${data.source.toUpperCase()} · آخر تحديث ${stamp}`
      : `LIVE · ${data.source.toUpperCase()} · Updated ${stamp}`;
    byId("price").classList.remove("price-unavailable");
  } catch (error) {
    byId("price").textContent = "—";
    byId("price").classList.add("price-unavailable");
    const status = byId("price-live-status");
    if (status) status.textContent = currentLanguage === "ar"
      ? "السعر المباشر غير متاح — أعد المحاولة"
      : "Live price unavailable — retrying";
  } finally {
    liveTickerInFlight = false;
  }
}

function startLiveMarketRefresh() {
  if (liveTickerTimer) window.clearInterval(liveTickerTimer);
  if (liveAnalysisTimer) window.clearInterval(liveAnalysisTimer);
  refreshLiveTicker();
  liveTickerTimer = window.setInterval(refreshLiveTicker, 5000);
  liveAnalysisTimer = window.setInterval(() => {
    if (!document.hidden) analyzeMarket();
  }, 60000);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    refreshLiveTicker();
    refreshSixAssetWatchlist();
    analyzeMarket();
  }
});


const SIX_ASSET_SYMBOLS = ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "ADAUSDT", "LTCUSDT", "DOGEUSDT", "LINKUSDT"];
let sixAssetRefreshTimer = null;
let sixAssetRefreshInFlight = false;

function renderSixAssetCards(items = []) {
  const grid = byId("six-assets-grid");
  if (!grid) return;
  const available = new Map((Array.isArray(items) ? items : []).map(item => [item.symbol, item]));
  grid.replaceChildren();

  SIX_ASSET_SYMBOLS.forEach((assetSymbol) => {
    const item = available.get(assetSymbol);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "six-asset-card" + (item ? "" : " is-unavailable");
    button.dataset.symbol = assetSymbol;
    button.setAttribute("aria-label", assetSymbol + ": " + (item ? format(item.price) : (currentLanguage === "ar" ? "السعر غير متاح" : "Price unavailable")));

    const heading = document.createElement("span");
    heading.className = "six-asset-heading";
    const identity = document.createElement("span");
    identity.className = "six-asset-identity";
    const symbol = document.createElement("span");
    symbol.className = "six-asset-symbol";
    const coinImage = document.createElement("img");
    coinImage.src = coinLogoUrl(assetSymbol);
    coinImage.alt = "";
    coinImage.loading = "lazy";
    coinImage.onerror = () => {
      coinImage.remove();
      symbol.textContent = coinBaseSymbol(assetSymbol).slice(0, 1);
    };
    symbol.append(coinImage);
    symbol.setAttribute("aria-hidden", "true");

    const labels = document.createElement("span");
    labels.className = "six-asset-labels";
    const name = document.createElement("strong");
    name.className = "six-asset-name";
    name.textContent = coinDisplayName(assetSymbol);
    const pair = document.createElement("span");
    pair.className = "six-asset-pair";
    pair.textContent = assetSymbol;
    labels.append(name, pair);
    identity.append(symbol, labels);

    const arrow = document.createElement("span");
    arrow.className = "six-asset-arrow";
    arrow.textContent = "↗";
    arrow.setAttribute("aria-hidden", "true");
    heading.append(identity, arrow);

    const price = document.createElement("strong");
    price.className = "six-asset-price";
    price.textContent = item ? format(item.price) : "—";

    const footer = document.createElement("span");
    footer.className = "six-asset-footer";
    const change = document.createElement("span");
    if (item && Number.isFinite(Number(item.change24h))) {
      const changeValue = Number(item.change24h);
      const direction = changeValue > 0 ? "positive" : changeValue < 0 ? "negative" : "flat";
      change.className = "six-asset-change " + direction;
      change.textContent = (changeValue > 0 ? "+" : "") + changeValue.toFixed(2) + "%";
    } else {
      change.className = "six-asset-change unavailable";
      change.textContent = currentLanguage === "ar" ? "غير متاح" : "Unavailable";
    }
    const period = document.createElement("span");
    period.className = "six-asset-period";
    period.textContent = currentLanguage === "ar" ? "تغير 24 ساعة" : "24H CHANGE";
    footer.append(change, period);
    button.append(heading, price, footer);
    grid.append(button);
  });
}

async function refreshSixAssetWatchlist() {
  if (sixAssetRefreshInFlight || document.hidden) return;
  sixAssetRefreshInFlight = true;
  const status = byId("six-assets-status");
  const grid = byId("six-assets-grid");
  if (status) status.textContent = currentLanguage === "ar" ? "جارٍ تحديث أسعار العملات التسع..." : "Refreshing nine live asset prices…";
  // Always show the complete watchlist, even before the first successful price response.
  if (grid && !grid.children.length) renderSixAssetCards([]);
  try {
    const query = new URLSearchParams({
      symbols: SIX_ASSET_SYMBOLS.join(","),
      market: byId("market").value,
      exchange: byId("exchange").value
    });
    const data = await fetchJson(apiUrl(`/api/markets?${query}`));
    if (data.exchange !== byId("exchange").value || data.market !== byId("market").value) return;
    const items = Array.isArray(data.items) ? data.items : [];
    renderSixAssetCards(items);
    const unavailableCount = Array.isArray(data.unavailable)
      ? data.unavailable.length
      : Math.max(0, SIX_ASSET_SYMBOLS.length - items.length);
    if (status) status.textContent = currentLanguage === "ar"
      ? `تم تحميل ${items.length} من 9 أسعار · ${unavailableCount ? `أسعار غير متاحة: ${unavailableCount}` : "كل الأسعار متاحة"} · ${data.exchange.toUpperCase()} · ${data.market.toUpperCase()}`
      : `${items.length} of 9 prices loaded · ${unavailableCount} unavailable · ${data.exchange.toUpperCase()} · ${data.market.toUpperCase()}`;
  } catch (error) {
    if (grid && !grid.children.length) renderSixAssetCards([]);
    if (status) status.textContent = currentLanguage === "ar"
      ? "تعذر تحديث الأسعار الآن؛ أسماء العملات وشعاراتها ظاهرة، وستُعاد المحاولة تلقائيًا."
      : "Live prices are temporarily unavailable. Asset names and logos remain visible; retrying automatically.";
  } finally {
    sixAssetRefreshInFlight = false;
  }
}

byId("six-assets-refresh")?.addEventListener("click", refreshSixAssetWatchlist);
byId("six-assets-grid")?.addEventListener("click", (event) => {
  const card = event.target.closest("[data-symbol]");
  if (!card) return;
  openAssetPage(card.dataset.symbol);
});
if (byId("six-assets-grid")) {
  byId("exchange")?.addEventListener("change", refreshSixAssetWatchlist);
  byId("market")?.addEventListener("change", refreshSixAssetWatchlist);
}

function renderTradePlan(plan) {
  const ar = currentLanguage === "ar";
  const labels = ar
    ? {insufficient_data:"بيانات غير كافية",no_setup:"لا توجد فرصة واضحة",entry_zone:"السعر في منطقة الدخول المحتملة",wait_for_entry:"انتظار وصول السعر لمنطقة الدخول",Bullish:"صاعد",Bearish:"هابط",Neutral:"عرضي",Unknown:"غير محدد"}
    : {insufficient_data:"Insufficient data",no_setup:"No clear setup",entry_zone:"Price is near the potential entry area",wait_for_entry:"Wait for price to reach the entry area",Bullish:"Bullish",Bearish:"Bearish",Neutral:"Neutral",Unknown:"Unknown"};
  const set = (id,value) => { const node=byId(id); if(node) node.textContent=value; };
  if (!plan) return;
  set("trade-plan-status",labels[plan.status] || plan.status || "—");
  const arReasons = {
    "Not enough valid price or volatility data to build a trade plan.":"بيانات السعر أو التذبذب غير كافية لحساب الخطة.",
    "Directional trend is not sufficiently aligned for this market type.":"الاتجاه غير متوافق بما يكفي لإعداد صفقة في نوع السوق الحالي.",
    "A valid risk distance could not be calculated.":"تعذر حساب مسافة مخاطرة صالحة.",
    "Price is near the calculated entry area and volume confirmation is present.":"السعر قريب من منطقة الدخول المحسوبة ويوجد تأكيد من حجم التداول.",
    "Wait for price to approach the entry area and confirm with volume; do not chase price.":"انتظر اقتراب السعر من منطقة الدخول وتأكيد حجم التداول؛ لا تطارد السعر."
  };
  set("trade-plan-reason",ar ? (arReasons[plan.reason] || plan.reason || "—") : (plan.reason || "—"));
  set("plan-direction",labels[plan.direction] || plan.direction || "—");
  set("plan-support",format(plan.support)); set("plan-resistance",format(plan.resistance));
  set("plan-entry",plan.entry == null ? "—" : `${format(plan.entry_low)} – ${format(plan.entry_high)}`);
  set("plan-stop",format(plan.stop_loss)); set("plan-target-1",format(plan.take_profit_1)); set("plan-target-2",format(plan.take_profit_2));
  set("plan-risk-reward",plan.risk_reward_1 == null ? "—" : `1 : ${plan.risk_reward_1} / 1 : ${plan.risk_reward_2}`);
  set("trade-plan-disclaimer",ar ? "مستويات تقديرية مبنية على نقاط التأرجح وATR، وليست أمر تداول أو ضمانًا. لا يتم تنفيذ أي صفقات تلقائيًا." : "Estimated swing/ATR levels, not a trade instruction or guarantee. No trades are executed automatically.");
  const status=byId("trade-plan-status"); if(status) status.dataset.state=plan.status || "unknown";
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
    const query = new URLSearchParams({ symbol, interval: byId("interval").value, market: byId("market").value, exchange: byId("exchange").value, strategy: byId("strategy").value, limit: "2200" });
    const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
    renderStrategyAnalysis(data.strategy_analysis);
    renderTradePlan(data.trade_plan);
    checkSmartAlerts(data);
    if (byId("derivatives")) loadDerivativesAndBook();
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

    renderConfluence(data);

    // Fetch unified evidence after legacy confluence rendering,
    // so the legacy renderer cannot overwrite the unified payload.
    if (byId("market-confluence-panel")) try {
      const unifiedQuery = new URLSearchParams({
      symbol,
      interval: byId("interval").value,
      market: byId("market").value,
      exchange: byId("exchange").value
    });
      const unifiedData = await fetchJson(apiUrl(`/api/unified-intelligence?${unifiedQuery}`));
      data.confluence = {
        ...(data.confluence || {}),
        unified: unifiedData
      };
    } catch (unifiedError) {
      console.warn("Unified intelligence unavailable:", unifiedError);
      data.confluence = { ...(data.confluence || {}), unified: null };
    }

    if (byId("market-confluence-panel")) renderMarketConfluence(data);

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
      updateChartIndicators(data.candles);
      const candleCount = data.candles.length;
      // Keep the full multi-month history loaded, but start with a readable recent window.
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, candleCount - 300),
        to: Math.max(300, candleCount + 8),
      });
      byId("chart-state").textContent = currentLanguage === "ar"
        ? `${data.symbol} · ${data.interval} · ${candleCount.toLocaleString("ar-EG")} شمعة · ${(data.exchange || "binance").toUpperCase()}`
        : `${data.symbol} · ${data.interval} · ${candleCount.toLocaleString()} candles · ${(data.exchange || "binance").toUpperCase()}`;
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
  byId("scanner-status").textContent = currentLanguage === "ar"
    ? "جارٍ فحص العملات وإشارات الاستراتيجيات..."
    : "Scanning live markets and strategy setups...";
  try {
    const query = new URLSearchParams({
      interval: byId("interval").value,
      market: byId("market").value,
      limit: "12",
      min_volume: "1000000",
      exchange: byId("exchange").value
    });
    const data = await fetchJson(apiUrl(`/api/opportunity-radar?${query}`));
    const body = byId("scanner");
    body.replaceChildren();
    data.items.forEach((item) => {
      const row = document.createElement("tr");
      const assetCell = document.createElement("td");
      const asset = document.createElement("div");
      asset.className = "scanner-asset";
      const logoWrap = document.createElement("span");
      logoWrap.className = "scanner-asset-logo";
      const logo = document.createElement("img");
      logo.src = coinLogoUrl(item.symbol);
      logo.alt = "";
      logo.loading = "lazy";
      logo.onerror = () => { logo.style.display = "none"; };
      logoWrap.append(logo);
      const label = document.createElement("strong");
      label.textContent = coinDisplayName(coinBaseSymbol(item.symbol));
      const pair = document.createElement("small");
      pair.textContent = item.symbol;
      const copy = document.createElement("span");
      copy.className = "scanner-asset-copy";
      copy.append(label, pair);
      asset.append(logoWrap, copy);
      assetCell.append(asset);
      row.append(assetCell);

      const candidate = item.opportunity_status === "candidate";
      const status = document.createElement("td");
      status.textContent = currentLanguage === "ar"
        ? (candidate ? "مرشح للمراقبة" : "قيد المتابعة")
        : (candidate ? "Watchlist candidate" : "Watch");
      status.className = candidate ? "opportunity-candidate" : "opportunity-watch";
      row.append(status);

      const strategy = document.createElement("td");
      const strategyNames = currentLanguage === "ar"
        ? {scalping:"سكالبينج",intraday:"يومي",swing:"سوينج"}
        : {scalping:"Scalping",intraday:"Intraday",swing:"Swing"};
      strategy.textContent = `${strategyNames[item.strategy] || item.strategy} · ${item.strategy_direction === "Bullish" ? (currentLanguage === "ar" ? "صاعد" : "Bullish") : item.strategy_direction === "Bearish" ? (currentLanguage === "ar" ? "هابط" : "Bearish") : (currentLanguage === "ar" ? "محايد" : "Neutral")}`;
      row.append(strategy);

      const score = document.createElement("td");
      score.textContent = item.strategy_score == null ? "—" : `${item.strategy_score}/100`;
      row.append(score);

      const alignment = document.createElement("td");
      alignment.textContent = `${Math.round(item.directional_alignment_percent)}%`;
      row.append(alignment);
      body.append(row);
    });
    if (!data.items.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.textContent = currentLanguage === "ar"
        ? "لم تتوفر بيانات كافية من الأسواق حاليًا. حاول التحديث بعد قليل."
        : "No sufficient live market data is available right now. Try again shortly.";
      row.append(cell);
      body.append(row);
    }
    const candidates = data.items.filter(item => item.opportunity_status === "candidate").length;
    byId("scanner-status").textContent = currentLanguage === "ar"
      ? `تم فحص ${data.successful} سوقًا؛ ${candidates} مرشح مستوفٍ لشروط المراقبة، و${data.failed} تعذر تحليله. لا توجد ضمانات.`
      : `${data.successful} markets scanned; ${candidates} watchlist candidates; ${data.failed} could not be analyzed. No guarantees.`;
  } catch (error) {
    byId("scanner-status").textContent = message(error.message || "Scanner unavailable.");
  } finally {
    setLoading(button, false, "Refresh scanner");
  }
}


let globalMarketPage = 1;
let globalMarketPages = 1;
let globalMarketTimer = null;
let derivativesRequestSequence = 0;
let globalMarketExpanded = false;
let globalMarketCurrentItems = [];
let globalMarketRequestId = 0;

let pairSearchTimer = null;
let pairLoadSequence = 0;
let pairPickerOptions = [];
let pairPickerExpanded = false;
let pairPickerLoadingMore = false;

const COIN_DISPLAY_NAMES = {
  BTC: "Bitcoin", ETH: "Ethereum", BNB: "BNB", SOL: "Solana", XRP: "XRP",
  ADA: "Cardano", LTC: "Litecoin", DOGE: "Dogecoin", TRX: "TRON", TON: "Toncoin",
  LINK: "Chainlink", AVAX: "Avalanche", DOT: "Polkadot", BCH: "Bitcoin Cash",
  ZEC: "Zcash", USD1: "World Liberty Financial USD", HYPE: "Hyperliquid",
  NEAR: "NEAR Protocol", SUI: "Sui", UNI: "Uniswap", XLM: "Stellar",
  AAVE: "Aave", ETC: "Ethereum Classic", FIL: "Filecoin", ATOM: "Cosmos",
  WLD: "Worldcoin", OP: "Optimism", ARB: "Arbitrum", INJ: "Injective",
  ICP: "Internet Computer", FET: "Artificial Superintelligence", RENDER: "Render",
  TIA: "Celestia", SEI: "Sei", PEPE: "Pepe", SHIB: "Shiba Inu",
  BONK: "Bonk", WIF: "dogwifhat", MATIC: "Polygon", POL: "Polygon",
  GRT: "The Graph", VET: "VeChain", ALGO: "Algorand", EOS: "EOS",
  XTZ: "Tezos", SAND: "The Sandbox", MANA: "Decentraland", CRV: "Curve DAO",
  COMP: "Compound", MKR: "Maker", LDO: "Lido DAO", SNX: "Synthetix",
  RUNE: "THORChain", KAS: "Kaspa", TAO: "Bittensor", JUP: "Jupiter",
  PENDLE: "Pendle", PYTH: "Pyth Network", ENA: "Ethena", ONDO: "Ondo",
  PAXG: "PAX Gold", XAUT: "Tether Gold", DAI: "Dai", USDC: "USD Coin",
  USDT: "Tether", BERA: "Berachain", APT: "Aptos", EGLD: "MultiversX",
  IOTA: "IOTA", FLOW: "Flow", HBAR: "Hedera", XMR: "Monero"
};
const COIN_DISPLAY_NAMES_AR = {
  BTC: "بيتكوين", ETH: "إيثيريوم", BNB: "باينانس كوين", SOL: "سولانا", XRP: "ريبل",
  ADA: "كاردانو", LTC: "لايتكوين", DOGE: "دوجكوين", LINK: "تشين لينك"
};
function coinBaseSymbol(pair) {
  const clean = String(pair || "").toUpperCase();
  return clean.endsWith("USDT") ? clean.slice(0, -4) : clean.replace(/[^A-Z0-9]/g, "");
}
function coinDisplayName(pair) {
  const base = coinBaseSymbol(pair);
  if (currentLanguage === "ar") return COIN_DISPLAY_NAMES_AR[base] || COIN_DISPLAY_NAMES[base] || base;
  return COIN_DISPLAY_NAMES[base] || base;
}
function coinLogoUrl(pair) {
  const base = coinBaseSymbol(pair).toLowerCase();
  return base ? `https://assets.coincap.io/assets/icons/${base}@2x.png` : "";
}
function renderCoinPicker(options, selectedSymbol) {
  const trigger = byId("coin-picker-trigger");
  const menu = byId("coin-picker-menu");
  const native = byId("symbol");
  if (!trigger || !menu || !native) return;
  const selected = options.find(item => item.symbol === selectedSymbol) || {symbol:selectedSymbol || "BTCUSDT"};
  const base = selected.baseAsset || coinBaseSymbol(selected.symbol);
  const quote = selected.quoteAsset || "USDT";
  const currentLogo = byId("coin-picker-current-logo");
  currentLogo.src = coinLogoUrl(base);
  currentLogo.alt = "";
  currentLogo.style.display = "";
  byId("coin-picker-current-name").textContent = coinDisplayName(base);
  byId("coin-picker-current-pair").textContent = base + " / " + quote + " · " + selected.symbol;
  menu.replaceChildren();

  const visibleOptions = pairPickerExpanded ? options.slice() : options.slice(0, 5);
  if (!pairPickerExpanded && selected.symbol && !visibleOptions.some(item => item.symbol === selected.symbol)) {
    const selectedItem = options.find(item => item.symbol === selected.symbol);
    if (selectedItem && visibleOptions.length) visibleOptions[visibleOptions.length - 1] = selectedItem;
  }

  visibleOptions.forEach(item => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "coin-picker-option";
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(item.symbol === selected.symbol));
    row.dataset.symbol = item.symbol;
    const logoWrap = document.createElement("span");
    logoWrap.className = "coin-picker-option-logo";
    const logo = document.createElement("img");
    logo.src = coinLogoUrl(item.baseAsset || item.symbol);
    logo.alt = "";
    logo.loading = "lazy";
    logo.onerror = () => { logo.style.display = "none"; logoWrap.classList.add("logo-unavailable"); };
    logoWrap.append(logo);
    const copy = document.createElement("span");
    copy.className = "coin-picker-option-copy";
    const name = document.createElement("strong");
    name.textContent = coinDisplayName(item.baseAsset || item.symbol);
    const pair = document.createElement("small");
    pair.textContent = (item.baseAsset || coinBaseSymbol(item.symbol)) + " / " + (item.quoteAsset || "USDT") + " · " + item.symbol;
    copy.append(name, pair);
    const check = document.createElement("span");
    check.className = "coin-picker-check";
    check.textContent = item.symbol === selected.symbol ? "✓" : "";
    row.append(logoWrap, copy, check);
    menu.append(row);
  });

  if (options.length > 5) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "coin-picker-more";
    more.dataset.action = pairPickerExpanded ? "show-less" : "show-more";
    more.disabled = pairPickerLoadingMore;
    const ar = currentLanguage === "ar";
    more.textContent = pairPickerLoadingMore
      ? (ar ? "جارٍ تحميل بقية العملات…" : "Loading remaining pairs…")
      : pairPickerExpanded
        ? (ar ? "عرض أقل" : "Show less")
        : (ar ? "عرض المزيد من العملات" : "Show more assets");
    menu.append(more);
  }
}

async function expandTradingPairList() {
  if (pairPickerExpanded || pairPickerLoadingMore) return;
  pairPickerLoadingMore = true;
  const requestId = pairLoadSequence;
  renderCoinPicker(pairPickerOptions, byId("symbol").value);
  try {
    const params = new URLSearchParams({
      exchange: byId("exchange").value,
      market: byId("market").value,
      search: byId("pair-search").value.trim(),
      page: "1",
      page_size: "100",
      sort: "volume",
      order: "desc"
    });
    const firstPage = await fetchJson(apiUrl("/api/market-universe?" + params));
    if (requestId !== pairLoadSequence) return;
    const pages = Math.max(1, Number(firstPage.pages) || 1);
    const allItems = [...(firstPage.items || [])];
    // Fetch pages sequentially to avoid bursting the hosting server or venue APIs.
    for (let page = 2; page <= pages; page++) {
      const pageParams = new URLSearchParams(params);
      pageParams.set("page", String(page));
      const result = await fetchJson(apiUrl("/api/market-universe?" + pageParams));
      if (requestId !== pairLoadSequence) return;
      allItems.push(...(result.items || []));
    }
    const seen = new Set();
    pairPickerOptions = allItems.flatMap(item => {
      const symbol = String(item.symbol || "").replace(/[^A-Z0-9]/g, "");
      if (!symbol || seen.has(symbol)) return [];
      seen.add(symbol);
      const baseAsset = item.baseAsset || symbol.replace(/USDT$/, "");
      const quoteAsset = item.quoteAsset || "USDT";
      return [{symbol, baseAsset, quoteAsset, label: baseAsset + " / " + quoteAsset + " · " + symbol}];
    });
    pairPickerExpanded = true;
    const nativeSelect = byId("symbol");
    const existingSymbols = new Set([...nativeSelect.options].map(option => option.value));
    pairPickerOptions.forEach(item => {
      if (existingSymbols.has(item.symbol)) return;
      const option = document.createElement("option");
      option.value = item.symbol;
      option.dataset.baseAsset = item.baseAsset;
      option.dataset.quoteAsset = item.quoteAsset;
      option.textContent = item.label;
      nativeSelect.append(option);
    });
    syncPortfolioPairOptions(pairPickerOptions);
  } catch (error) {
    const status = byId("pair-picker-status");
    if (status) status.textContent = currentLanguage === "ar"
      ? "تعذر تحميل بقية العملات. حاول مرة أخرى."
      : "Could not load the remaining pairs. Please try again.";
  } finally {
    pairPickerLoadingMore = false;
    renderCoinPicker(pairPickerOptions, byId("symbol").value);
  }
}

async function loadTradingPairs() {
  const select = byId("symbol");
  const search = byId("pair-search");
  const status = byId("pair-picker-status");
  if (!select || !search || !status) return;

  const requestId = ++pairLoadSequence;
  const currentSymbol = select.value || "BTCUSDT";
  const term = search.value.trim();
  const ar = currentLanguage === "ar";
  status.textContent = ar ? "جارٍ تحميل أزواج التداول المتاحة…" : "Loading available trading pairs…";

  const params = new URLSearchParams({
    exchange: byId("exchange").value,
    market: byId("market").value,
    search: term,
    page: "1",
    page_size: "100",
    sort: "volume",
    order: "desc"
  });

  try {
    const data = await fetchJson(apiUrl(`/api/market-universe?${params}`));
    if (requestId !== pairLoadSequence) return;

    const items = Array.isArray(data.items) ? data.items : [];
    const options = [];
    const seen = new Set();
    items.forEach((item) => {
      const symbol = String(item.symbol || "").replace(/[^A-Z0-9]/g, "");
      if (!symbol || seen.has(symbol)) return;
      seen.add(symbol);
      const base = item.baseAsset || symbol.replace(/USDT$/, "");
      const quote = item.quoteAsset || symbol.slice(base.length);
      options.push({ symbol, baseAsset: base, quoteAsset: quote, label: `${base} / ${quote} · ${symbol}` });
    });

    if (!term && currentSymbol && !seen.has(currentSymbol)) {
      options.unshift({ symbol: currentSymbol, label: `${currentSymbol} · ${ar ? "الزوج الحالي" : "current pair"}` });
    }

    select.replaceChildren();
    if (!options.length) {
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = ar ? "لا توجد أزواج مطابقة" : "No matching pairs";
      select.append(empty);
      select.value = "";
      renderCoinPicker([], "");
      status.textContent = ar ? "جرّب اسم عملة أو رمزًا آخر." : "Try another coin name or symbol.";
      return;
    }

    options.forEach(({ symbol, label }) => {
      const option = document.createElement("option");
      option.value = symbol;
      option.dataset.baseAsset = options.find(item => item.symbol === symbol)?.baseAsset || coinBaseSymbol(symbol);
      option.dataset.quoteAsset = options.find(item => item.symbol === symbol)?.quoteAsset || "USDT";
      option.textContent = label;
      select.append(option);
    });

    const preserved = options.some((item) => item.symbol === currentSymbol);
    select.value = preserved ? currentSymbol : (term ? "" : options[0].symbol);
    if (term && !preserved) {
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = ar ? "اختر زوجًا من النتائج" : "Choose a pair from results";
      select.insertBefore(placeholder, select.firstChild);
      select.value = "";
    }
    pairPickerOptions = options;
    pairPickerExpanded = false;
    renderCoinPicker(options, select.value);
    syncPortfolioPairOptions(options);
    status.textContent = ar
      ? `تم تحميل ${items.length} زوجًا متاحًا على ${data.exchange.toUpperCase()}.`
      : `${items.length} available pairs loaded from ${data.exchange.toUpperCase()}.`;
  } catch (error) {
    if (requestId !== pairLoadSequence) return;
    status.textContent = ar ? "تعذر تحميل الأزواج؛ تحقق من الاتصال وحاول مجددًا." : "Could not load pairs. Check the connection and retry.";
  }
}

byId("coin-picker-trigger")?.addEventListener("click", () => {
  const menu = byId("coin-picker-menu");
  const opening = menu.hidden;
  menu.hidden = !opening;
  byId("coin-picker-trigger").setAttribute("aria-expanded", String(opening));
});
byId("coin-picker-menu")?.addEventListener("click", async event => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "show-more") { await expandTradingPairList(); return; }
  if (action === "show-less") { pairPickerExpanded = false; renderCoinPicker(pairPickerOptions, byId("symbol").value); return; }
  const option = event.target.closest("[data-symbol]");
  if (!option) return;
  const select = byId("symbol");
  select.value = option.dataset.symbol;
  const options = [...select.options].filter(item => item.value).map(item => ({
    symbol: item.value, label: item.textContent,
    baseAsset: item.dataset.baseAsset || coinBaseSymbol(item.value),
    quoteAsset: item.dataset.quoteAsset || "USDT"
  }));
  renderCoinPicker(options, select.value);
  byId("coin-picker-menu").hidden = true;
  byId("coin-picker-trigger").setAttribute("aria-expanded", "false");
  select.dispatchEvent(new Event("change", {bubbles:true}));
});
document.addEventListener("click", event => {
  const picker = byId("coin-picker");
  if (picker && !picker.contains(event.target)) {
    byId("coin-picker-menu").hidden = true;
    byId("coin-picker-trigger").setAttribute("aria-expanded", "false");
  }
});

function scheduleTradingPairSearch() {
  window.clearTimeout(pairSearchTimer);
  pairSearchTimer = window.setTimeout(loadTradingPairs, 300);
}

byId("pair-search")?.addEventListener("input", scheduleTradingPairSearch);
byId("symbol")?.addEventListener("change", () => {
  if (!byId("symbol").value) return;
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
  else if (byId("unified-intelligence")) loadSignalsPage();
});

const globalVolumeFormat = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 2
});

function applyGlobalMarketLanguage(lang) {
  const ar = lang === "ar";
  const setText = (id, value) => {
    const element = byId(id);
    if (element) element.textContent = value;
  };

  const navLink = document.querySelector(
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(3)'
  );
  if (navLink) navLink.innerHTML = ar
    ? '<span>◎</span> سوق العملات الشامل'
    : '<span>◎</span> Global Crypto Market';

  setText("global-market-refresh", ar ? "تحديث السوق" : "Refresh market");
  setText("global-market-prev", ar ? "السابق" : "Previous");
  setText("global-market-next", ar ? "التالي" : "Next");

  const section = byId("global-market");
  if (!section) return;

  const eyebrow = section.querySelector(".eyebrow");
  const heading = section.querySelector("h2");
  const description = section.querySelector(".section-description");
  const search = byId("global-market-search");
  const sort = byId("global-market-sort");
  const order = byId("global-market-order");
  const headers = section.querySelectorAll("thead th");

  if (eyebrow) eyebrow.textContent = ar ? "جميع أزواج التداول" : "ALL TRADING PAIRS";
  if (heading) heading.textContent = ar ? "سوق العملات الرقمية الشامل" : "Global Crypto Market";
  if (description) description.textContent = ar
    ? "استكشف أزواج USDT النشطة عبر منصات التداول المدعومة."
    : "Explore active USDT trading pairs across supported exchanges.";

  if (search) search.placeholder = ar ? "ابحث عن العملة أو الرمز" : "Search coin or symbol";

  if (sort) {
    const labels = ar
      ? ["حجم التداول خلال 24 ساعة", "التغير خلال 24 ساعة", "السعر", "الرمز"]
      : ["24h Volume", "24h Change", "Price", "Symbol"];
    Array.from(sort.options).forEach((option, i) => option.textContent = labels[i]);
  }

  if (order) {
    order.options[0].textContent = ar ? "تنازلي" : "Descending";
    order.options[1].textContent = ar ? "تصاعدي" : "Ascending";
  }

  const labels = ar
    ? ["العملة", "السعر", "التغير 24 ساعة", "حجم التداول 24 ساعة"]
    : ["ASSET", "PRICE", "24H CHANGE", "24H VOLUME"];
  headers.forEach((header, i) => header.textContent = labels[i]);
  updateGlobalMarketMoreButton();
}

function escapeMarketText(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function renderGlobalMarketRows(items) {
  const body = byId("global-market-list");
  if (!body) return;
  const ar = currentLanguage === "ar";
  if (!items.length) {
    body.innerHTML = '<tr><td colspan="4" class="muted">' + (ar ? "لا توجد عملات مطابقة." : "No matching trading pairs found.") + '</td></tr>';
    return;
  }
  const visible = globalMarketExpanded ? items : items.slice(0, 5);
  body.innerHTML = visible.map(item => {
    const symbol = String(item.symbol || "").replace(/[^A-Z0-9]/g, "");
    if (!symbol) return "";
    const base = item.baseAsset || symbol.replace(/USDT$/, "");
    const quote = item.quoteAsset || "USDT";
    const safeSymbol = escapeMarketText(symbol);
    const safeBase = escapeMarketText(base);
    const safeQuote = escapeMarketText(quote);
    const safeName = escapeMarketText(coinDisplayName(base));
    const change = Number(item.change24h);
    const changeText = Number.isFinite(change) ? (change > 0 ? "+" : "") + change.toFixed(2) + "%" : "—";
    const changeClass = change > 0 ? "positive" : change < 0 ? "negative" : "";
    const priceText = escapeMarketText(format(item.price));
    const volumeText = Number.isFinite(Number(item.volume)) ? escapeMarketText(globalVolumeFormat.format(Number(item.volume))) : "—";
    const logo = escapeMarketText(coinLogoUrl(base));
    return '<tr class="global-market-row" data-symbol="' + safeSymbol + '" tabindex="0" role="button">' +
      '<td><div class="global-market-asset"><span class="asset-mark"><span class="asset-fallback">' + safeBase.slice(0, 2) + '</span><img src="' + logo + '" alt="" loading="lazy" onerror="this.style.display=&quot;none&quot;"></span>' +
      '<span class="asset-details"><strong>' + safeName + '</strong><span class="muted">' + safeBase + ' / ' + safeQuote + '</span></span></div></td>' +
      '<td>' + priceText + '</td><td class="' + changeClass + '">' + changeText + '</td><td>' + volumeText + '</td></tr>';
  }).join("");
}

function updateGlobalMarketMoreButton() {
  const button = byId("global-market-more");
  if (!button) return;
  const available = globalMarketCurrentItems.length;
  button.hidden = available <= 5;
  const ar = currentLanguage === "ar";
  button.textContent = globalMarketExpanded
    ? (ar ? "عرض أقل" : "Show less")
    : (ar ? "عرض المزيد · " + available + " عملة" : "Show more · " + available + " assets");
  button.setAttribute("aria-expanded", String(globalMarketExpanded));
}

async function loadGlobalMarket() {
  const body = byId("global-market-list");
  const status = byId("global-market-status");
  if (!body || !status) return;

  const requestId = ++globalMarketRequestId;
  const ar = currentLanguage === "ar";
  status.textContent = ar ? "جارٍ تحميل بيانات السوق…" : "Loading global market data…";
  body.innerHTML = `<tr><td colspan="4" class="muted">${ar ? "جارٍ التحميل…" : "Loading…"}</td></tr>`;

  const params = new URLSearchParams({
    exchange: byId("exchange").value,
    market: byId("market").value,
    search: byId("global-market-search").value.trim(),
    page: String(globalMarketPage),
    page_size: "100",
    sort: byId("global-market-sort").value,
    order: byId("global-market-order").value
  });

  try {
    const data = await fetchJson(apiUrl(`/api/market-universe?${params}`));
    if (requestId !== globalMarketRequestId) return;
    globalMarketPages = Math.max(1, Number(data.pages) || 1);

    globalMarketCurrentItems = Array.isArray(data.items) ? data.items : [];
    globalMarketExpanded = false;
    renderGlobalMarketRows(globalMarketCurrentItems);
    updateGlobalMarketMoreButton();

    status.textContent = ar
      ? `عدد الأزواج: ${Number(data.total || 0).toLocaleString("ar-EG")} · ${byId("exchange").value.toUpperCase()} · ${byId("market").value === "spot" ? "فوري" : "عقود آجلة"}`
      : `${Number(data.total || 0).toLocaleString()} pairs · ${byId("exchange").value.toUpperCase()} · ${byId("market").value.toUpperCase()}`;

    byId("global-market-page").textContent = ar
      ? `صفحة ${globalMarketPage} من ${globalMarketPages}`
      : `Page ${globalMarketPage} of ${globalMarketPages}`;
    byId("global-market-prev").disabled = globalMarketPage <= 1;
    byId("global-market-next").disabled = globalMarketPage >= globalMarketPages;
  } catch (error) {
    if (requestId !== globalMarketRequestId) return;
    console.error("Global market loading failed:", error);
    status.textContent = ar
      ? "تعذر تحميل السوق. حاول مرة أخرى."
      : "Unable to load global market. Please try again.";
    body.innerHTML = `<tr><td colspan="4" class="muted">${ar ? "بيانات السوق غير متاحة حاليًا." : "Market data is currently unavailable."}</td></tr>`;
  }
}

function resetGlobalMarketPage() {
  globalMarketExpanded = false;
  globalMarketPage = 1;
  loadGlobalMarket();
}

byId("global-market-refresh")?.addEventListener("click", resetGlobalMarketPage);
byId("global-market-more")?.addEventListener("click", () => {
  globalMarketExpanded = !globalMarketExpanded;
  renderGlobalMarketRows(globalMarketCurrentItems);
  updateGlobalMarketMoreButton();
});
byId("global-market-prev")?.addEventListener("click", () => {
  if (globalMarketPage > 1) {
    globalMarketPage--;
    loadGlobalMarket();
  }
});
byId("global-market-next")?.addEventListener("click", () => {
  if (globalMarketPage < globalMarketPages) {
    globalMarketPage++;
    loadGlobalMarket();
  }
});
byId("global-market-search")?.addEventListener("input", () => {
  window.clearTimeout(globalMarketTimer);
  globalMarketTimer = window.setTimeout(resetGlobalMarketPage, 350);
});
byId("global-market-sort")?.addEventListener("change", resetGlobalMarketPage);
byId("global-market-order")?.addEventListener("change", resetGlobalMarketPage);
const TIMEFRAMES_BY_EXCHANGE = {
  binance: ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"],
  bybit:   ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d", "1w", "1M"],
  okx:     ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d", "3d", "1w", "1M"]
};

function updateTimeframeOptions() {
  const select = byId("interval");
  const current = select.value;
  const supported = TIMEFRAMES_BY_EXCHANGE[byId("exchange").value] || TIMEFRAMES_BY_EXCHANGE.binance;

  select.replaceChildren(...supported.map((interval) => {
    const option = document.createElement("option");
    option.value = interval;
    option.textContent = interval;
    return option;
  }));

  select.value = supported.includes(current) ? current : "1h";
}

updateTimeframeOptions();
byId("exchange")?.addEventListener("change", () => {
  updateTimeframeOptions();
  loadTradingPairs();
  if (byId("global-market-list")) resetGlobalMarketPage();
  if (byId("breadth-status")) loadMarketBreadth();
  if (byId("derivatives")) loadDerivativesAndBook();
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
  else if (byId("unified-intelligence")) loadSignalsPage();
  if (byId("scanner")) refreshScanner();
});
if (byId("global-market-list")) byId("market")?.addEventListener("change", resetGlobalMarketPage);

function openAssetPage(symbol) {
  const pairSelect = byId("symbol");
  if (![...pairSelect.options].some((option) => option.value === symbol)) {
    const option = document.createElement("option");
    option.value = symbol;
    option.dataset.baseAsset = coinBaseSymbol(symbol);
    option.dataset.quoteAsset = "USDT";
    option.textContent = symbol;
    pairSelect.add(option);
  }
  pairSelect.value = symbol;
  const pickerOptions = [...pairSelect.options].filter(option => option.value).map(option => ({
    symbol:option.value, label:option.textContent,
    baseAsset:option.dataset.baseAsset || coinBaseSymbol(option.value),
    quoteAsset:option.dataset.quoteAsset || "USDT"
  }));
  renderCoinPicker(pickerOptions, symbol);
  document.querySelector(".app-shell").classList.add("asset-detail-mode");
  byId("analysis").scrollIntoView({ behavior: "instant", block: "start" });
  if (chart) {
    requestAnimationFrame(() => chart.applyOptions({
      width: byId("chart").clientWidth,
    }));
  }
  analyzeMarket();
}

function closeAssetPage() {
  document.querySelector(".app-shell").classList.remove("asset-detail-mode");
  byId("global-market").scrollIntoView({ behavior: "smooth", block: "start" });
  if (chart) {
    requestAnimationFrame(() => chart.applyOptions({
      width: byId("chart").clientWidth,
    }));
  }
}

byId("asset-back")?.addEventListener("click", closeAssetPage);

byId("global-market-list")?.addEventListener("click", (event) => {
  const row = event.target.closest(".global-market-row");
  if (!row) return;
  openAssetPage(row.dataset.symbol);
});

byId("global-market-list")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    const row = event.target.closest(".global-market-row");
    if (row) {
      event.preventDefault();
      row.click();
    }
  }
});


byId("ema20-toggle")?.addEventListener("click", () => {
  const button = byId("ema20-toggle");
  button.classList.toggle("active");
  if (ema20Series) ema20Series.applyOptions({ visible: button.classList.contains("active") });
});

byId("ema50-toggle")?.addEventListener("click", () => {
  const button = byId("ema50-toggle");
  button.classList.toggle("active");
  if (ema50Series) ema50Series.applyOptions({ visible: button.classList.contains("active") });
});

byId("chart-fit")?.addEventListener("click", () => {
  if (chart) chart.timeScale().fitContent();
});

if (byId("chart")) byId("go")?.addEventListener("click", () => {
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
});
byId("scan")?.addEventListener("click", refreshScanner);
byId("interval")?.addEventListener("change", () => {
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
  else if (byId("unified-intelligence")) loadSignalsPage();
  if (byId("scanner")) refreshScanner();
});
byId("market")?.addEventListener("change", () => {
  loadTradingPairs();
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
  else if (byId("unified-intelligence")) loadSignalsPage();
  if (byId("scanner")) refreshScanner();
  if (byId("breadth-status")) loadMarketBreadth();
});

async function loadMarketBreadth() {
  const status = byId("breadth-status");
  if (!status) return;
  status.textContent = currentLanguage === "ar" ? "جارٍ حساب اتساع السوق من بيانات المنصة…" : "Calculating breadth from venue market data…";
  const query = new URLSearchParams({ market: byId("market").value, exchange: byId("exchange").value });
  try {
    const data = await fetchJson(apiUrl(`/api/market-intelligence?${query}`));
    byId("breadth-advancing").textContent = format(data.advancing);
    byId("breadth-declining").textContent = format(data.declining);
    byId("breadth-average").textContent = `${Number(data.averageChange24h).toFixed(2)}%`;
    byId("breadth-average").className = Number(data.averageChange24h) >= 0 ? "positive" : "negative";
    byId("breadth-volume").textContent = globalVolumeFormat.format(Number(data.totalQuoteVolume24h || 0));
    const renderList = (id, rows) => {
      const root = byId(id);
      root.replaceChildren();
      rows.forEach((item) => {
        const row = document.createElement("div");
        row.className = "breadth-row";
        const symbol = document.createElement("strong");
        symbol.textContent = item.symbol;
        const change = document.createElement("span");
        change.className = Number(item.change24h) >= 0 ? "positive" : "negative";
        change.textContent = `${Number(item.change24h) > 0 ? "+" : ""}${Number(item.change24h).toFixed(2)}%`;
        row.append(symbol, change);
        root.append(row);
      });
    };
    renderList("breadth-leaders", data.leaders || []);
    renderList("breadth-laggards", data.laggards || []);
    status.textContent = currentLanguage === "ar"
      ? `${Number(data.universeSize).toLocaleString("ar-EG")} زوج USDT نشط · ${data.exchange.toUpperCase()} · ${byId("market").value === "spot" ? "فوري" : "عقود آجلة"} · بيانات 24 ساعة`
      : `${data.universeSize} active USDT pairs · ${data.exchange.toUpperCase()} ${data.market.toUpperCase()} · 24h venue data`;
    byId("breadth-method").textContent = currentLanguage === "ar"
      ? "المتوسط متساوي الأوزان للأزواج النشطة المقومة بـ USDT على المنصة المختارة؛ لا يمثل السوق العالمي بالكامل."
      : data.method;
  } catch (error) {
    status.textContent = error.message || (currentLanguage === "ar" ? "بيانات اتساع السوق غير متاحة." : "Market breadth unavailable.");
  }
}

async function loadDerivativesAndBook() {
  const symbol = byId("symbol").value.trim().toUpperCase();
  const exchange = byId("exchange").value;
  const market = byId("market").value;
  const derivativesStatus = byId("derivatives-status");
  const bookStatus = byId("orderbook-status");
  const ar = currentLanguage === "ar";
  const requestId = ++derivativesRequestSequence;

  // Perpetual derivatives are independent of the chart's Spot/Futures selector.
  // Always request the derivatives feed; the selector only controls the order book.
  derivativesStatus.textContent = ar ? "جارٍ تحميل بيانات المشتقات…" : "Loading live derivatives data…";
  try {
    const data = await fetchJson(apiUrl(`/api/derivatives?${new URLSearchParams({ symbol, exchange })}`));
    if (requestId !== derivativesRequestSequence) return;
    const fundingRate = Number(data.fundingRate);
    const openInterest = Number(data.openInterest);
    byId("funding-rate").textContent = Number.isFinite(fundingRate) ? `${(fundingRate * 100).toFixed(4)}%` : "—";
    byId("funding-rate").className = Number.isFinite(fundingRate) ? (fundingRate >= 0 ? "positive" : "negative") : "";
    byId("funding-next").textContent = data.nextFundingTime
      ? `${ar ? "التمويل القادم" : "Next funding"}: ${new Date(Number(data.nextFundingTime)).toLocaleString(currentLanguage === "ar" ? "ar-EG" : "en-US")}`
      : (ar ? "موعد التمويل غير متاح" : "Funding time unavailable");
    byId("open-interest").textContent = Number.isFinite(openInterest) ? globalVolumeFormat.format(openInterest) : "—";
    byId("open-interest-unit").textContent = data.openInterestUnit || (ar ? "وحدة المنصة" : "Venue-native units");
    byId("mark-price").textContent = data.markPrice == null || !Number.isFinite(Number(data.markPrice)) ? "—" : format(data.markPrice);
    byId("index-price").textContent = data.indexPrice == null || !Number.isFinite(Number(data.indexPrice))
      ? (ar ? "سعر المؤشر غير متاح من هذه المنصة" : "Index price unavailable on this venue")
      : `${ar ? "المؤشر" : "Index"}: ${format(data.indexPrice)}`;
    derivativesStatus.textContent = `${data.symbol} · ${data.exchange.toUpperCase()} · ${ar ? "بيانات العقود الدائمة العامة" : "Public perpetual-contract data"}`;
  } catch (error) {
    if (requestId !== derivativesRequestSequence) return;
    console.warn("Derivatives feed unavailable:", error);
    derivativesStatus.textContent = ar ? "بيانات المشتقات غير متاحة لهذا الزوج على هذه المنصة حاليًا." : "Derivatives data is currently unavailable for this pair on this exchange.";
    ["funding-rate", "open-interest", "mark-price"].forEach((id) => {
      byId(id).textContent = "—";
      byId(id).className = "";
    });
    byId("funding-next").textContent = ar ? "لا توجد بيانات تمويل" : "No funding data";
    byId("open-interest-unit").textContent = "—";
    byId("index-price").textContent = "—";
  }

  try {
    const data = await fetchJson(apiUrl(`/api/order-book?${new URLSearchParams({ symbol, market, exchange, limit: "20" })}`));
    if (requestId !== derivativesRequestSequence) return;
    byId("book-spread").textContent = `${ar ? "الفارق" : "Spread"}: ${format(data.spread)} (${Number(data.spreadBps || 0).toFixed(2)} bps)`;
    byId("bid-depth").textContent = `${ar ? "عمق الشراء" : "Bid depth"}: ${globalVolumeFormat.format(data.bidDepthQuote)}`;
    byId("ask-depth").textContent = `${ar ? "عمق البيع" : "Ask depth"}: ${globalVolumeFormat.format(data.askDepthQuote)}`;
    const imbalance = Number(data.imbalance || 0);
    byId("book-imbalance").textContent = `${ar ? "اختلال التوازن" : "Imbalance"}: ${(imbalance * 100).toFixed(1)}%`;
    const bidShare = data.bidDepthQuote + data.askDepthQuote > 0 ? data.bidDepthQuote / (data.bidDepthQuote + data.askDepthQuote) * 100 : 50;
    byId("bid-depth-bar").style.width = `${bidShare}%`;
    byId("ask-depth-bar").style.width = `${100 - bidShare}%`;
    bookStatus.textContent = `${data.symbol} · ${data.exchange.toUpperCase()} · ${data.levels} ${ar ? "مستوى لكل جانب" : "levels per side"} · ${ar ? "لقطة دفتر الأوامر" : "Order-book snapshot"}`;
  } catch (error) {
    if (requestId !== derivativesRequestSequence) return;
    console.warn("Order-book feed unavailable:", error);
    bookStatus.textContent = ar ? "بيانات دفتر الأوامر غير متاحة حاليًا لهذا الزوج والسوق." : "Order-book data is currently unavailable for this pair and market.";
    ["book-spread", "bid-depth", "ask-depth", "book-imbalance"].forEach((id) => byId(id).textContent = "—");
    byId("bid-depth-bar").style.width = "50%";
    byId("ask-depth-bar").style.width = "50%";
  }
}

byId("breadth-refresh")?.addEventListener("click", loadMarketBreadth);
byId("derivatives-refresh")?.addEventListener("click", loadDerivativesAndBook);


async function loadDashboardSnapshot() {
  const symbol = byId("symbol")?.value?.trim().toUpperCase();
  if (!symbol || !byId("overview")) return;
  const query = new URLSearchParams({
    symbol, interval: byId("interval").value, market: byId("market").value,
    exchange: byId("exchange").value, strategy: byId("strategy").value, limit: "2200"
  });
  try {
    const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
    const values = {
      pair: data.symbol, price: format(data.indicators.price),
      score: `${data.score}/100`, bias: translated(data.bias),
      risk: translated(data.risk), explain: data.explanation
    };
    Object.entries(values).forEach(([id, value]) => { const node=byId(id); if(node) node.textContent=value??"—"; });
    const bias=byId("bias"); if(bias) bias.className=`score-bias ${String(data.bias||"").toLowerCase()}`;
    renderStrategyAnalysis(data.strategy_analysis);
    renderTradePlan(data.trade_plan);
  } catch (error) {
    setStatus(error.message || message("Market data is temporarily unavailable."), true);
  }
}

async function loadSignalsPage() {
  if (!byId("unified-intelligence") || !byId("market-confluence-panel")) return;
  const query = new URLSearchParams({
    symbol: byId("symbol").value.trim().toUpperCase(),
    interval: byId("interval").value, market: byId("market").value,
    exchange: byId("exchange").value
  });
  try {
    const [analysis, unified] = await Promise.all([
      fetchJson(apiUrl(`/api/analyze?${query}`)),
      fetchJson(apiUrl(`/api/unified-intelligence?${query}`))
    ]);
    analysis.confluence = { ...(analysis.confluence || {}), unified };
    renderMarketConfluence(analysis);
  } catch (error) {
    const status=byId("unified-quality");
    if(status) status.textContent=currentLanguage==="ar"?"بيانات توافق الإشارات غير متاحة حاليًا.":"Signal confluence data is temporarily unavailable.";
    console.warn("Signals page data unavailable:",error);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  if (byId("chart")) { initChart(); analyzeMarket(); startLiveMarketRefresh(); }
  if (byId("overview")) loadDashboardSnapshot();
  if (byId("unified-intelligence")) loadSignalsPage();
  if (byId("global-market-list")) loadGlobalMarket();
  if (byId("six-assets-grid")) { refreshSixAssetWatchlist(); if (sixAssetRefreshTimer) window.clearInterval(sixAssetRefreshTimer); sixAssetRefreshTimer = window.setInterval(refreshSixAssetWatchlist, 30000); }
  if (byId("scanner")) refreshScanner();
  if (byId("breadth-refresh")) loadMarketBreadth();
  if (byId("derivatives-refresh")) { loadDerivativesAndBook(); window.setInterval(loadDerivativesAndBook, 30000); }
  if (byId("alerts-list")) { renderAlerts(); if (byId("alert-type")) updateAlertValueField(); monitorSmartAlerts(); window.setInterval(monitorSmartAlerts, 60000); }
  if (byId("portfolio-holdings")) renderPortfolio();
});


const ALERTS_STORAGE_KEY = "cryptoscope-smart-alerts";

function loadAlerts() {
  try {
    const saved = JSON.parse(localStorage.getItem(ALERTS_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

let smartAlerts = loadAlerts();

function saveAlerts() {
  localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(smartAlerts));
}

function alertText(type) {
  const labels = {
    score: ["Technical score reaches", "وصول التقييم الفني إلى"],
    bullish: ["Bullish signal", "إشارة صعودية"],
    bearish: ["Bearish signal", "إشارة هبوطية"],
    price_above: ["Price rises above", "ارتفاع السعر فوق"],
    price_below: ["Price falls below", "هبوط السعر تحت"]
  };
  return labels[type]?.[currentLanguage === "ar" ? 1 : 0] || type;
}

function renderAlerts() {
  const list = byId("alerts-list");
  const status = byId("alerts-status");
  if (!list || !status) return;

  list.replaceChildren();

  status.textContent = currentLanguage === "ar"
    ? `${smartAlerts.length} تنبيه محفوظ`
    : `${smartAlerts.length} saved alert${smartAlerts.length === 1 ? "" : "s"}`;

  if (!smartAlerts.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = currentLanguage === "ar"
      ? "لا توجد تنبيهات حتى الآن."
      : "Your alerts will appear here.";
    list.append(empty);
    return;
  }

  smartAlerts.forEach((alert) => {
    const row = document.createElement("div");
    row.className = "alert-item";

    const details = document.createElement("div");
    details.className = "alert-details";

    const title = document.createElement("strong");
    title.textContent = `${alert.symbol} · ${alertText(alert.type)}`;

    const meta = document.createElement("span");
    const value = alert.value == null ? "" : ` · ${format(alert.value)}`;
    meta.textContent = `${alert.exchange.toUpperCase()} · ${alert.interval} · ${alert.market}${value}`;

    const state = document.createElement("span");
    state.className = "alert-state";
    state.textContent = alert.active
      ? (currentLanguage === "ar" ? "نشط" : "Active")
      : (currentLanguage === "ar" ? "متوقف" : "Paused");

    details.append(title, meta, state);

    const actions = document.createElement("div");
    actions.className = "alert-actions";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "secondary-button";
    toggle.dataset.alertAction = "toggle";
    toggle.dataset.alertId = alert.id;
    toggle.textContent = alert.active
      ? (currentLanguage === "ar" ? "إيقاف" : "Pause")
      : (currentLanguage === "ar" ? "تفعيل" : "Activate");

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary-button";
    remove.dataset.alertAction = "remove";
    remove.dataset.alertId = alert.id;
    remove.textContent = currentLanguage === "ar" ? "حذف" : "Delete";

    actions.append(toggle, remove);
    row.append(details, actions);
    list.append(row);
  });
}

function createSmartAlert() {
  const type = byId("alert-type").value;
  const value = Number(byId("alert-value").value);
  const needsValue = ["score", "price_above", "price_below"].includes(type);

  if (needsValue && (!Number.isFinite(value) || value <= 0 || (type === "score" && value > 100))) {
    setStatus(currentLanguage === "ar"
      ? "أدخل قيمة صحيحة للتنبيه."
      : "Enter a valid alert value.", true);
    return;
  }

  const symbol = byId("symbol").value.trim().toUpperCase();
  if (!symbol) {
    setStatus(currentLanguage === "ar" ? "أدخل زوج التداول أولًا." : "Enter a trading pair first.", true);
    return;
  }

  smartAlerts.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    symbol,
    interval: byId("interval").value,
    market: byId("market").value,
    exchange: byId("exchange").value,
    type,
    value: needsValue ? value : null,
    active: true,
    triggered: false
  });

  saveAlerts();
  renderAlerts();
  setStatus(currentLanguage === "ar" ? "تم إنشاء التنبيه وحفظه." : "Alert created and saved.");
}

function handleAlertAction(event) {
  const button = event.target.closest("button[data-alert-action]");
  if (!button) return;

  const alert = smartAlerts.find((item) => item.id === button.dataset.alertId);
  if (!alert) return;

  if (button.dataset.alertAction === "toggle") {
    alert.active = !alert.active;
  } else if (button.dataset.alertAction === "remove") {
    smartAlerts = smartAlerts.filter((item) => item.id !== alert.id);
  }

  saveAlerts();
  renderAlerts();
}

function checkSmartAlerts(data) {
  smartAlerts.forEach((alert) => {
    if (!alert.active ||
        alert.symbol !== data.symbol ||
        alert.interval !== data.interval ||
        alert.market !== data.market ||
        alert.exchange !== (data.exchange || "binance")) return;

    const price = Number(data.indicators?.price);
    let matched = false;

    if (alert.type === "score") matched = data.score >= alert.value;
    if (alert.type === "bullish") matched = data.bias === "Bullish";
    if (alert.type === "bearish") matched = data.bias === "Bearish";
    if (alert.type === "price_above") matched = price > alert.value;
    if (alert.type === "price_below") matched = price < alert.value;

    if (matched && !alert.triggered) {
      alert.triggered = true;
      setStatus(currentLanguage === "ar"
        ? `تحقق تنبيه ${alert.symbol}: ${alertText(alert.type)}`
        : `Alert triggered for ${alert.symbol}: ${alertText(alert.type)}`);
    } else if (!matched) {
      alert.triggered = false;
    }
  });

  saveAlerts();
  renderAlerts();
}

function updateAlertValueField() {
  const type = byId("alert-type").value;
  const needsValue = ["score", "price_above", "price_below"].includes(type);
  byId("alert-value-field").hidden = !needsValue;

  const labels = {
    score: ["MINIMUM SCORE", "الحد الأدنى للتقييم"],
    price_above: ["PRICE ABOVE", "السعر أعلى من"],
    price_below: ["PRICE BELOW", "السعر أقل من"]
  };

  byId("alert-value-label").textContent =
    labels[type]?.[currentLanguage === "ar" ? 1 : 0] || "VALUE";
}

let alertMonitorRunning = false;

async function monitorSmartAlerts() {
  if (alertMonitorRunning || (!API_BASE && window.location.hostname === "saif6-arch.github.io")) return;

  const activeAlerts = smartAlerts.filter((alert) => alert.active);
  if (!activeAlerts.length) return;

  alertMonitorRunning = true;

  try {
    const contexts = new Map();

    activeAlerts.forEach((alert) => {
      const key = [alert.symbol, alert.interval, alert.market, alert.exchange].join("|");
      contexts.set(key, {
        symbol: alert.symbol,
        interval: alert.interval,
        market: alert.market,
        exchange: alert.exchange
      });
    });

    for (const context of contexts.values()) {
      try {
        const query = new URLSearchParams(context);
        const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
        checkSmartAlerts(data);
      } catch (error) {
        console.error(`Smart Alert check failed for ${context.symbol}:`, error);
      }
    }
  } catch (error) {
    console.error("Smart Alerts monitoring failed:", error);
  } finally {
    alertMonitorRunning = false;
  }
}

const languageButton = document.getElementById("language-toggle");
let currentLanguage = localStorage.getItem("cryptoscope-language") === "ar" ? "ar" : "en";

const uiTranslations = {
  ar: {
    ".sidebar-label:nth-of-type(1)": "مساحة العمل",
    ".sidebar-label:nth-of-type(2)": "الذكاء المتقدم",
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(1)': '<span>◫</span> نظرة عامة على السوق',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(2)': '<span>⌁</span> تحليل الأصول',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(4)': '<span>⌕</span> ماسح الأسواق الذكي',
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
    "#strategy-intelligence .eyebrow": "ذكاء الاستراتيجيات",
    "#strategy-intelligence h2": "تحليل استراتيجيات التداول",
    "#strategy-intelligence .section-caption": "مضاربة سريعة · تداول يومي · تداول متوسط المدى",
    "#strategy-disclaimer": "التقييمات تقيس توافق الأدلة وليست احتمالات ربح أو تعليمات تداول.",
    "#trade-plan .eyebrow": "إعداد الصفقة",
    "#trade-plan h2": "خطة التداول",
    "#trade-plan .section-caption": "الدخول · وقف الخسارة · الأهداف",
    "#trade-plan-status": "شغّل التحليل لحساب خطة التداول.",
    "#trade-plan-reason": "تُحسب المستويات من القمم والقيعان الأخيرة ومتوسط المدى الحقيقي.",
    ".trade-plan-grid > div:nth-child(1) span": "الاتجاه",
    ".trade-plan-grid > div:nth-child(2) span": "الدعم",
    ".trade-plan-grid > div:nth-child(3) span": "المقاومة",
    ".trade-plan-grid > div:nth-child(4) span": "منطقة الدخول",
    ".trade-plan-grid > div:nth-child(5) span": "وقف الخسارة",
    ".trade-plan-grid > div:nth-child(6) span": "الهدف الأول",
    ".trade-plan-grid > div:nth-child(7) span": "الهدف الثاني",
    ".trade-plan-grid > div:nth-child(8) span": "العائد إلى المخاطرة",
    "#trade-plan-disclaimer": "سيناريو تقديري فقط؛ لا يتم تنفيذ أوامر تداول تلقائيًا.",
    "#asset-back": "← العودة إلى سوق العملات",
    "#chart-fit": "ملاءمة الرسم",
    "#analysis .intelligence-breakdown .eyebrow": "نموذج متعدد العوامل",
    "#analysis .intelligence-breakdown h3": "توافق الإشارات",
    "#analysis .context-strip > div:nth-child(1) span": "ATR إلى السعر",
    "#analysis .context-strip > div:nth-child(2) span": "موضع النطاق",
    "#analysis .context-strip > div:nth-child(3) span": "قوة الاتجاه",
    ".pair-search-field span": "ابحث عن زوج",
    ".symbol-field span": "اختار زوج التداول",
    ".market-toolbar .field:nth-of-type(3) span": "الإطار الزمني",
    ".market-toolbar .field:nth-of-type(4) span": "نوع السوق",
    ".market-toolbar .field:nth-of-type(5) span": "البورصة",
    ".market-toolbar .field:nth-of-type(6) span": "الاستراتيجية",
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
    "#scanner-section .table-wrap th:nth-child(1)": "العملة",
    "#scanner-section .table-wrap th:nth-child(2)": "حالة الإعداد",
    "#scanner-section .table-wrap th:nth-child(3)": "الاستراتيجية / الاتجاه",
    "#scanner-section .table-wrap th:nth-child(4)": "تقييم الاستراتيجية",
    "#scanner-section .table-wrap th:nth-child(5)": "توافق الأدلة",
    ".table-wrap .muted": "لم يتم تشغيل الماسح بعد.",
    "#derivatives .eyebrow": "بيانات السوق المتقدمة",
    "#derivatives h3": "ذكاء المشتقات",
    "#derivatives > p": "معدلات التمويل والفائدة المفتوحة والتصفية وسياق العقود الآجلة.",
    "#derivatives .module-status": "بيانات المشتقات ودفتر الأوامر متاحة",
    "#confluence-description": "مقارنة التحليل الفني ببيانات دفتر الأوامر والتمويل عند توافرها والتحقق منها.",
    "#unified-intelligence .unified-intelligence-heading .eyebrow": "محرك الأدلة الموحد",
    "#unified-intelligence h4": "التحقق من الإشارات والمخاطر",
    "#unified-quality": "في انتظار البيانات",
    "#unified-intelligence .unified-metrics > div:nth-child(1) span": "التقييم العام",
    "#unified-intelligence .unified-metrics > div:nth-child(2) span": "التوافق الاتجاهي",
    "#unified-intelligence .unified-metrics > div:nth-child(3) span": "جودة البيانات",
    "#unified-intelligence .unified-metrics > div:nth-child(4) span": "مستوى المخاطر",
    "#unified-intelligence .unified-evidence-grid article:first-child h5": "وحدات الأدلة",
    "#unified-intelligence .unified-evidence-grid article:last-child h5": "التعارضات ومؤشرات المخاطر",
    "#unified-method": "معدلات التمويل والفائدة المفتوحة بيانات سياقية فقط. لا تدخل بيانات عمق دفتر الأوامر غير المتحقق منها في التقييم الاتجاهي.",
    "#alerts .eyebrow": "مراقبة الإشارات",
    "#alerts h3": "التنبيهات الذكية",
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
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(4)': '<span>⌕</span> Smart Scanner',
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
    "#scanner-section .table-wrap th:nth-child(1)": "Asset",
    "#scanner-section .table-wrap th:nth-child(2)": "Setup",
    "#scanner-section .table-wrap th:nth-child(3)": "Strategy / Direction",
    "#scanner-section .table-wrap th:nth-child(4)": "Strategy Score",
    "#scanner-section .table-wrap th:nth-child(5)": "Evidence Alignment",
    ".table-wrap .muted": "Scanner has not run yet.",
    "#derivatives .eyebrow": "ADVANCED MARKET DATA",
    "#derivatives h3": "Derivatives Intelligence",
    "#derivatives > p": "Funding rates, open interest, liquidations and futures market context.",
    "#derivatives .module-status": "LIVE MARKET DATA",
    "#confluence-description": "Cross-check technical analysis against order-book and funding data when available and validated.",
    "#unified-intelligence .unified-intelligence-heading .eyebrow": "UNIFIED EVIDENCE ENGINE",
    "#unified-intelligence h4": "Signal validation & risk",
    "#unified-quality": "Awaiting data",
    "#unified-intelligence .unified-metrics > div:nth-child(1) span": "Overall assessment",
    "#unified-intelligence .unified-metrics > div:nth-child(2) span": "Directional alignment",
    "#unified-intelligence .unified-metrics > div:nth-child(3) span": "Data quality",
    "#unified-intelligence .unified-metrics > div:nth-child(4) span": "Risk level",
    "#unified-intelligence .unified-evidence-grid article:first-child h5": "Evidence modules",
    "#unified-intelligence .unified-evidence-grid article:last-child h5": "Conflicts & risk flags",
    "#unified-method": "Funding and open-interest snapshots are context only. Unverified order-book depth is excluded from directional scoring.",
    "#alerts .eyebrow": "SIGNAL MONITORING",
    "#alerts h3": "Smart Alerts",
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
    "Mixed / Neutral": "مختلط / محايد",
    "Complete": "مكتملة",
    "Partial": "جزئية",
    "Unavailable": "غير متاحة",
    "available": "متاح",
    "context_only": "سياق فقط",
    "normalized": "تم التحقق من الوحدات",
    "unavailable_or_unverified_units": "غير متاح أو وحداته غير مؤكدة",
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
      "Scanner has not run yet.": "لم يتم تشغيل الماسح بعد.",
      "Market data service is temporarily unavailable. Please try again.": "خدمة بيانات السوق غير متاحة مؤقتًا؛ ستتم إعادة المحاولة، حاول بعد لحظات.",
      "The server could not complete this request. Please try again.": "تعذر على الخادم إكمال الطلب. حاول مرة أخرى بعد قليل."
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
  const extraArabic = {
    adx14: "قوة الاتجاه ADX", plus_di14: "مؤشر الاتجاه الموجب",
    minus_di14: "مؤشر الاتجاه السالب", bb_upper: "الحد العلوي لبولينجر",
    bb_middle: "متوسط بولينجر", bb_lower: "الحد السفلي لبولينجر",
    stochastic_k: "مؤشر ستوكاستك"
  };
  return currentLanguage === "ar"
    ? (dynamicTranslations.ar[normalized] || extraArabic[normalized] || key.replaceAll("_", " ").toUpperCase())
    : key.replaceAll("_", " ").toUpperCase();
}

function applyAlertLanguage(lang) {
  const ar = lang === "ar";

  byId("alerts").querySelector(".section-description").textContent =
    ar ? "أنشئ تنبيهات وراقب ظروف السوق تلقائيًا." : "Create alerts and monitor market conditions automatically.";

  byId("alert-type").previousElementSibling.textContent =
    ar ? "نوع التنبيه" : "ALERT TYPE";

  const options = {
    score: ["وصول التقييم الفني إلى", "Technical score reaches"],
    bullish: ["إشارة صعودية", "Bullish signal"],
    bearish: ["إشارة هبوطية", "Bearish signal"],
    price_above: ["ارتفاع السعر فوق", "Price rises above"],
    price_below: ["هبوط السعر تحت", "Price falls below"]
  };

  Array.from(byId("alert-type").options).forEach((option) => {
    option.textContent = options[option.value]?.[ar ? 0 : 1] || option.value;
  });

  byId("add-alert").textContent = ar ? "إنشاء تنبيه" : "Create alert";
  byId("clear-alerts").textContent = ar ? "مسح الكل" : "Clear all";

  updateAlertValueField();
  renderAlerts();
}


/* Local virtual portfolio: simulated holdings only, no exchange account or order execution. */
const PORTFOLIO_STORAGE_KEY = "cryptoscope-virtual-portfolio-v1";
let portfolioHoldings = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(PORTFOLIO_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter(item =>
      item && /^[A-Z0-9]{1,16}USDT$/.test(item.symbol) &&
      Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 &&
      Number.isFinite(Number(item.entryPrice)) && Number(item.entryPrice) > 0
    ).slice(0, 20) : [];
  } catch { return []; }
})();
let portfolioPrices = {};

function savePortfolio() {
  localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(portfolioHoldings));
}

function portfolioMoney(value) {
  if (!Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Number(value)) + " USDT";
}

function portfolioPercent(value) {
  return Number.isFinite(Number(value)) ? `${Number(value) >= 0 ? "+" : ""}${Number(value).toFixed(2)}%` : "—";
}

function syncPortfolioPairOptions(options = []) {
  const select = byId("portfolio-pair-select");
  if (!select) return;
  const current = byId("portfolio-symbol")?.value?.trim().toUpperCase();
  const unique = new Map();
  options.forEach(item => {
    const symbol = String(item.symbol || "").toUpperCase();
    if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol)) return;
    const base = item.baseAsset || coinBaseSymbol(symbol);
    unique.set(symbol, `${coinDisplayName(base)} · ${symbol}`);
  });
  if (current && /^[A-Z0-9]{1,16}USDT$/.test(current) && !unique.has(current)) {
    const base = coinBaseSymbol(current);
    unique.set(current, `${coinDisplayName(base)} · ${current}`);
  }
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = currentLanguage === "ar" ? "اختر عملة متاحة للمحفظة…" : "Choose an available coin…";
  select.replaceChildren(placeholder, ...[...unique.entries()].map(([symbol, label]) => {
    const option = document.createElement("option");
    option.value = symbol;
    option.textContent = label;
    return option;
  }));
  select.value = unique.has(current) ? current : "";
}

byId("portfolio-pair-select")?.addEventListener("change", event => {
  if (!event.target.value) return;
  byId("portfolio-symbol").value = event.target.value;
  updatePortfolioSymbolPreview();
});

function updatePortfolioSymbolPreview() {
  const input = byId("portfolio-symbol");
  const image = byId("portfolio-symbol-logo");
  const fallback = byId("portfolio-symbol-fallback");
  const label = byId("portfolio-symbol-name");
  if (!input || !image || !fallback || !label) return;
  const symbol = input.value.trim().toUpperCase().replace(/\\s+/g, "");
  const base = coinBaseSymbol(symbol);
  const name = (base ? coinDisplayName(base) : (currentLanguage === "ar" ? "اختر العملة" : "Choose an asset"));
  label.textContent = base ? `${name} · ${symbol}` : name;
  fallback.textContent = (base || "?").slice(0, 1);
  image.onerror = () => { image.style.display = "none"; fallback.style.display = "grid"; };
  image.onload = () => { image.style.display = "block"; fallback.style.display = "none"; };
  image.src = coinLogoUrl(symbol);
}
byId("portfolio-symbol")?.addEventListener("input", updatePortfolioSymbolPreview);
byId("portfolio-symbol")?.addEventListener("change", updatePortfolioSymbolPreview);
updatePortfolioSymbolPreview();

function setPortfolioStatus(text, isError = false) {
  const node = byId("portfolio-status");
  if (!node) return;
  node.textContent = text;
  node.classList.toggle("is-error", isError);
}

function renderPortfolio() {
  const ar = currentLanguage === "ar";
  const holdingsNode = byId("portfolio-holdings");
  if (!holdingsNode) return;
  holdingsNode.replaceChildren();
  const priced = portfolioHoldings.map(item => {
    const market = portfolioPrices[item.symbol];
    const currentPrice = market ? Number(market.price) : null;
    const quantity = Number(item.quantity);
    const cost = quantity * Number(item.entryPrice);
    const value = currentPrice == null ? null : quantity * currentPrice;
    return { ...item, quantity, cost, currentPrice, value, pnl: value == null ? null : value - cost, change24h: market?.change24h ?? null };
  });
  const pricedRows = priced.filter(item => item.value != null);
  const totalValue = pricedRows.reduce((sum, item) => sum + item.value, 0);
  const totalCost = priced.reduce((sum, item) => sum + item.cost, 0);
  const allPriced = pricedRows.length === priced.length && priced.length > 0;
  const totalPnl = allPriced ? totalValue - totalCost : null;
  const totalReturn = totalPnl == null || totalCost <= 0 ? null : totalPnl / totalCost * 100;
  byId("portfolio-current-value").textContent = allPriced ? portfolioMoney(totalValue) : "—";
  byId("portfolio-cost-value").textContent = portfolioMoney(totalCost);
  byId("portfolio-pnl-value").textContent = totalPnl == null ? "—" : portfolioMoney(totalPnl);
  byId("portfolio-return-value").textContent = totalReturn == null ? "—" : portfolioPercent(totalReturn);
  byId("portfolio-pnl-value").classList.toggle("portfolio-positive", totalPnl > 0);
  byId("portfolio-pnl-value").classList.toggle("portfolio-negative", totalPnl < 0);
  byId("portfolio-return-value").classList.toggle("portfolio-positive", totalReturn > 0);
  byId("portfolio-return-value").classList.toggle("portfolio-negative", totalReturn < 0);

  if (!priced.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = ar ? "لا توجد أصول بعد. أضف أول مركز افتراضي من الأعلى." : "No holdings yet. Add your first simulated holding above.";
    holdingsNode.append(empty);
  } else {
    priced.forEach(item => {
      const row = document.createElement("div");
      row.className = "portfolio-holding";
      const asset = document.createElement("div");
      asset.className = "portfolio-asset";
      const identity = document.createElement("div");
      identity.className = "portfolio-asset-identity";
      const logoWrap = document.createElement("span");
      logoWrap.className = "portfolio-asset-logo";
      const logo = document.createElement("img");
      logo.src = coinLogoUrl(item.symbol);
      logo.alt = "";
      logo.loading = "lazy";
      const fallback = document.createElement("span");
      fallback.textContent = coinBaseSymbol(item.symbol).slice(0, 1) || "?";
      logo.onerror = () => { logo.remove(); logoWrap.classList.add("logo-unavailable"); };
      logoWrap.append(logo, fallback);
      const copy = document.createElement("span");
      copy.className = "portfolio-asset-copy";
      const name = document.createElement("strong");
      name.textContent = coinDisplayName(item.symbol);
      const pair = document.createElement("small");
      pair.textContent = item.symbol;
      copy.append(name, pair);
      identity.append(logoWrap, copy);
      const details = document.createElement("span");
      details.className = "portfolio-asset-details";
      details.textContent = `${format(item.quantity)} · ${ar ? "متوسط الشراء" : "Avg. buy"}: ${portfolioMoney(item.entryPrice)}`;
      asset.append(identity, details);
      const price = document.createElement("div");
      price.className = "portfolio-holding-price";
      const current = document.createElement("strong");
      current.textContent = item.currentPrice == null ? "—" : portfolioMoney(item.value);
      const pnl = document.createElement("span");
      pnl.textContent = item.pnl == null ? (ar ? "السعر غير متاح" : "Price unavailable") : `${portfolioMoney(item.pnl)} · ${portfolioPercent(item.pnl / item.cost * 100)}`;
      pnl.classList.toggle("portfolio-positive", item.pnl > 0);
      pnl.classList.toggle("portfolio-negative", item.pnl < 0);
      price.append(current, pnl);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "portfolio-remove";
      remove.dataset.symbol = item.symbol;
      remove.textContent = ar ? "حذف" : "Remove";
      remove.setAttribute("aria-label", `${ar ? "حذف" : "Remove"} ${item.symbol}`);
      row.append(asset, price, remove);
      holdingsNode.append(row);
    });
  }

  const sorted = pricedRows.slice().sort((a,b) => b.value - a.value);
  const concentration = allPriced && totalValue > 0 ? sorted.map(item => item.value / totalValue * 100) : [];
  const largest = concentration[0] ?? null;
  const top3 = concentration.slice(0,3).reduce((sum,value) => sum + value,0);
  const weightedMove = allPriced && totalValue > 0
    ? pricedRows.reduce((sum,item) => sum + item.value / totalValue * Number(item.change24h || 0),0) : null;
  const risk = largest == null ? null : largest >= 50 || top3 >= 85 ? "high" : largest >= 30 || top3 >= 70 ? "moderate" : "lower";
  byId("portfolio-assets").textContent = String(portfolioHoldings.length);
  byId("portfolio-largest").textContent = largest == null ? "—" : `${coinDisplayName(sorted[0].symbol)} (${sorted[0].symbol}) · ${largest.toFixed(1)}%`;
  byId("portfolio-top3").textContent = largest == null ? "—" : `${top3.toFixed(1)}%`;
  byId("portfolio-move").textContent = weightedMove == null ? "—" : portfolioPercent(weightedMove);
  byId("portfolio-risk-level").textContent = risk == null ? "—" : ar
    ? ({high:"تركيز مرتفع",moderate:"تركيز متوسط",lower:"تركيز أقل"}[risk])
    : ({high:"High concentration",moderate:"Moderate concentration",lower:"Lower concentration"}[risk]);
  byId("portfolio-risk-level").className = risk ? `portfolio-risk-${risk}` : "";
}

async function refreshPortfolioPrices() {
  if (!portfolioHoldings.length) { renderPortfolio(); return; }
  const symbols = [...new Set(portfolioHoldings.map(item => item.symbol))];
  const query = new URLSearchParams({
    symbols: symbols.join(","),
    market: byId("market").value,
    exchange: byId("exchange").value
  });
  const button = byId("portfolio-refresh");
  button.disabled = true;
  try {
    const data = await fetchJson(apiUrl(`/api/markets?${query}`));
    if (data.exchange !== byId("exchange").value || data.market !== byId("market").value) return;
    portfolioPrices = Object.fromEntries((data.items || []).map(item => [item.symbol, {
      price: Number(item.price), change24h: Number(item.change24h)
    }]));
    renderPortfolio();
    const ar = currentLanguage === "ar";
    setPortfolioStatus(ar
      ? `تم تحديث أسعار ${Object.keys(portfolioPrices).length} من ${symbols.length} أصول من ${data.exchange.toUpperCase()}.`
      : `Updated prices for ${Object.keys(portfolioPrices).length} of ${symbols.length} assets from ${data.exchange.toUpperCase()}.`);
  } catch (error) {
    setPortfolioStatus(currentLanguage === "ar" ? "تعذر تحديث الأسعار الآن. بيانات الشراء محفوظة." : `Prices could not be refreshed. Your entries are saved. ${error.message}`, true);
    renderPortfolio();
  } finally {
    button.disabled = false;
  }
}

byId("portfolio-form")?.addEventListener("submit", event => {
  event.preventDefault();
  const symbol = byId("portfolio-symbol").value.trim().toUpperCase();
  const quantity = Number(byId("portfolio-quantity").value);
  const entryPrice = Number(byId("portfolio-entry").value);
  if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol) || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(entryPrice) || entryPrice <= 0) {
    setPortfolioStatus(currentLanguage === "ar" ? "أدخل زوجًا صحيحًا ينتهي بـ USDT مع الكمية وسعر الشراء." : "Use a valid USDT pair, quantity and average buy price.", true);
    return;
  }
  const existing = portfolioHoldings.find(item => item.symbol === symbol);
  if (existing) {
    const combinedQuantity = Number(existing.quantity) + quantity;
    existing.entryPrice = (Number(existing.quantity) * Number(existing.entryPrice) + quantity * entryPrice) / combinedQuantity;
    existing.quantity = combinedQuantity;
  } else if (portfolioHoldings.length >= 20) {
    setPortfolioStatus(currentLanguage === "ar" ? "الحد الأقصى 20 أصلًا في المحفظة." : "A portfolio can contain up to 20 assets.", true);
    return;
  } else {
    portfolioHoldings.push({ symbol, quantity, entryPrice });
  }
  savePortfolio();
  byId("portfolio-form").reset();
  byId("portfolio-symbol").value = symbol;
  updatePortfolioSymbolPreview();
  setPortfolioStatus(currentLanguage === "ar" ? "تم حفظ المركز الافتراضي في هذا المتصفح." : "Simulated holding saved in this browser.");
  renderPortfolio();
  refreshPortfolioPrices();
});

byId("portfolio-holdings")?.addEventListener("click", event => {
  const button = event.target.closest("button[data-symbol]");
  if (!button) return;
  portfolioHoldings = portfolioHoldings.filter(item => item.symbol !== button.dataset.symbol);
  delete portfolioPrices[button.dataset.symbol];
  savePortfolio();
  renderPortfolio();
  setPortfolioStatus(currentLanguage === "ar" ? "تم حذف المركز الافتراضي." : "Simulated holding removed.");
});

byId("portfolio-refresh")?.addEventListener("click", refreshPortfolioPrices);
if (byId("portfolio-holdings")) {
  byId("exchange")?.addEventListener("change", refreshPortfolioPrices);
  byId("market")?.addEventListener("change", refreshPortfolioPrices);
}
renderPortfolio();
refreshPortfolioPrices();
window.setInterval(refreshPortfolioPrices, 30_000);


function backtestDate(value) {
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "—";
}

function renderBacktestResult(data) {
  const root = byId("backtest-metrics");
  root.replaceChildren();
  const ar = currentLanguage === "ar";
  const metrics = [
    [ar ? "العائد الصافي" : "NET RETURN", `${Number(data.net_return_percent).toFixed(2)}%`],
    [ar ? "قيمة النهاية" : "FINAL EQUITY", `${format(data.final_equity)}`],
    [ar ? "أقصى تراجع" : "MAX DRAWDOWN", `${Number(data.max_drawdown_percent).toFixed(2)}%`],
    [ar ? "نسبة الصفقات الرابحة" : "WIN RATE", data.win_rate_percent == null ? "—" : `${Number(data.win_rate_percent).toFixed(1)}%`],
    [ar ? "عدد الصفقات" : "TRADE COUNT", String(data.trade_count)],
    [ar ? "الاحتفاظ بالعملة" : "BUY & HOLD", `${Number(data.buy_and_hold_return_percent).toFixed(2)}%`]
  ];
  metrics.forEach(([label, value]) => {
    const card = document.createElement("article");
    card.className = "panel metric-card";
    const caption = document.createElement("p");
    caption.className = "eyebrow";
    caption.textContent = label;
    const strong = document.createElement("h3");
    strong.textContent = value;
    card.append(caption, strong);
    root.append(card);
  });
  const tbody = byId("backtest-trades");
  tbody.replaceChildren();
  (data.trades || []).slice().reverse().forEach(trade => {
    const row = document.createElement("tr");
    const values = [
      backtestDate(trade.entry_time), backtestDate(trade.exit_time),
      format(trade.entry_price), format(trade.exit_price),
      `${Number(trade.net_pnl) >= 0 ? "+" : ""}${format(trade.net_pnl)} USDT`,
      trade.exit_reason === "end_of_test" ? (ar ? "نهاية الاختبار" : "End of test") : (ar ? "تقاطع عكسي" : "Opposite EMA cross")
    ];
    values.forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    tbody.append(row);
  });
  byId("backtest-trades-wrap").hidden = !data.trades?.length;
  const status = ar
    ? `اكتمل الاختبار على ${data.candle_count} شمعة مكتملة من Binance Spot · ${data.symbol} · ${data.interval}. جميع النتائج تاريخية وليست توقعًا.`
    : `Completed on ${data.candle_count} completed Binance Spot candles · ${data.symbol} · ${data.interval}. Historical results only; not a forecast.`;
  byId("backtest-status").textContent = status;
}

async function runHistoricalBacktest() {
  const button = byId("backtest-run");
  const status = byId("backtest-status");
  const ar = currentLanguage === "ar";
  if (byId("market").value !== "spot" || byId("exchange").value !== "binance") {
    status.textContent = ar ? "اختبار المرحلة الحالية يعمل على Binance Spot فقط. اختر السوق الفوري وBinance." : "This version supports Binance Spot only. Select Spot and Binance.";
    return;
  }
  const capital = Number(byId("backtest-capital").value);
  const fast = Number(byId("backtest-fast").value);
  const slow = Number(byId("backtest-slow").value);
  if (!Number.isFinite(capital) || capital <= 0 || fast < 2 || slow <= fast || slow > 500) {
    status.textContent = ar ? "راجع رأس المال وفترات EMA؛ يجب أن تكون السريعة أقل من البطيئة." : "Check capital and EMA periods; the fast period must be lower than the slow period.";
    return;
  }
  const query = new URLSearchParams({
    symbol: byId("symbol").value,
    interval: byId("interval").value,
    limit: byId("backtest-limit").value,
    initial_capital: String(capital),
    fast_period: String(fast),
    slow_period: String(slow)
  });
  button.disabled = true;
  button.textContent = ar ? "جارٍ الاختبار…" : "Running test…";
  status.textContent = ar ? "جارٍ جلب الشموع التاريخية المكتملة وحساب النتائج…" : "Loading completed historical candles and calculating results…";
  try {
    const data = await fetchJson(apiUrl(`/api/backtest?${query}`));
    renderBacktestResult(data);
  } catch (error) {
    status.textContent = error.message || (ar ? "تعذر تنفيذ الاختبار." : "Backtest could not be completed.");
  } finally {
    button.disabled = false;
    button.textContent = ar ? "تشغيل الاختبار التاريخي" : "Run historical test";
  }
}

function applyBacktestLanguage(lang) {
  const ar = lang === "ar";
  const set = (id, value) => { const node = byId(id); if (node) node.textContent = value; };
  set("backtest-title", ar ? "مختبر الاستراتيجيات · اختبار السوق الفوري" : "Strategy Lab · Spot Backtest");
  set("backtest-caption", ar ? "شموع تاريخية عامة من Binance · لا توجد أوامر حقيقية" : "Binance public historical candles · No live orders");
  set("backtest-description", ar ? "اختبر تقاطع EMA على شموع Binance Spot المكتملة. تُحسب الإشارة عند إغلاق الشمعة ويكون التنفيذ عند افتتاح الشمعة التالية، مع احتساب الرسوم والانزلاق السعري." : "Test a transparent EMA crossover against completed Binance Spot candles. Signals are evaluated at candle close and filled at the next candle open, with fees and slippage included.");
  set("backtest-capital-label", ar ? "رأس المال الأولي (USDT)" : "INITIAL CAPITAL (USDT)");
  set("backtest-fast-label", ar ? "متوسط EMA السريع" : "FAST EMA");
  set("backtest-slow-label", ar ? "متوسط EMA البطيء" : "SLOW EMA");
  set("backtest-limit-label", ar ? "عدد الشموع التاريخية" : "HISTORICAL CANDLES");
  set("backtest-run", ar ? "تشغيل الاختبار التاريخي" : "Run historical test");
  set("backtest-entry-head", ar ? "وقت الدخول" : "ENTRY TIME");
  set("backtest-exit-head", ar ? "وقت الخروج" : "EXIT TIME");
  set("backtest-entry-price-head", ar ? "سعر الدخول" : "ENTRY PRICE");
  set("backtest-exit-price-head", ar ? "سعر الخروج" : "EXIT PRICE");
  set("backtest-pnl-head", ar ? "صافي الربح/الخسارة" : "NET P&L");
  set("backtest-reason-head", ar ? "سبب الخروج" : "EXIT REASON");
  set("backtest-disclaimer", ar ? "النتائج التاريخية ليست توقعات. المحاكي يعمل على Spot فقط، بمركز شراء واحد دون رافعة، ولا يضمن الأداء المستقبلي." : "Historical results are not forecasts. This simulator is long-only Spot, uses one position at a time, and does not guarantee future performance.");
}

function applyIntelligenceLanguage(lang) {
  const ar = lang === "ar";
  const pairSearch = byId("pair-search");
  if (pairSearch) pairSearch.placeholder = ar ? "ابحث باسم العملة أو الرمز" : "Search symbol or coin";
  const marketSelect = byId("market");
  if (marketSelect) Array.from(marketSelect.options).forEach(option => {
    option.textContent = ar ? ({spot:"السوق الفوري",futures:"العقود الآجلة"}[option.value] || option.value) : ({spot:"Spot",futures:"Futures"}[option.value] || option.value);
  });
  const strategySelect = byId("strategy");
  if (strategySelect) Array.from(strategySelect.options).forEach(option => {
    const labels = ar ? {all:"كل الاستراتيجيات",scalping:"مضاربة سريعة",intraday:"تداول يومي",swing:"تداول متوسط المدى"} : {all:"All strategies",scalping:"Scalping",intraday:"Intraday",swing:"Swing"};
    option.textContent = labels[option.value] || option.value;
  });
  const pairStatus = byId("pair-picker-status");
  if (pairStatus) pairStatus.textContent = ar ? "اختر زوجًا من الأزواج المتاحة" : "Choose from available trading pairs";
  const portfolioLabels = {
    eyebrow: ar ? "إدارة المخاطر" : "RISK MANAGEMENT",
    title: ar ? "المحفظة الافتراضية" : "Virtual Portfolio",
    badge: ar ? "محفوظة في هذا المتصفح" : "SAVED IN THIS BROWSER",
    description: ar ? "تابع محفظة تجريبية باستخدام أسعار السوق العامة. لا يتم إرسال أي أوامر إلى منصة تداول." : "Track a simulated portfolio using public market prices. Nothing is sent to an exchange.",
    symbol: ar ? "زوج التداول" : "TRADING PAIR",
    quantity: ar ? "الكمية" : "QUANTITY",
    entry: ar ? "متوسط سعر الشراء (USDT)" : "AVERAGE BUY PRICE (USDT)",
    add: ar ? "إضافة للمحفظة" : "Add to portfolio",
    refresh: ar ? "تحديث الأسعار" : "Refresh prices",
    holdings: ar ? "الأصول في محفظتك" : "Your holdings",
    current: ar ? "القيمة الحالية" : "CURRENT VALUE",
    cost: ar ? "تكلفة الشراء" : "COST BASIS",
    pnl: ar ? "الربح / الخسارة غير المحققة" : "UNREALIZED P&L",
    returns: ar ? "العائد الإجمالي" : "TOTAL RETURN",
    riskEyebrow: ar ? "ملخص مخاطر المحفظة" : "PORTFOLIO RISK SNAPSHOT",
    riskTitle: ar ? "التركيز والتعرض للسوق" : "Concentration & market exposure",
    assets: ar ? "عدد الأصول" : "ASSETS",
    largest: ar ? "أكبر مركز" : "LARGEST HOLDING",
    top3: ar ? "تركيز أكبر 3 أصول" : "TOP 3 CONCENTRATION",
    move: ar ? "التغير المرجح خلال 24 ساعة" : "WEIGHTED 24H MOVE",
    note: ar ? "المؤشرات تقديرات مبسطة لتركيز المحفظة وحركة السوق خلال 24 ساعة، وليست توقعًا أو نموذجًا كاملًا للتذبذب." : "Risk indicators are simple portfolio concentration and 24h market-move estimates, not a forecast or a full volatility model.",
    disclaimer: ar ? "مراكز افتراضية فقط. تُحفظ البيانات في هذا المتصفح؛ ومسح بيانات المتصفح يحذفها. لا يوجد ربط بحساب تداول أو محفظة رقمية أو أوامر تداول." : "Simulated holdings only. Data is saved in this browser; clearing browser storage removes it. No exchange account, wallet, or trading orders are connected."
  };
  const portfolio = byId("portfolio");
  if (portfolio) {
    portfolio.querySelector(".eyebrow").textContent = portfolioLabels.eyebrow;
    portfolio.querySelector("h3").textContent = portfolioLabels.title;
    portfolio.querySelector(".portfolio-local-badge").textContent = portfolioLabels.badge;
    portfolio.querySelector(".portfolio-description").textContent = portfolioLabels.description;
    portfolio.querySelector("#portfolio-symbol-label").textContent = portfolioLabels.symbol;
    portfolio.querySelector("#portfolio-quantity-label").textContent = portfolioLabels.quantity;
    portfolio.querySelector("#portfolio-entry-label").textContent = portfolioLabels.entry;
    portfolio.querySelector("#portfolio-add").textContent = portfolioLabels.add;
    portfolio.querySelector("#portfolio-refresh").textContent = portfolioLabels.refresh;
    portfolio.querySelector("#portfolio-holdings-title").textContent = portfolioLabels.holdings;
    portfolio.querySelector("#portfolio-value-label").textContent = portfolioLabels.current;
    portfolio.querySelector("#portfolio-cost-label").textContent = portfolioLabels.cost;
    portfolio.querySelector("#portfolio-pnl-label").textContent = portfolioLabels.pnl;
    portfolio.querySelector("#portfolio-return-label").textContent = portfolioLabels.returns;
    portfolio.querySelector(".portfolio-risk .eyebrow").textContent = portfolioLabels.riskEyebrow;
    portfolio.querySelector("#portfolio-risk-title").textContent = portfolioLabels.riskTitle;
    portfolio.querySelector("#portfolio-assets-label").textContent = portfolioLabels.assets;
    portfolio.querySelector("#portfolio-largest-label").textContent = portfolioLabels.largest;
    portfolio.querySelector("#portfolio-top3-label").textContent = portfolioLabels.top3;
    portfolio.querySelector("#portfolio-move-label").textContent = portfolioLabels.move;
    portfolio.querySelector("#portfolio-risk-note").textContent = portfolioLabels.note;
    portfolio.querySelector(".portfolio-disclaimer").textContent = portfolioLabels.disclaimer;
    renderPortfolio();
  }

  const watchlist = byId("six-asset-watchlist");
  if (watchlist) {
    watchlist.querySelector(".eyebrow").textContent = ar ? "قائمة متابعة متعددة العملات" : "MULTI-ASSET SPOT WATCHLIST";
    watchlist.querySelector("h2").textContent = ar ? "متابعة 9 عملات" : "Nine-Asset Watchlist";
    watchlist.querySelector(".section-description").textContent = ar
      ? "أسعار مباشرة وتغير 24 ساعة لتسعة أزواج رئيسية. اختر أي عملة لفتح تحليلها الكامل وخطة الصفقة."
      : "Live prices and 24h changes for nine major USDT markets. Select any asset to open its full analysis and trade plan.";
    watchlist.querySelector("#six-assets-refresh").textContent = ar ? "تحديث الأسعار" : "Refresh prices";
    watchlist.querySelector(".six-assets-note").textContent = ar
      ? "هذه قائمة متابعة فقط؛ لا يوجد ضمان لانخفاض التذبذب. مستويات التحليل مرجعية فنية وليست تعليمات أو ضمانات."
      : "Market selection only; lower volatility is not guaranteed. Trade levels are technical references, not instructions or guarantees.";
  }
  const text = (id, value) => { const node = byId(id); if (node) node.textContent = value; };
  const nav = document.querySelector('.main-nav[aria-label="Main navigation"] .nav-link:nth-child(5)');
  if (nav) nav.innerHTML = ar ? '<span>◉</span> اتساع السوق' : '<span>◉</span> Market Breadth';
  text("breadth-refresh", ar ? "تحديث الاتساع" : "Refresh breadth");
  text("derivatives-refresh", ar ? "تحديث" : "Refresh");
  const breadth = byId("market-intelligence");
  if (breadth) {
    breadth.querySelector(".eyebrow").textContent = ar ? "اتساع السوق عبر المنصات" : "CROSS-MARKET BREADTH";
    breadth.querySelector("h2").textContent = ar ? "حالة السوق واتساعه" : "Market Regime & Breadth";
    breadth.querySelectorAll(".metric-card .eyebrow").forEach((node, i) => {
      node.textContent = (ar ? ["ارتفاع", "انخفاض", "متوسط تغير 24 ساعة", "حجم تداول 24 ساعة"] : ["ADVANCING", "DECLINING", "AVG 24H CHANGE", "24H QUOTE VOLUME"])[i];
    });
    breadth.querySelectorAll(".breadth-lists h3").forEach((node, i) => node.textContent = (ar ? ["الأداء الأقوى", "الأداء الأضعف"] : ["Top performers", "Weakest performers"])[i]);
  }
  const workspace = byId("professional-workspace");
  if (workspace) {
    workspace.querySelector(".professional-workspace-heading h2").textContent = ar ? "مساحة المحترفين" : "Professional Workspace";
    workspace.querySelector(".professional-workspace-heading p").textContent = ar
      ? "مساحة موحدة لاتساع السوق والماسح متعدد الأصول والمشتقات ودفتر الأوامر والتنبيهات."
      : "One workspace for market breadth, multi-asset scanning, derivatives, order-book context and alerts.";
    workspace.querySelector(".workspace-live-indicator").innerHTML = `<i></i>${ar ? "مصادر البيانات متصلة" : "DATA CONNECTED"}`;
    const backButton = workspace.querySelector(".workspace-back-button span");
    if (backButton) backButton.textContent = ar ? "العودة للوحة الرئيسية" : "Back to dashboard";
    const quickLabels = ar
      ? ["التوافق", "اتساع السوق", "الماسح الذكي", "المشتقات ودفتر الأوامر", "التنبيهات الذكية", "المحفظة"]
      : ["Confluence", "Market breadth", "Smart scanner", "Derivatives & order book", "Smart alerts", "Portfolio"];
    workspace.querySelectorAll(".workspace-quick-nav a").forEach((link, i) => {
      const number = String(i + 1).padStart(2, "0");
      link.innerHTML = `<span>${number}</span> ${quickLabels[i]}`;
    });
  }
  const confluencePanel = byId("market-confluence-panel");
  if (confluencePanel) {
    confluencePanel.querySelector(".eyebrow").textContent = ar ? "التحقق من توافق الإشارات" : "CROSS-SIGNAL VALIDATION";
    confluencePanel.querySelector("h3").textContent = ar ? "توافق السوق" : "Market Confluence";
  }
  const derivatives = byId("derivatives");
  if (derivatives) {
    const refresh = byId("derivatives-refresh");
    if (refresh) refresh.textContent = ar ? "تحديث البيانات" : "Refresh data";
    const derivativesStatus = byId("derivatives-status");
    if (derivativesStatus && /Select Futures|Loading live derivatives|اختر العقود|جارٍ تحميل بيانات المشتقات/.test(derivativesStatus.textContent)) {
      derivativesStatus.textContent = ar ? "بيانات عامة للعقود الدائمة للزوج المحدد." : "Public perpetual-contract metrics for the selected pair.";
    }
    const fundingNext = byId("funding-next");
    if (fundingNext && /Next funding|التمويل القادم/.test(fundingNext.textContent)) fundingNext.textContent = ar ? "التمويل القادم: —" : "Next funding: —";
    const interestUnit = byId("open-interest-unit");
    if (interestUnit && /Venue-native|وحدة المنصة/.test(interestUnit.textContent)) interestUnit.textContent = ar ? "وحدات العقود لدى المنصة" : "Venue-native contract units";
    const indexPrice = byId("index-price");
    if (indexPrice && /Index: —|المؤشر: —/.test(indexPrice.textContent)) indexPrice.textContent = ar ? "المؤشر: —" : "Index: —";
    const orderbookStatus = byId("orderbook-status");
    if (orderbookStatus && /Order-book snapshot not loaded|لم يتم تحميل لقطة دفتر الأوامر/.test(orderbookStatus.textContent)) orderbookStatus.textContent = ar ? "لم يتم تحميل لقطة دفتر الأوامر بعد." : "Order-book snapshot not loaded.";
    const spread = byId("book-spread");
    if (spread && /Spread: —|الفارق: —/.test(spread.textContent)) spread.textContent = ar ? "الفارق: —" : "Spread: —";
    derivatives.querySelector(".eyebrow").textContent = ar ? "مراكز سوق العقود الدائمة" : "PERPETUAL MARKET POSITIONING";
    derivatives.querySelector("h3").textContent = ar ? "استخبارات المشتقات" : "Derivatives Intelligence";
    derivatives.querySelectorAll(".derivatives-metrics .eyebrow").forEach((node, i) => node.textContent = (ar ? ["معدل التمويل", "الفائدة المفتوحة", "سعر العلامة / المؤشر"] : ["FUNDING RATE", "OPEN INTEREST", "MARK / INDEX"])[i]);
    derivatives.querySelector(".orderbook-block .eyebrow").textContent = ar ? "بنية السوق الدقيقة" : "MARKET MICROSTRUCTURE";
    derivatives.querySelector(".orderbook-block h3").textContent = ar ? "اختلال دفتر الأوامر" : "Order Book Imbalance";
    derivatives.querySelector(".data-caveat").textContent = ar ? "لقطات عامة فقط. لا تتضمن هذه البيانات أحداث التصفية أو مراكز حسابات المتداولين." : "Public snapshots only. Liquidation events and account-level positioning are not included in this feed.";
  }
}


function applyPlatformLanguage(lang) {
  const ar = lang === "ar";
  const setText = (selector, value) => {
    const node = document.querySelector(selector);
    if (node) node.textContent = value;
  };
  const setHTML = (selector, value) => {
    const node = document.querySelector(selector);
    if (node) node.innerHTML = value;
  };
  const labels = ar ? {
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(4)": "مختبر الاستراتيجيات",
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(5)": "مساحة المحترفين",
    "#strategy-lab .eyebrow": "التحقق التاريخي",
    "#backtest-title": "مختبر الاستراتيجيات · اختبار السوق الفوري",
    "#backtest-caption": "شموع تاريخية عامة من Binance · لا توجد أوامر حقيقية",
    "#backtest-description": "اختبر تقاطع EMA على شموع Binance Spot المكتملة. تُحسب الإشارة عند إغلاق الشمعة ويكون التنفيذ عند افتتاح الشمعة التالية، مع احتساب الرسوم والانزلاق السعري.",
    "#backtest-status": "لم يتم تشغيل اختبار تاريخي بعد.",
    "#live-opportunities .eyebrow": "سوق Binance الفوري · شموع مكتملة",
    "#live-opportunities-title": "فرص التداول المباشرة",
    "#opportunity-scan": "ابحث عن إشارات جديدة",
    "#opportunity-history-title": "سجل الإشارات",
    "#live-opportunities .data-caveat": "Binance Spot فقط · دون رافعة مالية · لا تُرسل أوامر إلى منصة التداول. إذا لامست شمعة واحدة وقف الخسارة والهدف معًا، يُسجّل وقف الخسارة أولًا.",
    "#professional-workspace .professional-workspace-heading h2": "مساحة المحترفين",
    "#professional-workspace .professional-workspace-heading p": "مساحة موحدة لمتابعة السوق والماسح متعدد الأصول والمشتقات ودفتر الأوامر والتنبيهات.",
    "#professional-workspace .workspace-back-button span": "العودة إلى لوحة التحكم",
    "#professional-workspace .workspace-live-indicator": "مصادر البيانات متصلة",
    ".pair-search-field input": "ابحث باسم العملة أو الرمز",
    "#asset-back": "العودة إلى سوق العملات",
    "footer.disclaimer": "تحليل تعليمي فقط، وليس نصيحة استثمارية. التقييمات مبنية على توافق المؤشرات الفنية ولا تمثل احتمالات للربح. لا توجد نتائج مضمونة."
  } : {
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(4)": "Strategy Lab",
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(5)": "Professional Workspace",
    "#strategy-lab .eyebrow": "HISTORICAL VALIDATION",
    "#backtest-title": "Strategy Lab · Spot Backtest",
    "#backtest-caption": "Binance public historical candles · No live orders",
    "#backtest-description": "Test a transparent EMA crossover against completed Binance Spot candles. Signals are evaluated at candle close and filled at the next candle open, with fees and slippage included.",
    "#backtest-status": "No backtest has been run yet.",
    "#live-opportunities .eyebrow": "BINANCE SPOT · COMPLETED CANDLES",
    "#live-opportunities-title": "Live Spot Opportunities",
    "#opportunity-scan": "Scan for new signals",
    "#opportunity-history-title": "Signal history",
    "#live-opportunities .data-caveat": "Binance Spot only · No leverage · No orders are sent to an exchange. If one candle touches both stop and target, the tracker records the stop first.",
    "#professional-workspace .professional-workspace-heading h2": "Professional Workspace",
    "#professional-workspace .professional-workspace-heading p": "One workspace for market breadth, multi-asset scanning, derivatives, order-book context and alerts.",
    "#professional-workspace .workspace-back-button span": "Back to dashboard",
    "#professional-workspace .workspace-live-indicator": "DATA CONNECTED",
    "footer.disclaimer": "Educational analysis only — not investment advice. Scores represent rule-based technical confluence, not probabilities of profit. No outcome is guaranteed."
  };
  Object.entries(labels).forEach(([selector, value]) => {
    if (selector === ".pair-search-field input") {
      const node = document.querySelector(selector);
      if (node) node.placeholder = value;
    } else if (selector === "#professional-workspace .workspace-live-indicator") {
      const node = document.querySelector(selector);
      if (node) node.innerHTML = `<i></i>${value}`;
    } else if (selector.startsWith(".main-nav")) {
      const node = document.querySelector(selector);
      if (node) node.lastChild.textContent = " " + value;
    } else {
      setText(selector, value);
    }
  });
  const liveHeaders = document.querySelectorAll("#live-opportunities thead th");
  const liveAr = ["الزوج", "الدخول", "وقف الخسارة", "الهدف", "السعر الحالي", "الحالة"];
  const liveEn = ["PAIR", "ENTRY", "STOP", "TARGET", "LAST PRICE", "STATUS"];
  liveHeaders.forEach((node, i) => { node.textContent = (ar ? liveAr : liveEn)[i] || node.textContent; });
  const historyHeaders = document.querySelectorAll("#opportunity-history-title + .table-wrap thead th");
  const historyAr = ["الزوج", "تاريخ الإنشاء", "الدخول", "الخروج", "النتيجة"];
  const historyEn = ["PAIR", "CREATED", "ENTRY", "EXIT", "RESULT"];
  historyHeaders.forEach((node, i) => { node.textContent = (ar ? historyAr : historyEn)[i] || node.textContent; });
  const navLive = document.querySelector('.main-nav[aria-label="Main navigation"] .nav-link[href="#live-opportunities"]');
  if (navLive) navLive.lastChild.textContent = ar ? " فرص التداول المباشرة" : " Live Opportunities";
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
  applyAlertLanguage(lang);
  applyGlobalMarketLanguage(lang);
  applyIntelligenceLanguage(lang);
  applyPlatformLanguage(lang);
  applyBacktestLanguage(lang);
  const symbolSelect = byId("symbol");
  if (symbolSelect) renderCoinPicker(pairPickerOptions, symbolSelect.value);
  if (byId("strategy-cards")) renderStrategyAnalysis(latestStrategyAnalysis);
}

applyLanguage(currentLanguage);
loadTradingPairs();
byId("strategy")?.addEventListener("change", () => {
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
});
byId("backtest-run")?.addEventListener("click", runHistoricalBacktest);

byId("add-alert")?.addEventListener("click", createSmartAlert);
byId("alerts-list")?.addEventListener("click", handleAlertAction);
byId("alert-type")?.addEventListener("change", updateAlertValueField);
byId("clear-alerts")?.addEventListener("click", () => {
  if (!smartAlerts.length) return;
  smartAlerts = [];
  saveAlerts();
  renderAlerts();
});

languageButton.addEventListener("click", () => {
  applyLanguage(currentLanguage === "en" ? "ar" : "en");
  const bias = byId("bias");
  const chartState = byId("chart-state");
  if (bias) bias.textContent = message("Awaiting analysis");
  if (chartState) chartState.textContent = message("Candlestick chart");
  if (byId("chart")) analyzeMarket();
  if (byId("scanner")) refreshScanner();
});


/* Professional terminal navigation and section awareness. */
(() => {
  const links = Array.from(document.querySelectorAll(".nav-link[href^='#']"));
  const targets = links.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  if (!("IntersectionObserver" in window) || !targets.length) return;
  const observer = new IntersectionObserver((entries) => {
    const visible = entries.filter((entry) => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (!visible) return;
    links.forEach((link) => link.classList.toggle("active", link.getAttribute("href") === `#${visible.target.id}`));
  }, { rootMargin: "-18% 0px -68% 0px", threshold: [0, 0.15, 0.35, 0.6] });
  targets.forEach((target) => observer.observe(target));
})();


/* Keep the workspace module rail synchronized with the visible module. */
(() => {
  const rail = document.querySelector(".workspace-quick-nav");
  if (!rail || !("IntersectionObserver" in window)) return;
  const links = Array.from(rail.querySelectorAll("a[href^='#']"));
  const targets = links.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  const observer = new IntersectionObserver((entries) => {
    const visible = entries.filter((entry) => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (!visible) return;
    links.forEach((link) => link.classList.toggle("active", link.hash === `#${visible.target.id}`));
  }, { rootMargin: "-18% 0px -68% 0px", threshold: [0, 0.15, 0.35, 0.6] });
  targets.forEach((target) => observer.observe(target));
})();


// Live Binance Spot opportunity tracker. History is never filtered by outcome.
async function refreshLiveOpportunities() {
  const liveRoot = byId("opportunity-live-list");
  const historyRoot = byId("opportunity-history-list");
  const status = byId("opportunity-status");
  if (!liveRoot || !historyRoot || !status) return;
  const ar = currentLanguage === "ar";
  try {
    const [live, history] = await Promise.all([
      fetchJson(apiUrl("/api/opportunities/live")),
      fetchJson(apiUrl("/api/opportunities/history?limit=100"))
    ]);
    const liveItems = Array.isArray(live.items) ? live.items : [];
    const historyItems = Array.isArray(history.items) ? history.items : [];
    liveRoot.replaceChildren();
    if (!liveItems.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 6;
      cell.className = "muted";
      cell.textContent = ar ? "لا توجد إشارات مفتوحة حاليًا." : "No open signals at the moment.";
      row.append(cell); liveRoot.append(row);
    } else {
      liveItems.forEach(item => {
        const row = document.createElement("tr");
        [item.symbol, format(item.entry_price), format(item.stop_price), format(item.target_price), format(item.last_price),
          ar ? "مفتوحة" : "OPEN"].forEach(value => {
          const cell = document.createElement("td"); cell.textContent = value; row.append(cell);
        });
        liveRoot.append(row);
      });
    }
    historyRoot.replaceChildren();
    if (!historyItems.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.className = "muted";
      cell.textContent = ar ? "لم تُسجل إشارات بعد." : "No signals recorded yet.";
      row.append(cell); historyRoot.append(row);
    } else {
      historyItems.forEach(item => {
        const row = document.createElement("tr");
        const created = item.created_at ? new Date(item.created_at).toLocaleString() : "—";
        const exit = item.exit_price == null ? "—" : format(item.exit_price);
        const result = item.outcome === "win" ? (ar ? "هدف محقق" : "TARGET HIT")
          : item.outcome === "loss" ? (ar ? "وقف خسارة" : "STOPPED")
          : (ar ? "مفتوحة" : "OPEN");
        [item.symbol, created, format(item.entry_price), exit, result].forEach(value => {
          const cell = document.createElement("td"); cell.textContent = value; row.append(cell);
        });
        historyRoot.append(row);
      });
    }
    status.textContent = ar
      ? `مفتوحة: ${liveItems.length} · إجمالي السجل: ${historyItems.length} · يتم تحديث الإشارات المفتوحة كل دقيقة.`
      : `Open: ${liveItems.length} · Ledger records: ${historyItems.length} · Open signals refresh every minute.`;
  } catch (error) {
    status.textContent = ar ? "تعذر تحديث سجل الفرص؛ ستظل النتائج المحفوظة كما هي." : "Could not refresh opportunities. Previously saved records remain unchanged.";
  }
}

async function scanLiveOpportunities() {
  const button = byId("opportunity-scan");
  const status = byId("opportunity-status");
  if (!button || !status) return;
  const ar = currentLanguage === "ar";
  button.disabled = true;
  status.textContent = ar ? "جارٍ فحص شموع Binance Spot المكتملة…" : "Scanning completed Binance Spot candles…";
  try {
    const response = await fetch(apiUrl("/api/opportunities/scan?interval=1h"), {
      method: "POST", headers: { Accept: "application/json" }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.detail || "Scan failed");
    status.textContent = ar
      ? `إشارات جديدة: ${payload.created_count} · لم تتكرر الإشارات القديمة. جارٍ تحديث السجل…`
      : `New signals: ${payload.created_count} · Existing signals were not duplicated. Refreshing ledger…`;
    await refreshLiveOpportunities();
  } catch (error) {
    status.textContent = ar ? "فشل الفحص حاليًا؛ لم يتم تسجيل نتائج غير مؤكدة." : "Scan failed. No unverified outcomes were recorded.";
  } finally {
    button.disabled = false;
  }
}

const opportunityScanButton = byId("opportunity-scan");
if (opportunityScanButton) opportunityScanButton.addEventListener("click", scanLiveOpportunities);
if (byId("opportunity-live-list") && byId("opportunity-history-list")) {
  refreshLiveOpportunities();
  window.setInterval(refreshLiveOpportunities, 60000);
}

/* Accessible mobile navigation drawer; anchor targets and page logic remain intact. */
(() => {
 const sidebar=byId("primary-sidebar"),toggle=byId("mobile-nav-toggle"),backdrop=byId("sidebar-backdrop");
 if(!sidebar||!toggle||!backdrop)return;
 const close=()=>{sidebar.classList.remove("mobile-open");document.body.classList.remove("nav-drawer-open");toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-label",currentLanguage==="ar"?"فتح القائمة":"Open navigation");backdrop.hidden=true;};
 const open=()=>{sidebar.classList.add("mobile-open");document.body.classList.add("nav-drawer-open");toggle.setAttribute("aria-expanded","true");toggle.setAttribute("aria-label",currentLanguage==="ar"?"إغلاق القائمة":"Close navigation");backdrop.hidden=false;};
 toggle.addEventListener("click",()=>sidebar.classList.contains("mobile-open")?close():open());
 backdrop.addEventListener("click",close);
 sidebar.querySelectorAll(".nav-link").forEach(link=>link.addEventListener("click",close));
 document.addEventListener("keydown",event=>{if(event.key==="Escape")close();});
 window.addEventListener("resize",()=>{if(window.innerWidth>900)close();});
})();
