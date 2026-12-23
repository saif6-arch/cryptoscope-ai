/* CryptoScope AI page module loader. Loads shared foundations first, then only page features. */
(() => {
  if (window.__CRYPTOSCOPE_MODULES_LOADING__) return;
  window.__CRYPTOSCOPE_MODULES_LOADING__ = true;
  const page = document.querySelector("[data-page]")?.dataset.page || "dashboard";
  const shared = [
    "shared/core.js",
    "shared/language-state.js",
    "shared/language-ui.js",
    "shared/theme.js"
  ];
  const pageModules = {
    dashboard: ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"],
    analysis: ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"],
    "global-market": ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"],
    scanner: ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"],
    opportunities: ["pages/market.js", "pages/opportunities.js"],
    "market-breadth": ["pages/market.js", "pages/market-intelligence.js", "pages/dashboard.js"],
    signals: ["pages/analysis.js", "pages/market.js", "pages/dashboard.js"],
    derivatives: ["pages/market.js", "pages/market-intelligence.js", "pages/dashboard.js"],
    alerts: ["pages/market.js", "pages/alerts.js", "pages/dashboard.js"],
    portfolio: ["pages/market.js", "pages/portfolio.js"],
    "strategy-lab": ["pages/market.js", "pages/strategy-backtest.js"],
    workspace: [
      "pages/analysis.js", "pages/market.js", "pages/market-intelligence.js",
      "pages/dashboard.js", "pages/alerts.js", "pages/portfolio.js",
      "pages/strategy-backtest.js", "pages/opportunities.js"
    ]
  };
  const files = [...shared, ...(pageModules[page] || pageModules.dashboard), "shared/bootstrap.js", "shared/mobile-nav.js", "shared/account-ui.js"];
  const moduleBase = new URL("./js/", document.currentScript?.src || location.href);
  const load = (file) => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const moduleVersion = page === "workspace" ? "20261223-workspace-fixes2" : "20261223-pro-workspace-bundle2";
    script.src = `${new URL(file, moduleBase).href}?v=${moduleVersion}`;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load frontend module: ${file}`));
    document.head.append(script);
  });
  (async () => {
    try {
      for (const file of files) await load(file);
      document.documentElement.dataset.modulesReady = "true";
      document.dispatchEvent(new CustomEvent("cryptoscope:modules-ready", { detail: { page, modules: files } }));
    } catch (error) {
      console.error("CryptoScope frontend initialization failed:", error);
      const status = document.getElementById("error") || document.getElementById("opportunity-status");
      if (status) status.textContent = "Some page features could not be loaded. Refresh to retry.";
    }
  })();
})();
