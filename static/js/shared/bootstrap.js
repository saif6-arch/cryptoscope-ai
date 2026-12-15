applyLanguage(currentLanguage);
loadTradingPairs();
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


