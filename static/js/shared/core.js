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
let ema200Series, bbUpperSeries, bbMiddleSeries, bbLowerSeries;
let rsiChart, rsiSeries;
let resizeObserver;
let fallbackCanvas, fallbackCandles = [], fallbackEMA20 = [], fallbackEMA50 = [];
let fallbackEMA20Visible = true, fallbackEMA50Visible = true;
function chartThemePalette(){const s=getComputedStyle(document.documentElement),r=(k,d)=>s.getPropertyValue(k).trim()||d;return{bg:r("--chart-bg","#050505"),text:r("--chart-text","#D0CCC4"),grid:r("--chart-grid","#34302A"),border:r("--chart-border","#574526"),up:r("--chart-up","#22c55e"),down:r("--chart-down","#ef4444"),ema20:r("--chart-ema20","#2962FF"),ema50:r("--chart-ema50","#FF6D00")};}
function applyChartTheme(){if(!chart)return;const p=chartThemePalette();if(fallbackCanvas){drawFallbackChart();return;}chart.applyOptions({layout:{background:{color:p.bg},textColor:p.text},grid:{vertLines:{color:p.grid},horzLines:{color:p.grid}},rightPriceScale:{borderColor:p.border},timeScale:{borderColor:p.border}});candleSeries?.applyOptions({upColor:p.up,downColor:p.down,wickUpColor:p.up,wickDownColor:p.down});ema20Series?.applyOptions({color:p.ema20});ema50Series?.applyOptions({color:p.ema50});}
document.addEventListener("cryptoscope:theme-change",applyChartTheme);
function drawFallbackChart() {
  if (!fallbackCanvas) return;
  const el=byId("chart"), w=Math.max(320,el.clientWidth||320), h=Math.max(240,el.clientHeight||370);
  const dpr=Math.max(1,window.devicePixelRatio||1);
  fallbackCanvas.width=Math.round(w*dpr); fallbackCanvas.height=Math.round(h*dpr);
  fallbackCanvas.style.width=w+"px"; fallbackCanvas.style.height=h+"px";
  const x=fallbackCanvas.getContext("2d"); x.setTransform(dpr,0,0,dpr,0,0); x.clearRect(0,0,w,h);
  const palette=chartThemePalette();x.fillStyle=palette.bg;x.fillRect(0,0,w,h);
  const data=fallbackCandles.slice(-100);
  if(!data.length){x.fillStyle=palette.text;x.font="12px sans-serif";x.fillText(message("Waiting for market data…"),16,28);return;}
  const vals=[...data.map(v=>+v.low),...data.map(v=>+v.high)],lo=Math.min(...vals),hi=Math.max(...vals),span=Math.max(hi-lo,Math.abs(hi)*.001,1e-8);
  const top=18,bottom=h-28,left=12,right=w-76,y=v=>bottom-((+v-(lo-span*.06))/(span*1.12))*(bottom-top);
  x.strokeStyle=palette.grid;x.fillStyle=palette.text;x.font="10px sans-serif";
  for(let i=0;i<=4;i++){const gy=top+(bottom-top)*i/4;x.beginPath();x.moveTo(left,gy);x.lineTo(right,gy);x.stroke();x.fillText(format(hi+span*.06-span*1.12*i/4),right+7,gy+3);}
  const slot=(right-left)/data.length,bw=Math.max(2,Math.min(9,slot*.62));
  data.forEach((v,i)=>{const px=left+slot*(i+.5),up=+v.close>=+v.open,col=up?palette.up:palette.down;x.strokeStyle=col;x.fillStyle=col;x.beginPath();x.moveTo(px,y(v.high));x.lineTo(px,y(v.low));x.stroke();const a=y(v.open),b=y(v.close);x.fillRect(px-bw/2,Math.min(a,b),bw,Math.max(1,Math.abs(b-a)));});
  const line=(points,color,visible)=>{if(!visible||!points.length)return;const map=new Map(points.map(v=>[String(v.time),+v.value]));x.strokeStyle=color;x.lineWidth=1.7;x.beginPath();let started=false;data.forEach((v,i)=>{const val=map.get(String(v.time));if(!Number.isFinite(val))return;const px=left+slot*(i+.5),py=y(val);if(!started){x.moveTo(px,py);started=true;}else x.lineTo(px,py);});if(started)x.stroke();};
  line(fallbackEMA20,palette.ema20,fallbackEMA20Visible);line(fallbackEMA50,palette.ema50,fallbackEMA50Visible);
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

function formatIndicatorValue(value) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  const magnitude = Math.abs(number);
  const digits = magnitude >= 100 ? 2 : magnitude >= 1 ? 3 : 4;
  return new Intl.NumberFormat(currentLanguage === "ar" ? "ar-EG" : undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
    useGrouping: true
  }).format(number);
}

function addDefinitionRow(list, label, value) {
  const row = document.createElement("div");
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  term.textContent = label;
  detail.textContent = formatIndicatorValue(value);
  row.append(term, detail);
  list.append(row);
}

function initChart() {
  const element = byId("chart");
  if (!window.LightweightCharts?.createChart) {
    element.replaceChildren(); fallbackCanvas=document.createElement("canvas");
    fallbackCanvas.className="chart-fallback-canvas";fallbackCanvas.setAttribute("role","img");
    fallbackCanvas.setAttribute("aria-label","Candlestick price chart");fallbackCanvas.style.display="block";element.append(fallbackCanvas);
    candleSeries={setData(data){fallbackCandles=Array.isArray(data)?data:[];drawFallbackChart();}};
    ema20Series={setData(data){fallbackEMA20=Array.isArray(data)?data:[];drawFallbackChart();},applyOptions(o){if(typeof o.visible==="boolean")fallbackEMA20Visible=o.visible;drawFallbackChart();}};
    ema50Series={setData(data){fallbackEMA50=Array.isArray(data)?data:[];drawFallbackChart();},applyOptions(o){if(typeof o.visible==="boolean")fallbackEMA50Visible=o.visible;drawFallbackChart();}};
    const noOpSeries={setData(){},applyOptions(){}};ema200Series=bbUpperSeries=bbMiddleSeries=bbLowerSeries=rsiSeries=noOpSeries;
    if(byId("rsi-chart"))byId("rsi-chart").hidden=true;
    chart={timeScale(){return{setVisibleLogicalRange(){drawFallbackChart();},fitContent(){drawFallbackChart();}};},applyOptions(){drawFallbackChart();}};
    byId("chart-state").textContent=message("Built-in chart mode");
    if("ResizeObserver" in window){resizeObserver=new ResizeObserver(drawFallbackChart);resizeObserver.observe(element);}else window.addEventListener("resize",drawFallbackChart);
    applyChartTheme();drawFallbackChart();return;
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
    upColor: "#22c55e", downColor: "#ef4444",
    wickUpColor: "#22c55e", wickDownColor: "#ef4444",
    borderVisible: false,
  });
  ema20Series = chart.addLineSeries({
    color: "#2962FF",
    lineWidth: 2,
    crosshairMarkerVisible: false,
    lastValueVisible: true,
    priceLineVisible: false,
  });
  ema50Series = chart.addLineSeries({color:"#FF6D00",lineWidth:2,crosshairMarkerVisible:false,lastValueVisible:true,priceLineVisible:false});
  ema200Series = chart.addLineSeries({color:"#D6A84B",lineWidth:2,crosshairMarkerVisible:false,lastValueVisible:true,priceLineVisible:false,visible:false});
  bbUpperSeries = chart.addLineSeries({color:"#8B9CF6",lineWidth:1,lineStyle:2,crosshairMarkerVisible:false,lastValueVisible:false,priceLineVisible:false,visible:false});
  bbMiddleSeries = chart.addLineSeries({color:"#8B9CF6",lineWidth:1,lineStyle:2,crosshairMarkerVisible:false,lastValueVisible:false,priceLineVisible:false,visible:false});
  bbLowerSeries = chart.addLineSeries({color:"#8B9CF6",lineWidth:1,lineStyle:2,crosshairMarkerVisible:false,lastValueVisible:false,priceLineVisible:false,visible:false});
  const rsiElement=byId("rsi-chart");if(rsiElement){rsiChart=window.LightweightCharts.createChart(rsiElement,{width:rsiElement.clientWidth,height:130,layout:{background:{color:"#101010"},textColor:"#D0CCC4"},grid:{vertLines:{color:"#28231A"},horzLines:{color:"#28231A"}},rightPriceScale:{borderColor:"#574526"},timeScale:{visible:false,borderColor:"#574526"}});rsiSeries=rsiChart.addLineSeries({color:"#A78BFA",lineWidth:2,priceLineVisible:false,lastValueVisible:true});rsiElement.hidden=true;}
  applyChartTheme();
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

function calculateBollinger(candles,period=20,multiplier=2){const upper=[],middle=[],lower=[];for(let i=period-1;i<candles.length;i++){const values=candles.slice(i-period+1,i+1).map(c=>Number(c.close)),mean=values.reduce((a,b)=>a+b,0)/period,variance=values.reduce((a,b)=>a+(b-mean)**2,0)/period,deviation=Math.sqrt(variance),time=candles[i].time;middle.push({time,value:mean});upper.push({time,value:mean+multiplier*deviation});lower.push({time,value:mean-multiplier*deviation});}return{upper,middle,lower};}
function calculateRSI(candles,period=14){if(!Array.isArray(candles)||candles.length<=period)return[];let gains=0,losses=0;for(let i=1;i<=period;i++){const d=Number(candles[i].close)-Number(candles[i-1].close);gains+=Math.max(0,d);losses+=Math.max(0,-d);}let avgGain=gains/period,avgLoss=losses/period;const value=()=>avgLoss===0?100:100-100/(1+avgGain/avgLoss),result=[{time:candles[period].time,value:value()}];for(let i=period+1;i<candles.length;i++){const d=Number(candles[i].close)-Number(candles[i-1].close);avgGain=(avgGain*(period-1)+Math.max(0,d))/period;avgLoss=(avgLoss*(period-1)+Math.max(0,-d))/period;result.push({time:candles[i].time,value:value()});}return result;}
function updateChartIndicators(candles){if(!ema20Series||!ema50Series)return;ema20Series.setData(calculateEMA(candles,20));ema50Series.setData(calculateEMA(candles,50));ema200Series?.setData(calculateEMA(candles,200));const bands=calculateBollinger(candles);bbUpperSeries?.setData(bands.upper);bbMiddleSeries?.setData(bands.middle);bbLowerSeries?.setData(bands.lower);rsiSeries?.setData(calculateRSI(candles,14));[["ema20-toggle",ema20Series],["ema50-toggle",ema50Series],["ema200-toggle",ema200Series],["bb-toggle",[bbUpperSeries,bbMiddleSeries,bbLowerSeries]]].forEach(([id,series])=>{const visible=!!byId(id)?.classList.contains("active");(Array.isArray(series)?series:[series]).forEach(item=>item?.applyOptions({visible}));});const rsiVisible=!!byId("rsi-toggle")?.classList.contains("active");if(byId("rsi-chart"))byId("rsi-chart").hidden=!rsiVisible;if(rsiVisible&&rsiChart){rsiChart.applyOptions({width:byId("rsi-chart").clientWidth});rsiChart.timeScale().fitContent();}}

async function fetchJson(url) {
  const retryableStatuses = new Set([502, 503, 520, 521, 522, 523, 524]);
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    const controller = new AbortController();
    const timeoutMs = url.includes("/api/market-universe") ? 30000 : 12000;
    const requestTimeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      response = await fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    } catch {
      window.clearTimeout(requestTimeout);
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
    window.clearTimeout(requestTimeout);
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
