/* Shared, non-destructive numeric market polling. */
(() => {
  "use strict";
  if (window.CryptoScopeNumericPolling) return;

  const POLL_MS = 5000;
  const TIMEOUT_MS = 4500;
  const active = new Map();
  const readPath = (value, path) => String(path || "").split(".").filter(Boolean).reduce((item, key) => item == null ? undefined : item[key], value);
  const validNumber = value => value !== null && value !== undefined && value !== "" && (typeof value === "number" || typeof value === "string") && Number.isFinite(Number(value));
  const rowsFrom = (payload, root) => {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== "object" || !Object.keys(payload).length) return [];
    for (const key of ["items", "markets", "results", "data"]) {
      if (Array.isArray(payload[key])) return payload[key];
    }
    return payload.symbol || payload.id || root?.dataset.numericKey === "__singleton__" ? [payload] : [];
  };
  const formatValue = (value, node) => {
    const decimals = Number(node.dataset.decimals);
    const maximumFractionDigits = Number.isInteger(decimals) && decimals >= 0 && decimals <= 12 ? decimals : 8;
    return new Intl.NumberFormat("en-US", { maximumFractionDigits }).format(Number(value));
  };

  function patchRoot(root, payload) {
    const rows = rowsFrom(payload, root);
    if (!rows.length) return 0;
    const keyName = root.dataset.numericKey || "symbol";
    const byKey = new Map();
    for (const row of rows) {
      const key = row?.[keyName] ?? row?.symbol ?? row?.id ?? (keyName === "__singleton__" ? "__singleton__" : null);
      if (key !== null && key !== undefined && String(key).trim()) byKey.set(String(key).toUpperCase(), row);
    }
    let updated = 0;
    root.querySelectorAll("bdi[data-poll-symbol][data-poll-field]").forEach(node => {
      const row = byKey.get(String(node.dataset.pollSymbol).toUpperCase());
      if (!row) return;
      const value = readPath(row, node.dataset.pollField);
      if (!validNumber(value)) return;
      node.dir = "ltr";
      node.style.unicodeBidi = "isolate";
      const multiplier = Number(node.dataset.multiplier);
      const scaled = Number(value) * (Number.isFinite(multiplier) ? multiplier : 1);
      if (!Number.isFinite(scaled)) return;
      node.textContent = (node.dataset.prefix || "") + formatValue(scaled, node) + (node.dataset.suffix || "");
      const signTarget = node.closest(".six-asset-change,.radar-change,.market-tools-sign,#funding-rate,#breadth-average");
      if (signTarget) {
        const sign = scaled > 0 ? "positive" : scaled < 0 ? "negative" : "flat";
        ["positive","negative","flat","neutral"].forEach(name => signTarget.classList.remove(name));
        signTarget.classList.add(sign);
        if (signTarget.classList.contains("market-tools-sign")) signTarget.dataset.sign = sign;
      }
      updated++;
    });
    return updated;
  }

  async function tick(root) {
    const state = active.get(root);
    if (!state || !root.isConnected) return;
    if (document.visibilityState === "hidden") {
      state.timer = window.setTimeout(() => tick(root), POLL_MS);
      return;
    }
    if (state.timer) window.clearTimeout(state.timer);
    state.timer = null;
    const startedAt = Date.now();
    const sequence = ++state.sequence;
    if (state.controller) state.controller.abort("superseded");
    const controller = new AbortController();
    state.controller = controller;
    const timeout = window.setTimeout(() => controller.abort("poll timeout"), TIMEOUT_MS);
    try {
      const response = await fetch(root.dataset.numericPollUrl, {
        method: "GET", cache: "no-store", headers: { Accept: "application/json" }, signal: controller.signal
      });
      if (!response.ok) throw new Error("Market poll HTTP " + response.status);
      const payload = await response.json();
      if (sequence !== state.sequence || controller.signal.aborted || !payload || typeof payload !== "object") return;
      const updated = patchRoot(root, payload);
      if (!updated) { root.dataset.numericPollState = "stale"; return; }
      state.lastSuccessAt = Date.now();
      root.dataset.numericPollState = "live";
    } catch (error) {
      if (sequence === state.sequence && error?.name !== "AbortError") root.dataset.numericPollState = "stale";
      // Never clear or replace a numeric node on timeout, invalid payload, or feed error.
    } finally {
      window.clearTimeout(timeout);
      if (state.controller === controller) state.controller = null;
      if (active.get(root) === state && root.isConnected && sequence === state.sequence) {
        const delay = Math.max(0, POLL_MS - (Date.now() - startedAt));
        state.timer = window.setTimeout(() => tick(root), delay);
      }
    }
  }

  function register(root) {
    if (!(root instanceof Element) || !root.matches("[data-numeric-poll-url]") || active.has(root)) return;
    const state = { sequence: 0, controller: null, timer: null, lastSuccessAt: 0 };
    active.set(root, state);
    tick(root);
  }

  function scan(scope = document) {
    if (scope instanceof Element && scope.matches("[data-numeric-poll-url]")) register(scope);
    scope.querySelectorAll?.("[data-numeric-poll-url]").forEach(register);
  }

  function stop(root) {
    const state = active.get(root);
    if (!state) return;
    state.sequence++;
    state.controller?.abort("poll stopped");
    if (state.timer) window.clearTimeout(state.timer);
    active.delete(root);
  }

  const observer = new MutationObserver(records => {
    for (const record of records) record.addedNodes.forEach(node => {
      if (node instanceof Element) scan(node);
    });
  });
  if (document.documentElement) observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") active.forEach((state, root) => { if (state.timer) window.clearTimeout(state.timer); state.timer = null; tick(root); });
    else active.forEach(state => { state.sequence++; state.controller?.abort("page hidden"); if (state.timer) window.clearTimeout(state.timer); state.timer = null; });
  });
  document.addEventListener("pagehide", () => active.forEach((_, root) => stop(root)));
  window.CryptoScopeNumericPolling = Object.freeze({ register, scan, stop, tick, patchRoot, intervalMs: POLL_MS });
  scan();
})();
