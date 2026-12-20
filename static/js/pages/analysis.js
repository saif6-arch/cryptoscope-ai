const requestedAnalysisSymbol = new URLSearchParams(window.location.search).get("symbol");
if (requestedAnalysisSymbol && /^[A-Z0-9]{3,20}$/.test(requestedAnalysisSymbol)) {
  const requestedSelect = byId("symbol");
  if (requestedSelect) {
    if (![...requestedSelect.options].some(option => option.value === requestedAnalysisSymbol)) {
      const option = document.createElement("option");
      option.value = requestedAnalysisSymbol;
      option.textContent = requestedAnalysisSymbol;
      requestedSelect.add(option);
    }
    requestedSelect.value = requestedAnalysisSymbol;
  }
}

function renderConfluence(data) {
  const ar = currentLanguage === "ar";
  const labels = ar
    ? {trend:"الاتجاه", momentum:"الزخم", volume:"الحجم", volatility:"التذبذب", structure:"هيكل السعر"}
    : {trend:"Trend", momentum:"Momentum", volume:"Volume", volatility:"Volatility", structure:"Structure"};
  const components = data.score_breakdown?.components || {};
  const grid = byId("confluence-grid");
  grid.dataset.direction = String(data.bias || "Neutral").toLowerCase();
  grid.replaceChildren();
  Object.entries(labels).forEach(([key, label]) => {
    const value = Math.max(0, Math.min(100, Number(components[key] ?? 50)));
    const item = document.createElement("div");
    item.className = "confluence-item";
    const heading = document.createElement("div");
    heading.className = "confluence-heading";
    const name = document.createElement("span");
    name.textContent = label;
    const score = document.createElement("strong");
    setMixedText(score, `${Math.round(value)}/100`);
    heading.append(name, score);
    const track = document.createElement("div");
    track.className = "confluence-track";
    const fill = document.createElement("i");
    fill.style.width = `${value}%`;
    fill.className = value >= 55 ? "positive-fill" : value <= 45 ? "negative-fill" : "neutral-fill";
    track.append(fill);
    item.append(heading, track);
    grid.append(item);
  });
  const context = data.market_context || {};
  const metrics = [
    [ar ? "ATR / السعر" : "ATR / Price", `${context.atr_percent ?? "—"}%`],
    [ar ? "موضع النطاق" : "Range Position", `${context.range_position ?? "—"}%`],
    [ar ? "قوة الاتجاه" : "Trend Strength", ar
      ? (context.trend_strength === "Strong" ? "قوي" : "نامٍ")
      : (context.trend_strength || "—")]
  ];
  const strip = byId("market-context");
  strip.replaceChildren();
  metrics.forEach(([label, value]) => {
    const cell = document.createElement("div");
    const caption = document.createElement("span");
    const strong = document.createElement("strong");
    caption.textContent = label;
    if (/[-+/%\\d]/.test(String(value))) setMixedText(strong, value);
    else strong.textContent = value;
    cell.append(caption, strong);
    strip.append(cell);
  });
  byId("model-context").textContent = ar
    ? "ترجيح متعدد العوامل · ليس احتمالًا للربح"
    : "Weighted technical context · Not a probability";
}

function translateConfluenceTerm(value) {
  if (currentLanguage !== "ar" || value == null) return value;
  const key = String(value).trim().toLowerCase();
  const translations = {
    lower: "منخفض",
    limited: "محدود",
    technical: "التحليل الفني",
    "order book": "دفتر الأوامر",
    "funding context": "سياق معدل التمويل",
    context: "سياقي",
    "advanced signal context": "سياق الإشارات المتقدم",
    "unverified order-book depth is excluded from directional scoring.": "يُستبعد عمق دفتر الأوامر غير الموثّق من احتساب الاتجاه.",
    "order-book depth is excluded from directional scoring because its units are unverified.": "يُستبعد عمق دفتر الأوامر من احتساب الاتجاه لأن وحدة قياسه غير موثّقة."
  };
  return translations[key] || value;
}

function renderMarketConfluence(data) {
  const ar = currentLanguage === "ar";
  const model = data.confluence || {};
  const score = Number(model.score);
  const validScore = model.score != null && Number.isFinite(score);
  setLtrText(byId("confluence-score"), validScore ? `${Math.round(score)}` : "—");
  byId("confluence-direction").textContent = validScore
    ? (ar ? ({Bullish:"ميل صاعد", Bearish:"ميل هابط", Neutral:"محايد"}[model.direction] || "محايد") : model.direction)
    : (ar ? "في انتظار التحليل" : "Awaiting analysis");
  setLtrText(byId("confluence-technical"), model.technicalScore == null ? "—" : `${model.technicalScore}/100`);
  setLtrText(byId("confluence-orderbook"), model.orderBookScore == null ? "—" : `${model.orderBookScore}/100`);
  const funding = model.fundingRate;
  setMixedText(byId("confluence-funding"), funding == null
    ? "—"
    : `${(Number(funding) * 100).toFixed(4)}% · ${translateConfluenceTerm(model.fundingContext || "context")}`);
  byId("confluence-coverage").textContent = model.coverage === "multi_factor"
    ? (ar ? "تغطية متعددة العوامل" : "Multi-factor coverage")
    : (ar ? "التحليل الفني فقط" : "Technical only");
  byId("confluence-description").textContent = model.coverage === "multi_factor"
    ? (ar ? "تمت مقارنة التقييم الفني مع اختلال عمق دفتر أوامر مقوّم بـ USDT." : "Technical score cross-checked with USDT-denominated order-book depth.")
    : (ar ? "التقييم الفني متاح؛ لم تتوفر بيانات دفتر أوامر موثوقة لإضافتها إلى الدرجة." : "Technical analysis is available; no validated order-book input was available for the composite score.");
  byId("confluence-caveat").textContent = ar
    ? "معدل التمويل سياق للازدحام فقط، وليس إشارة شراء أو بيع. الدرجة ليست احتمالًا للربح."
    : "Funding is positioning context, not a buy/sell trigger. The score is not a probability of profit.";
  // CRYPTO_SCOPE_UNIFIED_WORKSPACE_V1: render engine evidence without inventing signals.
  const unified = model.unified || {};
  const risk = unified.risk_assessment || {};
  const evidenceRoot = byId("unified-evidence");
  const conflictsRoot = byId("unified-conflicts");
  const setUnifiedText = (id, value) => { const node=byId(id); if(node) node.textContent=value==null||value===""?"—":String(value); };
  const directionLabel = (v) => (ar ? ({Bullish:"صاعد",Bearish:"هابط",Neutral:"محايد",Mixed:"مختلط"}[v]||v||"—") : (v||"—"));
  const statusLabel = (v) => ar ? ({available:"متاح",context_only:"سياقي فقط",normalized:"وحدات موثّقة",unavailable_or_unverified_units:"غير متاح أو وحدة غير موثّقة",unavailable:"غير متاح"}[v]||v||"—") : ({available:"Available",context_only:"Context only",normalized:"Units verified",unavailable_or_unverified_units:"Unavailable / unverified units",unavailable:"Unavailable"}[v]||v||"—");
  setUnifiedText("unified-assessment",directionLabel(unified.overall_assessment));
  setUnifiedText("unified-alignment",Number.isFinite(Number(unified.directional_alignment_percent))?`${Math.round(Number(unified.directional_alignment_percent))}%`:"—");
  setUnifiedText("unified-data-quality",translateConfluenceTerm(unified.data_quality)||"—");
  setUnifiedText("unified-risk-level",translateConfluenceTerm(risk.level)||"—");
  setUnifiedText("unified-quality",unified.data_quality?`${unified.available_modules??0}/${unified.modules_expected??3} ${ar?"وحدات":"modules"} · ${translateConfluenceTerm(unified.data_quality)}`:(ar?"في انتظار البيانات":"Awaiting data"));
  if(evidenceRoot){
    evidenceRoot.replaceChildren();
    const rows=Array.isArray(unified.evidence)?unified.evidence:[];
    if(!rows.length){const p=document.createElement("p");p.className="muted";p.textContent=ar?"لا توجد أدلة موحّدة متاحة لهذا التحليل.":"No unified evidence available for this analysis.";evidenceRoot.append(p);}
    rows.forEach(item=>{
      const row=document.createElement("div");row.className="unified-evidence-item";
      const title=document.createElement("strong"),detail=document.createElement("span");
      const names=ar?{technical:"التحليل الفني",funding:"معدل التمويل",open_interest:"الفائدة المفتوحة",order_book:"دفتر الأوامر"}:{technical:"Technical",funding:"Funding",open_interest:"Open interest",order_book:"Order book"};
      title.textContent=names[item.module]||translateConfluenceTerm(item.module)||"Evidence";
      const bits=[statusLabel(item.status)];if(item.direction)bits.push(directionLabel(item.direction));
      if(item.imbalance!=null&&Number.isFinite(Number(item.imbalance)))bits.push(`${ar?"اختلال":"Imbalance"} ${(Number(item.imbalance)*100).toFixed(1)}%`);
      if(item.funding_rate!=null)bits.push(`${ar?"تمويل":"Funding"} ${(Number(item.funding_rate)*100).toFixed(4)}%`);
      if(item.open_interest!=null)bits.push(`${ar?"فائدة مفتوحة":"OI"} ${item.open_interest} ${item.open_interest_unit||""}`.trim());
      if(item.depth_unit)bits.push(`${ar?"وحدة العمق":"Depth"}: ${item.depth_unit}`);
      setMixedText(detail, bits.join(" · "));row.append(title,detail);evidenceRoot.append(row);
    });
  }
  if(conflictsRoot){
    conflictsRoot.replaceChildren();const entries=[];
    (Array.isArray(unified.conflicts)?unified.conflicts:[]).forEach(v=>entries.push({kind:"conflict",text:typeof v==="string"?v:JSON.stringify(v)}));
    (Array.isArray(risk.flags)?risk.flags:[]).forEach(v=>entries.push({kind:"risk",text:typeof v==="string"?v:JSON.stringify(v)}));
    if(!entries.length){const p=document.createElement("p");p.className="muted";p.textContent=ar?"لا توجد تعارضات أو تحذيرات مسجلة.":"No conflicts or risk flags reported.";conflictsRoot.append(p);}
    entries.forEach(e=>{const p=document.createElement("p");p.className=`unified-flag ${e.kind}`;p.textContent=`${e.kind==="risk"?(ar?"مخاطر":"RISK"):(ar?"تعارض":"CONFLICT")}: ${e.text}`;conflictsRoot.append(p);});
  }
  const method=byId("unified-method");if(method){const notes=Array.isArray(unified.notes)?unified.notes.map(translateConfluenceTerm):[];method.textContent=notes.length?notes.join(" · "):(ar?"التمويل والفائدة المفتوحة سياق فقط. لا يدخل عمق دفتر الأوامر في الاتجاه إلا بعد توثيق وحدة القياس.":"Funding and open-interest snapshots are context only. Order-book depth affects direction only when its units are verified.");}

  const ring = byId("confluence-score-ring");
  if (ring) {
    ring.style.setProperty("--score-angle", `${validScore ? Math.max(0, Math.min(100, score)) * 3.6 : 0}deg`);
    ring.dataset.bias = model.direction || "Neutral";
    ring.setAttribute("aria-label", validScore ? `${Math.round(score)}/100` : (ar ? "لا توجد درجة توافق بعد" : "No confluence score yet"));
  }
}


let latestStrategyAnalysis = null;

function renderStrategyAnalysis(analysis) {
  latestStrategyAnalysis = analysis;
  const root = byId("strategy-cards");
  if (!root) return;

  const ar = currentLanguage === "ar";
  const t = ar ? {
    empty: "شغّل التحليل لعرض النتائج.",
    score: "تقييم الأدلة",
    direction: "الاتجاه",
    timeframe: "توافق الإطار الزمني",
    yes: "متوافق",
    no: "غير متوافق",
    components: "مكونات التقييم",
    blockers: "أسباب عدم الجاهزية",
    warnings: "تنبيهات التأكيد",
    missing: "مدخلات ناقصة",
    risks: "تحذيرات المخاطر",
    disclaimer: "التقييمات تقيس توافق الأدلة وليست احتمالات ربح أو تعليمات تداول.",
    watchlist_candidate: "مرشح لقائمة المراقبة",
    not_ready: "غير جاهزة",
    no_directional_setup: "لا يوجد إعداد اتجاهي",
    insufficient_data: "بيانات غير كافية",
    Bullish: "صعودي", Bearish: "هبوطي", Neutral: "محايد",
    trend: "الاتجاه", momentum: "الزخم", volume: "الحجم",
    structure: "هيكل السعر", volatility: "التذبذب",
    atr: "تذبذب ATR"
  } : {
    empty: "Run an analysis to evaluate the strategies.",
    score: "Evidence score",
    direction: "Direction",
    timeframe: "Timeframe fit",
    yes: "Compatible",
    no: "Not compatible",
    components: "Score components",
    blockers: "Readiness blockers",
    warnings: "Confirmation warnings",
    missing: "Missing inputs",
    risks: "Risk warnings",
    disclaimer: "Scores assess evidence alignment, not profit probabilities or trade instructions.",
    watchlist_candidate: "Watchlist candidate",
    not_ready: "Not ready",
    no_directional_setup: "No directional setup",
    insufficient_data: "Insufficient data",
    Bullish: "Bullish", Bearish: "Bearish", Neutral: "Neutral",
    trend: "Trend", momentum: "Momentum", volume: "Volume",
    structure: "Price structure", volatility: "Volatility",
    atr: "ATR volatility"
  };

  byId("strategy-disclaimer").textContent =
    ar ? t.disclaimer : (analysis?.disclaimer || t.disclaimer);
  root.replaceChildren();

  let entries = [];
  if (analysis?.strategies) {
    entries = Object.entries(analysis.strategies);
  } else if (analysis?.selected && analysis?.result) {
    entries = [[analysis.selected, analysis.result]];
  }

  if (!entries.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = t.empty;
    root.append(p);
    return;
  }

  for (const [key, item] of entries) {
    const card = document.createElement("article");
    card.className = "panel strategy-card";

    const heading = document.createElement("div");
    heading.className = "strategy-card-heading";

    const name = document.createElement("h3");
    const strategyNames = ar ? {scalping:"المضاربة السريعة",intraday:"التداول اليومي",swing:"التداول متوسط المدى"} : {scalping:"Scalping",intraday:"Intraday",swing:"Swing"};
    name.textContent = strategyNames[key] || item.name || key;
    heading.append(name);

    const status = document.createElement("span");
    status.className = "strategy-status " + (item.status || "");
    status.textContent = t[item.status] || item.status || "—";
    heading.append(status);
    card.append(heading);

    if (item.score != null) {
      const row = document.createElement("div");
      row.className = "strategy-score-row";
      const label = document.createElement("span");
      label.textContent = t.score;
      const value = document.createElement("strong");
      setLtrText(value, `${item.score}/100`);
      row.append(label, value);
      card.append(row);

      const track = document.createElement("div");
      track.className = "strategy-score-track";
      const fill = document.createElement("div");
      fill.className = "strategy-score-fill";
      fill.style.width = `${Math.max(0, Math.min(100, Number(item.score) || 0))}%`;
      track.append(fill);
      card.append(track);
    }

    if (item.direction) {
      const p = document.createElement("p");
      p.textContent = `${t.direction}: ${t[item.direction] || item.direction}`;
      card.append(p);
    }

    if (item.timeframe_fit !== undefined) {
      const p = document.createElement("p");
      const current = item.timeframe || analysis.interval || byId("interval")?.value || "—";
      const preferred = Array.isArray(item.preferred_timeframes) ? item.preferred_timeframes : [];
      p.append(document.createTextNode(`${t.timeframe}: `));
      const currentNode = document.createElement("b");
      currentNode.className = "numeric-ltr";
      currentNode.dir = "ltr";
      currentNode.textContent = current;
      p.append(currentNode, document.createTextNode(` · ${item.timeframe_fit ? t.yes : t.no}`));
      if (preferred.length) {
        const preferredNode = document.createElement("small");
        preferredNode.className = "strategy-preferred-timeframes numeric-ltr";
        preferredNode.dir = "ltr";
        preferredNode.textContent = preferred.join(", ");
        p.append(document.createElement("br"), preferredNode);
      }
      card.append(p);
    }

    if (item.components) {
      const h = document.createElement("h4");
      h.textContent = t.components;
      card.append(h);
      const ul = document.createElement("ul");
      ul.className = "strategy-detail-list";
      for (const key of ["trend", "momentum", "volume", "structure", "volatility"]) {
        if (item.components[key] === undefined) continue;
        const li = document.createElement("li");
        li.textContent = `${t[key]}: ${item.components[key]}/100`;
        ul.append(li);
      }
      card.append(ul);
    }

    const translateStrategyReason = (value) => {
      if (!ar) return String(value);
      const exact = {
        "Timeframe is outside this strategy's preferred intervals.": "الإطار الزمني الحالي خارج الفترات المناسبة لهذه الاستراتيجية. اختر إطارًا متوافقًا معها.",
        "Volume confirmation is missing or below the profile threshold.": "تأكيد حجم التداول غير متاح أو أضعف من الحد المطلوب. نحتاج إلى نشاط تداول أوضح قبل اعتبار الاستراتيجية جاهزة.",
        "Volatility is unavailable or above the profile threshold.": "بيانات التذبذب غير متاحة أو أن مستوى التذبذب أعلى من الحد المقبول لهذه الاستراتيجية.",
        "Valid price is unavailable.": "سعر صالح للتحليل غير متاح حاليًا.",
        "Leverage and liquidation risk are not modeled.": "مخاطر الرافعة المالية والتصفية غير محسوبة في هذا التقييم.",
        "High observed ATR volatility.": "التذبذب المقاس بمؤشر ATR مرتفع."
      };
      if (exact[String(value)]) return exact[String(value)];
      const directional = String(value).match(/^Directional evidence is incomplete: (.+)\\.$/);
      if (directional) {
        const names = {trend:"الاتجاه", momentum:"الزخم", structure:"هيكل السعر"};
        const missing = directional[1].split(", ").map(name => names[name] || name);
        return `الأدلة الاتجاهية غير مكتملة؛ البيانات الناقصة: ${missing.join("، ")}. لذلك لا يمكن تأكيد اتجاه واضح.`;
      }
      const inputs = {
        price:"السعر", ema200:"المتوسط المتحرك EMA200", adx14:"مؤشر قوة الاتجاه ADX",
        "ema20/ema50":"المتوسطان المتحركان EMA20 وEMA50", rsi14:"مؤشر RSI",
        macd:"مؤشر MACD", volume_ratio:"نسبة حجم التداول", structure:"هيكل السعر",
        atr14:"مؤشر متوسط المدى الحقيقي ATR"
      };
      return inputs[String(value)] || String(value);
    };

    const addList = (title, values) => {
      if (!Array.isArray(values) || !values.length) return;
      const h = document.createElement("h4");
      h.textContent = title;
      card.append(h);
      const ul = document.createElement("ul");
      ul.className = "strategy-detail-list";
      values.forEach(value => {
        const li = document.createElement("li");
        li.textContent = translateStrategyReason(value);
        ul.append(li);
      });
      card.append(ul);
    };

    addList(t.blockers, item.blockers);
    addList(t.warnings, item.warnings);
    addList(t.missing, item.missing_inputs);

    if (item.risk?.atr_percent != null) {
      const p = document.createElement("p");
      p.textContent = `${t.atr}: ${item.risk.atr_percent}%`;
      card.append(p);
    }
    addList(t.risks, item.risk?.flags);
    root.append(card);
  }
}

let liveTickerTimer = null;
let liveAnalysisTimer = null;
let liveTickerInFlight = false;

function formatMarketTimestamp(timestamp) {
  const date = new Date(Number(timestamp) * 1000);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleTimeString("en-US", {
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });
}

async function refreshLiveTicker() {
  const status = byId("price-live-status");
  if (status) status.textContent = currentLanguage === "ar"
    ? "السعر المعروض مأخوذ من آخر شمعة في التحليل"
    : "Displayed price uses the latest analysis candle";
}
function startLiveMarketRefresh() {
  if (liveTickerTimer) window.clearInterval(liveTickerTimer);
  if (liveAnalysisTimer) window.clearInterval(liveAnalysisTimer);
  refreshLiveTicker();
  liveAnalysisTimer = window.setInterval(() => { if (!document.hidden) analyzeMarket(); }, 60000);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (byId("price-live-status")) refreshLiveTicker();
    if (byId("six-assets-grid")) refreshSixAssetWatchlist();
    if (byId("chart")) analyzeMarket();
  }
});


const SIX_ASSET_SYMBOLS = ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "ADAUSDT", "LTCUSDT", "DOGEUSDT", "LINKUSDT"];
let sixAssetRefreshTimer = null;
let sixAssetRefreshInFlight = false;

function renderSixAssetCards(items = []) {
  const grid = byId("six-assets-grid");
  if (!grid) return;
  const available = new Map((Array.isArray(items) ? items : []).map(item => [item.symbol, item]));
  grid.replaceChildren();

  SIX_ASSET_SYMBOLS.forEach((assetSymbol) => {
    const item = available.get(assetSymbol);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "six-asset-card" + (item ? "" : " is-unavailable");
    button.dataset.symbol = assetSymbol;
    button.setAttribute("aria-label", assetSymbol + ": " + (item ? format(item.price) : (currentLanguage === "ar" ? "السعر غير متاح" : "Price unavailable")));

    const heading = document.createElement("span");
    heading.className = "six-asset-heading";
    const identity = document.createElement("span");
    identity.className = "six-asset-identity";
    const symbol = document.createElement("span");
    symbol.className = "six-asset-symbol";
    const coinImage = document.createElement("img");
    coinImage.src = coinLogoUrl(assetSymbol);
    coinImage.alt = "";
    coinImage.loading = "lazy";
    coinImage.onerror = () => {
      coinImage.remove();
      symbol.textContent = coinBaseSymbol(assetSymbol).slice(0, 1);
    };
    symbol.append(coinImage);
    symbol.setAttribute("aria-hidden", "true");

    const labels = document.createElement("span");
    labels.className = "six-asset-labels";
    const name = document.createElement("strong");
    name.className = "six-asset-name";
    name.textContent = coinDisplayName(assetSymbol);
    const pair = document.createElement("span");
    pair.className = "six-asset-pair";
    pair.textContent = assetSymbol;
    labels.append(name, pair);
    identity.append(symbol, labels);

    const arrow = document.createElement("span");
    arrow.className = "six-asset-arrow";
    arrow.textContent = "↗";
    arrow.setAttribute("aria-hidden", "true");
    heading.append(identity, arrow);

    const price = document.createElement("strong");
    price.className = "six-asset-price";
    setLtrText(price, item ? format(item.price) : "—");
    price.dir = "ltr"; price.classList.add("numeric-ltr");

    const footer = document.createElement("span");
    footer.className = "six-asset-footer";
    const change = document.createElement("span");
    if (item && Number.isFinite(Number(item.change24h))) {
      const changeValue = Number(item.change24h);
      const direction = changeValue > 0 ? "positive" : changeValue < 0 ? "negative" : "flat";
      change.className = "six-asset-change " + direction;
      change.textContent = (changeValue > 0 ? "+" : "") + changeValue.toFixed(2) + "%";
      change.dir = "ltr"; change.classList.add("numeric-ltr");
    } else {
      change.className = "six-asset-change unavailable";
      change.textContent = currentLanguage === "ar" ? "غير متاح" : "Unavailable";
    }
    const period = document.createElement("span");
    period.className = "six-asset-period";
    period.textContent = currentLanguage === "ar" ? "تغير 24 ساعة" : "24H CHANGE";
    footer.append(change, period);
    button.append(heading, price, footer);
    grid.append(button);
  });
}

async function refreshSixAssetWatchlist() {
  if (sixAssetRefreshInFlight || document.hidden) return;
  sixAssetRefreshInFlight = true;
  const status = byId("six-assets-status");
  const grid = byId("six-assets-grid");
  if (status) status.textContent = currentLanguage === "ar" ? "جارٍ تحديث أسعار العملات التسع..." : "Refreshing nine live asset prices…";
  // Always show the complete watchlist, even before the first successful price response.
  if (grid && !grid.children.length) renderSixAssetCards([]);
  try {
    const query = new URLSearchParams({
      symbols: SIX_ASSET_SYMBOLS.join(","),
      market: byId("market").value,
      exchange: byId("exchange").value
    });
    const data = await fetchJson(apiUrl(`/api/markets?${query}`));
    if (data.exchange !== byId("exchange").value || data.market !== byId("market").value) return;
    const items = Array.isArray(data.items) ? data.items : [];
    renderSixAssetCards(items);
    const unavailableCount = Array.isArray(data.unavailable)
      ? data.unavailable.length
      : Math.max(0, SIX_ASSET_SYMBOLS.length - items.length);
    if (status) status.textContent = currentLanguage === "ar"
      ? `تم تحميل ${items.length} من 9 أسعار · ${unavailableCount ? `أسعار غير متاحة: ${unavailableCount}` : "كل الأسعار متاحة"} · ${data.exchange.toUpperCase()} · ${data.market.toUpperCase()}`
      : `${items.length} of 9 prices loaded · ${unavailableCount} unavailable · ${data.exchange.toUpperCase()} · ${data.market.toUpperCase()}`;
  } catch (error) {
    if (grid && !grid.children.length) renderSixAssetCards([]);
    if (status) status.textContent = currentLanguage === "ar"
      ? "تعذر تحديث الأسعار الآن؛ أسماء العملات وشعاراتها ظاهرة، وستُعاد المحاولة تلقائيًا."
      : "Live prices are temporarily unavailable. Asset names and logos remain visible; retrying automatically.";
  } finally {
    sixAssetRefreshInFlight = false;
  }
}

byId("six-assets-refresh")?.addEventListener("click", refreshSixAssetWatchlist);
byId("six-assets-grid")?.addEventListener("click", (event) => {
  const card = event.target.closest("[data-symbol]");
  if (!card) return;
  openAssetPage(card.dataset.symbol);
});
if (byId("six-assets-grid")) {
  byId("exchange")?.addEventListener("change", refreshSixAssetWatchlist);
  byId("market")?.addEventListener("change", refreshSixAssetWatchlist);
}

function renderTradePlan(plan) {
  const ar = currentLanguage === "ar";
  const labels = ar
    ? {insufficient_data:"بيانات غير كافية",no_setup:"لا توجد فرصة واضحة",entry_zone:"السعر في منطقة الدخول المحتملة",wait_for_entry:"انتظار وصول السعر لمنطقة الدخول",Bullish:"صاعد",Bearish:"هابط",Neutral:"عرضي",Unknown:"غير محدد"}
    : {insufficient_data:"Insufficient data",no_setup:"No clear setup",entry_zone:"Price is near the potential entry area",wait_for_entry:"Wait for price to reach the entry area",Bullish:"Bullish",Bearish:"Bearish",Neutral:"Neutral",Unknown:"Unknown"};
  const set = (id,value) => { const node=byId(id); if(node) { node.textContent=value == null ? "" : String(value); const row=node.closest(".trade-plan-grid > div"); if(row) row.hidden = !String(value ?? "").trim(); if(/[-+/%\d]/.test(String(value ?? ""))) { node.dir="ltr"; node.classList.add("numeric-ltr"); } } };
  const panel = byId("trade-plan-status")?.closest(".trade-plan-panel");
  const grid = panel?.querySelector(".trade-plan-grid");
  const reason = byId("trade-plan-reason");
  const disclaimer = byId("trade-plan-disclaimer");
  const waiting = !plan || plan.status === "no_setup" || plan.status === "insufficient_data" || String(plan.status || "").toLowerCase() === "waiting_for_signal";
  if (grid) grid.hidden = waiting;
  if (reason) reason.hidden = waiting;
  if (disclaimer) disclaimer.hidden = waiting;
  if (waiting) {
    set("trade-plan-status", ar ? "بانتظار إشارة مكتملة" : "Waiting for a complete signal");
    set("trade-plan-reason", "");
    ["plan-direction","plan-support","plan-resistance","plan-entry","plan-stop","plan-target-1","plan-target-2","plan-risk-reward"].forEach(id => set(id, ""));
    const status = byId("trade-plan-status");
    if (status) { status.dataset.state = "not_ready"; status.dir = "auto"; }
    if (grid) grid.dataset.state = "not_ready";
    return;
  }
  set("trade-plan-status", labels[plan.status] || plan.status || "");
  const arReasons = {
    "Not enough valid price or volatility data to build a trade plan.":"بيانات السعر أو التذبذب غير كافية لحساب الخطة.",
    "Directional trend is not sufficiently aligned for this market type.":"الاتجاه غير متوافق بما يكفي لإعداد صفقة في نوع السوق الحالي.",
    "A valid risk distance could not be calculated.":"تعذر حساب مسافة مخاطرة صالحة.",
    "Price is near the calculated entry area and volume confirmation is present.":"السعر قريب من منطقة الدخول المحسوبة ويوجد تأكيد من حجم التداول.",
    "Wait for price to approach the entry area and confirm with volume; do not chase price.":"انتظر اقتراب السعر من منطقة الدخول وتأكيد حجم التداول؛ لا تطارد السعر."
  };
  if (reason) reason.hidden = false;
  if (disclaimer) disclaimer.hidden = false;
  set("trade-plan-reason",ar ? (arReasons[plan.reason] || plan.reason || "—") : (plan.reason || "—"));
  set("plan-direction",labels[plan.direction] || plan.direction || "");
  set("plan-support",plan.support == null ? "" : format(plan.support)); set("plan-resistance",plan.resistance == null ? "" : format(plan.resistance));
  set("plan-entry",plan.entry == null || plan.entry_low == null || plan.entry_high == null ? "" : `${format(plan.entry_low)} – ${format(plan.entry_high)}`);
  set("plan-stop",plan.stop_loss == null ? "" : format(plan.stop_loss)); set("plan-target-1",plan.take_profit_1 == null ? "" : format(plan.take_profit_1)); set("plan-target-2",plan.take_profit_2 == null ? "" : format(plan.take_profit_2));
  set("plan-risk-reward",plan.risk_reward_1 == null || plan.risk_reward_2 == null ? "" : `1 : ${plan.risk_reward_1} / 1 : ${plan.risk_reward_2}`);
  set("trade-plan-disclaimer",ar ? "مستويات تقديرية مبنية على نقاط التأرجح وATR، وليست أمر تداول أو ضمانًا. لا يتم تنفيذ أي صفقات تلقائيًا." : "Estimated swing/ATR levels, not a trade instruction or guarantee. No trades are executed automatically.");
  const status=byId("trade-plan-status"); if(status) { status.dataset.state=plan.status || "unknown"; status.dir="auto"; }
  if(grid) { grid.hidden = false; grid.dataset.state=plan.status || "unknown"; }
}

async function analyzeMarket() {
  const button = byId("go");
  const symbol = byId("symbol").value.trim().toUpperCase();
  if (!symbol) {
    setStatus(message("Enter a trading pair, for example BTCUSDT."), true);
    return;
  }
  setLoading(button, true, "Analyze market");
  setStatus(message("Loading market data…"));
  try {
    const query = new URLSearchParams({ symbol, interval: byId("interval").value, market: byId("market").value, exchange: byId("exchange").value, strategy: byId("strategy").value, limit: "2200" });
    const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
    updateMarketStatus(data.bias);
    renderStrategyAnalysis(data.strategy_analysis);
    renderTradePlan(data.trade_plan);
    if (typeof checkSmartAlerts === "function") checkSmartAlerts(data);
    if (byId("derivatives")) loadDerivativesAndBook();
    byId("pair").textContent = data.symbol;
    const latestCandleClose = Number(data.candles?.[data.candles.length - 1]?.close);
    if (Number.isFinite(latestCandleClose)) data.indicators.price = latestCandleClose;
    setLtrText(byId("price"), format(data.indicators.price));
    byId("score").textContent = `${data.score}/100`;
    byId("bias").textContent = translated(data.bias);
    byId("bias").className = `score-bias ${data.bias.toLowerCase()}`;
    byId("risk").textContent = translated(data.risk);
    byId("explain").textContent = currentLanguage === "ar" ? `${data.symbol} لديه تقييم فني ${translated(data.bias)} (${data.score}/100). هذا التقييم ليس احتمالًا للربح.` : data.explanation;

    const indicators = byId("indicators");
    indicators.replaceChildren();
    Object.entries(data.indicators).forEach(([key, value]) => addDefinitionRow(indicators, indicatorLabel(key), value, data.indicators.price));

    const levels = byId("levels");
    levels.replaceChildren();
    addDefinitionRow(levels, translated("Support"), data.support, data.indicators.price);
    addDefinitionRow(levels, translated("Resistance"), data.resistance, data.indicators.price);
    addDefinitionRow(levels, translated("Upside reference"), data.scenarios.upside_reference, data.indicators.price);
    addDefinitionRow(levels, translated("Downside reference"), data.scenarios.downside_reference, data.indicators.price);

    renderConfluence(data);

    // Unified order-book/derivatives evidence is loaded after core results render.

    const reasons = byId("reasons");
    reasons.replaceChildren();
    data.reasons.forEach((reason) => {
      const item = document.createElement("li");
      item.textContent = translated(reason);
      reasons.append(item);
    });
    if (!data.reasons.length) {
      const item = document.createElement("li");
      item.textContent = translated("No indicator signals were available for this candle set.");
      reasons.append(item);
    }

    if (candleSeries) {
      candleSeries.setData(data.candles);
      updateChartIndicators(data.candles);
      const candleCount = data.candles.length;
      // Keep the full multi-month history loaded, but start with a readable recent window.
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, candleCount - 300),
        to: Math.max(300, candleCount + 8),
      });
      setMixedText(byId("chart-state"), currentLanguage === "ar"
        ? `${data.symbol} · ${data.interval} · ${candleCount.toLocaleString("en-US")} شمعة · ${(data.exchange || "binance").toUpperCase()}`
        : `${data.symbol} · ${data.interval} · ${candleCount.toLocaleString("en-US")} candles · ${(data.exchange || "binance").toUpperCase()}`);
    }
    if (byId("market-confluence-panel")) {
      const unifiedQuery = new URLSearchParams({symbol, interval: byId("interval").value, market: byId("market").value, exchange: byId("exchange").value});
      fetchJson(apiUrl(`/api/unified-intelligence?${unifiedQuery}`))
        .then((unifiedData) => {
          data.confluence = {...(data.confluence || {}), unified: unifiedData};
          renderMarketConfluence(data);
        })
        .catch((unifiedError) => console.warn("Unified intelligence unavailable:", unifiedError));
    }
    setStatus(message(`Analysis updated for ${data.symbol}.`));
  } catch (error) {
    setStatus(message(error.message || "Unable to analyze this market."), true);
  } finally {
    setLoading(button, false, "Analyze market");
  }
}

async function refreshScanner() {
  const button = byId("scan");
  setLoading(button, true, "Refreshing…");
  byId("scanner-status").textContent = currentLanguage === "ar"
    ? "جارٍ فحص العملات وإشارات الاستراتيجيات..."
    : "Scanning live markets and strategy setups...";
  try {
    const query = new URLSearchParams({
      interval: byId("interval").value,
      market: byId("market").value,
      limit: "12",
      min_volume: "1000000",
      exchange: byId("exchange").value
    });
    const data = await fetchJson(apiUrl(`/api/opportunity-radar?${query}`));
    const body = byId("scanner");
    body.replaceChildren();
    data.items.forEach((item) => {
      const row = document.createElement("tr");
      const assetCell = document.createElement("td");
      const asset = document.createElement("div");
      asset.className = "scanner-asset";
      const logoWrap = document.createElement("span");
      logoWrap.className = "scanner-asset-logo";
      const logo = document.createElement("img");
      logo.src = coinLogoUrl(item.symbol);
      logo.alt = "";
      logo.loading = "lazy";
      logo.onerror = () => { logo.style.display = "none"; };
      logoWrap.append(logo);
      const label = document.createElement("strong");
      label.textContent = coinDisplayName(coinBaseSymbol(item.symbol));
      const pair = document.createElement("small");
      pair.textContent = item.symbol;
      const copy = document.createElement("span");
      copy.className = "scanner-asset-copy";
      copy.append(label, pair);
      asset.append(logoWrap, copy);
      assetCell.append(asset);
      row.append(assetCell);

      const candidate = item.opportunity_status === "candidate";
      const status = document.createElement("td");
      status.textContent = currentLanguage === "ar"
        ? (candidate ? "مرشح للمراقبة" : "قيد المتابعة")
        : (candidate ? "Watchlist candidate" : "Watch");
      status.className = candidate ? "opportunity-candidate" : "opportunity-watch";
      row.append(status);

      const strategy = document.createElement("td");
      const strategyNames = currentLanguage === "ar"
        ? {scalping:"سكالبينج",intraday:"يومي",swing:"سوينج"}
        : {scalping:"Scalping",intraday:"Intraday",swing:"Swing"};
      strategy.textContent = `${strategyNames[item.strategy] || item.strategy} · ${item.strategy_direction === "Bullish" ? (currentLanguage === "ar" ? "صاعد" : "Bullish") : item.strategy_direction === "Bearish" ? (currentLanguage === "ar" ? "هابط" : "Bearish") : (currentLanguage === "ar" ? "محايد" : "Neutral")}`;
      row.append(strategy);

      const score = document.createElement("td");
      score.textContent = item.strategy_score == null ? "—" : `${item.strategy_score}/100`;
      row.append(score);

      const alignment = document.createElement("td");
      alignment.textContent = `${Math.round(item.directional_alignment_percent)}%`;
      row.append(alignment);
      body.append(row);
    });
    if (!data.items.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.textContent = currentLanguage === "ar"
        ? "لم تتوفر بيانات كافية من الأسواق حاليًا. حاول التحديث بعد قليل."
        : "No sufficient live market data is available right now. Try again shortly.";
      row.append(cell);
      body.append(row);
    }
    const candidates = data.items.filter(item => item.opportunity_status === "candidate").length;
    byId("scanner-status").textContent = currentLanguage === "ar"
      ? `تم فحص ${data.successful} سوقًا؛ ${candidates} مرشح مستوفٍ لشروط المراقبة، و${data.failed} تعذر تحليله. لا توجد ضمانات.`
      : `${data.successful} markets scanned; ${candidates} watchlist candidates; ${data.failed} could not be analyzed. No guarantees.`;
  } catch (error) {
    byId("scanner-status").textContent = message(error.message || "Scanner unavailable.");
  } finally {
    setLoading(button, false, "Refresh scanner");
  }
}


