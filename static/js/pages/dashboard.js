let activeStrategyAnalysisController = null;
let loadedStrategyAnalysisKey = "";
async function loadDashboardStrategyAnalysis(context) {
  const root = byId("strategy-cards");
  if (!root || !context) return;
  const key = [context.symbol, context.interval, context.market, context.exchange, context.strategy].join("|");
  if (root.dataset.loaded === "true" && loadedStrategyAnalysisKey === key) return;
  activeStrategyAnalysisController?.abort();
  const controller = new AbortController();
  activeStrategyAnalysisController = controller;
  root.setAttribute("aria-busy", "true");
  root.replaceChildren();
  for (let i = 0; i < 3; i++) {
    const skeleton = document.createElement("div");
    skeleton.className = "strategy-skeleton";
    skeleton.setAttribute("aria-hidden", "true");
    root.append(skeleton);
  }
  const query = new URLSearchParams({ ...context, limit: "500" });
  try {
    const data = await fetchJsonCached(apiUrl(`/api/strategy-analysis?${query}`), 15000, { signal: controller.signal });
    if (controller.signal.aborted || activeStrategyAnalysisController !== controller) return;
    renderStrategyAnalysis(data);
    loadedStrategyAnalysisKey = key;
    root.dataset.loaded = "true";
  } catch (error) {
    if (controller.signal.aborted || error?.name === "AbortError") return;
    root.replaceChildren();
    const messageNode = document.createElement("p");
    messageNode.className = "muted";
    messageNode.textContent = currentLanguage === "ar" ? "تعذر تحميل تحليل الاستراتيجيات حاليًا." : "Strategy analysis is temporarily unavailable.";
    root.append(messageNode);
  } finally {
    if (activeStrategyAnalysisController === controller) {
      activeStrategyAnalysisController = null;
      root.removeAttribute("aria-busy");
    }
  }
}

const deferredDashboardSections = new Map();
function deferDashboardSection(selector, callback) {
  const target = document.querySelector(selector);
  if (!target || !("IntersectionObserver" in window)) { callback(); return; }
  deferredDashboardSections.set(selector, callback);
  if (target.dataset.deferObserved === "true") return;
  target.dataset.deferObserved = "true";
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    target.dataset.deferObserved = "false";
    const pending = deferredDashboardSections.get(selector);
    deferredDashboardSections.delete(selector);
    if (pending) pending();
  }, { rootMargin: "480px 0px" });
  observer.observe(target);
}

async function loadDashboardSnapshot() {
  const symbol = byId("symbol")?.value?.trim().toUpperCase();
  if (!symbol || !byId("overview")) return;
  const query = new URLSearchParams({
    symbol, interval: byId("interval").value, market: byId("market").value,
    exchange: byId("exchange").value, strategy: byId("strategy").value, limit: "500"
  });
  try {
    const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
    const lastCompleted=Array.isArray(data.candles)&&data.candles.length?data.candles[data.candles.length-1]:null;
    const canonicalPrice=Number(lastCompleted?.close ?? data.indicators.price);
    const closedPriceText = format(Number.isFinite(canonicalPrice)&&canonicalPrice>0?canonicalPrice:data.indicators.price);
    let liveTickerPrice = null;
    const closeNode = byId("price-candle-close");
    if (closeNode) closeNode.textContent = currentLanguage === "ar" ? `إغلاق آخر شمعة مكتملة · ${data.interval || byId("interval")?.value || "1h"}: ${closedPriceText}` : `Last completed candle close · ${data.interval || byId("interval")?.value || "1h"}: ${closedPriceText}`;
    const priceStatus = byId("price-live-status");
    if (priceStatus) priceStatus.textContent = currentLanguage === "ar" ? "لحظي · سعر السوق المباشر" : "LIVE · Current market ticker";
    const chartState = byId("chart-state");
    if (chartState) chartState.textContent = currentLanguage === "ar" ? `إغلاق آخر شمعة مكتملة · ${data.interval || byId("interval")?.value || "1h"}` : `Last completed candle close · ${data.interval || byId("interval")?.value || "1h"}`;
    try {
      const tickerQuery = new URLSearchParams({symbol, market: byId("market").value, exchange: byId("exchange").value, _ts: String(Date.now())});
      const tickerData = await fetchJson(apiUrl(`/api/ticker?${tickerQuery}`));
      const livePrice = Number(tickerData.price);
      if (Number.isFinite(livePrice) && livePrice > 0) liveTickerPrice = livePrice;
      if (priceStatus) priceStatus.textContent = currentLanguage === "ar" ? `لحظي · ${String(tickerData.exchange || byId("exchange").value).toUpperCase()}` : `LIVE · ${String(tickerData.exchange || byId("exchange").value).toUpperCase()}`;
    } catch (tickerError) {
      if (priceStatus) priceStatus.textContent = currentLanguage === "ar" ? "السعر اللحظي غير متاح الآن؛ المعروض إغلاق آخر شمعة مكتملة" : "Live ticker unavailable; showing last completed candle close";
    }
    const values = {
      pair: data.symbol, price: closedPriceText,
      score: `${data.score}/100`, bias: translated(data.bias),
      risk: translated(data.risk), explain: data.explanation
    };
    Object.entries(values).forEach(([id, value]) => { const node=byId(id); if(node) node.textContent=value??"—"; });
    if (Number.isFinite(liveTickerPrice) && liveTickerPrice > 0) byId("price").textContent = format(liveTickerPrice);
    const bias=byId("bias"); if(bias) bias.className=`score-bias ${String(data.bias||"").toLowerCase()}`;
    const riskNode=byId("risk");
    if(riskNode){const riskText=String(data.risk||"").toLowerCase(),bias=String(data.bias||"").toLowerCase();riskNode.dataset.level=riskText.includes("high")||riskText.includes("elevated")?"high":riskText.includes("moderate")?"medium":riskText.includes("lower")||riskText.includes("low")?"low":"unknown";riskNode.dataset.direction=bias.includes("bear")?"bearish":bias.includes("bull")?"bullish":"neutral";const note=byId("risk-context-note");if(note)note.textContent=currentLanguage==="ar"?(bias.includes("bear")?"الأحمر يوضح الاتجاه الهابط؛ مستوى المخاطر مصنف منفصلًا.":bias.includes("bull")?"الأخضر يوضح الاتجاه الصاعد؛ مستوى المخاطر مصنف منفصلًا.":"اللون يوضح اتجاه السوق وليس مستوى المخاطر وحده."):(bias.includes("bear")?"Red reflects bearish direction; risk level is stated separately.":bias.includes("bull")?"Green reflects bullish direction; risk level is stated separately.":"Color reflects market direction, not risk severity alone.");}
    renderStrategyAnalysis({...data.strategy_analysis,data_source:String(data.exchange||"").toUpperCase()+" "+(data.market||"spot")+" public completed candles",candle_count:data.candles?.length||0});
    renderTradePlan(data.trade_plan);
    renderMarketRegime(buildMarketRegimeView(data));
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
    const [analysis, evidence] = await Promise.all([
      fetchJson(apiUrl(`/api/analyze?${query}`)),
      fetchJson(apiUrl(`/api/evidence-intelligence?${query}`))
    ]);
    analysis.confluence = { ...(analysis.confluence || {}), ...(evidence.confluence || {}), unified: evidence.unified || {} };
    renderMarketConfluence(analysis);
    const updated=byId("unified-updated-at");
    if(updated) updated.textContent=currentLanguage==="ar"
      ? `آخر تحديث: ${new Date(evidence.as_of).toLocaleString("en-US")} · المصدر: ${evidence.source}`
      : `Updated: ${new Date(evidence.as_of).toLocaleString()} · Source: ${evidence.source}`;
  } catch (error) {
    const status=byId("unified-quality");
    if(status) status.textContent=currentLanguage==="ar"?"بيانات توافق الإشارات غير متاحة حاليًا.":"Signal confluence data is temporarily unavailable.";
    console.warn("Signals page data unavailable:",error);
  }
}

function initializePageData() {
  if (byId("pair-picker-status")) loadTradingPairs();
  if (byId("chart")) {
    initChart();
    initIndicatorControls();
    attachChartHistoryLoader?.();
    byId("chart-fit")?.addEventListener("click", () => chart?.timeScale().fitContent());
    analyzeMarket();
    startLiveMarketRefresh();
    startTradePlanAutoRefresh?.();
  }
  // Main analysis also updates the overview; avoid a duplicate large-candle request.
  if (byId("market-news-list")) {
    deferDashboardSection("#market-news", () => loadDashboardNews());
    deferDashboardSection("#market-pulse", () => loadDashboardMarketPulse());
    if (byId("news-refresh")) byId("news-refresh").addEventListener("click", () => loadDashboardNews({ force: true }));
    window.setInterval(() => {
      if (document.visibilityState === "visible" && document.querySelector("#market-news")?.dataset.loaded === "true") loadDashboardNews();
    }, 300000);
    window.setInterval(() => {
      if (document.visibilityState === "visible" && document.querySelector("#market-pulse")?.dataset.loaded === "true") loadDashboardMarketPulse();
    }, 60000);
  }
  if (byId("unified-intelligence")) loadSignalsPage();
  if (byId("global-market-list")) loadGlobalMarket();
  if (byId("six-assets-grid")) { refreshSixAssetWatchlist(); if (sixAssetRefreshTimer) window.clearInterval(sixAssetRefreshTimer); sixAssetRefreshTimer = window.setInterval(refreshSixAssetWatchlist, 30000); }
  if (byId("scanner")) refreshScanner();
  if (byId("breadth-refresh")) loadMarketBreadth();
  if (byId("derivatives-refresh")) { loadDerivativesAndBook(); window.setInterval(loadDerivativesAndBook, 30000); }
  if (byId("alerts-list")) { renderAlerts(); if (byId("alert-type")) updateAlertValueField(); monitorSmartAlerts(); window.setInterval(monitorSmartAlerts, 60000); }
}
document.addEventListener("cryptoscope:modules-ready", initializePageData, { once: true });


async function loadDashboardMarketPulse() {
  if (!byId("market-pulse")) return;
  byId("market-pulse").dataset.loaded = "true";
  const ar = currentLanguage === "ar";
  try {
    const exchange = byId("exchange")?.value || "okx";
    const data = await fetchJsonCached(apiUrl(`/api/market-intelligence?market=spot&exchange=${encodeURIComponent(exchange)}`), 20000);
    const advancing = Number(data.advancing || 0);
    const declining = Number(data.declining || 0);
    const average = Number(data.averageChange24h || 0);
    byId("pulse-advancing").textContent = advancing.toLocaleString("en-US");
    byId("pulse-declining").textContent = declining.toLocaleString("en-US");
    byId("pulse-average").textContent = `${average > 0 ? "+" : ""}${average.toFixed(2)}%`;
    byId("pulse-average").className = average > 0 ? "market-positive" : average < 0 ? "market-negative" : "";
    byId("pulse-volume").textContent = `${Number(data.universeSize || 0).toLocaleString("en-US")} ${ar ? "زوج تداول" : "listed USDT pairs"}`;
    const total = advancing + declining + Number(data.unchanged || 0);
    byId("market-pulse-summary").textContent = ar
      ? (advancing > declining ? `الاتساع يميل للصعود: ${advancing} سوقًا صاعدًا مقابل ${declining} هابطًا من أصل ${total}. هذا مقياس لاتساع السوق وليس إشارة شراء.` : declining > advancing ? `الاتساع يميل للهبوط: ${declining} سوقًا هابطًا مقابل ${advancing} صاعدًا من أصل ${total}. هذا مقياس لاتساع السوق وليس إشارة بيع.` : `السوق متوازن تقريبًا: ${advancing} صاعد و${declining} هابط. هذا مقياس لاتساع السوق وليس إشارة تداول.`)
      : (advancing > declining ? `Market breadth leans positive: ${advancing} advancing versus ${declining} declining markets out of ${total}. Breadth is context, not a trade signal.` : declining > advancing ? `Market breadth leans negative: ${declining} declining versus ${advancing} advancing markets out of ${total}. Breadth is context, not a trade signal.` : `Market breadth is balanced: ${advancing} advancing and ${declining} declining. Breadth is context, not a trade signal.`);
    const stamp = new Date(Number(data.asOf || Date.now() / 1000) * 1000);
    byId("market-pulse-asof").textContent = `${ar ? "آخر تحديث" : "Updated"} · ${stamp.toLocaleTimeString("en-US", {hour:"2-digit",minute:"2-digit"})}`;
  } catch (error) {
    byId("market-pulse-summary").textContent = ar ? "بيانات اتساع السوق غير متاحة حاليًا." : "Market breadth is temporarily unavailable.";
    console.warn("Market pulse unavailable:", error);
  }
}

let dashboardNewsItems = [];
function renderDashboardNews(items) {
  const list = byId("market-news-list");
  if (!list) return;
  const seenUrls = new Set();
  const seenTitles = new Set();
  dashboardNewsItems = (Array.isArray(items) ? items : []).filter((item) => {
    if (!item || typeof item !== "object") return false;
    const url = String(item.url || "").trim();
    const normalizedUrl = url ? (() => {
      try {
        const parsed = new URL(url);
        parsed.hash = "";
        ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref", "source"].forEach(key => parsed.searchParams.delete(key));
        return parsed.toString().replace(/\/$/, "").toLowerCase();
      } catch { return url.toLowerCase().replace(/\/$/, ""); }
    })() : "";
    const title = String(item.title || item.titleAr || "")
      .normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0670]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if ((normalizedUrl && seenUrls.has(normalizedUrl)) || (title && seenTitles.has(title))) return false;
    if (normalizedUrl) seenUrls.add(normalizedUrl);
    if (title) seenTitles.add(title);
    return true;
  });
  list.replaceChildren();
  const ar = currentLanguage === "ar";
  dashboardNewsItems.forEach((item) => {
    if (!item || typeof item.url !== "string" || !item.url.startsWith("https://")) return;
    const card = document.createElement("article");
    card.className = "market-news-item";
    const meta = document.createElement("div");
    meta.className = "market-news-meta";
    const source = document.createElement("span");
    source.className = "news-source";
    source.textContent = item.source || (ar ? "مصدر إخباري" : "Market news");
    const date = document.createElement("time");
    if (Number(item.publishedAt) > 0) {
      date.dateTime = new Date(Number(item.publishedAt) * 1000).toISOString();
      date.dir = "ltr";
      date.style.unicodeBidi = "isolate";
      date.textContent = new Date(Number(item.publishedAt) * 1000).toLocaleString("en-US", {dateStyle:"medium",timeStyle:"short"});
    }
    meta.append(source);
    if (ar && (item.language === "en" || item.titleAr)) {
      const languageBadge=document.createElement("span");
      languageBadge.className="news-language-badge";
      languageBadge.textContent="EN";
      languageBadge.setAttribute("aria-label","English-language source");
      meta.append(languageBadge);
    }
    meta.append(date);
    const link = document.createElement("a");
    link.className = "market-news-title";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = (ar ? item.titleAr : item.title) || item.title || (ar ? "عنوان غير متاح" : "Untitled headline");
    card.append(meta, link);
    if(ar && item.language==="en" && !item.titleAr){const warning=document.createElement("p");warning.className="news-translation-warning";warning.textContent="تعذرت ترجمة العنوان؛ يُعرض النص الأصلي.";card.append(warning);}
    if (item.summary) {
      const summary = document.createElement("p");
      summary.className = "market-news-summary is-collapsed";
      summary.textContent = (ar ? item.summaryAr : item.summary) || item.summary || "";
      card.append(summary);
      if(ar && item.language==="en" && item.summary && !item.summaryAr){const warning=document.createElement("small");warning.className="news-translation-warning";warning.textContent="تعذرت ترجمة الملخص؛ يُعرض النص الأصلي.";card.append(warning);}
    }
    const readMore = document.createElement("a");
    readMore.className = "news-read-more";
    readMore.href = item.url;
    readMore.target = "_blank";
    readMore.rel = "noopener noreferrer";
    readMore.textContent = ar ? "اقرأ المزيد" : "Read full story";
    card.append(readMore);
    list.append(card);
  });
}
async function loadDashboardNews(options = {}) {
  if (!byId("market-news-list")) return;
  const status = byId("news-status");
  const button = byId("news-refresh");
  const ar = currentLanguage === "ar";
  if (button) button.disabled = true;
  if (status) status.textContent = ar ? "جارٍ تحميل آخر أخبار السوق…" : "Loading the latest market headlines…";
  const newsRoot = byId("market-news-list");
  const section = byId("market-news");
  if (section) section.dataset.loaded = "true";
  if (newsRoot && !dashboardNewsItems.length) {
    newsRoot.replaceChildren();
    for (let i = 0; i < 3; i++) { const skeleton = document.createElement("div"); skeleton.className = "news-skeleton"; skeleton.setAttribute("aria-hidden", "true"); newsRoot.append(skeleton); }
  }
  try {
    const newsUrl = apiUrl(`/api/news?limit=12&lang=${ar ? "ar" : "en"}`);
    const data = await fetchJsonCached(newsUrl, 60000, { force: Boolean(options.force) });
    renderDashboardNews(data.items || []);
    const count = dashboardNewsItems.length;
    if (status) {
      status.textContent = count
        ? (data.stale
          ? (ar ? `تعذر تحديث المصادر؛ نعرض آخر ${count} عنوانًا محفوظًا.` : `Publishers are temporarily unavailable; showing ${count} cached headlines.`)
          : (ar ? `تم تحميل ${count} خبرًا من مصادر إخبارية عامة.` : `Showing ${count} headlines from public news publishers.`))
        : (ar ? "لا توجد أخبار متاحة حاليًا. حاول التحديث بعد قليل." : "No headlines are available right now. Please try again shortly.");
    }
  } catch (error) {
    if (status) status.textContent = ar ? "تعذر تحميل الأخبار حاليًا. حاول التحديث مرة أخرى." : "Market news could not be loaded. Please try again.";
    if (newsRoot?.querySelector(".news-skeleton")) newsRoot.replaceChildren();
    console.warn("Market news unavailable:", error);
  } finally {
    if (button) button.disabled = false;
  }
}




let latestMarketRegime = null;

function refreshDashboardLanguage() {
  if (latestMarketRegime) renderMarketRegime(latestMarketRegime);
}

function buildMarketRegimeView(snapshot){
 const i=snapshot?.indicators||{},bias=String(snapshot?.bias||"").toLowerCase(),adx=Number(i.adx14),atr=Number(i.atr14),price=Number(i.price),atrPct=price>0?atr/price*100:null,volume=Number(i.volume_ratio),rsi=Number(i.rsi14);
 let regime=snapshot?.market_regime?.regime;
 if(!regime||regime==="insufficient_data")regime=Number.isFinite(adx)&&adx>=25?(bias.includes("bull")?"bullish_trend":bias.includes("bear")?"bearish_trend":"transition"):Number.isFinite(adx)&&adx<=18?"ranging":Number.isFinite(atrPct)&&atrPct>=4?"high_volatility":"transition";
 const reportedDirection=String(snapshot?.market_regime?.direction||"").toLowerCase();const direction=["bullish","bearish","neutral","mixed"].includes(reportedDirection)?reportedDirection:(bias.includes("bull")?"bullish":bias.includes("bear")?"bearish":"neutral");
 return {...(snapshot?.market_regime||{}),regime,direction,trend_strength:snapshot?.market_regime?.trend_strength??(Number.isFinite(adx)?adx:null),volatility:snapshot?.market_regime?.volatility??atrPct,volatility_percentile:snapshot?.market_regime?.volatility_percentile??null,liquidity:Number.isFinite(volume)?volume:null,momentum:Number.isFinite(rsi)?rsi:null,interval:snapshot?.interval||byId("interval")?.value||"—",exchange:snapshot?.exchange||byId("exchange")?.value||"—",market:snapshot?.market||byId("market")?.value||"spot",candle_count:snapshot?.candles?.length||0,reasons:snapshot?.market_regime?.reasons||snapshot?.reasons||[]};
}
function renderMarketRegime(data) {
 latestMarketRegime=data||null;const card=byId("market-regime");if(!card)return;const ar=currentLanguage==="ar",regime=data?.regime||"insufficient_data";
 const labels={bullish_trend:ar?"اتجاه صاعد":"Bullish trend",bearish_trend:ar?"اتجاه هابط":"Bearish trend",ranging:ar?"سوق عرضي":"Range-bound",high_volatility:ar?"تقلبات مرتفعة":"High volatility",transition:ar?"مرحلة انتقالية / مختلطة":"Transition / mixed",insufficient_data:ar?"بيانات غير كافية":"Insufficient data"};
 const dirs={bullish:ar?"صاعد":"Bullish",bearish:ar?"هابط":"Bearish",neutral:ar?"محايد":"Neutral",mixed:ar?"مختلط":"Mixed"};
 const eyebrow=card.querySelector(".eyebrow"),heading=card.querySelector("h2"),disclaimer=card.querySelector(".market-regime-disclaimer");
 if(eyebrow)eyebrow.textContent=ar?"رصد حالة السوق":"MARKET REGIME DETECTION";if(heading)heading.textContent=ar?"حالة السوق":"Market Regime";
 if(disclaimer)disclaimer.textContent=ar?"سياق وصفي مبني على الشموع المكتملة؛ قد تتغير الحالة سريعًا ولا يمثل توصية تداول.":"Descriptive context from completed candles; regimes can change quickly and are not trading instructions.";
 const title=byId("market-regime-label");if(title){title.textContent=labels[regime]||labels.insufficient_data;title.className="market-regime-badge "+(regime==="bullish_trend"?"bullish":regime==="bearish_trend"?"bearish":regime==="high_volatility"?"warning":"neutral");}
 const set=(id,value)=>{const n=byId(id);if(n)n.textContent=value==null?"—":String(value);};
 set("market-regime-direction",dirs[String(data?.direction||"").toLowerCase()]||(ar?"غير محدد":"Unknown"));
 set("market-regime-strength",data?.trend_strength==null?"—":Number(data.trend_strength).toFixed(1));
 set("market-regime-volatility",data?.volatility_percentile!=null?Number(data.volatility_percentile).toFixed(0)+"% · "+(ar?"مئين ATR":"ATR percentile"):data?.volatility!=null?Number(data.volatility).toFixed(2)+"% · "+(ar?"من السعر":"of price"):"—");
 set("market-regime-liquidity",data?.liquidity==null?"—":Number(data.liquidity).toFixed(2)+"x · "+(Number(data.liquidity)>=1?(ar?"أعلى من المتوسط":"Above average"):(ar?"أقل من المتوسط":"Below average")));
 const rsi=Number(data?.momentum),rsiStatus=byId("market-regime-rsi-status");
 if(rsiStatus){const overbought=Number.isFinite(rsi)&&rsi>70,oversold=Number.isFinite(rsi)&&rsi<30;rsiStatus.hidden=!(overbought||oversold);rsiStatus.textContent=overbought?(ar?"تشبع شرائي":"Overbought"):oversold?(ar?"تشبع بيعي":"Oversold"):"";rsiStatus.className="market-regime-rsi-status market-regime-badge "+(overbought?"warning":oversold?"bearish":"neutral");}
 set("market-regime-momentum",data?.momentum==null?"—":"RSI "+rsi.toFixed(1)+" · "+(rsi>=55?(ar?"إيجابي":"Positive"):rsi<=45?(ar?"سلبي":"Negative"):(ar?"محايد":"Neutral")));
 const marketLabel=ar?(data?.market==="futures"?"عقود دائمة":"فوري"):String(data?.market||"spot").toUpperCase();
 set("market-regime-source",String(data?.exchange||"").toUpperCase()+" · "+marketLabel+" · "+(data?.interval||"—")+" · "+(data?.candle_count||0)+" "+(ar?"شمعة":"candles"));
 [["market-regime-direction-label",ar?"الاتجاه":"Direction"],["market-regime-volatility-label",ar?"التذبذب / السعر":"ATR / Price"],["market-regime-liquidity-label",ar?"السيولة النسبية":"Relative liquidity"],["market-regime-momentum-label",ar?"الزخم":"Momentum"],["market-regime-source-label",ar?"مصدر البيانات / الإطار":"Data source / timeframe"]].forEach(x=>set(x[0],x[1]));
 const reasons=byId("market-regime-reasons");if(reasons){reasons.replaceChildren();const translations={"Early bullish alignment; ADX(14) is below 25, so trend strength is not yet confirmed.":"صعود مبكر؛ ADX أقل من 25، لذلك لم تتأكد قوة الاتجاه بعد.","Price and EMA20/50/200 are aligned upward.":"السعر والمتوسطات EMA20/50/200 مصطفّة في اتجاه صاعد.","Price and EMA20/50/200 are aligned downward.":"السعر والمتوسطات EMA20/50/200 مصطفّة في اتجاه هابط.","EMA structure is not aligned in one direction.":"ترتيب المتوسطات المتحركة لا يؤكد اتجاهًا واحدًا.","Trend strength or moving-average alignment is not decisive.":"قوة الاتجاه أو ترتيب المتوسطات لا يحسم الاتجاه.","ADX(14) is low, indicating limited directional trend strength.":"مؤشر ADX(14) منخفض، ما يعني ضعف قوة الاتجاه.","At least 220 valid candles and complete EMA/ADX/ATR values are required.":"يلزم توفر 220 شمعة صحيحة على الأقل وقيم مكتملة لمؤشرات EMA وADX وATR.","Price and ATR must be positive to classify the market.":"يجب أن يكون السعر وقيمة ATR موجبين لتصنيف حالة السوق.","Not enough valid ATR history to compare current volatility.":"السجل المتاح لمؤشر ATR غير كافٍ لمقارنة مستوى التذبذب الحالي.","ADX(14) is low, indicating limited directional trend strength.":"مؤشر ADX(14) منخفض، ما يشير إلى ضعف قوة الاتجاه."};(Array.isArray(data?.reasons)?data.reasons:[]).forEach(reason=>{const li=document.createElement("li"),s=String(reason),m=s.match(/^ADX\(14\) is ([\d.]+), indicating an established trend\.$/),v=s.match(/^Current ATR is in the ([\d.]+)th percentile of its recent 100-candle history\.$/);li.textContent=ar?(translations[s]||(m?"مؤشر ADX(14) عند "+m[1]+" ويشير إلى اتجاه راسخ.":v?"يقع تذبذب ATR عند المئين "+v[1]+" من آخر 100 شمعة.":(typeof translateAnalysisReason==="function"?translateAnalysisReason(s):s))):s;reasons.append(li);});if(!reasons.childElementCount){const li=document.createElement("li");li.textContent=ar?"تم اشتقاق الحالة من بيانات المؤشرات الحالية؛ لا تتوفر تفاصيل تفسيرية إضافية.":"Regime derived from current indicator data; no additional explanation is available.";reasons.append(li);}}
}