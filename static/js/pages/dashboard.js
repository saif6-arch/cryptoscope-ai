async function loadDashboardSnapshot() {
  const symbol = byId("symbol")?.value?.trim().toUpperCase();
  if (!symbol || !byId("overview")) return;
  const query = new URLSearchParams({
    symbol, interval: byId("interval").value, market: byId("market").value,
    exchange: byId("exchange").value, strategy: byId("strategy").value, limit: "2200"
  });
  try {
    const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
    const latestCandleClose = Number(data.candles?.[data.candles.length - 1]?.close);
    if (Number.isFinite(latestCandleClose)) data.indicators.price = latestCandleClose;
    updateMarketStatus(data.bias);
    const values = {
      pair: data.symbol, price: format(data.indicators.price),
      score: `${data.score}/100`, bias: translated(data.bias),
      risk: translated(data.risk), explain: data.explanation
    };
    Object.entries(values).forEach(([id, value]) => { const node=byId(id); if(node) { if(id === "price") setLtrText(node, value ?? "—"); else node.textContent=value??"—"; } });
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
    setLtrText(byId("pulse-advancing"), advancing.toLocaleString("en-US"));
    setLtrText(byId("pulse-declining"), declining.toLocaleString("en-US"));
    setMixedText(byId("pulse-average"), `${average > 0 ? "+" : ""}${average.toFixed(2)}%`);
    byId("pulse-average").className = average > 0 ? "market-positive numeric-ltr" : average < 0 ? "market-negative numeric-ltr" : "neutral numeric-ltr";
    setMixedText(byId("pulse-volume"), `${Number(data.universeSize || 0).toLocaleString("en-US")} ${ar ? "زوج تداول" : "listed USDT pairs"}`);
    const total = advancing + declining + Number(data.unchanged || 0);
    const count = value => Number(value).toLocaleString("en-US");
    setMixedText(byId("market-pulse-summary"), ar
      ? (advancing > declining ? `الاتساع يميل للصعود: ${count(advancing)} سوقًا صاعدًا مقابل ${count(declining)} هابطًا من أصل ${count(total)}. هذا مقياس لاتساع السوق وليس إشارة شراء.` : declining > advancing ? `الاتساع يميل للهبوط: ${count(declining)} سوقًا هابطًا مقابل ${count(advancing)} صاعدًا من أصل ${count(total)}. هذا مقياس لاتساع السوق وليس إشارة بيع.` : `السوق متوازن تقريبًا: ${count(advancing)} صاعد و${count(declining)} هابط من أصل ${count(total)}. هذا مقياس لاتساع السوق وليس إشارة تداول.`)
      : (advancing > declining ? `Market breadth leans positive: ${count(advancing)} advancing versus ${count(declining)} declining markets out of ${count(total)}. Breadth is context, not a trade signal.` : declining > advancing ? `Market breadth leans negative: ${count(declining)} declining versus ${count(advancing)} advancing markets out of ${count(total)}. Breadth is context, not a trade signal.` : `Market breadth is balanced: ${count(advancing)} advancing and ${count(declining)} declining out of ${count(total)}. Breadth is context, not a trade signal.`));
    const stamp = new Date(Number(data.asOf || Date.now() / 1000) * 1000);
    setMixedText(byId("market-pulse-asof"), `${ar ? "آخر تحديث" : "Updated"} · ${stamp.toLocaleTimeString("en-US", {hour:"2-digit",minute:"2-digit"})}`);
  } catch (error) {
    byId("market-pulse-summary").textContent = ar ? "بيانات اتساع السوق غير متاحة حاليًا." : "Market breadth is temporarily unavailable.";
    console.warn("Market pulse unavailable:", error);
  }
}

let dashboardNewsItems = [];
let dashboardNewsExpanded = false;
function renderDashboardNews(items) {
  const list = byId("market-news-list");
  if (!list) return;
  const seenUrls = new Set(), seenTitles = new Set();
  dashboardNewsItems = (Array.isArray(items) ? items : []).filter(item => {
    if (!item || typeof item.url !== "string" || !item.url.startsWith("https://")) return false;
    const urlKey = item.url.trim().replace(/#.*$/, "").replace(/\/$/, "").toLowerCase();
    const titleKey = String(item.title || item.titleAr || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (seenUrls.has(urlKey) || (titleKey && seenTitles.has(titleKey))) return false;
    seenUrls.add(urlKey); if (titleKey) seenTitles.add(titleKey); return true;
  });
  list.replaceChildren();
  const ar = currentLanguage === "ar";
  const visibleItems = dashboardNewsExpanded ? dashboardNewsItems : dashboardNewsItems.slice(0, 6);
  visibleItems.forEach((item) => {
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
      setMixedText(date, new Date(Number(item.publishedAt) * 1000).toLocaleString("en-US", {dateStyle:"medium",timeStyle:"short"}));
    }
    meta.append(source, date);
    const untranslated = ar && (!item.titleAr || (item.summary && !item.summaryAr));
    const link = document.createElement("a");
    link.className = "market-news-title";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = (ar ? item.titleAr : item.title) || item.title || (ar ? "عنوان غير متاح" : "Untitled headline");
    card.append(meta, link);
    if (untranslated) {
      const sourceNote = document.createElement("span");
      sourceNote.className = "news-translation-note";
      sourceNote.textContent = "العنوان أو الملخص باللغة الأصلية للمصدر";
      card.append(sourceNote);
    }
    if (item.summary) {
      const summary = document.createElement("p");
      summary.className = "market-news-summary is-collapsed";
      summary.textContent = (ar ? item.summaryAr : item.summary) || item.summary || "";
      card.append(summary);
      const expand = document.createElement("button");
      expand.type = "button";
      expand.className = "news-summary-toggle";
      expand.textContent = ar ? "اقرأ المزيد" : "Read more";
      expand.addEventListener("click", () => {
        const collapsed = summary.classList.toggle("is-collapsed");
        expand.textContent = collapsed ? (ar ? "اقرأ المزيد" : "Read more") : (ar ? "عرض أقل" : "Show less");
      });
      card.append(expand);
    }
    list.append(card);
  });
  let showAll = list.parentElement?.querySelector("#dashboard-news-show-all") || (list.nextElementSibling?.id === "dashboard-news-show-all" ? list.nextElementSibling : null);
  if (!showAll) {
    showAll = document.createElement("button"); showAll.id = "dashboard-news-show-all";
    showAll.type = "button"; showAll.className = "secondary-button"; list.after(showAll);
    showAll.addEventListener("click", () => { dashboardNewsExpanded = !dashboardNewsExpanded; renderDashboardNews(dashboardNewsItems); });
  }
  showAll.hidden = dashboardNewsItems.length <= 6;
  showAll.setAttribute("aria-expanded", String(dashboardNewsExpanded));
  showAll.textContent = ar ? (dashboardNewsExpanded ? "عرض أقل" : "عرض الكل") : (dashboardNewsExpanded ? "Show less" : "Show all");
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
          ? (ar ? `تعذر تحديث المصادر؛ نعرض آخر ${count} عنوانًا محفوظًا.` : `Publishers are temporarily unavailable; showing ${count} cached headlines.`)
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


if (byId("market-news-list") && !window.__CRYPTOSCOPE_NEWS_REFRESH_TIMER) {
  window.__CRYPTOSCOPE_NEWS_REFRESH_TIMER = window.setInterval(() => {
    const button = byId("news-refresh");
    if (document.visibilityState === "visible" && !button?.disabled) loadDashboardNews();
  }, 5 * 60 * 1000);
}
