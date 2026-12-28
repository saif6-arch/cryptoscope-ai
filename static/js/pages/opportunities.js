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
    const sourceLabel = byId("opportunity-source-label");
    const venues = [...new Set([...liveItems, ...historyItems].map(item => String(item.source_exchange || item.exchange || "").toUpperCase()).filter(Boolean))];
    const markets = [...new Set([...liveItems, ...historyItems].map(item => String(item.market || "spot").toUpperCase()))];
    if (sourceLabel) sourceLabel.textContent = venues.length ? `${venues.join(" / ")} · ${markets.join(" / ")} · COMPLETED CANDLES` : (ar ? "مصدر المنصة غير متاح" : "Venue source unavailable");
    liveRoot.replaceChildren();
    if (!liveItems.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 7;
      cell.className = "muted";
      cell.textContent = ar ? "لا توجد فرص مفتوحة الآن. شغّل الفحص لاكتشاف إشارات جديدة؛ وقد لا تظهر فرص إذا لم تتحقق شروط الاستراتيجية." : "No live opportunities right now. Run a scan to look for new signals; none may appear when strategy conditions are not met.";
      row.append(cell); liveRoot.append(row);
      const actionRow = document.createElement("tr");
      const actionCell = document.createElement("td");
      actionCell.colSpan = 7;
      const scanAction = document.createElement("button");
      scanAction.type = "button";
      scanAction.className = "secondary-button";
      scanAction.textContent = ar ? "فحص فرص جديدة" : "Scan for opportunities";
      scanAction.addEventListener("click", () => byId("opportunity-scan")?.click());
      actionCell.append(scanAction);
      actionRow.append(actionCell);
      liveRoot.append(actionRow);
    } else {
      liveItems.forEach(item => {
        const row = document.createElement("tr");
        [item.symbol, String(item.source_exchange || item.exchange || "—").toUpperCase(), format(item.entry_price), format(item.stop_price), format(item.target_price), format(item.last_price),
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
        const created = item.created_at ? new Intl.DateTimeFormat("en-GB", {dateStyle:"medium", timeStyle:"medium", hour12:false}).format(new Date(item.created_at)) : "—";
        const exit = item.exit_price == null ? "—" : format(item.exit_price);
        const result = item.outcome === "win" ? (ar ? "هدف محقق" : "TARGET HIT")
          : item.outcome === "loss" ? (ar ? "وقف خسارة" : "STOPPED")
          : (ar ? "مفتوحة" : "OPEN");
        [item.symbol, String(item.source_exchange || item.exchange || "—").toUpperCase(), created, format(item.entry_price), exit, result].forEach((value, index) => {
          const cell = document.createElement("td");
          if (index === 2) cell.dir = "ltr";
          if (index === 2 || index === 3 || index === 4) {
            const isolated = document.createElement("bdi");
            isolated.dir = "ltr"; isolated.className = "whitespace-nowrap"; isolated.style.unicodeBidi = "isolate";
            isolated.textContent = value; cell.append(isolated);
          } else cell.textContent = value;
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
  window.CryptoScopeNumericPolling?.schedule("live-opportunities", refreshLiveOpportunities);
}



// Live multi-module opportunity radar. All user-facing text is rendered with textContent.
(function initOpportunityRadar() {
  const button = byId("radar-refresh");
  const root = byId("radar-results");
  const status = byId("radar-status");
  if (!button || !root || !status) return;

  const labels = {
    en: {
      loading: "Scanning liquid USDT markets using completed candles and available market context…",
      done: (ok, total, failed) => `Radar complete · ${ok}/${total} analyzed · ${failed} failed`,
      error: "Radar could not load live data. No estimates or fabricated scores were displayed.",
      empty: "No markets met the selected liquidity threshold.",
      run: "Run radar", pair: "PAIR", evidence: "Evidence & risk details",
      technical: "Technical", volume: "24h quote volume", alignment: "Directional alignment",
      strategy: "Strategy", direction: "Direction", modules: "Modules", quality: "Data quality",
      failures: "Unavailable markets", notes: "Notes", conflicts: "Conflicts", risks: "Risk flags",
      candidate: "Candidate", watch: "Watch", bullish: "Bullish", bearish: "Bearish",
      neutral: "Neutral", mixed: "Mixed / Neutral", complete: "Complete", partial: "Partial", limited: "Limited",
      noDetails: "No additional evidence or risk flags were returned.",
      disclaimer: "Evidence alignment is not a probability of profit or a trade instruction."
    },
    ar: {
      loading: "جارٍ فحص أزواج USDT الأعلى سيولة باستخدام الشموع المكتملة وبيانات السوق المتاحة…",
      done: (ok, total, failed) => `اكتمل الفحص · ${ok}/${total} تحليل ناجح · ${failed} تعذّر تحليلها`,
      error: "تعذّر تحميل البيانات الحية. لم نعرض تقديرات أو درجات غير حقيقية.",
      empty: "لا توجد أسواق تطابق حد السيولة المحدد.",
      run: "ابدأ الفحص", pair: "الزوج", evidence: "الأدلة والمخاطر",
      technical: "فني", volume: "حجم التداول خلال 24 ساعة", alignment: "التوافق الاتجاهي",
      strategy: "الاستراتيجية", direction: "الاتجاه", modules: "الوحدات", quality: "جودة البيانات",
      failures: "أسواق تعذّر تحليلها", notes: "ملاحظات", conflicts: "تعارضات", risks: "تحذيرات المخاطر",
      candidate: "مرشح", watch: "مراقبة", bullish: "صاعد", bearish: "هابط",
      neutral: "محايد", mixed: "مختلط / محايد", complete: "مكتمل", partial: "جزئية", limited: "محدودة",
      noDetails: "لم تُرجع مصادر البيانات تفاصيل أو تحذيرات إضافية.",
      disclaimer: "توافق الأدلة ليس احتمالًا للربح ولا توصية بتنفيذ صفقة."
    }
  };

  const copy = () => labels[currentLanguage === "ar" ? "ar" : "en"];
  let lastPayload = null;
  let freshness = "idle";
  const setRadarStatus = (state, message) => {
    freshness = state;
    status.classList.remove("is-live", "live", "is-success", "is-stale", "stale", "is-error");
    status.dataset.freshness = state;
    if (state === "live") status.classList.add("is-live");
    if (state === "stale") status.classList.add("is-stale");
    if (state === "error") status.classList.add("is-error");
    status.textContent = message;
  };
  const cell = (value) => {
    const td = document.createElement("td");
    td.textContent = value == null || value === "" ? "—" : String(value);
    return td;
  };
  const listBlock = (parent, title, values) => {
    if (!Array.isArray(values) || !values.length) return;
    const heading = document.createElement("strong");
    heading.textContent = title;
    parent.append(heading);
    const list = document.createElement("ul");
    values.forEach((value) => {
      const item = document.createElement("li");
      item.textContent = typeof value === "string" ? translate(value) : JSON.stringify(value);
      list.append(item);
    });
    parent.append(list);
  };
  const formatVolume = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    return new Intl.NumberFormat("en-US", {
      notation: "compact", maximumFractionDigits: 2
    }).format(number) + " USDT";
  };
  const translate = (value) => {
    const c = copy();
    const map = {
      Bullish: c.bullish, Bearish: c.bearish, Neutral: c.neutral,
      Complete: c.complete, Partial: c.partial, Limited: c.limited,
      candidate: c.candidate, watch: c.watch,
      "Mixed / Neutral": c.mixed,
      positive_crowding: currentLanguage === "ar" ? "ازدحام شرائي إيجابي" : "positive_crowding",
      negative_crowding: currentLanguage === "ar" ? "ازدحام بيعي" : "negative_crowding",
      positive_crowding_elevated: currentLanguage === "ar" ? "ازدحام شرائي مرتفع" : "positive_crowding_elevated",
      negative_crowding_elevated: currentLanguage === "ar" ? "ازدحام بيعي مرتفع" : "negative_crowding_elevated",
      "USD notional": currentLanguage === "ar" ? "القيمة الاسمية بالدولار" : "USD notional",
      "USD Notional": currentLanguage === "ar" ? "القيمة الاسمية بالدولار" : "USD Notional",
      available: currentLanguage === "ar" ? "متاح" : "Available",
      context_only: currentLanguage === "ar" ? "سياقي فقط" : "Context only",
      normalized: currentLanguage === "ar" ? "وحدات موثّقة" : "Normalized",
      unavailable_or_unverified_units: currentLanguage === "ar" ? "وحدات غير متاحة أو غير موثّقة" : "Unavailable or unverified units",
      not_applicable: currentLanguage === "ar" ? "غير منطبق" : "Not applicable",
      watchlist_candidate: c.candidate
    };
    return map[value] || value || "—";
  };

  function render(items, failures) {
    const c = copy();
    root.replaceChildren();
    if (!items.length) {
      const row = document.createElement("tr");
      const empty = cell(c.empty);
      empty.colSpan = 8;
      empty.className = "muted";
      row.append(empty);
      root.append(row);
    }
    items.forEach((item) => {
      const row = document.createElement("tr");
      row.append(
        cell(item.symbol),
        cell(formatVolume(item.quote_volume_24h)),
        cell(Number.isFinite(Number(item.technical_score)) ? `${Math.round(Number(item.technical_score))}/100 · ${translate(item.technical_bias)}` : "—"),
        cell(item.directional_alignment_percent == null ? "—" : `${item.directional_alignment_percent}%`),
        cell(item.strategy ? `${item.strategy} · ${translate(item.strategy_status)}` : "—"),
        cell(translate(item.overall_assessment)),
        cell(`${item.available_modules ?? 0}/${item.modules_expected ?? 3}`),
        cell(translate(item.data_quality))
      );
      root.append(row);

      const detailRow = document.createElement("tr");
      const detailCell = document.createElement("td");
      detailCell.colSpan = 8;
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = c.evidence;
      details.append(summary);
      listBlock(details, c.notes, item.notes);
      listBlock(details, c.conflicts, item.conflicts);
      listBlock(details, c.risks, item.risk_assessment?.flags);
      const evidence = Array.isArray(item.evidence) ? item.evidence.map((entry) => {
        const moduleName = entry.module || "module";
        const direction = entry.direction ? ` · ${translate(entry.direction)}` : "";
        return `${translate(moduleName)}: ${translate(entry.status || "unknown")}${direction}`;
      }) : [];
      listBlock(details, c.technical, evidence);
      if (!details.querySelector("ul")) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = c.noDetails;
        details.append(empty);
      }
      detailCell.append(details);
      detailRow.append(detailCell);
      root.append(detailRow);
    });

    if (failures.length) {
      const row = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 8;
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = `${c.failures} (${failures.length})`;
      details.append(summary);
      const list = document.createElement("ul");
      failures.forEach((failure) => {
        const li = document.createElement("li");
        li.textContent = `${failure.symbol || "—"}: ${failure.error || "Unavailable"}`;
        list.append(li);
      });
      details.append(list);
      td.append(details);
      row.append(td);
      root.append(row);
    }
  }

  async function runRadar() {
    const c = copy();
    button.disabled = true;
    button.textContent = currentLanguage === "ar" ? "جارٍ الفحص…" : "Scanning…";
    setRadarStatus("loading", c.loading);
    const params = new URLSearchParams({
      exchange: byId("radar-exchange")?.value || "binance",
      market: byId("radar-market")?.value || "futures",
      interval: byId("radar-interval")?.value || "1h",
      limit: byId("radar-limit")?.value || "8",
      min_volume: byId("radar-min-volume")?.value || "1000000"
    });
    try {
      const radarUrl = apiUrl(`/api/opportunity-radar?${params.toString()}`);
      const payload = await fetchJson(radarUrl, { ttlMs: 15000 });
      if (!payload || !Array.isArray(payload.items)) throw new Error("Radar returned an invalid snapshot");
      const incomingItems = Array.isArray(payload.items) ? payload.items : [];
      const previousItems = Array.isArray(lastPayload?.items) ? lastPayload.items : [];
      const items = incomingItems.length ? incomingItems : previousItems;
      if (incomingItems.length) lastPayload = { ...payload, items: incomingItems };
      const failures = Array.isArray(payload.failures) ? payload.failures : [];
      render(items, failures);
      const retained = incomingItems.length === 0 && previousItems.length > 0;
      if (retained) {
        setRadarStatus("stale", currentLanguage === "ar"
          ? `بيانات غير محدثة · تعذّر تحديث المصدر؛ الصفوف المعروضة هي آخر ${items.length} بيانات محفوظة.`
          : `OUTDATED · Provider refresh failed; showing the last ${items.length} saved rows.`);
      } else {
        setRadarStatus("live", c.done(payload.successful ?? items.length, payload.requested ?? items.length + failures.length, payload.failed ?? failures.length));
      }
    } catch (_) {
      if (lastPayload?.items?.length) {
        setRadarStatus("stale", currentLanguage === "ar"
          ? `بيانات غير محدثة · فشل تحديث المصدر؛ نعرض آخر ${lastPayload.items.length} صفوف محفوظة وليست بيانات حية.`
          : `OUTDATED · Refresh failed; showing the last ${lastPayload.items.length} saved rows, not live data.`);
      } else {
        setRadarStatus("error", c.error);
      }
    } finally {
      button.disabled = false;
      button.textContent = copy().run;
    }
  }

  document.addEventListener("cryptoscope:language-changed", () => {
    button.textContent = copy().run;
    if (!lastPayload) return;
    const items = Array.isArray(lastPayload.items) ? lastPayload.items : [];
    const failures = Array.isArray(lastPayload.failures) ? lastPayload.failures : [];
    render(items, failures);
    if (freshness === "stale") {
      setRadarStatus("stale", currentLanguage === "ar"
        ? `بيانات غير محدثة · آخر ${items.length} صفوف محفوظة؛ لم ينجح آخر تحديث.`
        : `OUTDATED · Last ${items.length} saved rows; the latest refresh failed.`);
    } else if (freshness === "error") {
      setRadarStatus("error", copy().error);
    } else if (freshness === "live") {
      setRadarStatus("live", copy().done(lastPayload.successful ?? items.length, lastPayload.requested ?? items.length + failures.length, lastPayload.failed ?? failures.length));
    }
  });
  button.addEventListener("click", runRadar);
  runRadar();
})();


async function refreshOpportunityRadar() {
  const root = byId("opportunity-radar-list"), status = byId("opportunity-radar-status");
  if (!root || !status) return;
  const ar = currentLanguage === "ar";
  const market = byId("opportunity-market")?.value || "spot";
  const requestedExchange = byId("opportunity-exchange")?.value || "binance";
  const interval = byId("opportunity-interval")?.value || "1h";
  status.classList.remove("is-error");
  status.textContent = ar ? "جارٍ جلب الأسعار والسيولة والمؤشرات من المنصة…" : "Loading live prices, liquidity and technical evidence from the venue…";
  try {
    const q = new URLSearchParams({market, exchange: requestedExchange, interval, limit: "8", min_volume: "1000000"});
    const data = await fetchJson(apiUrl(`/api/opportunity-radar?${q}`));
    const actualExchange = String(data.exchange || requestedExchange).toUpperCase();
    root.replaceChildren();
    const add = (row, value, className = "", poll = null) => {
      const td = document.createElement("td");
      const text = value == null ? "—" : String(value);
      if (poll) {
        const numeric = document.createElement("bdi");
        numeric.dir = "ltr";
        numeric.className = "whitespace-nowrap";
        numeric.dataset.pollSymbol = poll.symbol;
        numeric.dataset.pollField = poll.field;
        if (poll.decimals != null) numeric.dataset.decimals = String(poll.decimals);
        if (poll.prefix) numeric.dataset.prefix = poll.prefix;
        if (poll.suffix) numeric.dataset.suffix = poll.suffix;
        if (poll.multiplier != null) numeric.dataset.multiplier = String(poll.multiplier);
        numeric.textContent = value == null ? "—" : (poll.prefix || "") + (poll.decimals != null ? Number(value).toFixed(poll.decimals) : text) + (poll.suffix || "");
        td.append(numeric);
      } else if (/^[+\-−]?\d[\d,]*(?:\.\d+)?%$/.test(text)) {
        const numeric = document.createElement("span"); numeric.dir = "ltr"; numeric.className = "whitespace-nowrap"; numeric.textContent = text; td.append(numeric);
      } else td.textContent = text;
      if (className) td.className = className;
      row.append(td);
    };
    (Array.isArray(data.items) ? data.items : []).forEach(item => {
      const row = document.createElement("tr");
      row.dataset.symbol = item.symbol;
      add(row, item.symbol);
      add(row, market === "spot" ? (ar ? "فوري" : "Spot") : (ar ? "عقود دائمة" : "Perpetual"));
      add(row, interval);
      const direction = item.technical_bias || item.strategy_direction || "Neutral";
      add(row, ar ? ({Bullish:"صاعد",Bearish:"هابط",Neutral:"محايد"}[direction] || direction) : direction, direction === "Bullish" ? "bullish" : direction === "Bearish" ? "bearish" : "");
      add(row, format(item.price), "radar-price", {field:"price",symbol:item.symbol});
      const change = Number(item.change24h);
      add(row, Number.isFinite(change) ? change : null, `radar-change ${change > 0 ? "positive" : change < 0 ? "negative" : ""}`, {field:"change24h",symbol:item.symbol,decimals:2,prefix:change>0?"+":"",suffix:"%"});
      const volume = Number(item.quote_volume_24h);
      add(row, Number.isFinite(volume) ? new Intl.NumberFormat("en-US", {notation:"compact", maximumFractionDigits:2}).format(volume) : "—");
      add(row, item.funding_rate == null ? null : Number(item.funding_rate), "", {field:"funding_rate",symbol:item.symbol,decimals:4,multiplier:100,suffix:"%"});
      add(row, radarEvidenceText(item.evidence_summary || (ar ? "لا تتوفر أدلة فنية كافية" : "Technical evidence unavailable")), "radar-evidence");
      root.append(row);
    });
    root.dataset.numericKey = "symbol";
    root.dataset.numericPollUrl = apiUrl(`/api/opportunity-radar?${q}`);
    window.CryptoScopeNumericPolling?.stop(root);
    window.CryptoScopeNumericPolling?.register(root);
    if (!root.children.length) {
      const row = document.createElement("tr"), td = document.createElement("td"); td.colSpan = 9;
      td.textContent = ar ? "لا توجد أزواج قابلة للتحليل وفق شروط السيولة الحالية." : "No analyzable pairs met the current liquidity filter.";
      row.append(td); root.append(row);
    }
    const rawUpdatedAt=Number(data.as_of);const updatedAt=Number.isFinite(rawUpdatedAt)&&rawUpdatedAt>0?new Date(rawUpdatedAt*1000).toLocaleString(ar?"ar-EG":"en-GB"):"—";
    status.dir = ar ? "rtl" : "ltr";
    status.replaceChildren(document.createTextNode(ar ? `بيانات ${data.successful ?? data.items?.length ?? 0} زوج · ${actualExchange} · ${market === "spot" ? "فوري" : "عقود دائمة"} · ${interval} · تحديث ` : `${data.successful ?? data.items?.length ?? 0} pairs · ${actualExchange} · ${market} · ${interval} · Updated `));
    const stamp = document.createElement("bdi"); stamp.dir = "ltr"; stamp.className = "whitespace-nowrap"; stamp.textContent = updatedAt;
    status.append(stamp, document.createTextNode(ar ? " · مصدر عام مباشر." : " · Live public venue source."));
  } catch (error) {
    if (!root.querySelector("tr[data-symbol]")) {
    const row = document.createElement("tr"), cell = document.createElement("td");
    cell.colSpan = 9; cell.className = "is-error";
    cell.textContent = ar ? "خطأ في تحميل رادار الفرص؛ لا توجد بيانات حية معروضة. أعد المحاولة." : "Opportunity radar failed to load; no live data is being displayed. Retry the request.";
    row.append(cell); root.append(row);
    }
    status.classList.remove("is-live", "live", "is-success");
    status.classList.add("is-error"); status.dataset.freshness = "error";
    status.textContent = ar ? "بيانات الفرص غير متاحة حاليًا؛ أعد المحاولة لاحقًا." : "Opportunity data is temporarily unavailable. Please try again later.";
    console.warn("Live opportunity radar refresh failed; automatic retry remains active:", error);
  }
}
["opportunity-market","opportunity-exchange","opportunity-interval"].forEach(id=>byId(id)?.addEventListener("change",refreshOpportunityRadar));refreshOpportunityRadar();

