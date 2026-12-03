"use strict";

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
  button.textContent = loading ? "Loading…" : label;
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
    byId("chart-state").textContent = "Chart library unavailable";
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
    setStatus("Enter a trading pair, for example BTCUSDT.", true);
    return;
  }
  setLoading(button, true, "Analyze market");
  setStatus("Loading market data…");
  try {
    const query = new URLSearchParams({ symbol, interval: byId("interval").value, market: byId("market").value });
    const data = await fetchJson(`/api/analyze?${query}`);
    byId("pair").textContent = data.symbol;
    byId("price").textContent = format(data.indicators.price);
    byId("score").textContent = `${data.score}/100`;
    byId("bias").textContent = data.bias;
    byId("bias").className = `score-bias ${data.bias.toLowerCase()}`;
    byId("risk").textContent = data.risk;
    byId("explain").textContent = data.explanation;

    const indicators = byId("indicators");
    indicators.replaceChildren();
    Object.entries(data.indicators).forEach(([key, value]) => addDefinitionRow(indicators, key.replaceAll("_", " ").toUpperCase(), value));

    const levels = byId("levels");
    levels.replaceChildren();
    addDefinitionRow(levels, "Support", data.support);
    addDefinitionRow(levels, "Resistance", data.resistance);
    addDefinitionRow(levels, "Upside reference", data.scenarios.upside_reference);
    addDefinitionRow(levels, "Downside reference", data.scenarios.downside_reference);

    const reasons = byId("reasons");
    reasons.replaceChildren();
    data.reasons.forEach((reason) => {
      const item = document.createElement("li");
      item.textContent = reason;
      reasons.append(item);
    });
    if (!data.reasons.length) {
      const item = document.createElement("li");
      item.textContent = "No indicator signals were available for this candle set.";
      reasons.append(item);
    }

    if (candleSeries) {
      candleSeries.setData(data.candles);
      chart.timeScale().fitContent();
      byId("chart-state").textContent = `${data.symbol} · ${data.interval}`;
    }
    setStatus(`Analysis updated for ${data.symbol}.`);
  } catch (error) {
    setStatus(error.message || "Unable to analyze this market.", true);
  } finally {
    setLoading(button, false, "Analyze market");
  }
}

async function refreshScanner() {
  const button = byId("scan");
  setLoading(button, true, "Refreshing…");
  byId("scanner-status").textContent = "Scanning selected markets…";
  try {
    const query = new URLSearchParams({ interval: byId("interval").value, market: byId("market").value, limit: "12" });
    const data = await fetchJson(`/api/scan?${query}`);
    const body = byId("scanner");
    body.replaceChildren();
    data.items.forEach((item) => {
      const row = document.createElement("tr");
      [item.symbol, item.bias, `${item.score}/100`, item.risk].forEach((value) => {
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
      cell.textContent = "No market data could be loaded. Try again shortly.";
      row.append(cell);
      body.append(row);
    }
    byId("scanner-status").textContent = `${data.successful} of ${data.requested} markets loaded · ${data.failed} unavailable.`;
  } catch (error) {
    byId("scanner-status").textContent = error.message || "Scanner unavailable.";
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
