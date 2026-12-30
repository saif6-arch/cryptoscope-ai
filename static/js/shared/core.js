"use strict";

const API_BASE = (window.CRYPTOSCOPE_API_BASE || "").replace(/\/+$/, "");
const apiUrl = (path) => `${API_BASE}${path}`;

const byId = (id) => document.getElementById(id);
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const format = (value) => value == null || !Number.isFinite(Number(value)) ? "—" : numberFormat.format(Number(value));
let chart;
let candleSeries;
let ema20Series;
let ema50Series;
let ema200Series, bbUpperSeries, bbMiddleSeries, bbLowerSeries;
let rsiChart, rsiSeries, indicatorSeries = {}, indicatorPaneSeries = {}, indicatorCandles = [];
const indicatorDefaults = {ema20:20,ema50:50,ema200:200,sma:20,rsi:14,bb:20,atr:14,adx:14};
function indicatorPeriod(key){const input=document.querySelector(`[data-period-for="${key}"]`);return Math.max(2,Math.min(500,Math.round(Number(input?.value)||indicatorDefaults[key]||14)));}
function indicatorParam(key,fallback){const n=Number(document.querySelector(`[data-param="${key}"]`)?.value);return Number.isFinite(n)&&n>0?n:fallback;}
function indicatorEnabled(key){return !!byId(`${key}-toggle`)?.classList.contains("active");}
function applyIndicatorVisibility(){const map={ema20:ema20Series,ema50:ema50Series,ema200:ema200Series,sma:indicatorSeries.sma,bb:[bbUpperSeries,bbMiddleSeries,bbLowerSeries]};Object.entries(map).forEach(([key,series])=>(Array.isArray(series)?series:[series]).forEach(s=>s?.applyOptions({visible:indicatorEnabled(key)})));let paneOn=false;for(const key of ["rsi","macd","atr","stochastic","adx"]){const visible=indicatorEnabled(key);(indicatorPaneSeries[key]||[]).forEach(s=>s?.applyOptions({visible}));if(rsiChart)rsiChart.priceScale(key).applyOptions({visible,scaleMargins:{top:0.08,bottom:0.08}});paneOn ||= visible;}if(byId("rsi-chart")){byId("rsi-chart").hidden=!paneOn;if(paneOn&&rsiChart){rsiChart.applyOptions({width:byId("rsi-chart").clientWidth});rsiChart.timeScale().fitContent();}}if(fallbackCanvas)drawFallbackStochasticPane();}
function initIndicatorControls(){const root=byId("chart-indicator-settings");if(!root||root.dataset.ready)return;root.dataset.ready="true";const menu=root.closest("details.chart-indicator-menu");if(menu&&!menu.dataset.dismissReady){menu.dataset.dismissReady="true";document.addEventListener("click",event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;});document.addEventListener("keydown",event=>{if(event.key==="Escape"&&menu.open){menu.open=false;menu.querySelector("summary")?.focus();}});}root.addEventListener("click",event=>{if(event.target.closest("[data-indicator-menu-close]")){if(menu)menu.open=false;return;}const button=event.target.closest("[data-indicator-toggle]");if(!button)return;button.classList.toggle("active");applyIndicatorVisibility();updateChartIndicators(indicatorCandles);});root.addEventListener("change",event=>{if(event.target.matches("input"))updateChartIndicators(indicatorCandles);});applyIndicatorVisibility();}
let resizeObserver;
let fallbackCanvas, fallbackCandles = [], fallbackEMA20 = [], fallbackEMA50 = [];
let fallbackEMA20Visible = true, fallbackEMA50Visible = true;
let fallbackStochasticCanvas, fallbackStochasticK = [], fallbackStochasticD = [], fallbackStochasticVisible = false;
function chartThemePalette(){const s=getComputedStyle(document.documentElement),r=(k,d)=>s.getPropertyValue(k).trim()||d;return{bg:r("--chart-bg","#050505"),text:r("--chart-text","#D0CCC4"),grid:r("--chart-grid","#34302A"),border:r("--chart-border","#574526"),up:r("--chart-up","#22c55e"),down:r("--chart-down","#ef4444"),ema20:r("--chart-ema20","#2962FF"),ema50:r("--chart-ema50","#FF6D00")};}
function applyChartTheme(){if(!chart)return;const p=chartThemePalette();if(fallbackCanvas){drawFallbackChart();return;}chart.applyOptions({layout:{background:{color:p.bg},textColor:p.text},grid:{vertLines:{color:p.grid},horzLines:{color:p.grid}},rightPriceScale:{borderColor:p.border},timeScale:{borderColor:p.border}});candleSeries?.applyOptions({upColor:p.up,downColor:p.down,wickUpColor:p.up,wickDownColor:p.down});ema20Series?.applyOptions({color:p.ema20});ema50Series?.applyOptions({color:p.ema50});}
document.addEventListener("cryptoscope:theme-change",applyChartTheme);
function drawFallbackStochasticPane() {
  const pane=byId("rsi-chart");
  if(!pane||pane.hidden||!fallbackCanvas||!fallbackStochasticVisible)return;
  if(!fallbackStochasticCanvas){
    fallbackStochasticCanvas=document.createElement("canvas");
    fallbackStochasticCanvas.className="chart-fallback-stochastic";
    fallbackStochasticCanvas.setAttribute("role","img");
    fallbackStochasticCanvas.setAttribute("aria-label","Stochastic oscillator with %K and %D lines");
    pane.replaceChildren(fallbackStochasticCanvas);
  }
  const w=Math.max(280,pane.clientWidth||280),h=Math.max(110,pane.clientHeight||130),dpr=Math.max(1,window.devicePixelRatio||1);
  fallbackStochasticCanvas.width=Math.round(w*dpr);fallbackStochasticCanvas.height=Math.round(h*dpr);
  fallbackStochasticCanvas.style.width=w+"px";fallbackStochasticCanvas.style.height=h+"px";
  const ctx=fallbackStochasticCanvas.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  const palette=chartThemePalette();ctx.fillStyle=palette.bg;ctx.fillRect(0,0,w,h);
  const candles=fallbackCandles.slice(-100),left=34,right=w-12,top=12,bottom=h-20;
  const y=v=>bottom-(Math.max(0,Math.min(100,+v))/100)*(bottom-top);
  ctx.font="10px sans-serif";ctx.textAlign="right";ctx.lineWidth=1;
  [20,50,80].forEach(v=>{const py=y(v);ctx.strokeStyle=palette.grid;ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(right,py);ctx.stroke();ctx.fillStyle=palette.text;ctx.fillText(String(v),left-7,py+3);});
  const draw=(points,color)=>{if(!points.length||!candles.length)return;const values=new Map(points.map(p=>[String(p.time),+p.value]));const slot=(right-left)/candles.length;ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.beginPath();let started=false;candles.forEach((c,i)=>{const value=values.get(String(c.time));if(!Number.isFinite(value))return;const px=left+slot*(i+.5),py=y(value);if(!started){ctx.moveTo(px,py);started=true;}else ctx.lineTo(px,py);});if(started)ctx.stroke();};
  draw(fallbackStochasticK,"#60A5FA");draw(fallbackStochasticD,"#F472B6");
  ctx.textAlign="left";ctx.fillStyle="#60A5FA";ctx.fillText("K",left+5,10);ctx.fillStyle="#F472B6";ctx.fillText("D",left+20,10);
}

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
  if (window.CryptoScopeNumericPolling?.isSilent?.()) return;
  const element = byId("error");
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function setLoading(button, loading, label) {
  if (window.CryptoScopeNumericPolling?.isSilent?.()) return;
  button.disabled = loading;
  button.textContent = loading ? message(label === "Refreshing…" ? "Refreshing…" : "Loading…") : message(label);
}

function formatIndicatorValue(value) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  const magnitude = Math.abs(number);
  const digits = magnitude >= 100 ? 2 : magnitude >= 1 ? 3 : 4;
  return new Intl.NumberFormat("en-US", {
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
  detail.dir = "ltr"; detail.style.unicodeBidi = "isolate";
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
    const noOpSeries={setData(){},applyOptions(){}};const stochasticSeries=(slot)=>({setData(data){if(slot===0)fallbackStochasticK=Array.isArray(data)?data:[];else fallbackStochasticD=Array.isArray(data)?data:[];drawFallbackStochasticPane();},applyOptions(options){if(typeof options.visible==="boolean")fallbackStochasticVisible=options.visible;drawFallbackStochasticPane();}});ema200Series=bbUpperSeries=bbMiddleSeries=bbLowerSeries=rsiSeries=noOpSeries;indicatorSeries={sma:noOpSeries};indicatorPaneSeries={rsi:[noOpSeries],macd:[noOpSeries,noOpSeries],atr:[noOpSeries],stochastic:[stochasticSeries(0),stochasticSeries(1)],adx:[noOpSeries]};
    if(byId("rsi-chart"))byId("rsi-chart").hidden=true;
    chart={timeScale(){return{setVisibleLogicalRange(){drawFallbackChart();},fitContent(){drawFallbackChart();}};},applyOptions(){drawFallbackChart();}};
    byId("chart-state").textContent=message("Built-in chart mode");
    if("ResizeObserver" in window){resizeObserver=new ResizeObserver(()=>{drawFallbackChart();drawFallbackStochasticPane();});resizeObserver.observe(element);}else window.addEventListener("resize",()=>{drawFallbackChart();drawFallbackStochasticPane();});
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
  const rsiElement=byId("rsi-chart");if(rsiElement){rsiChart=window.LightweightCharts.createChart(rsiElement,{width:rsiElement.clientWidth,height:170,layout:{background:{color:"#101010"},textColor:"#D0CCC4"},grid:{vertLines:{color:"#28231A"},horzLines:{color:"#28231A"}},rightPriceScale:{borderColor:"#574526"},timeScale:{visible:false,borderColor:"#574526"}});rsiSeries=rsiChart.addLineSeries({priceScaleId:"rsi",color:"#A78BFA",lineWidth:2,priceLineVisible:false,lastValueVisible:true,visible:false});indicatorPaneSeries={rsi:[rsiSeries],macd:[rsiChart.addLineSeries({priceScaleId:"macd",color:"#38BDF8",lineWidth:2,priceLineVisible:false,visible:false}),rsiChart.addLineSeries({priceScaleId:"macd",color:"#F59E0B",lineWidth:1,priceLineVisible:false,visible:false})],atr:[rsiChart.addLineSeries({priceScaleId:"atr",color:"#34D399",lineWidth:2,priceLineVisible:false,visible:false})],stochastic:[rsiChart.addLineSeries({priceScaleId:"stochastic",color:"#60A5FA",lineWidth:2,priceLineVisible:false,visible:false}),rsiChart.addLineSeries({priceScaleId:"stochastic",color:"#F472B6",lineWidth:1,priceLineVisible:false,visible:false})],adx:[rsiChart.addLineSeries({priceScaleId:"adx",color:"#FBBF24",lineWidth:2,priceLineVisible:false,visible:false})]};["rsi","macd","atr","stochastic","adx"].forEach(id=>rsiChart.priceScale(id).applyOptions({visible:false,scaleMargins:{top:0.08,bottom:0.08}}));let syncingPane=false;chart.timeScale().subscribeVisibleLogicalRangeChange(range=>{if(!range||syncingPane)return;syncingPane=true;rsiChart.timeScale().setVisibleLogicalRange(range);syncingPane=false;});rsiChart.timeScale().subscribeVisibleLogicalRangeChange(range=>{if(!range||syncingPane)return;syncingPane=true;chart.timeScale().setVisibleLogicalRange(range);syncingPane=false;});indicatorSeries.sma=chart.addLineSeries({color:"#22C55E",lineWidth:1.5,crosshairMarkerVisible:false,lastValueVisible:true,priceLineVisible:false,visible:false});rsiElement.hidden=true;}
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
function calculateSMA(candles,period){const out=[];for(let i=period-1;i<candles.length;i++){const w=candles.slice(i-period+1,i+1),v=w.reduce((s,c)=>s+Number(c.close),0)/period;if(Number.isFinite(v))out.push({time:candles[i].time,value:v});}return out;}
function calculateEMAValues(values,period){if(values.length<period)return[];let prev=values.slice(0,period).reduce((a,b)=>a+b,0)/period;const out=Array(period-1).fill(null);out.push(prev);const k=2/(period+1);for(let i=period;i<values.length;i++){prev+=(values[i]-prev)*k;out.push(prev);}return out;}
function calculateMACD(candles,fast=12,slow=26,signal=9){const closes=candles.map(c=>Number(c.close)),f=calculateEMAValues(closes,Math.min(fast,slow)),s=calculateEMAValues(closes,Math.max(fast,slow)),raw=closes.map((_,i)=>f[i]==null||s[i]==null?null:f[i]-s[i]),valid=raw.filter(v=>v!=null),sig=calculateEMAValues(valid,signal);let j=0;const macd=[],signalData=[];raw.forEach((v,i)=>{if(v==null)return;macd.push({time:candles[i].time,value:v});const sv=sig[j++];if(sv!=null)signalData.push({time:candles[i].time,value:sv});});return{macd,signal:signalData};}
function calculateATR(candles,period=14){const tr=candles.map((c,i)=>{const h=+c.high,l=+c.low,p=i?+candles[i-1].close:+c.close;return Math.max(h-l,Math.abs(h-p),Math.abs(l-p));});if(tr.length<period)return[];let avg=tr.slice(0,period).reduce((a,b)=>a+b,0)/period;const out=[{time:candles[period-1].time,value:avg}];for(let i=period;i<tr.length;i++){avg=(avg*(period-1)+tr[i])/period;out.push({time:candles[i].time,value:avg});}return out;}
function calculateStochastic(candles,kPeriod=14,dPeriod=3){const k=[];for(let i=kPeriod-1;i<candles.length;i++){const w=candles.slice(i-kPeriod+1,i+1),hi=Math.max(...w.map(c=>+c.high)),lo=Math.min(...w.map(c=>+c.low)),close=+candles[i].close;k.push({time:candles[i].time,value:hi===lo?50:(close-lo)/(hi-lo)*100});}const d=[];for(let i=dPeriod-1;i<k.length;i++)d.push({time:k[i].time,value:k.slice(i-dPeriod+1,i+1).reduce((s,v)=>s+v.value,0)/dPeriod});return{k,d};}
function calculateADX(candles,period=14){if(candles.length<period*2)return[];const tr=[],plus=[],minus=[];for(let i=1;i<candles.length;i++){const c=candles[i],p=candles[i-1],up=+c.high-(+p.high),down=(+p.low)-(+c.low);tr.push(Math.max(+c.high-(+c.low),Math.abs(+c.high-(+p.close)),Math.abs(+c.low-(+p.close))));plus.push(up>down&&up>0?up:0);minus.push(down>up&&down>0?down:0);}let st=tr.slice(0,period).reduce((a,b)=>a+b,0),sp=plus.slice(0,period).reduce((a,b)=>a+b,0),sm=minus.slice(0,period).reduce((a,b)=>a+b,0);const dx=[];for(let i=period;i<tr.length;i++){if(i>period){st=st-st/period+tr[i];sp=sp-sp/period+plus[i];sm=sm-sm/period+minus[i];}const pdi=st?100*sp/st:0,mdi=st?100*sm/st:0;dx.push({time:candles[i+1].time,value:pdi+mdi?100*Math.abs(pdi-mdi)/(pdi+mdi):0});}if(dx.length<period)return[];let adx=dx.slice(0,period).reduce((a,b)=>a+b.value,0)/period;const out=[{time:dx[period-1].time,value:adx}];for(let i=period;i<dx.length;i++){adx=(adx*(period-1)+dx[i].value)/period;out.push({time:dx[i].time,value:adx});}return out;}
function updateChartIndicators(candles){if(!Array.isArray(candles)||!candles.length)return;indicatorCandles=candles;const set=(s,d)=>s?.setData(d);set(ema20Series,calculateEMA(candles,indicatorPeriod("ema20")));set(ema50Series,calculateEMA(candles,indicatorPeriod("ema50")));set(ema200Series,calculateEMA(candles,indicatorPeriod("ema200")));set(indicatorSeries.sma,calculateSMA(candles,indicatorPeriod("sma")));const bb=calculateBollinger(candles,indicatorPeriod("bb"),indicatorParam("bb-multiplier",2));set(bbUpperSeries,bb.upper);set(bbMiddleSeries,bb.middle);set(bbLowerSeries,bb.lower);set(rsiSeries,calculateRSI(candles,indicatorPeriod("rsi")));const macd=calculateMACD(candles,indicatorParam("macd-fast",12),indicatorParam("macd-slow",26),indicatorParam("macd-signal",9));set(indicatorPaneSeries.macd?.[0],macd.macd);set(indicatorPaneSeries.macd?.[1],macd.signal);set(indicatorPaneSeries.atr?.[0],calculateATR(candles,indicatorPeriod("atr")));const st=calculateStochastic(candles,indicatorParam("stoch-k",14),indicatorParam("stoch-d",3));set(indicatorPaneSeries.stochastic?.[0],st.k);set(indicatorPaneSeries.stochastic?.[1],st.d);set(indicatorPaneSeries.adx?.[0],calculateADX(candles,indicatorPeriod("adx")));applyIndicatorVisibility();}

async function fetchJson(url, options = {}) {
  const retryableStatuses = new Set([502, 503, 520, 521, 522, 523, 524]);
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    const controller = new AbortController();
    const externalSignal = options.signal;
    if (externalSignal?.aborted) throw new DOMException("Request superseded", "AbortError");
    const abortFromCaller = () => controller.abort();
    externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeoutMs = url.includes("/api/market-universe") ? 30000 : 12000;
    let timedOut = false;
    const requestTimeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      response = await fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    } catch (error) {
      window.clearTimeout(requestTimeout);
      externalSignal?.removeEventListener("abort", abortFromCaller);
      if (externalSignal?.aborted) throw new DOMException("Request superseded", "AbortError");
      if (attempt === 0) {
        await new Promise(resolve => window.setTimeout(resolve, 700));
        if (externalSignal?.aborted) throw new DOMException("Request superseded", "AbortError");
        continue;
      }
      const code = timedOut ? "request_timeout" : "network_or_cors_error";
      console.warn("CryptoScope API request failed", { url, code, message: String(error?.message || error) });
      throw new Error(message(timedOut
        ? "The market data request timed out. Please retry."
        : "Unable to connect to the market data service. Check your connection and retry."));
    }
    externalSignal?.removeEventListener("abort", abortFromCaller);
    let payload = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.toLowerCase().includes("application/json")) {
      try { payload = await response.json(); } catch { payload = null; }
    }
    window.clearTimeout(requestTimeout);
    if (externalSignal?.aborted) throw new DOMException("Request superseded", "AbortError");
    if (response.ok && payload !== null) return payload;
    const requestId = response.headers.get("x-request-id") || payload?.request_id || null;
    const detail = typeof payload?.detail === "string" ? payload.detail : payload?.detail?.message;
    if (attempt === 0 && retryableStatuses.has(response.status)) {
      await new Promise(resolve => window.setTimeout(resolve, 900));
      if (externalSignal?.aborted) throw new DOMException("Request superseded", "AbortError");
      continue;
    }
    const diagnostic = {
      url, status: response.status, contentType, requestId,
      code: payload?.code || payload?.detail?.code || null,
      detail: detail || null,
      responseType: payload === null ? "non_json_or_invalid_json" : "json"
    };
    console.warn("CryptoScope API response failed", diagnostic);
    if (!contentType.toLowerCase().includes("application/json") || payload === null) {
      throw new Error(message("The server returned an invalid response. Please retry shortly."));
    }
    if (response.status === 400) {
      throw new Error(message("The request is invalid. Check the selected market settings."));
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(message("This request requires access or permission. Please sign in or check your plan."));
    }
    if (response.status === 502 || response.status === 503 || response.status >= 500) {
      throw new Error(message("Market data is temporarily unavailable from the provider. Retrying shortly."));
    }
    throw new Error(message("The server could not complete this request. Please try again."));
  }
  throw new Error(message("Market data is temporarily unavailable from the provider. Retrying shortly."));
}

// Shared memory + browser-storage SWR cache. URL (including venue/market/symbol) is the cache identity.
const fetchJsonNetwork = fetchJson;
const fetchJsonInFlight = new Map();
const fetchJsonCache = new Map();
const API_CACHE_PREFIX = "cryptoscope-api-swr-v3:";
const API_CACHE_MAX_AGE = 2 * 60 * 1000;
const API_CACHE_MAX_BYTES = 220 * 1024;

function apiCacheHash(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(36);
}
function isPublicMarketCacheable(url) {
  try {
    const path = new URL(String(url), location.href).pathname;
    return /^\/api\/(analyze|trade-plan|market-universe|market-intelligence|derivatives|order-book|markets|opportunity-radar|ticker|live-evidence|evidence-intelligence|strategy-analysis|multi-timeframe|unified-intelligence|scan|news|opportunities\/(live|history))$/.test(path);
  } catch { return false; }
}
function apiCacheTtl(url, override) {
  if (Number.isFinite(Number(override)) && Number(override) > 0) return Number(override);
  let path = "";
  try { path = new URL(String(url), location.href).pathname; } catch {}
  if (path.includes("/api/order-book")) return 1800;
  if (path.includes("/api/news")) return 60000;
  if (path.includes("/api/ticker") || path.includes("/api/live-evidence")) return 3500;
  if (path.includes("/api/analyze") || path.includes("/api/trade-plan") || path.includes("/api/multi-timeframe") || path.includes("/api/unified-intelligence")) return 8000;
  if (path.includes("/api/strategy-analysis") || path.includes("/api/scan")) return 12000;
  if (path.includes("/api/derivatives") || path.includes("/api/market-intelligence")) return 12000;
  if (path.includes("/api/market-universe")) return 45000;
  if (path.includes("/api/markets")) return 12000;
  if (path.includes("/api/opportunity-radar")) return 15000;
  if (path.includes("/api/opportunities/")) return 20000;
  return 15000;
}
function readApiCache(key) {
  const memory = fetchJsonCache.get(key);
  if (memory) return memory;
  const storageKey = API_CACHE_PREFIX + apiCacheHash(key);
  const storages = [];
  try { storages.push(window.localStorage); } catch {}
  try { storages.push(window.sessionStorage); } catch {}
  for (const storage of storages) {
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed?.url !== key || !Number.isFinite(Number(parsed.storedAt)) || !("value" in parsed)) continue;
      const entry = { value: parsed.value, storedAt: Number(parsed.storedAt) };
      fetchJsonCache.set(key, entry);
      return entry;
    } catch {}
  }
  return null;
}
function pruneApiCacheStorage(storage, maxEntries = 16) {
  try {
    const candidates = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (!name?.startsWith(API_CACHE_PREFIX)) continue;
      try { candidates.push([name, Number(JSON.parse(storage.getItem(name) || "{}").storedAt) || 0]); }
      catch { candidates.push([name, 0]); }
    }
    if (candidates.length < maxEntries) return;
    candidates.sort((a, b) => a[1] - b[1]);
    candidates.slice(0, Math.max(4, Math.ceil(candidates.length / 4))).forEach(([name]) => storage.removeItem(name));
  } catch {}
}
function writeApiCache(key, value, storedAt = Date.now()) {
  const entry = { value, storedAt };
  fetchJsonCache.set(key, entry);
  let serialized;
  try { serialized = JSON.stringify({ url: key, storedAt, value }); } catch { return; }
  if (serialized.length > API_CACHE_MAX_BYTES) return;
  const storageKey = API_CACHE_PREFIX + apiCacheHash(key);
  try {
    pruneApiCacheStorage(window.sessionStorage, 16);
    window.sessionStorage.setItem(storageKey, serialized);
  } catch {}
  try {
    pruneApiCacheStorage(window.localStorage, 16);
    window.localStorage.setItem(storageKey, serialized);
  } catch {
    try {
      const candidates = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const name = window.localStorage.key(i);
        if (!name?.startsWith(API_CACHE_PREFIX) || name === storageKey) continue;
        try { candidates.push([name, Number(JSON.parse(window.localStorage.getItem(name) || "{}").storedAt) || 0]); } catch { candidates.push([name, 0]); }
      }
      candidates.sort((a, b) => a[1] - b[1]).slice(0, Math.max(1, Math.ceil(candidates.length / 3))).forEach(([name]) => window.localStorage.removeItem(name));
      window.localStorage.setItem(storageKey, serialized);
    } catch {}
  }
}
function apiCacheMaxAge(url) {
  let path = "";
  try { path = new URL(String(url), location.href).pathname; } catch {}
  if (path.includes("/api/ticker") || path.includes("/api/live-evidence")) return 30000;
  if (path.includes("/api/order-book")) return 10000;
  if (path.includes("/api/news") || path.includes("/api/market-universe")) return 8 * 60 * 1000;
  return API_CACHE_MAX_AGE;
}
function getApiCacheInfo(url) {
  const key = String(url);
  const entry = readApiCache(key);
  if (!entry) return { cached: false, stale: false, ageMs: null, storedAt: null };
  const ageMs = Math.max(0, Date.now() - entry.storedAt);
  return { cached: true, stale: ageMs > apiCacheTtl(key), ageMs, storedAt: entry.storedAt };
}
function dispatchApiCacheEvent(name, detail) {
  try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch {}
}
function setDataStatusBadge(node, kind, label) {
  if (!node) return;
  const badgeKind = kind || "live";
  const selector = badgeKind === "fallback" ? '[data-api-status-badge="fallback"]' : "[data-api-status-badge]";
  node.querySelectorAll(selector).forEach(item => item.remove());
  if (!label) return;
  const badge = document.createElement("span");
  badge.dataset.apiStatusBadge = badgeKind;
  badge.className = `api-status-badge api-status-badge--${badgeKind}`;
  badge.textContent = label;
  node.append(document.createTextNode(" "), badge);
}
function setSourceFallbackBadge(node, payload = {}, ar = false) {
  if (!node) return;
  const data = payload && typeof payload === "object" ? payload : {};
  const primary = String(data.requested_exchange || "binance").toUpperCase();
  const actual = String(data.exchange || "").toUpperCase();
  if (!data.source_fallback || !primary || !actual || primary === actual) {
    setDataStatusBadge(node, "fallback", "");
    return;
  }
  const label = ar ? `احتياطي: ${primary} ← ${actual}` : `FALLBACK: ${primary} → ${actual}`;
  setDataStatusBadge(node, "fallback", label);
}
function revalidateApiCache(key) {
  if (fetchJsonInFlight.has(key)) return fetchJsonInFlight.get(key);
  const pending = fetchJsonNetwork(key).then(value => {
    const storedAt = Date.now();
    writeApiCache(key, value, storedAt);
    dispatchApiCacheEvent("cryptoscope:api-refreshed", { url: key, storedAt });
    return value;
  }).catch(error => {
    dispatchApiCacheEvent("cryptoscope:api-refresh-failed", { url: key, message: error?.message || String(error) });
    throw error;
  }).finally(() => {
    if (fetchJsonInFlight.get(key) === pending) fetchJsonInFlight.delete(key);
  });
  fetchJsonInFlight.set(key, pending);
  return pending;
}
fetchJson = async function(url, options = {}) {
  const key = String(url);
  if (options.signal?.aborted) throw new DOMException("Request superseded", "AbortError");
  if (!isPublicMarketCacheable(key)) {
    if (options.signal) return fetchJsonNetwork(url, options);
    if (fetchJsonInFlight.has(key)) return fetchJsonInFlight.get(key);
    const pending = fetchJsonNetwork(url, options).finally(() => {
      if (fetchJsonInFlight.get(key) === pending) fetchJsonInFlight.delete(key);
    });
    fetchJsonInFlight.set(key, pending);
    return pending;
  }
  if (options.cache === "no-store" || options.forceNetwork || options.force) {
    const value = await fetchJsonNetwork(url, options);
    if (!options.signal?.aborted) writeApiCache(key, value);
    return value;
  }
  const cached = readApiCache(key);
  const ageMs = cached ? Math.max(0, Date.now() - cached.storedAt) : Infinity;
  const ttlMs = apiCacheTtl(key, options.ttlMs);
  if (cached && ageMs <= apiCacheMaxAge(key)) {
    if (ageMs > ttlMs) revalidateApiCache(key).catch(() => {});
    return cached.value;
  }
  if (!options.signal) {
    if (fetchJsonInFlight.has(key)) return fetchJsonInFlight.get(key);
    const pending = fetchJsonNetwork(url, options).then(value => {
      writeApiCache(key, value);
      return value;
    }).finally(() => {
      if (fetchJsonInFlight.get(key) === pending) fetchJsonInFlight.delete(key);
    });
    fetchJsonInFlight.set(key, pending);
    return pending;
  }
  const value = await fetchJsonNetwork(url, options);
  if (!options.signal.aborted) writeApiCache(key, value);
  return value;
};
async function fetchJsonCached(url, ttlMs = 15000, options = {}) {
  return fetchJson(url, { ...options, ttlMs });
}


const API_CONTEXT_CONTROLS = new Set(["symbol","exchange","market","interval","scanner-symbol","scanner-exchange","scanner-market","scanner-interval"]);
let apiContextGeneration = 0;
const activeApiContextControllers = new Set();
function abortApiContextRequests(reason = "market context changed") {
  apiContextGeneration++;
  activeApiContextControllers.forEach(controller => controller.abort(reason));
  activeApiContextControllers.clear();
  fetchJsonInFlight.clear();
  fetchJsonContextInFlight.clear();
  dispatchApiCacheEvent("cryptoscope:api-context-invalidated",{generation:apiContextGeneration,reason});
}
function trackApiContextController(controller) {
  const generation=apiContextGeneration; activeApiContextControllers.add(controller);
  return {generation,isCurrent:()=>generation===apiContextGeneration&&!controller.signal.aborted,release:()=>activeApiContextControllers.delete(controller)};
}
document.addEventListener("change",event=>{
  if(!API_CONTEXT_CONTROLS.has(event.target?.id)) return;
  abortApiContextRequests("selection changed: "+event.target.id);
  window.__CRYPTOSCOPE_PERF__?.markSelectionStart();
},true);
document.addEventListener("click",event=>{
  if(!event.target?.closest?.('[role="tab"],[data-tab],.tab-button,[data-timeframe]')) return;
  abortApiContextRequests("tab or timeframe changed");
  window.__CRYPTOSCOPE_PERF__?.markSelectionStart();
},true);
window.addEventListener("hashchange",()=>abortApiContextRequests("route hash changed"));
window.addEventListener("pagehide",()=>abortApiContextRequests("page hidden"));

const fetchJsonContextBase=fetchJson;
const fetchJsonContextInFlight=new Map();
fetchJson= function(url,options={}) {
  const key=String(url);
  if(options.signal?.aborted) return Promise.reject(new DOMException("Request superseded","AbortError"));
  if(!options.signal&&fetchJsonContextInFlight.has(key)) return fetchJsonContextInFlight.get(key).promise;
  const controller=new AbortController(),tracked=trackApiContextController(controller);
  const abortFromCaller=()=>controller.abort(options.signal?.reason||"caller aborted");
  options.signal?.addEventListener("abort",abortFromCaller,{once:true});
  const pending=fetchJsonContextBase(url,{...options,signal:controller.signal}).then(value=>{
    if(!tracked.isCurrent()) throw new DOMException("Stale market context response discarded","AbortError");
    const info=getApiCacheInfo(url);
    if(info.cached) dispatchApiCacheEvent("cryptoscope:api-cache-served",{url:key,storedAt:info.storedAt,ageMs:info.ageMs,generation:tracked.generation});
    return value;
  }).finally(()=>{
    options.signal?.removeEventListener("abort",abortFromCaller);
    tracked.release();
    if(fetchJsonContextInFlight.get(key)?.promise===pending) fetchJsonContextInFlight.delete(key);
  });
  if(!options.signal) fetchJsonContextInFlight.set(key,{controller,promise:pending});
  return pending;
};
revalidateApiCache=function(key) {
  if(fetchJsonInFlight.has(key)) return fetchJsonInFlight.get(key);
  const controller=new AbortController(),tracked=trackApiContextController(controller);
  const pending=fetchJsonNetwork(key,{signal:controller.signal}).then(value=>{
    if(!tracked.isCurrent()) throw new DOMException("Stale SWR response discarded","AbortError");
    const storedAt=Date.now(); writeApiCache(key,value,storedAt);
    dispatchApiCacheEvent("cryptoscope:api-refreshed",{url:key,storedAt,generation:tracked.generation});
    return value;
  }).catch(error=>{
    if(error?.name!=="AbortError") dispatchApiCacheEvent("cryptoscope:api-refresh-failed",{url:key,message:error?.message||String(error),generation:tracked.generation});
    throw error;
  }).finally(()=>{
    tracked.release(); if(fetchJsonInFlight.get(key)===pending) fetchJsonInFlight.delete(key);
  });
  fetchJsonInFlight.set(key,pending); return pending;
};
function prefetchMarketContexts() {
  const jobs=[];
  for(const exchange of ["binance"]) {
    for(const interval of ["1h","4h"]) {
      const params=new URLSearchParams({symbol:"BTCUSDT",interval,market:"spot",exchange,strategy:(document.getElementById("strategy")?.value||"all"),include_strategy:String(!document.getElementById("strategy-intelligence")),limit:"500"});
      jobs.push("/api/analyze?"+params);
    }
    jobs.push("/api/ticker?"+new URLSearchParams({symbol:"BTCUSDT",market:"spot",exchange}));
  }
  let cursor=0,active=0;
  return new Promise(resolve=>{
    const pump=()=>{
      while(active<2&&cursor<jobs.length) {
        const url=jobs[cursor++]; active++;
        fetchJsonCached(apiUrl(url),5000).catch(()=>null).finally(()=>{
          active--; if(cursor>=jobs.length&&active===0) resolve(); else pump();
        });
      }
      if(!jobs.length) resolve();
    }; pump();
  });
}
window.fetchJson=fetchJson; window.fetchJsonCached=fetchJsonCached;
window.prefetchMarketContexts=prefetchMarketContexts;
window.getCryptoScopeApiCacheInfo=getApiCacheInfo;
window.CryptoScopeSetMarketFeedStatus = (node, payload = {}, language = document.documentElement.lang) => {
 if (!node) return;
 const ar = language === "ar";
 const connection = String(payload.connection_status || "").toLowerCase();
 const source = String(payload.exchange || "binance").toUpperCase();
 const state = payload.stale || connection === "stale" ? "cached"
   : payload.reconnecting === true || connection === "reconnecting" || connection === "error" ? "reconnecting"
   : connection === "fallback" || Boolean(payload.source_fallback) ? "fallback" : "live";
 const labels = ar
   ? {live:"مباشر · "+source,fallback:"احتياطي · "+source,cached:"آخر سعر محفوظ · BINANCE",reconnecting:"إعادة الاتصال · BINANCE"}
   : {live:"LIVE · "+source,fallback:"FALLBACK · "+source,cached:"CACHED · BINANCE",reconnecting:"RECONNECTING · BINANCE"};
 node.textContent = labels[state] || labels.live;
 node.dataset.freshness = state;
 node.dataset.exchange = source;
 node.setAttribute("aria-live", "polite");
};
window.abortCryptoScopeApiContext=abortApiContextRequests;
(function installMarketSyncState(){
 document.querySelectorAll(".topbar-right .market-status").forEach(status=>{
  const dot=status.querySelector(".status-dot");
  if(dot) status.replaceChildren(dot);
  status.setAttribute("aria-label",document.documentElement.lang==="ar"?"حالة اتصال بيانات السوق":"Market feed status");
 });
 let lastGoodAt=0,lastError=false;
 const accept=stamp=>{const value=Number(stamp);if(Number.isFinite(value)&&value>0){lastGoodAt=value;lastError=false;}};
 window.addEventListener("cryptoscope:api-refreshed",event=>accept(event.detail?.storedAt));
 window.addEventListener("cryptoscope:api-cache-served",event=>accept(event.detail?.storedAt));
 window.addEventListener("cryptoscope:api-refresh-failed",()=>{lastError=true;});
 window.__CRYPTOSCOPE_SYNC_STATE__=()=>({
  state:lastError?"error":lastGoodAt?"live":"pending",
  lastGoodAt,
  ageMs:lastGoodAt?Math.max(0,Date.now()-lastGoodAt):null
 });
})();
document.addEventListener("cryptoscope:modules-ready", () => {
 const priceNode = byId("price");
 if (!priceNode) return;
 let numeric = priceNode.querySelector("bdi[data-poll-field='price']");
 if (!numeric) {
  const initial = priceNode.textContent.trim() || "—";
  numeric = document.createElement("bdi");
  numeric.textContent = initial;
  priceNode.replaceChildren(numeric);
 }
 numeric.dir = "ltr";
 numeric.dataset.pollField = "price";
 const refreshPricePoll = () => {
  const symbol = (byId("symbol")?.value || "BTCUSDT").trim().toUpperCase();
  const market = byId("market")?.value || "spot";
  const exchange = "binance";
  numeric.dataset.pollSymbol = symbol;
  priceNode.dataset.numericKey = "symbol";
  priceNode.dataset.numericPollUrl = apiUrl("/api/ticker?" + new URLSearchParams({symbol,market,exchange}));
  window.CryptoScopeNumericPolling?.stop(priceNode);
  window.CryptoScopeNumericPolling?.register(priceNode);
 };
 refreshPricePoll();
 ["symbol","market","exchange"].forEach(id => byId(id)?.addEventListener("change", refreshPricePoll));
}, { once: true });
window.__CRYPTOSCOPE_PERF__={startedAt:null,lastSwitchMs:null,samples:[],
 markSelectionStart(){this.startedAt=performance.now();},
 markDataPaint(){if(!Number.isFinite(this.startedAt))return null;const ms=performance.now()-this.startedAt;this.lastSwitchMs=ms;this.samples.push(ms);this.startedAt=null;return ms;}
};
(function observeMarketDataPaint(){
 const root=document.querySelector(".page-content");if(!root)return;
 const targets=new Set(["price","score","bias","pair","plan-entry","plan-stop","plan-target-1","scanner-status","global-market-list","breadth-status","derivatives-status"]);
 const observer=new MutationObserver(records=>{
  if(!window.__CRYPTOSCOPE_PERF__?.startedAt)return;
  if(records.some(record=>{const node=record.target.nodeType===Node.ELEMENT_NODE?record.target:record.target.parentElement;return node&&(targets.has(node.id)||targets.has(node.closest?.("[id]")?.id));})) window.__CRYPTOSCOPE_PERF__.markDataPaint();
 });
 observer.observe(root,{subtree:true,childList:true,characterData:true});
})();

(function installNumericRtlIsolation() {
  const root = document.querySelector(".page-content");
  if (!root || root.dataset.numericIsolationReady === "true") return;
  root.dataset.numericIsolationReady = "true";
  const tokenPattern = /(?:\b[A-Z0-9]{3,20}USDT\b|\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?:,\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?|\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?|(?:[$€£]\s*)?[+\-−]?\d[\d,]*(?:\.\d+)?(?:\s?(?:%|USDT|USD|bps|x|h|m|d|K|M|B|T))?)/gi;
  const isolate = node => {
    const parent = node.parentElement;
    if (!parent || parent.closest("bdi,script,style,textarea,input,select,option,code,pre,svg,[data-no-numeric-isolation]")) return;
    const source = node.nodeValue || "";
    if (!/\d/.test(source)) return;
    tokenPattern.lastIndex = 0;
    let match, cursor = 0, changed = false;
    const fragment = document.createDocumentFragment();
    while ((match = tokenPattern.exec(source))) {
      if (!match[0]) continue;
      changed = true;
      if (match.index > cursor) fragment.append(document.createTextNode(source.slice(cursor, match.index)));
      const value = document.createElement("bdi");
      value.dir = "ltr";
      value.className = "whitespace-nowrap";
      value.style.unicodeBidi = "isolate";
      value.textContent = match[0];
      fragment.append(value);
      cursor = match.index + match[0].length;
    }
    if (!changed) return;
    if (cursor < source.length) fragment.append(document.createTextNode(source.slice(cursor)));
    node.replaceWith(fragment);
  };
  const scan = element => {
    if (!element || element.nodeType !== 1 || element.closest("bdi,script,style,textarea,input,select,option,code,pre,svg,[data-no-numeric-isolation]")) return;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(isolate);
  };
  scan(root);
  const observer = new MutationObserver(records => {
    records.forEach(record => {
      if (record.type === "characterData") isolate(record.target);
      record.addedNodes?.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) isolate(node);
        else if (node.nodeType === Node.ELEMENT_NODE) scan(node);
      });
    });
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true });
})();