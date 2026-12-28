/* Shared, non-destructive numeric market polling. */
(() => {
  "use strict";
  if (window.CryptoScopeNumericPolling) return;

  const POLL_MS = 5000;
  const TIMEOUT_MS = 4500;
  const active = new Map();
  const scheduled = new Map();
  const silentStatusSelector = [
    ".status-message", ".market-tools-status", ".data-status-badge",
    ".trade-plan-livebar > span", "[data-refresh-indicator]", ".loading-spinner",
    ".news-skeleton", ".strategy-skeleton", "#tool-metadata", "#price-live-status",
    "#unified-updated-at", "#trade-plan-updated", "#trade-plan-countdown",
    "#levels-freshness", "#pair-picker-status", "#portfolio-status",
    "#scanner-status", "#global-market-status", "#breadth-status",
    "#derivatives-status", "#book-status", "#alerts-live-status",
    "#alerts-status", "#alerts-events-status"
  ].join(",");
  const placeholder = value => !String(value ?? "").trim() || /^(?:—|–|-|--|null|undefined|nan)$/i.test(String(value).trim());
  const numericText = value => /^\s*[$€£]?[-+]?\d[\d,]*(?:\.\d+)?\s*%?\s*$/.test(String(value ?? ""));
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
      const key = keyName === "__singleton__" ? "__singleton__" : (row?.[keyName] ?? row?.symbol ?? row?.id ?? null);
      if (key !== null && key !== undefined && String(key).trim()) byKey.set(String(key).toUpperCase(), row);
    }
    let updated = 0;
    root.querySelectorAll("bdi[data-poll-symbol][data-poll-field], [data-poll-symbol][data-poll-field]").forEach(node => {
      const row = byKey.get(String(node.dataset.pollSymbol).toUpperCase());
      if (!row) return;
      const value = readPath(row, node.dataset.pollField);
      if (!validNumber(value)) return;
      node.dir = "ltr";
      node.style.unicodeBidi = "isolate";
      const multiplier = Number(node.dataset.multiplier);
      const scaled = Number(value) * (Number.isFinite(multiplier) ? multiplier : 1);
      if (!Number.isFinite(scaled)) return;
      const decimals = node.dataset.decimals === "2" ? 2 : undefined;
      const renderedValue = decimals === 2
        ? (scaled > 0 && node.dataset.showSign === "true" ? "+" : "") + scaled.toFixed(2)
        : formatValue(scaled, node);
      node.textContent = (node.dataset.prefix || "") + renderedValue + (node.dataset.suffix || "");
      const signTarget = node.closest(".six-asset-change,.radar-change,.market-tools-sign,#funding-rate,#breadth-average");
      if (signTarget) {
        const sign = scaled > 0 ? "positive" : scaled < 0 ? "negative" : "flat";
        ["positive","negative","flat","neutral"].forEach(name => signTarget.classList.remove(name));
        signTarget.classList.add(sign);
        if (signTarget.classList.contains("market-tools-sign")) signTarget.dataset.sign = sign;
        if (signTarget.classList.contains("six-asset-change")) {
          const arrow = signTarget.closest(".six-asset-card")?.querySelector(".six-asset-arrow");
          if (arrow) {
            arrow.className = "six-asset-arrow " + sign;
            arrow.textContent = sign === "positive" ? "↗" : sign === "negative" ? "↘" : "→";
            arrow.setAttribute("aria-label", sign === "positive" ? "Up" : sign === "negative" ? "Down" : "Flat");
          }
        }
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
      root.dataset.numericPollState = payload.stale ? "stale" : (payload.connection_status || "live");
      const feedStatus = document.getElementById("price-live-status");
      if (feedStatus && (root.id === "price" || root.contains(document.querySelector("#price")))) {
        window.CryptoScopeSetMarketFeedStatus?.(feedStatus, payload);
      }
    } catch (error) {
      if (sequence === state.sequence && error?.name !== "AbortError") {
        root.dataset.numericPollState = "reconnecting";
        const feedStatus = document.getElementById("price-live-status");
        if (feedStatus && (root.id === "price" || root.contains(document.querySelector("#price")))) {
          window.CryptoScopeSetMarketFeedStatus?.(feedStatus, {connection_status:"reconnecting"});
        }
      }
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

  function captureStatusNodes() {
    return [...document.querySelectorAll(silentStatusSelector)].map(node => ({
      node, id: node.id || "", pollSymbol: node.dataset?.pollSymbol || "", pollField: node.dataset?.pollField || "",
      children: [...node.childNodes].map(child => child.cloneNode(true)), className: node.className,
      attributes: [...node.attributes].map(attribute => [attribute.name, attribute.value])
    }));
  }
  function restoreStatusNodes(snapshots) {
    for (const snapshot of snapshots) {
      let node = snapshot.node?.isConnected ? snapshot.node : null;
      if (!node && snapshot.id) node = document.getElementById(snapshot.id);
      if (!node && snapshot.pollSymbol) node = [...document.querySelectorAll("[data-poll-symbol][data-poll-field]")]
        .find(candidate => candidate.dataset.pollSymbol === snapshot.pollSymbol && candidate.dataset.pollField === snapshot.pollField) || null;
      if (!node) continue;
      node.replaceChildren(...snapshot.children.map(child => child.cloneNode(true)));
      if (typeof snapshot.className === "string") node.className = snapshot.className;
      const original = new Map(snapshot.attributes);
      [...node.attributes].forEach(attribute => { if (!original.has(attribute.name)) node.removeAttribute(attribute.name); });
      original.forEach((value, name) => node.setAttribute(name, value));
    }
  }
  function captureNumericNodes() {
    return [...document.querySelectorAll("bdi,[data-poll-symbol][data-poll-field]")]
      .filter(node => numericText(node.textContent))
      .map(node => ({ node, id: node.id || "", pollSymbol: node.dataset?.pollSymbol || "",
        pollField: node.dataset?.pollField || "", text: node.textContent, dir: node.dir || "",
        unicodeBidi: node.style?.unicodeBidi || "" }));
  }
  function restoreNumericNodes(snapshots) {
    for (const snapshot of snapshots) {
      let node = snapshot.node?.isConnected ? snapshot.node : null;
      if (!node && snapshot.id) node = document.getElementById(snapshot.id);
      if (!node && snapshot.pollSymbol) node = [...document.querySelectorAll("[data-poll-symbol][data-poll-field]")]
        .find(candidate => candidate.dataset.pollSymbol === snapshot.pollSymbol && candidate.dataset.pollField === snapshot.pollField) || null;
      if (!node || !placeholder(node.textContent)) continue;
      node.textContent = snapshot.text; node.dir = snapshot.dir || "ltr";
      if (node.style) node.style.unicodeBidi = snapshot.unicodeBidi || "isolate";
    }
  }
  async function runSilently(callback) {
    const root = document.documentElement, depth = Number(root.dataset.silentPollingDepth || 0);
    const status = captureStatusNodes(), numbers = captureNumericNodes();
    root.dataset.silentPollingDepth = String(depth + 1); root.dataset.silentPolling = "true";
    try { return await callback(); }
    finally {
      restoreStatusNodes(status); restoreNumericNodes(numbers);
      const nextDepth = Math.max(0, Number(root.dataset.silentPollingDepth || 1) - 1);
      if (nextDepth) root.dataset.silentPollingDepth = String(nextDepth);
      else { delete root.dataset.silentPollingDepth; delete root.dataset.silentPolling; }
    }
  }
  function schedule(key, callback) {
    const name = String(key || "").trim();
    if (!name || typeof callback !== "function") throw new TypeError("A polling key and callback are required.");
    if (scheduled.has(name)) return scheduled.get(name).stop;
    const state = { sequence: 0, controller: null, timer: null, running: false, stopped: false };
    const stopTask = () => {
      if (state.stopped) return;
      state.stopped = true; state.sequence++; state.controller?.abort("poll stopped");
      if (state.timer) window.clearTimeout(state.timer);
      scheduled.delete(name);
    };
    const tickTask = async () => {
      if (state.stopped || scheduled.get(name) !== state) return;
      if (document.visibilityState === "hidden") { state.timer = window.setTimeout(tickTask, POLL_MS); return; }
      if (state.running) return;
      const startedAt = Date.now(), sequence = ++state.sequence, controller = new AbortController();
      state.controller = controller; state.running = true;
      try { await runSilently(() => callback({ signal: controller.signal, sequence })); }
      catch (error) { if (error?.name !== "AbortError") console.warn("Silent market poll failed; retaining last valid snapshot:", name, error); }
      finally {
        state.running = false; if (state.controller === controller) state.controller = null;
        if (!state.stopped && scheduled.get(name) === state && sequence === state.sequence)
          state.timer = window.setTimeout(tickTask, Math.max(0, POLL_MS - (Date.now() - startedAt)));
      }
    };
    state.stop = stopTask; scheduled.set(name, state);
    state.timer = window.setTimeout(tickTask, POLL_MS);
    return stopTask;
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
  window.CryptoScopeNumericPolling = Object.freeze({ register, scan, stop, tick, patchRoot, schedule, runSilently, isSilent: () => document.documentElement.dataset.silentPolling === "true", intervalMs: POLL_MS });
  scan();
})();
