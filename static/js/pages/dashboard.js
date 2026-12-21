async function loadDashboardSnapshot() {
  const symbol = byId("symbol")?.value?.trim().toUpperCase();
  if (!symbol || !byId("overview")) return;
  const query = new URLSearchParams({
    symbol, interval: byId("interval").value, market: byId("market").value,
    exchange: byId("exchange").value, strategy: byId("strategy").value, limit: "500"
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
    renderMarketRegime(data.market_regime);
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
      : `Updated: ${new Date(evidence.as_of).toLocaleString("en-US")} · Source: ${evidence.source}`;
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
    byId("ema20-toggle")?.addEventListener("click", () => {
      const button = byId("ema20-toggle");
      const visible = !button.classList.contains("active");
      button.classList.toggle("active", visible);
      ema20Series?.applyOptions({ visible });
    });
    byId("ema50-toggle")?.addEventListener("click", () => {
      const button = byId("ema50-toggle");
      const visible = !button.classList.contains("active");
      button.classList.toggle("active", visible);
      ema50Series?.applyOptions({ visible });
    });
    byId("chart-fit")?.addEventListener("click", () => chart?.timeScale().fitContent());
    analyzeMarket();
    startLiveMarketRefresh();
  }
  // Main analysis also updates the overview; avoid a duplicate large-candle request.
  if (byId("market-news-list")) {
    loadDashboardNews(); loadDashboardMarketPulse();
    if (byId("news-refresh")) byId("news-refresh").addEventListener("click", loadDashboardNews);
    window.setInterval(loadDashboardNews, 300000);
    window.setInterval(loadDashboardMarketPulse, 60000);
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
  const ar = currentLanguage === "ar";
  try {
    const exchange = byId("exchange")?.value || "okx";
    const data = await fetchJson(apiUrl(`/api/market-intelligence?market=spot&exchange=${encodeURIComponent(exchange)}`));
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
    byId("market-pulse-asof").textContent = `${ar ? "آخر تحديث" : "Updated"} · ${stamp.toLocaleTimeString("en-US", {hour:"2-digit",minute:"2-digit",hourCycle:"h23"})}`;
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
  dashboardNewsItems.slice(0, 6).forEach((item) => {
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
      date.textContent = new Date(Number(item.publishedAt) * 1000).toLocaleString("en-US", {dateStyle:"medium",timeStyle:"short"});
    }
    meta.append(source, date);
    const link = document.createElement("a");
    link.className = "market-news-title";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = ar
      ? (item.titleAr || "العنوان متاح باللغة الأصلية")
      : (item.title || "Untitled headline");
    card.append(meta, link);
    if (item.summary && (!ar || item.summaryAr)) {
      const summary = document.createElement("p");
      summary.className = "market-news-summary is-collapsed";
      summary.textContent = ar ? item.summaryAr : item.summary;
      card.append(summary);
    } else if (item.summary && ar) {
      const summary = document.createElement("p");
      summary.className = "market-news-summary is-collapsed";
      summary.textContent = "الملخص غير متاح بالعربية؛ افتح المصدر الأصلي.";
      card.append(summary);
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
  byId("market-news-show-all")?.remove();
  if (dashboardNewsItems.length > 6) {
    const toggle = document.createElement("button"); toggle.id = "market-news-show-all"; toggle.type = "button"; toggle.className = "secondary-button"; toggle.textContent = ar ? "عرض الكل" : "Show all";
    toggle.addEventListener("click", () => {
      if (toggle.dataset.expanded !== "true") { toggle.dataset.expanded = "true"; toggle.textContent = ar ? "عرض أقل" : "Show less";
        dashboardNewsItems.slice(6).forEach((item) => { if (!item || typeof item.url !== "string" || !item.url.startsWith("https://")) return; const card=document.createElement("article"); card.className="market-news-item"; const meta=document.createElement("div"); meta.className="market-news-meta"; const source=document.createElement("span"); source.className="news-source"; source.textContent=item.source||(ar?"مصدر إخباري":"Market news"); const date=document.createElement("time"); if(Number(item.publishedAt)>0){date.dateTime=new Date(Number(item.publishedAt)*1000).toISOString();date.textContent=new Date(Number(item.publishedAt)*1000).toLocaleString("en-US",{dateStyle:"medium",timeStyle:"short"});} meta.append(source,date); const link=document.createElement("a");link.className="market-news-title";link.href=item.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent=(ar?item.titleAr:item.title)||item.title||(ar?"عنوان غير متاح":"Untitled headline");card.append(meta,link); if(item.summary){const summary=document.createElement("p");summary.className="market-news-summary is-collapsed";summary.textContent=(ar?item.summaryAr:item.summary)||item.summary||"";card.append(summary);} const more=document.createElement("a");more.className="news-read-more";more.href=item.url;more.target="_blank";more.rel="noopener noreferrer";more.textContent=ar?"اقرأ المزيد":"Read full story";card.append(more);list.append(card); });
      } else { renderDashboardNews(dashboardNewsItems); }
    }); list.after(toggle);
  }
}
async function loadDashboardNews() {
  if (!byId("market-news-list")) return;
  const status = byId("news-status");
  const button = byId("news-refresh");
  const ar = currentLanguage === "ar";
  if (button) button.disabled = true;
  if (status) status.textContent = ar ? "جارٍ تحميل آخر أخبار السوق…" : "Loading the latest market headlines…";
  try {
    const data = await fetchJson(apiUrl(`/api/news?limit=30&lang=${ar ? "ar" : "en"}`));
    renderDashboardNews(data.items || []);
    const count = dashboardNewsItems.length;
    if (status) {
      status.textContent = count
        ? (data.stale
          ? (ar ? "تعذر تحديث المصادر الآن؛ نعرض آخر الأخبار المحفوظة مؤقتًا." : "Publishers are temporarily unavailable; showing the last cached headlines.")
          : (ar ? `تم تحميل ${count} خبرًا من مصادر إخبارية عامة.` : `Showing ${count} headlines from public news publishers.`))
        : (ar ? "لا توجد أخبار متاحة حاليًا. حاول التحديث بعد قليل." : "No headlines are available right now. Please try again shortly.");
    }
  } catch (error) {
    if (status) status.textContent = ar ? "تعذر تحميل الأخبار حاليًا. حاول التحديث مرة أخرى." : "Market news could not be loaded. Please try again.";
    console.warn("Market news unavailable:", error);
  } finally {
    if (button) button.disabled = false;
  }
}

// Keep market headlines fresh while the dashboard is open. The API cache is
// five minutes, so this polling cadence avoids unnecessary publisher requests.
if (byId("market-news-list") && !window.__cryptoScopeNewsPolling) {
  window.__cryptoScopeNewsPolling = window.setInterval(() => {
    if (document.visibilityState === "visible" && !byId("news-refresh")?.disabled) {
      loadDashboardNews();
    }
  }, 5 * 60 * 1000);
}

let latestMarketRegime = null;

function refreshDashboardLanguage() {
  if (latestMarketRegime) renderMarketRegime(latestMarketRegime);
  // Re-fetch localized payloads after a language switch so dynamic market
  // breadth descriptions and publisher headlines never remain in the old language.
  if (byId("market-pulse")) loadDashboardMarketPulse();
  if (byId("market-news-list")) loadDashboardNews();
}

function renderMarketRegime(data) {
  latestMarketRegime = data || null;
  const card = byId("market-regime");
  if (!card) return;
  const ar = currentLanguage === "ar";
  const labels = {
    bullish_trend: ar ? "اتجاه صاعد" : "Bullish trend",
    bearish_trend: ar ? "اتجاه هابط" : "Bearish trend",
    ranging: ar ? "سوق عرضي" : "Range-bound",
    high_volatility: ar ? "تقلبات مرتفعة" : "High volatility",
    transition: ar ? "مرحلة انتقالية / مختلطة" : "Transition / mixed",
    insufficient_data: ar ? "بيانات غير كافية" : "Insufficient data"
  };
  const regime = data?.regime || "insufficient_data";
  const eyebrow = card.querySelector(".eyebrow");
  const heading = card.querySelector("h2");
  const disclaimer = card.querySelector(".market-regime-disclaimer");
  if (eyebrow) eyebrow.textContent = ar ? "رصد حالة السوق" : "MARKET REGIME DETECTION";
  if (heading) heading.textContent = ar ? "حالة السوق" : "Market Regime";
  if (disclaimer) disclaimer.textContent = ar ? "سياق وصفي فقط. قد تتغير حالة السوق سريعًا؛ وهذا ليس توجيهًا للتداول." : "Descriptive context only. Regimes can change quickly; this is not a trading instruction.";
  const title = byId("market-regime-label");
  const direction = byId("market-regime-direction");
  const strength = byId("market-regime-strength");
  const volatility = byId("market-regime-volatility");
  const reasons = byId("market-regime-reasons");
  if (title) {
    title.textContent = labels[regime] || labels.insufficient_data;
    title.classList.toggle("bullish", regime === "bullish_trend");
    title.classList.toggle("bearish", regime === "bearish_trend");
  }
  if (direction) direction.textContent = `${ar ? "الاتجاه" : "Direction"}: ${ar ? (translated(data?.direction) || "—") : (data?.direction || "—")}`;
  if (strength) strength.textContent = data?.trend_strength == null ? "—" : `${ar ? "قوة الاتجاه" : "ADX strength"}: ${Number(data.trend_strength).toFixed(1)}`;
  if (volatility) volatility.textContent = data?.volatility_percentile == null
    ? (ar ? "مئين التقلبات: —" : "Volatility percentile: —")
    : `${ar ? "مئين التقلبات" : "Volatility percentile"}: ${Number(data.volatility_percentile).toFixed(0)}%`;
  if (reasons) {
    reasons.replaceChildren();
    (Array.isArray(data?.reasons) ? data.reasons : []).forEach((reason) => {
      const item = document.createElement("li");
      item.textContent = reason;
      reasons.append(item);
    });
    if (!reasons.childElementCount) {
      const item = document.createElement("li");
      item.textContent = ar ? "شغّل التحليل لعرض حالة السوق." : "Run analysis to view the current market regime.";
      reasons.append(item);
    }
  }
}
