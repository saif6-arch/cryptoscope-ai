/* CryptoScope AI page module loader. Loads shared foundations first, then only page features. */
(() => {
  if (window.__CRYPTOSCOPE_MODULES_LOADING__) return;
  window.__CRYPTOSCOPE_MODULES_LOADING__ = true;
  const page = document.querySelector("[data-page]")?.dataset.page || "dashboard";
  const marketPreferenceKeys = {
    exchange: "cryptoscope-market-exchange",
    market: "cryptoscope-market-type",
    symbol: "cryptoscope-market-symbol",
    "scanner-exchange": "cryptoscope-scanner-exchange",
    "scanner-market": "cryptoscope-scanner-market"
  };
  try {
    Object.entries(marketPreferenceKeys).forEach(([id, key]) => {
      const control = document.getElementById(id);
      const saved = localStorage.getItem(key);
      if (control && (id === "exchange" || id === "scanner-exchange")) {
        control.value = "binance";
        control.disabled = true;
        control.setAttribute("aria-label", "Binance primary market data source");
        try { localStorage.setItem(key, "binance"); } catch {}
      } else if (control && saved && [...control.options].some(option => option.value === saved)) control.value = saved;
    });
  } catch {}
  document.querySelectorAll('select[id$="exchange"]').forEach(control => {
    control.querySelectorAll("option").forEach(option => {
      const primary = option.value === "binance";
      option.hidden = !primary;
      option.disabled = !primary;
    });
    if ([...control.options].some(option => option.value === "binance")) control.value = "binance";
    control.disabled = true;
    control.setAttribute("aria-label", "Binance is the platform primary market-data source");
  });
  document.addEventListener("change", event => {
    const id = event.target?.id, key = marketPreferenceKeys[id];
    if (!key || !event.target.value) return;
    try { localStorage.setItem(key, event.target.value); } catch {}
  });
  const shared = [
    "shared/numeric-tone.js",
    "shared/sidebar-parity.js",
    "shared/global-cache.js",
    "shared/core.js",
    "shared/numeric-polling.js",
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
    ],
  };
  const files = [...shared, ...(pageModules[page] || pageModules.dashboard), "shared/bootstrap.js", "shared/mobile-nav.js", "shared/account-ui.js"];
  const syncSidebarActiveLink = () => {
    const pageSlug = document.querySelector("[data-page]")?.dataset.page || "dashboard";
    const routePath = location.pathname.replace(/\/+$/, "");
    const current = routePath || `/${pageSlug}`;
    const links = [...document.querySelectorAll("#primary-sidebar .nav-link[href]")];
    const pathOf = link => (link.pathname || "").replace(/\/+$/, "");
    let activeLink = links.find(link => pathOf(link) === current);
    if (!activeLink) activeLink = links.find(link => pathOf(link) === `/${pageSlug}`);
    links.forEach(link => {
      const active = link === activeLink;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  };
  let assetManifest = null;
  const load = (file) => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const asset = assetManifest?.assets?.[`js/${file}`];
    // A manifest is an optimization, not a runtime dependency. Older deployments
    // and partially rolled-out static trees must still load canonical modules.
    script.async = false;
    script.src = asset?.url || `/static/js/${file}`;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load frontend module: ${file}`));
    document.head.append(script);
  });
  (async () => {
    try {
      try {
        const manifestResponse = await fetch("/static/asset-manifest.json", { cache: "no-store" });
        if (!manifestResponse.ok) throw new Error(`Asset manifest HTTP ${manifestResponse.status}`);
        const candidate = await manifestResponse.json();
        if (!candidate || typeof candidate.assets !== "object" || !candidate.assets) {
          throw new Error("Asset manifest has an invalid schema");
        }
        assetManifest = candidate;
      } catch (manifestError) {
        // Keep the page operational on deployments that predate hashed assets.
        assetManifest = null;
        console.warn("Hashed asset manifest unavailable; loading canonical modules:", manifestError);
      }
      await Promise.all(files.map(load));
      syncSidebarActiveLink();
      document.documentElement.dataset.modulesReady = "true";
      document.dispatchEvent(new CustomEvent("cryptoscope:modules-ready", { detail: { page, modules: files } }));

      const prefetchedDocuments = new Set();
      const prefetchedData = new Set();
      const currentValue = (id, fallback) => document.getElementById(id)?.value || fallback;
      const routeDataUrls = (path) => {
        const exchange = currentValue("exchange", "binance");
        const market = currentValue("market", "spot");
        const symbol = currentValue("symbol", "BTCUSDT").trim().toUpperCase();
        const interval = currentValue("interval", "1h");
        const pair = new URLSearchParams({ symbol, exchange });
        const book = new URLSearchParams({ symbol, market, exchange, limit: "20" });
        const analysis = new URLSearchParams({ symbol, interval, market, exchange, strategy: currentValue("strategy", "all"), include_strategy: "false", limit: "500" });
        const evidence = new URLSearchParams({ symbol, interval, market, exchange });
        const ticker = new URLSearchParams({ symbol, market, exchange });
        const universe = new URLSearchParams({ exchange, market, search: "", page: "1", page_size: "100", sort: "volume", order: "desc" });
        const scanner = new URLSearchParams({
          exchange: currentValue("scanner-exchange", exchange),
          market: currentValue("scanner-market", market),
          interval: currentValue("scanner-interval", "4h"),
          limit: currentValue("scanner-limit", "10"),
          min_volume: "1000000", compact: "true"
        });
        if (path === "/dashboard" || path === "/analysis") return [`/api/analyze?${analysis}`, `/api/ticker?${ticker}`];
        if (path === "/signals") return [`/api/analyze?${analysis}`, `/api/evidence-intelligence?${evidence}`];
        if (path === "/market-breadth") return [`/api/market-intelligence?${new URLSearchParams({ market, exchange })}`];
        if (path === "/derivatives") return [`/api/derivatives?${pair}`, `/api/order-book?${book}`];
        if (path === "/global-market") return [`/api/market-universe?${new URLSearchParams({ ...Object.fromEntries(universe), page_size: "25" })}`];
        if (path === "/scanner") return [`/api/opportunity-radar?${scanner}`];
        if (path === "/portfolio") {
          try {
            const saved = JSON.parse(localStorage.getItem("cryptoscope-virtual-portfolio-v1") || "[]");
            const holdings = Array.isArray(saved) ? saved : Array.isArray(saved?.holdings) ? saved.holdings : [];
            const symbols = [...new Set(holdings.map(item => item?.symbol).filter(Boolean))].slice(0, 20);
            if (symbols.length) return [`/api/markets?${new URLSearchParams({ symbols: symbols.join(","), market, exchange })}`];
          } catch {}
        }
        if (path === "/opportunities") return ["/api/opportunities/live", "/api/opportunities/history?limit=100"];
        if (path === "/workspace") return [
          `/api/analyze?${analysis}`, `/api/evidence-intelligence?${evidence}`,
          `/api/market-intelligence?${new URLSearchParams({ market, exchange })}`,
          `/api/derivatives?${pair}`, `/api/order-book?${book}`,
          `/api/opportunity-radar?${scanner}`, `/api/market-universe?${universe}`
        ];
        return [];
      };
      const prefetchQueue = [];
      let activePrefetches = 0;
      const schedulePrefetch = (url) => new Promise(resolve => {
        prefetchQueue.push({ url, resolve });
        const pump = () => {
          while (activePrefetches < 4 && prefetchQueue.length) {
            const job = prefetchQueue.shift();
            activePrefetches++;
            Promise.resolve().then(() => window.fetchJson(job.url))
              .then(value => job.resolve(value))
              .catch(() => { prefetchedData.delete(job.url); job.resolve(null); })
              .finally(() => { activePrefetches--; pump(); });
          }
        };
        pump();
      });
      const prefetchRoute = (link) => {
        const target = new URL(link.href, location.href);
        if (target.origin !== location.origin || target.pathname === location.pathname) return;
        if (!prefetchedDocuments.has(target.href)) {
          prefetchedDocuments.add(target.href);
          const hint = document.createElement("link");
          hint.rel = "prefetch"; hint.href = target.href; hint.as = "document";
          document.head.append(hint);
        }
        const urls = routeDataUrls(target.pathname);
        const jobs = urls.flatMap(url => {
          if (prefetchedData.has(url) || typeof window.fetchJson !== "function") return [];
          prefetchedData.add(url);
          return [schedulePrefetch(url)];
        });
        return Promise.allSettled(jobs);
      };
      if (typeof window.prefetchMarketContexts === "function") window.prefetchMarketContexts().catch(error => console.warn("Market context prefetch unavailable:", error));
      // Warm workspace evidence immediately on direct entry as well as on navigation hover.
      if (page === "workspace" && typeof window.fetchJson === "function") {
        routeDataUrls("/workspace").forEach(url => {
          if (prefetchedData.has(url)) return;
          prefetchedData.add(url);
          schedulePrefetch(url);
        });
      }
      document.querySelectorAll("#primary-sidebar .nav-link[href^='/'], .sidebar .nav-link[href^='/']").forEach(link => {
        ["pointerenter", "focus", "touchstart"].forEach(type => link.addEventListener(type, () => prefetchRoute(link), { passive: true }));
      });
      // Warm the highest-value modules on first entry; keep the burst bounded.
      if (page === "workspace") {
        const links = [...document.querySelectorAll("#primary-sidebar .nav-link[href^='/'], .sidebar .nav-link[href^='/']")];
        const warm = links.filter(link => {
          const path = new URL(link.href, location.href).pathname;
          if (path === location.pathname) return false;
          if (path === "/market-breadth" && byId("breadth-status")) return false;
          if (path === "/derivatives" && byId("derivatives-status")) return false;
          if (path === "/scanner" && byId("scanner-status")) return false;
          if (path === "/global-market" && byId("global-market-list")) return false;
          if (path === "/portfolio" && byId("portfolio-holdings")) return false;
          if (path === "/opportunities" && byId("opportunity-live-list")) return false;
          return true;
        });
        let cursor = 0, active = 0;
        const pump = () => {
          while (active < 3 && cursor < warm.length) {
            const link = warm[cursor++]; active++;
            Promise.resolve().then(() => prefetchRoute(link)).finally(() => { active--; if (cursor < warm.length) pump(); });
          }
        };
        window.setTimeout(pump, 250);
      }
    } catch (error) {
      console.error("CryptoScope frontend initialization failed:", error);
      const status = document.getElementById("error") || document.getElementById("opportunity-status");
      if (status) status.textContent = "Some page features could not be loaded. Refresh to retry.";
    }
  })();
})();
