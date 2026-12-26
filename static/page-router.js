"use strict";
/*
 * Retired compatibility entry point.
 * FastAPI serves each page directly. Navigation is rendered exclusively by
 * /static/js/shared/sidebar-parity.js. Never clone or rebuild it from legacy HTML.
 */
(() => {
  const sidebar = document.getElementById("primary-sidebar");
  if (!sidebar) return;
  document.documentElement.dataset.sidebarRouter = "retired";
})();
