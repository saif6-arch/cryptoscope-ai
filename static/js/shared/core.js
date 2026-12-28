"use strict";

const API_BASE = (window.CRYPTOSCOPE_API_BASE || "").replace(/\/+$/, "");
const apiUrl = (path) => `${API_BASE}${path}`;

const byId = (id) => document.getElementById(id);
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const format = (value) => value == null || !Number.isFinite(Number(value)) ? "—" : numberFormat.format(Number(value));
function formatIndicator(value, assetPrice) {
  const number = Number(value);
  if (value == null || !Number.isFinite(number)) return "—";
  const reference = Math.abs(Number(assetPrice));
  const maximumFractionDigits = reference >= 1000 ? 2 : reference >= 1 ? 3 : 4;
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits }).format(number);
}
function setLtrText(node, value) { if (!node) return; node.dir = "ltr"; node.classList.add("numeric-ltr"); node.style.unicodeBidi = "isolate"; node.textContent = value == null ? "—" : String(value); }
function updateMarketStatus(bias) {
  const node = byId("market-status");
  if (!node) return;
  window.__CRYPTOSCOPE_MARKET_BIAS = bias || null;
  const ar = typeof currentLanguage !== "undefined" && currentLanguage === "ar";
  const key = String(bias || "").toLowerCase();
  const state = key === "bullish" ? "positive" : key === "bearish" ? "negative" : key === "neutral" ? "neutral" : "waiting";
  const labels = ar
    ? { bullish: "حالة السوق: صاعد", bearish: "حالة السوق: هابط", neutral: "حالة السوق: محايد" }
    : { bullish: "Market state: Bullish", bearish: "Market state: Bearish", neutral: "Market state: Neutral" };
  const dot = document.createElement("span");
  dot.className = "status-dot";
  node.replaceChildren(dot, document.createTextNode(labels[key] || (ar ? "حالة السوق: بانتظار التحليل" : "Market state: Awaiting analysis")));
  node.classList.remove("is-positive", "is-negative", "is-neutral");
  if (state !== "waiting") node.classList.add(`is-${state}`);
  node.dir = "auto";
}
function setMixedText(node, value) {
  if (!node) return;
  const source = String(value ?? "");
  const pattern = /[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:%|\/\d+|[A-Za-z]{1,4})?/g;
  node.replaceChildren();
  let cursor = 0, match;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > cursor) node.append(document.createTextNode(source.slice(cursor, match.index)));
    const number = document.createElement("span");
    number.className = "numeric-ltr";
    number.dir = "ltr";
    number.textContent = match[0];
    node.append(number);
    cursor = pattern.lastIndex;
  }
  if (cursor < source.length) node.append(document.createTextNode(source.slice(cursor)));
  node.dir = "auto";
}
let chart;
let candleSeries;
let ema20Series;
let ema50Series;
let resizeObserver;
let fallbackCanvas, fallbackCandles = [], fallbackEMA20 = [], fallbackEMA50 = [];
let fallbackEMA20Visible = true, fallbackEMA50Visible = true;
function drawFallbackChart() {
  if (!fallbackCanvas) return;
  const el=byId("chart"), w=Math.max(320,el.clientWidth||320), h=Math.max(240,el.clientHeight||370);
  const dpr=Math.max(1,window.devicePixelRatio||1);
  fallbackCanvas.width=Math.round(w*dpr); fallbackCanvas.height=Math.round(h*dpr);
  fallbackCanvas.style.width=w+"px"; fallbackCanvas.style.height=h+"px";
  const x=fallbackCanvas.getContext("2d"); x.setTransform(dpr,0,0,dpr,0,0); x.clearRect(0,0,w,h);
  x.fillStyle="#101010";x.fillRect(0,0,w,h);
  const data=fallbackCandles.slice(-100);
  if(!data.length){x.fillStyle="#A6A19A";x.font="12px sans-serif";x.fillText(message("Waiting for market data…"),16,28);return;}
  const vals=[...data.map(v=>+v.low),...data.map(v=>+v.high)],lo=Math.min(...vals),hi=Math.max(...vals),span=Math.max(hi-lo,Math.abs(hi)*.001,1e-8);
  const top=18,bottom=h-28,left=12,right=w-76,y=v=>bottom-((+v-(lo-span*.06))/(span*1.12))*(bottom-top);
  x.strokeStyle="#34302A";x.fillStyle="#A6A19A";x.font="10px sans-serif";
  for(let i=0;i<=4;i++){const gy=top+(bottom-top)*i/4;x.beginPath();x.moveTo(left,gy);x.lineTo(right,gy);x.stroke();x.fillText(format(hi+span*.06-span*1.12*i/4),right+7,gy+3);}
  const slot=(right-left)/data.length,bw=Math.max(2,Math.min(9,slot*.62));
  data.forEach((v,i)=>{const px=left+slot*(i+.5),up=+v.close>=+v.open,col=up?"#26A69A":"#EF5350";x.strokeStyle=col;x.fillStyle=col;x.beginPath();x.moveTo(px,y(v.high));x.lineTo(px,y(v.low));x.stroke();const a=y(v.open),b=y(v.close);x.fillRect(px-bw/2,Math.min(a,b),bw,Math.max(1,Math.abs(b-a)));});
  const line=(points,color,visible)=>{if(!visible||!points.length)return;const map=new Map(points.map(v=>[String(v.time),+v.value]));x.strokeStyle=color;x.lineWidth=1.7;x.beginPath();let started=false;data.forEach((v,i)=>{const val=map.get(String(v.time));if(!Number.isFinite(val))return;const px=left+slot*(i+.5),py=y(val);if(!started){x.moveTo(px,py);started=true;}else x.lineTo(px,py);});if(started)x.stroke();};
  line(fallbackEMA20,"#2962FF",fallbackEMA20Visible);line(fallbackEMA50,"#FF6D00",fallbackEMA50Visible);
}

function setStatus(message, isError = false) {
  const element = byId("error");
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function setLoading(button, loading, label) {
  button.disabled = loading;
  button.textContent = loading ? message(label === "Refreshing…" ? "Refreshing…" : "Loading…") : message(label);
}

function addDefinitionRow(list, label, value, referencePrice) {
  const row = document.createElement("div");
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  const numeric = document.createElement("span");
  numeric.className = "numeric-ltr";
  numeric.dir = "ltr";
  numeric.textContent = formatIndicator(value, referencePrice);
  term.textContent = label;
  detail.append(numeric);
  row.append(term, detail);
  list.append(row);
}

function initChart() {
  const element = byId("chart");
  if (!window.LightweightCharts) {
    element.replaceChildren(); fallbackCanvas=document.createElement("canvas");
    fallbackCanvas.className="chart-fallback-canvas";fallbackCanvas.setAttribute("role","img");
    fallbackCanvas.setAttribute("aria-label","Candlestick price chart");fallbackCanvas.style.display="block";element.append(fallbackCanvas);
    candleSeries={setData(data){fallbackCandles=Array.isArray(data)?data:[];drawFallbackChart();}};
    ema20Series={setData(data){fallbackEMA20=Array.isArray(data)?data:[];drawFallbackChart();},applyOptions(o){if(typeof o.visible==="boolean")fallbackEMA20Visible=o.visible;drawFallbackChart();}};
    ema50Series={setData(data){fallbackEMA50=Array.isArray(data)?data:[];drawFallbackChart();},applyOptions(o){if(typeof o.visible==="boolean")fallbackEMA50Visible=o.visible;drawFallbackChart();}};
    chart={timeScale(){return{setVisibleLogicalRange(){drawFallbackChart();},fitContent(){drawFallbackChart();}};},applyOptions(){drawFallbackChart();}};
    byId("chart-state").textContent=message("Built-in chart mode");
    if("ResizeObserver" in window){resizeObserver=new ResizeObserver(drawFallbackChart);resizeObserver.observe(element);}else window.addEventListener("resize",drawFallbackChart);
    drawFallbackChart();return;
  }
  chart = window.LightweightCharts.createChart(element, {
    width: element.clientWidth,
    height: element.clientHeight,
    layout: { background: { color: "#101010" }, textColor: "#D0CCC4" },
    grid: { vertLines: { color: "#28231A" }, horzLines: { color: "#28231A" } },
    rightPriceScale: { borderColor: "#574526" },
    timeScale: { borderColor: "#574526", timeVisible: true },
  });
  candleSeries = chart.addCandlestickSeries({
    upColor: "#26A69A", downColor: "#EF5350",
    wickUpColor: "#26A69A", wickDownColor: "#EF5350",
    borderVisible: false,
  });
  ema20Series = chart.addLineSeries({
    color: "#2962FF",
    lineWidth: 2,
    crosshairMarkerVisible: false,
    lastValueVisible: true,
    priceLineVisible: false,
  });
  ema50Series = chart.addLineSeries({
    color: "#FF6D00",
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


function renderSourceProvenance(payload) {
  if (!payload || typeof payload !== "object" || typeof payload.source_used !== "string" || !payload.source_used.trim()) return payload;
  const source = payload.source_used.trim().toUpperCase();
  const fallback = payload.is_fallback === true;
  // Keep legacy consumers accurate while making source_used authoritative.
  payload.exchange = payload.source_used;
  let badge = document.querySelector("[data-source-provenance]");
  if (!badge) {
    const host = document.querySelector(".topbar-right") || document.querySelector(".topbar");
    if (!host) return payload;
    badge = document.createElement("span");
    badge.dataset.sourceProvenance = "true";
    badge.className = "market-status source-provenance";
    badge.setAttribute("role", "status");
    host.append(badge);
  }
  badge.replaceChildren(document.createTextNode(source));
  badge.classList.toggle("is-fallback", fallback);
  if (fallback) {
    const note = document.createElement("span");
    note.className = "source-fallback-label";
    note.textContent = typeof currentLanguage !== "undefined" && currentLanguage === "ar" ? " · بديل" : " · Fallback";
    badge.append(note);
  }
  badge.title = fallback
    ? (typeof currentLanguage !== "undefined" && currentLanguage === "ar" ? "تم استخدام مصدر بديل بعد تعذر المصدر الأساسي." : "A fallback source was used after the primary source was unavailable.")
    : source;
  return payload;
}

function enforcePrimaryExchange() {
  const select = byId("exchange");
  if (!select) return;
  const binance = [...select.options].find(option => option.value === "binance");
  if (!binance) return;
  select.replaceChildren(binance);
  select.value = "binance";
}
document.addEventListener("DOMContentLoaded", enforcePrimaryExchange);
enforcePrimaryExchange();


function buildSnapshotMetadata(payload, requestUrl) {
  const params = new URL(requestUrl, window.location.href).searchParams;
  const metadata = {
    source_used: typeof payload?.source_used === "string" && payload.source_used.trim() ? payload.source_used.trim().toUpperCase() : null,
    is_fallback: payload?.is_fallback === true,
    fetched_at: payload?.fetched_at ?? null,
    timeframe: payload?.timeframe ?? payload?.interval ?? params.get("timeframe") ?? params.get("interval") ?? byId("interval")?.value ?? null,
    market: payload?.market ?? params.get("market") ?? byId("market")?.value ?? null,
    received_at: new Date().toISOString()
  };
  window.__CRYPTOSCOPE_SNAPSHOT__ = Object.freeze({ ...metadata });
  if (payload && typeof payload === "object" && !Array.isArray(payload)) payload.snapshot_metadata = window.__CRYPTOSCOPE_SNAPSHOT__;
  renderSnapshotMetadata(window.__CRYPTOSCOPE_SNAPSHOT__);
  return metadata;
}

function renderSnapshotMetadata(metadata) {
  const host = document.querySelector(".topbar-right") || document.querySelector(".topbar");
  if (!host || !metadata) return;
  let node = document.querySelector("[data-snapshot-metadata]");
  if (!node) {
    node = document.createElement("span");
    node.dataset.snapshotMetadata = "true";
    node.className = "market-status snapshot-metadata";
    node.setAttribute("role", "status");
    host.append(node);
  }
  const ar = typeof currentLanguage !== "undefined" && currentLanguage === "ar";
  const parsed = metadata.fetched_at == null ? null : new Date(
    typeof metadata.fetched_at === "number" && metadata.fetched_at < 1e12 ? metadata.fetched_at * 1000 : metadata.fetched_at
  );
  const timeLabel = parsed && Number.isFinite(parsed.getTime())
    ? parsed.toLocaleTimeString(ar ? "ar-EG" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : (ar ? "وقت الاستلام المحلي" : "client received");
  const source = metadata.source_used || (ar ? "المصدر غير محدد" : "Source unavailable");
  const fallback = metadata.is_fallback ? (ar ? " · بديل" : " · Fallback") : "";
  node.textContent = `${source}${fallback} · ${String(metadata.market || "—").toUpperCase()} · ${String(metadata.timeframe || "—").toUpperCase()} · ${timeLabel}`;
  node.classList.toggle("is-fallback", metadata.is_fallback);
  node.title = [
    `source_used: ${metadata.source_used || "unavailable"}`,
    `is_fallback: ${metadata.is_fallback}`,
    `fetched_at: ${metadata.fetched_at || "unavailable"}`,
    `timeframe: ${metadata.timeframe || "unavailable"}`,
    `market: ${metadata.market || "unavailable"}`,
    `received_at: ${metadata.received_at}`
  ].join("\\n");

  const selector = "article.panel.metric-card, article.panel.chart-panel, article.panel.section-panel";
  document.querySelectorAll(selector).forEach(card => {
    let stamp = card.querySelector(":scope > [data-snapshot-card-metadata]");
    if (!stamp) {
      stamp = document.createElement("small");
      stamp.dataset.snapshotCardMetadata = "true";
      stamp.className = "snapshot-card-metadata";
      stamp.style.cssText = "display:block;margin-top:10px;padding-top:7px;border-top:1px solid rgba(214,168,75,.14);color:var(--muted,#A6A19A);font-size:10px;line-height:1.4;direction:ltr;text-align:left;unicode-bidi:isolate";
      card.append(stamp);
    }
    stamp.textContent = node.textContent;
    stamp.title = node.title;
  });
}


function renderUnifiedDataState(payload) {
  const ar = typeof currentLanguage !== "undefined" && currentLanguage === "ar";
  const host = document.querySelector(".topbar-right") || document.querySelector(".topbar");
  if (!host) return;
  let state = document.querySelector("[data-unified-data-state]");
  if (!state) {
    state = document.createElement("span");
    state.dataset.unifiedDataState = "true";
    state.className = "market-status unified-data-state";
    state.setAttribute("role", "status");
    host.append(state);
  }
  const partialFlag = payload?.is_partial === true || payload?.partial === true ||
    payload?.data_quality?.is_partial === true || payload?.quality?.is_partial === true;
  const timestampFiltered = [
    payload?.timestamp_filtered,
    payload?.timestamp_filtered_count,
    payload?.filtered_by_timestamp,
    payload?.excluded_by_timestamp,
    payload?.data_quality?.timestamp_filtered,
    payload?.data_quality?.timestamp_filtered_count,
    payload?.quality?.timestamp_filtered
  ].some(value => value === true || (typeof value === "number" && value > 0));
  const partial = partialFlag || timestampFiltered;
  state.hidden = !partial;
  state.textContent = partial
    ? (ar ? "بيانات جزئية · رموز مستبعدة بسبب الطابع الزمني" : "PARTIAL · timestamp-filtered symbols")
    : "";
  state.classList.toggle("is-partial", partial);
  state.title = partial
    ? (ar ? "قد لا تشمل النتائج كل الرموز؛ تم استبعاد رموز بسبب قيود أو عدم اتساق الطوابع الزمنية." : "Results may exclude symbols filtered because of timestamp constraints or inconsistency.")
    : "";
}

function setUnifiedConnectionState(reconnecting) {
  const host = document.querySelector(".topbar-right") || document.querySelector(".topbar");
  if (!host) return;
  let state = document.querySelector("[data-unified-connection-state]");
  if (!state) {
    state = document.createElement("span");
    state.dataset.unifiedConnectionState = "true";
    state.className = "market-status connection-state";
    state.setAttribute("role", "status");
    host.append(state);
  }
  state.hidden = !reconnecting;
  state.textContent = reconnecting
    ? (typeof currentLanguage !== "undefined" && currentLanguage === "ar" ? "جارٍ إعادة الاتصال…" : "Reconnecting…")
    : "";
  state.classList.toggle("is-reconnecting", reconnecting);
}

window.addEventListener("offline", () => setUnifiedConnectionState(true));
window.addEventListener("online", () => setUnifiedConnectionState(false));
if (typeof navigator !== "undefined" && navigator.onLine === false) setUnifiedConnectionState(true);

// Share concurrent requests for the same endpoint; failed requests remain retryable.
const fetchJsonOriginal = fetchJson;
const fetchJsonInFlight = new Map();
fetchJson = async function(url) {
  const key = String(url);
  if (fetchJsonInFlight.has(key)) return fetchJsonInFlight.get(key);
  const pending = fetchJsonOriginal(url);
  fetchJsonInFlight.set(key, pending);
  try {
    const payload = renderSourceProvenance(await pending);
    buildSnapshotMetadata(payload, key);
    renderUnifiedDataState(payload);
    setUnifiedConnectionState(false);
    return payload;
  } catch (error) {
    if (error instanceof TypeError || (typeof navigator !== "undefined" && navigator.onLine === false)) setUnifiedConnectionState(true);
    throw error;
  } finally {
    if (fetchJsonInFlight.get(key) === pending) fetchJsonInFlight.delete(key);
  }
};
