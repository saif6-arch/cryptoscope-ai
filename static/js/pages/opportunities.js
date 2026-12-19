// Live Spot opportunity tracker. History is never filtered by outcome.
async function refreshLiveOpportunities() {
  const liveRoot = byId("opportunity-live-list");
  const historyRoot = byId("opportunity-history-list");
  const status = byId("opportunity-status");
  if (!liveRoot || !historyRoot || !status) return;
  const ar = currentLanguage === "ar";
  try {
    const [live, history] = await Promise.all([
      fetchJson(apiUrl("/api/opportunities/live")),
      fetchJson(apiUrl("/api/opportunities/history?limit=100"))
    ]);
    const liveItems = Array.isArray(live.items) ? live.items : [];
    const historyItems = Array.isArray(history.items) ? history.items : [];
    liveRoot.replaceChildren();
    if (!liveItems.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 7;
      cell.className = "muted";
      cell.textContent = ar ? "لا توجد إشارات مفتوحة حاليًا." : "No open signals at the moment.";
      row.append(cell); liveRoot.append(row);
    } else {
      liveItems.forEach(item => {
        const row = document.createElement("tr");
        [item.symbol, String(item.exchange || "—").toUpperCase(), format(item.entry_price), format(item.stop_price), format(item.target_price), format(item.last_price),
          ar ? "مفتوحة" : "OPEN"].forEach((value, index) => {
          const cell = document.createElement("td"); cell.textContent = value;
          if (index === 6) cell.classList.add("neutral");
          row.append(cell);
        });
        liveRoot.append(row);
      });
    }
    historyRoot.replaceChildren();
    if (!historyItems.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 6;
      cell.className = "muted";
      cell.textContent = ar ? "لم تُسجل إشارات بعد." : "No signals recorded yet.";
      row.append(cell); historyRoot.append(row);
    } else {
      historyItems.forEach(item => {
        const row = document.createElement("tr");
        const created = item.created_at ? new Date(item.created_at).toLocaleString() : "—";
        const exit = item.exit_price == null ? "—" : format(item.exit_price);
        const result = item.outcome === "win" ? (ar ? "هدف محقق" : "TARGET HIT")
          : item.outcome === "loss" ? (ar ? "وقف خسارة" : "STOPPED")
          : (ar ? "مفتوحة" : "OPEN");
        [item.symbol, String(item.exchange || "—").toUpperCase(), created, format(item.entry_price), exit, result].forEach((value, index) => {
          const cell = document.createElement("td"); cell.textContent = value;
          if (index === 5) cell.classList.add(item.outcome === "win" ? "positive" : item.outcome === "loss" ? "negative" : "neutral");
          row.append(cell);
        });
        historyRoot.append(row);
      });
    }
    status.textContent = ar
      ? `مفتوحة: ${liveItems.length} · إجمالي السجل: ${historyItems.length} · يتم تحديث الإشارات المفتوحة كل دقيقة.`
      : `Open: ${liveItems.length} · Ledger records: ${historyItems.length} · Open signals refresh every minute.`;
  } catch (error) {
    status.textContent = ar ? "تعذر تحديث سجل الفرص؛ ستظل النتائج المحفوظة كما هي." : "Could not refresh opportunities. Previously saved records remain unchanged.";
  }
}

async function scanLiveOpportunities() {
  const button = byId("opportunity-scan");
  const status = byId("opportunity-status");
  if (!button || !status) return;
  const ar = currentLanguage === "ar";
  if (byId("market")?.value !== "spot") {
    status.textContent = ar ? "متتبع الفرص يعمل على Spot فقط. اختر السوق الفوري." : "The opportunity tracker supports Spot only. Select Spot.";
    return;
  }
  button.disabled = true;
  status.textContent = ar ? "جارٍ فحص شموع Spot المكتملة من المنصة المحددة…" : "Scanning completed Spot candles from the selected exchange…";
  try {
    const response = await fetch(apiUrl(`/api/opportunities/scan?interval=${encodeURIComponent(byId("interval")?.value || "1h")}&exchange=${encodeURIComponent(byId("exchange")?.value || "binance")}`), {
      method: "POST", headers: { Accept: "application/json" }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.detail || "Scan failed");
    const failures = Array.isArray(payload.failures) ? payload.failures : [];
    await refreshLiveOpportunities();
    if (failures.length) {
      const failedSymbols = failures.map(item => item.symbol).filter(Boolean).join(", ");
      status.textContent = ar
        ? `إشارات جديدة: ${payload.created_count} · تعذّر فحص ${failures.length} زوج: ${failedSymbols || "راجع سجل الأخطاء"}.`
        : `New signals: ${payload.created_count} · Failed to scan ${failures.length} pair(s): ${failedSymbols || "check diagnostics"}.`;
    } else {
      status.textContent = ar
        ? `اكتمل الفحص · إشارات جديدة: ${payload.created_count} · لم تتكرر الإشارات القديمة.`
        : `Scan complete · New signals: ${payload.created_count} · Existing signals were not duplicated.`;
    }
  } catch (error) {
    status.textContent = ar ? "فشل الفحص حاليًا؛ لم يتم تسجيل نتائج غير مؤكدة." : "Scan failed. No unverified outcomes were recorded.";
  } finally {
    button.disabled = false;
  }
}

const opportunityScanButton = byId("opportunity-scan");
if (opportunityScanButton) opportunityScanButton.addEventListener("click", scanLiveOpportunities);
if (byId("opportunity-live-list") && byId("opportunity-history-list")) {
  refreshLiveOpportunities();
  window.setInterval(refreshLiveOpportunities, 60000);
}

