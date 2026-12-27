applyLanguage(currentLanguage);
loadTradingPairs();

// A completed SWR refresh re-renders only the currently mounted module, from the just-updated cache.
window.addEventListener("cryptoscope:api-refreshed", event => {
  if (document.visibilityState !== "visible") return;
  let path = "";
  try { path = new URL(event.detail?.url || "", location.href).pathname; } catch {}
  if (path === "/api/market-universe") {
    if (byId("pair-picker-status")) loadTradingPairs();
    if (byId("global-market-list")) loadGlobalMarket();
  } else if (path === "/api/market-intelligence" && byId("breadth-status")) {
    loadMarketBreadth();
  } else if ((path === "/api/derivatives" || path === "/api/order-book") && byId("derivatives-status")) {
    loadDerivativesAndBook();
  } else if (path === "/api/opportunity-radar") {
    if (byId("scanner")) refreshScanner();
    else if (typeof loadOpportunityRadar === "function") loadOpportunityRadar();
  } else if (path === "/api/markets" && byId("portfolio-holdings")) {
    refreshPortfolioPrices();
  } else if ((path === "/api/opportunities/live" || path === "/api/opportunities/history") && byId("opportunity-live-list")) {
    refreshLiveOpportunities();
  } else if ((path === "/api/analyze" || path === "/api/ticker") && byId("chart")) {
    // Prefetch warms several venues/timeframes. Only a refresh for the exact
    // controls currently mounted may trigger a visible analysis; unrelated
    // background cache revalidations must never abort/restart the active chart.
    let refreshed;
    try { refreshed = new URL(event.detail?.url || "", location.href); } catch { return; }
    const params = refreshed.searchParams;
    const current = {
      symbol: byId("symbol")?.value?.trim().toUpperCase() || "",
      market: byId("market")?.value || "",
      exchange: byId("exchange")?.value || "",
      interval: byId("interval")?.value || ""
    };
    const matchesCurrentContext = params.get("symbol")?.trim().toUpperCase() === current.symbol
      && params.get("market") === current.market
      && params.get("exchange") === current.exchange
      && (path !== "/api/analyze" || params.get("interval") === current.interval);
    if (matchesCurrentContext) analyzeMarket();
  } else if ((path === "/api/analyze" || path === "/api/ticker") && byId("overview")) {
    loadDashboardSnapshot();
  } else if (path === "/api/analyze" && byId("unified-intelligence")) {
    loadSignalsPage();
  } else if (path === "/api/live-evidence" && byId("live-evidence-grid")) {
    refreshLiveEvidence("funding"); refreshLiveEvidence("book");
  }
});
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


