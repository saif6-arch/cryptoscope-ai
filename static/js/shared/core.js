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


// Share concurrent requests for the same endpoint; failed requests remain retryable.
const fetchJsonOriginal = fetchJson;
const fetchJsonInFlight = new Map();
fetchJson = async function(url) {
  const key = String(url);
  if (fetchJsonInFlight.has(key)) return fetchJsonInFlight.get(key);
  const pending = fetchJsonOriginal(url);
  fetchJsonInFlight.set(key, pending);
  try { return await pending; }
  finally { if (fetchJsonInFlight.get(key) === pending) fetchJsonInFlight.delete(key); }
};
