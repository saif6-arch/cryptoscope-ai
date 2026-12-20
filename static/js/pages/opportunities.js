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
        const created = item.created_at ? new Date(item.created_at).toLocaleString("en-US") : "—";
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



async function refreshOpportunityRadar(){const root=byId("opportunity-radar-list"),status=byId("opportunity-radar-status");if(!root||!status)return;const ar=currentLanguage==="ar",market=byId("opportunity-market")?.value||"spot",exchange=byId("opportunity-exchange")?.value||"okx",interval=byId("opportunity-interval")?.value||"1h";status.classList.remove("is-error");status.textContent=ar?"جارٍ جلب الأسعار والسيولة والمؤشرات من المنصة…":"Loading live prices, liquidity and technical evidence from the venue…";try{const q=new URLSearchParams({market,exchange,interval,limit:"8",min_volume:"1000000"}),data=await fetchJson(apiUrl(`/api/opportunity-radar?${q}`));root.replaceChildren();const add=(row,v,c="")=>{const td=document.createElement("td");td.textContent=v==null?"—":String(v);if(/[%+\-/]/.test(String(v??"")))td.dir="ltr";if(c)td.className=c;row.append(td);};(Array.isArray(data.items)?data.items:[]).forEach(item=>{const row=document.createElement("tr");add(row,item.symbol);add(row,market==="spot"?(ar?"فوري":"Spot"):(ar?"عقود دائمة":"Perpetual"));add(row,interval);const d=item.strategy_direction||item.technical_bias||"Neutral";add(row,ar?({Bullish:"صاعد",Bearish:"هابط",Neutral:"محايد"}[d]||d):d,d==="Bullish"?"bullish":d==="Bearish"?"bearish":"");add(row,format(item.price),"radar-price");const ch=Number(item.change24h);add(row,Number.isFinite(ch)?`${ch>0?"+":""}${ch.toFixed(2)}%`:"—",`radar-change ${ch>0?"positive":ch<0?"negative":""}`);const vol=Number(item.quote_volume_24h);add(row,Number.isFinite(vol)?new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(vol):"—");add(row,item.funding_rate==null?"—":`${(Number(item.funding_rate)*100).toFixed(4)}%`);add(row,radarEvidenceText(item.evidence_summary||(ar?"لا تتوفر أدلة فنية كافية":"Technical evidence unavailable")),"radar-evidence");root.append(row);});if(!root.children.length){const row=document.createElement("tr"),td=document.createElement("td");td.colSpan=9;td.textContent=ar?"لا توجد أزواج قابلة للتحليل وفق شروط السيولة الحالية.":"No analyzable pairs met the current liquidity filter.";row.append(td);root.append(row);}status.textContent=ar?`بيانات ${data.successful??data.items?.length??0} زوج · ${exchange.toUpperCase()} · ${market==="spot"?"فوري":"عقود دائمة"} · ${interval} · تحديث ${new Date(Number(data.as_of)*1000).toLocaleTimeString("en-US")} · مصدر عام مباشر.`:`${data.successful??data.items?.length??0} pairs · ${exchange.toUpperCase()} · ${market} · ${interval} · Updated ${new Date(Number(data.as_of)*1000).toLocaleTimeString("en-US")} · Live public venue source.`;}catch(error){status.classList.add("is-error");status.textContent=ar?"تعذر تحميل الفرص الحية من المنصة؛ تحقق من الاتصال ثم أعد المحاولة.":"Live opportunities could not be loaded from the venue; check connectivity and retry.";console.warn("Live opportunity radar unavailable:",error);}}
["opportunity-market","opportunity-exchange","opportunity-interval"].forEach(id=>byId(id)?.addEventListener("change",refreshOpportunityRadar));refreshOpportunityRadar();

