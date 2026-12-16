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

function initializePageData() {
  if (byId("pair-picker-status")) loadTradingPairs();
  if (byId("chart")) { initChart(); analyzeMarket(); startLiveMarketRefresh(); }
  if (byId("overview")) loadDashboardSnapshot();
  if (byId("unified-intelligence")) loadSignalsPage();
  if (byId("global-market-list")) loadGlobalMarket();
  if (byId("six-assets-grid")) { refreshSixAssetWatchlist(); if (sixAssetRefreshTimer) window.clearInterval(sixAssetRefreshTimer); sixAssetRefreshTimer = window.setInterval(refreshSixAssetWatchlist, 30000); }
  if (byId("scanner")) refreshScanner();
  if (byId("breadth-refresh")) loadMarketBreadth();
  if (byId("derivatives-refresh")) { loadDerivativesAndBook(); window.setInterval(loadDerivativesAndBook, 30000); }
  if (byId("alerts-list")) { renderAlerts(); if (byId("alert-type")) updateAlertValueField(); monitorSmartAlerts(); window.setInterval(monitorSmartAlerts, 60000); }
}
document.addEventListener("cryptoscope:modules-ready", initializePageData, { once: true });
