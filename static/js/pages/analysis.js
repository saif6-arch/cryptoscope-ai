let latestTradePlan = null;
let chartHistoryListenerAttached = false;
let sixAssetRefreshTimer = null;
let sixAssetRefreshInFlight = false;

const cleanAnalysisText = (value, fallback = "—") => {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  const emptyArabic = String.fromCharCode(1604, 1575, 32, 1588, 1610, 1569);
  return !text || /^(?:null|undefined|none|nan)$/i.test(text) || text === emptyArabic ? fallback : text;
};
const requestedAnalysisSymbol = new URLSearchParams(window.location.search).get("symbol");
const analysisQuery = new URLSearchParams(window.location.search);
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
const requestedAnalysisExchange = analysisQuery.get("exchange");
if (requestedAnalysisExchange === "binance") {
  const exchangeSelect = byId("exchange");
  if (exchangeSelect) exchangeSelect.value = requestedAnalysisExchange;
}
const requestedAnalysisMarket = analysisQuery.get("market");
if (["spot", "futures"].includes(requestedAnalysisMarket)) {
  const marketSelect = byId("market");
  if (marketSelect) marketSelect.value = requestedAnalysisMarket;
}

function renderConfluence(data) {
  const ar = currentLanguage === "ar";
  const labels = ar
    ? {trend:"الاتجاه", momentum:"الزخم", volume:"الحجم", volatility:"التذبذب", structure:"هيكل السعر"}
    : {trend:"Trend", momentum:"Momentum", volume:"Volume", volatility:"Volatility", structure:"Structure"};
  const components = data.score_breakdown?.components || {};
  const grid = byId("confluence-grid");
  const rawBias = String(data.bias || "").toLowerCase();
  const directionalBias = rawBias.includes("bull") || rawBias.includes("صعود") ? "bullish"
    : rawBias.includes("bear") || rawBias.includes("هبوط") ? "bearish" : "neutral";
  grid.dataset.direction = directionalBias;
  grid.replaceChildren();
  Object.entries(labels).forEach(([key, label]) => {
    const rawValue = components[key] == null ? NaN : Number(components[key]);
    const value = Number.isFinite(rawValue) ? Math.max(0, Math.min(100, rawValue)) : 50;
    const item = document.createElement("div");
    item.className = "confluence-item";
    const heading = document.createElement("div");
    heading.className = "confluence-heading";
    const name = document.createElement("span");
    name.textContent = label;
    const score = document.createElement("strong");
    const scoreValue = document.createElement("bdi");
    scoreValue.dir = "ltr"; scoreValue.style.unicodeBidi = "isolate";
    scoreValue.textContent = `${Math.round(value)}/100`;
    score.append(scoreValue);
    heading.append(name, score);
    const track = document.createElement("div");
    track.className = "confluence-track";
    const fill = document.createElement("i");
    fill.style.width = `${value}%`;
    fill.className = value > 55 ? "positive-fill" : value < 45 ? "negative-fill" : "neutral-fill";
    track.append(fill);
    item.append(heading, track);
    grid.append(item);
  });
  const context = data.market_context || {};
  const percentOrDash = value => {
    const number = Number(value);
    return value === null || value === undefined || value === "" || !Number.isFinite(number) ? "—" : `${number}%`;
  };
  const metrics = [
    [ar ? "ATR / السعر" : "ATR / Price", percentOrDash(context.atr_percent)],
    [ar ? "موضع النطاق" : "Range Position", percentOrDash(context.range_position)],
    [ar ? "قوة الاتجاه" : "Trend Strength", ar
      ? (context.trend_strength === "Strong" ? "قوي" : cleanAnalysisText(context.trend_strength, "—"))
      : cleanAnalysisText(context.trend_strength)]
  ];
  const strip = byId("market-context");
  strip.replaceChildren();
  metrics.forEach(([label, value]) => {
    const cell = document.createElement("div");
    const caption = document.createElement("span");
    const strong = document.createElement("strong");
    caption.textContent = label;
    const numeric = /^-?\d+(?:\.\d+)?%?$/.test(String(value));
    if (numeric) {
      const isolated = document.createElement("bdi");
      isolated.dir = "ltr"; isolated.style.unicodeBidi = "isolate";
      isolated.textContent = value;
      strong.append(isolated);
    } else strong.textContent = value;
    cell.append(caption, strong);
    strip.append(cell);
  });
  byId("model-context").textContent = ar
    ? "ترجيح متعدد العوامل · ليس احتمالًا للربح"
    : "Weighted technical context · Not a probability";
}

function translateAnalysisReason(value) {
  const text = cleanAnalysisText(value, "");
  if (currentLanguage !== "ar") return text;
  const exact = {
    "Short-term trend is aligned bullish.": "الاتجاه قصير الأجل متوافق مع الصعود.",
    "Short-term trend is aligned bearish.": "الاتجاه قصير الأجل متوافق مع الهبوط.",
    "Price is above the long-term EMA200.": "السعر أعلى المتوسط المتحرك طويل الأجل EMA200.",
    "Price is below the long-term EMA200.": "السعر أسفل المتوسط المتحرك طويل الأجل EMA200.",
    "MACD histogram is positive.": "أعمدة MACD موجبة وتدعم الزخم الصاعد.",
    "MACD histogram is negative.": "أعمدة MACD سالبة وتشير إلى زخم هابط.",
    "RSI(14) is overbought.": "مؤشر RSI(14) في منطقة تشبع شرائي.",
    "RSI(14) is oversold.": "مؤشر RSI(14) في منطقة تشبع بيعي.",
    "Price is above EMA20.": "السعر أعلى المتوسط المتحرك EMA20.",
    "Price is below EMA20.": "السعر أسفل المتوسط المتحرك EMA20.",
    "EMA20 is above EMA50.": "المتوسط EMA20 أعلى من EMA50.",
    "EMA20 is below EMA50.": "المتوسط EMA20 أسفل من EMA50.",
    "Volume is above its 20-candle average.": "حجم التداول أعلى من متوسط آخر 20 شمعة.",
    "Volume is below its 20-candle average.": "حجم التداول أقل من متوسط آخر 20 شمعة.",
    "No indicator signals were available for this candle set.": "لا تتوفر إشارات من المؤشرات لمجموعة الشموع الحالية."
  };
  if (exact[text]) return exact[text];
  let match = text.match(/^RSI\(14\) is ([\d.]+); trade-plan activation bands are 48–68 bullish and 32–52 bearish\.$/);
  if (match) return `قراءة RSI(14) هي ${match[1]}؛ نطاق تفعيل الخطة الصاعدة 48–68 والهابطة 32–52.`;
  match = text.match(/^ADX\(14\) is ([\d.]+); trend strength is (strong|weak or developing)\.$/);
  if (match) return `مؤشر ADX(14) عند ${match[1]}؛ قوة الاتجاه ${match[2] === "strong" ? "قوي" : "ضعيف أو في طور التكوّن"}.`;
  match = text.match(/^Volume is ([\d.]+)x its 20-candle average\.$/);
  if (match) return `حجم التداول يعادل ${match[1]} مرة متوسط آخر 20 شمعة.`;
  match = text.match(/^Price is ([\d.]+)% through the recent 50-candle range\.$/);
  if (match) return `السعر عند ${match[1]}٪ من نطاق آخر 50 شمعة.`;
  match = text.match(/^ATR volatility is ([\d.]+)% of price\.$/);
  if (match) return `تذبذب ATR يعادل ${match[1]}٪ من السعر.`;
  if (/^Short-term trend is mixed around EMA20\/EMA50\.$/.test(text)) return "الاتجاه قصير الأجل متذبذب حول المتوسطين EMA20 وEMA50.";
  return text;
}
function translateConfluenceTerm(value) {
  const safeValue = cleanAnalysisText(value);
  if (safeValue === "—" || currentLanguage !== "ar") return safeValue;
  const key = safeValue.trim().toLowerCase();
  const translations = {
    lower: "منخفض",
    moderate: "متوسط",
    complete: "مكتمل",
    partial: "جزئي",
    "mixed / neutral": "مختلط / محايد",
    positive_crowding: "ازدحام شرائي إيجابي",
    negative_crowding: "ازدحام بيعي",
    positive_crowding_elevated: "ازدحام شرائي مرتفع",
    negative_crowding_elevated: "ازدحام بيعي مرتفع",
    context_only: "سياقي فقط",
    not_applicable: "غير منطبق",
    available: "متاح",
    normalized: "وحدات موثّقة",
    unavailable_or_unverified_units: "وحدات غير متاحة أو غير موثّقة",
    "moderate alignment": "توافق متوسط",
    "moderate risk": "مخاطر متوسطة",
    limited: "محدود",
    technical: "التحليل الفني",
    "order book": "دفتر الأوامر",
    "funding context": "سياق معدل التمويل",
    "long-side funding elevated": "ازدحام مراكز الشراء مرتفع",
    "short-side funding elevated": "ازدحام مراكز البيع مرتفع",
    "slight positive funding": "تمويل إيجابي طفيف",
    "slight negative funding": "تمويل سلبي طفيف",
    "funding near neutral": "التمويل قريب من الحياد",
    context: "سياقي",
    "advanced signal context": "سياق الإشارات المتقدم",
    "unverified order-book depth is excluded from directional scoring.": "يُستبعد عمق دفتر الأوامر غير الموثّق من احتساب الاتجاه.",
    "order-book depth is excluded from directional scoring because its units are unverified.": "يُستبعد عمق دفتر الأوامر من احتساب الاتجاه لأن وحدة قياسه غير موثّقة.",
    "available directional modules disagree.": "تختلف الاتجاهات التي تشير إليها وحدات الأدلة المتاحة.",
    "high atr volatility": "تقلب مرتفع وفق مؤشر ATR",
    "leverage and liquidation risk are not modeled": "لا يحاكي النموذج مخاطر الرافعة المالية والتصفية.",
    "wide observed spread": "اتساع ملحوظ في فارق السعر المرصود.",
    "order-book snapshot may be stale": "قد تكون لقطة دفتر الأوامر قديمة.",
    "funding is positioning/crowding context, not a standalone directional signal.": "معدل التمويل سياق لازدحام المراكز، وليس إشارة اتجاهية مستقلة.",
    "open interest is shown as a snapshot; direction requires a time series and price context.": "تُعرض الفائدة المفتوحة كلقطة؛ ويتطلب تحديد اتجاهها سلسلة زمنية وسياق السعر.",
    "order-book depth was excluded because quote-currency normalization was not verified.": "استُبعد عمق دفتر الأوامر لعدم التحقق من توحيده بعملة التسعير."
  };
  return translations[key] || safeValue;
}

function renderMarketConfluence(data) {
  const ar = currentLanguage === "ar";
  const model = data.confluence || {};
  window.__cryptoscopeFundingRate = model.fundingRate == null ? null : Number(model.fundingRate);
  window.__cryptoscopeConfluenceDirection = model.direction || null;
  const score = model.score == null ? NaN : Number(model.score);
  const validScore = Number.isFinite(score);
  window.__cryptoscopeCompatibilityScore = validScore ? Math.max(0, Math.min(100, score)) : null;
  byId("confluence-score").textContent = validScore ? `${Math.round(score)}` : (ar ? "جارٍ الحساب…" : "Calculating…");
  byId("confluence-direction").textContent = validScore
    ? (ar ? ({Bullish:"ميل صاعد", Bearish:"ميل هابط", Neutral:"محايد"}[model.direction] || "محايد") : cleanAnalysisText(model.direction))
    : (ar ? "جارٍ الحساب…" : "Calculating…");
  const technicalScore = Number(model.technicalScore), orderBookScore = Number(model.orderBookScore);
  byId("confluence-technical").textContent = model.technicalScore == null || !Number.isFinite(technicalScore) ? (ar ? "جارٍ الحساب…" : "Calculating…") : `${technicalScore}/100`;
  byId("confluence-orderbook").textContent = model.orderBookScore == null || !Number.isFinite(orderBookScore) ? (ar ? "جارٍ جلب العمق المباشر…" : "Loading live depth…") : `${orderBookScore}/100`;
  const funding = model.fundingRate;
  const fundingNode = byId("confluence-funding");
  if (fundingNode) {
    fundingNode.replaceChildren();
    if (funding == null || !Number.isFinite(Number(funding))) fundingNode.textContent = ar ? "جارٍ جلب معدل التمويل…" : "Loading funding…";
    else {
      const rate = document.createElement("bdi"); rate.dir = "ltr"; rate.className = "whitespace-nowrap"; rate.textContent = `${(Number(funding) * 100).toFixed(4)}%`;
      const context = document.createElement("span"); context.textContent = ` · ${translateConfluenceTerm(model.fundingContext || "context")}`;
      fundingNode.append(rate, context);
    }
  }
  byId("confluence-coverage").textContent = model.coverage === "multi_factor"
    ? (ar ? "تغطية متعددة العوامل" : "Multi-factor coverage")
    : (ar ? "بيانات التحليل قيد الاكتمال" : "Analysis data loading");
  byId("confluence-description").textContent = model.coverage === "multi_factor"
    ? (ar ? "تمت مقارنة التقييم الفني مع اختلال عمق دفتر أوامر مقوّم بـ USDT." : "Technical score cross-checked with USDT-denominated order-book depth.")
    : (ar ? "التحليل الفني جارٍ ربطه بعمق دفتر الأوامر المباشر." : "Technical analysis is being paired with live order-book depth.");
  byId("confluence-caveat").textContent = ar
    ? "معدل التمويل سياق للازدحام فقط، وليس إشارة شراء أو بيع. الدرجة ليست احتمالًا للربح."
    : "Funding is positioning context, not a buy/sell trigger. The score is not a probability of profit.";
  // CRYPTO_SCOPE_UNIFIED_WORKSPACE_V1: render engine evidence without inventing signals.
  const unified = model.unified || {};
  const risk = unified.risk_assessment || {};
  const evidenceRoot = byId("unified-evidence");
  const conflictsRoot = byId("unified-conflicts");
  const setUnifiedText = (id, value) => {
    const node = byId(id); if (!node) return;
    const text = cleanAnalysisText(value, ar ? "جارٍ التحقق…" : "Checking…");
    node.replaceChildren();
    const match = text.match(/^([+−-]?\d[\d,.]*(?:\/\d+)?%?)(.*)$/);
    if (match) { const numeric = document.createElement("bdi"); numeric.dir = "ltr"; numeric.className = "whitespace-nowrap"; numeric.textContent = match[1]; node.append(numeric, document.createTextNode(match[2])); }
    else node.textContent = text;
  };
  const directionLabel = (v) => { const safe = cleanAnalysisText(v, ar ? "جارٍ التحقق…" : "Checking…"); return ar ? ({Bullish:"صاعد",Bearish:"هابط",Neutral:"محايد",Mixed:"مختلط","Mixed / Neutral":"مختلط / محايد"}[safe]||safe) : safe; };
  const statusLabel = (v) => ar ? ({available:"متاح",context_only:"سياقي فقط",normalized:"وحدات موثّقة",unavailable_or_unverified_units:"جارٍ توثيق وحدة القياس",unavailable:"جارٍ إعادة المحاولة",lower:"منخفض",limited:"محدود"}[String(v||"").toLowerCase()]||translateConfluenceTerm(v)||(ar?"جارٍ التحقق…":"Checking…")) : ({available:"Available",context_only:"Context only",normalized:"Units verified",unavailable_or_unverified_units:"Unit verification pending",unavailable:"Retrying"}[v]||v||"Checking…");
  setUnifiedText("unified-assessment",directionLabel(unified.overall_assessment));
  setUnifiedText("unified-alignment",unified.directional_alignment_percent!=null&&Number.isFinite(Number(unified.directional_alignment_percent))?`${Math.round(Number(unified.directional_alignment_percent))}%`:(unified.available_modules!=null?(ar?"إشارات غير كافية":"Insufficient signals"):(ar?"جارٍ الحساب…":"Calculating…")));
  setUnifiedText("unified-data-quality",translateConfluenceTerm(unified.data_quality)||(ar?"جارٍ التحقق…":"Checking…"));
  setUnifiedText("unified-risk-level",translateConfluenceTerm(risk.level)||(ar?"جارٍ التحقق…":"Checking…"));
  const qualityNode = byId("unified-quality");
  if (qualityNode) {
    qualityNode.replaceChildren();
    if (unified.data_quality) {
      const count = document.createElement("bdi"); count.dir = "ltr"; count.className = "whitespace-nowrap";
      count.textContent = `${unified.available_modules ?? 0}/${unified.modules_expected ?? 3}`;
      qualityNode.append(count, document.createTextNode(` ${ar ? "وحدات" : "modules"} · ${translateConfluenceTerm(unified.data_quality)}`));
    } else qualityNode.textContent = ar ? "جارٍ التحقق من البيانات" : "Checking data";
  }
  if(evidenceRoot){
    evidenceRoot.replaceChildren();
    const rows=Array.isArray(unified.evidence)?unified.evidence:[];
    if(!rows.length){const p=document.createElement("p");p.className="muted";p.textContent=ar?"جارٍ استكمال وحدات الأدلة من مصادر السوق المباشرة.":"Loading remaining live evidence modules.";evidenceRoot.append(p);}
    rows.forEach(item=>{
      const row=document.createElement("div");row.className="unified-evidence-item";
      const title=document.createElement("strong"),detail=document.createElement("span");
      const names=ar?{technical:"التحليل الفني",funding:"معدل التمويل",open_interest:"الفائدة المفتوحة",order_book:"دفتر الأوامر"}:{technical:"Technical",funding:"Funding",open_interest:"Open interest",order_book:"Order book"};
      title.textContent=names[item.module]||translateConfluenceTerm(item.module)||"Evidence";
      const bits=[statusLabel(item.status)];if(item.direction)bits.push(directionLabel(item.direction));
      if(item.imbalance!=null&&Number.isFinite(Number(item.imbalance)))bits.push(`${ar?"اختلال":"Imbalance"} ${(Number(item.imbalance)*100).toFixed(1)}%`);
      if(item.funding_rate!=null)bits.push(`${ar?"تمويل":"Funding"} ${(Number(item.funding_rate)*100).toFixed(4)}%`);
      if(item.crowding)bits.push(`${ar?"ازدحام المراكز":"Positioning"}: ${translateConfluenceTerm(item.crowding)}`);
      if(item.open_interest!=null&&Number.isFinite(Number(item.open_interest))){const unit=/^USD\s+notional$/i.test(String(item.open_interest_unit||""))?"":String(item.open_interest_unit||"");bits.push(`${ar?"فائدة مفتوحة":"OI"} ${new Intl.NumberFormat("en-US",{maximumFractionDigits:2}).format(Number(item.open_interest))} ${unit}`.trim());}
      if(item.depth_unit&&!/^USD\s+notional$/i.test(String(item.depth_unit)))bits.push(`${ar?"وحدة العمق":"Depth"}: ${item.depth_unit}`);
      const detailText = bits.join(" · ");
      detailText.split(/([+−-]?\d[\d,]*(?:\.\d+)?%?)/g).forEach(part => {
        if (/^[+−-]?\d[\d,]*(?:\.\d+)?%?$/.test(part)) { const value=document.createElement("bdi"); value.dir="ltr"; value.className="whitespace-nowrap"; value.textContent=part; detail.append(value); }
        else detail.append(document.createTextNode(part));
      });
      row.append(title,detail);evidenceRoot.append(row);
    });
  }
  if(conflictsRoot){
    conflictsRoot.replaceChildren();const entries=[];
    const technicalEvidence = (Array.isArray(unified.evidence) ? unified.evidence : []).find(item => item.module === "technical");
    const bookEvidence = (Array.isArray(unified.evidence) ? unified.evidence : []).find(item => item.module === "order_book" && item.status === "normalized");
    if (technicalEvidence?.direction && bookEvidence?.direction && ["Bullish","Bearish"].includes(technicalEvidence.direction) && ["Bullish","Bearish"].includes(bookEvidence.direction) && technicalEvidence.direction !== bookEvidence.direction) {
      const imbalanceText = `${(Number(bookEvidence.imbalance) * 100).toFixed(1)}%`;
      entries.push({kind:"conflict", text: ar ? `التحليل الفني ${directionLabel(technicalEvidence.direction)}، بينما دفتر الأوامر ${directionLabel(bookEvidence.direction)} باختلال ${imbalanceText}. الأدلة متعارضة؛ ومعدل التمويل سياق ازدحام لا يصوّت للاتجاه.` : `Technical evidence is ${technicalEvidence.direction}, while normalized order-book depth is ${bookEvidence.direction} (${imbalanceText}). Treat the evidence as conflicting; funding is positioning context, not a directional vote.`});
    }
    (Array.isArray(unified.conflicts)?unified.conflicts:[]).filter(v=>v!=null).forEach(v=>entries.push({kind:"conflict",text:cleanAnalysisText(typeof v==="string"?v:JSON.stringify(v))}));
    (Array.isArray(risk.flags)?risk.flags:[]).filter(v=>v!=null).forEach(v=>entries.push({kind:"risk",text:cleanAnalysisText(typeof v==="string"?v:JSON.stringify(v))}));
    if(!entries.length){const p=document.createElement("p");p.className="muted";p.textContent=ar?"لا توجد تعارضات أو تحذيرات مسجلة.":"No conflicts or risk flags reported.";conflictsRoot.append(p);}
    entries.forEach(e=>{const p=document.createElement("p");p.className=`unified-flag ${e.kind}`;p.dir=ar?"rtl":"ltr";p.style.unicodeBidi="plaintext";const conflictText=ar?translateConfluenceTerm(e.text):e.text;p.textContent=`${e.kind==="risk"?(ar?"مخاطر":"RISK"):(ar?"تعارض":"CONFLICT")}: ${conflictText}`;conflictsRoot.append(p);});
  }
  const method=byId("unified-method");if(method){const notes=Array.isArray(unified.notes)?unified.notes.map(translateConfluenceTerm):[];method.textContent=notes.length?notes.join(" · "):(ar?"التمويل والفائدة المفتوحة سياق فقط. لا يدخل عمق دفتر الأوامر في الاتجاه إلا بعد توثيق وحدة القياس.":"Funding and open-interest snapshots are context only. Order-book depth affects direction only when its units are verified.");}

  const ring = byId("confluence-score-ring");
  ring.style.setProperty("--score-angle", `${validScore ? Math.max(0, Math.min(100, score)) * 3.6 : 0}deg`);
  ring.dataset.bias = model.direction || "Neutral";
  ring.setAttribute("aria-label", validScore ? `${Math.round(score)}/100` : (ar ? "لا توجد درجة توافق بعد" : "No confluence score yet"));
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
    disclaimer: "لأغراض معلوماتية فقط وليست توصية استثمارية.",
    watchlist_candidate: "مرشح لقائمة المراقبة",
    not_ready: "غير جاهزة",
    no_directional_setup: "لا يوجد إعداد اتجاهي",
    insufficient_data: "بيانات غير كافية",
    stale_data: "بيانات غير محدثة",
    data_unavailable: "بيانات الإطار غير متاحة",
    Bullish: "صعودي", Bearish: "هبوطي", Neutral: "محايد",
    trend: "الاتجاه", momentum: "الزخم", volume: "الحجم",
    structure: "هيكل السعر", volatility: "التذبذب",
    atr: "تذبذب ATR",
    atrValue: "قيمة ATR",
    volumeRatio: "نسبة حجم التداول"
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
    disclaimer: "For informational purposes only; not investment advice.",
    watchlist_candidate: "Watchlist candidate",
    not_ready: "Not ready",
    no_directional_setup: "No directional setup",
    insufficient_data: "Insufficient data",
    stale_data: "OUTDATED data",
    data_unavailable: "Timeframe data unavailable",
    Bullish: "Bullish", Bearish: "Bearish", Neutral: "Neutral",
    trend: "Trend", momentum: "Momentum", volume: "Volume",
    structure: "Price structure", volatility: "Volatility",
    atr: "ATR volatility",
    atrValue: "ATR value",
    volumeRatio: "Volume ratio"
  };

  byId("strategy-disclaimer").textContent =
    ar ? t.disclaimer : cleanAnalysisText(analysis?.disclaimer, t.disclaimer);
  root.replaceChildren();
  if (analysis?.freshness?.stale) {
    const stale = document.createElement("p");
    stale.className = "muted is-error";
    stale.setAttribute("role", "alert");
    stale.textContent = ar
      ? "تقرير غير محدث · تم إيقاف درجات الاستراتيجيات حتى وصول شموع مكتملة وحديثة من المنصة."
      : "OUTDATED REPORT · strategy scores are paused until recent completed candles arrive from the provider.";
    root.append(stale);
    return;
  }
  // Omit duplicate source/update strips here; the Trade Plan livebar remains the canonical freshness disclosure.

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
    card.dataset.readiness=item.status||"unknown";

    const heading = document.createElement("div");
    heading.className = "strategy-card-heading";

    const name = document.createElement("h3");
    const strategyNames = ar ? {scalping:"المضاربة السريعة",intraday:"التداول اليومي",swing:"التداول متوسط المدى"} : {scalping:"Scalping",intraday:"Intraday",swing:"Swing"};
    name.textContent = cleanAnalysisText(strategyNames[key] || item.name || key);
    heading.append(name);

    const status = document.createElement("span");
    status.className = "strategy-status " + (item.status || "");
    status.textContent = cleanAnalysisText(t[item.status] || item.status);
    heading.append(status);
    card.append(heading);
    const readiness=document.createElement("p");readiness.className="strategy-readiness-note";readiness.textContent=ar?(item.status==="ready"?"جاهزة وفق شروط النموذج":item.status==="watchlist_candidate"?"مرشح للمراقبة؛ يحتاج تأكيدًا":"غير جاهزة؛ راجع العوائق والتأكيدات"):(item.status==="ready"?"Ready under model conditions":item.status==="watchlist_candidate"?"Watchlist candidate; confirmation required":"Not ready; review blockers and confirmations");card.append(readiness);

    if (item.score != null) {
      const row = document.createElement("div");
      row.className = "strategy-score-row";
      const label = document.createElement("span");
      label.textContent = t.score;
      const value = document.createElement("strong");
      value.textContent = `${item.score}/100`;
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
      p.textContent = `${t.direction}: ${cleanAnalysisText(t[item.direction] || item.direction)}`;
      card.append(p);
    }

    if (item.timeframe) {
      const p = document.createElement("p");
      p.className = "strategy-timeframe";
      p.textContent = ar ? `إطار الاستراتيجية: ${item.timeframe}` : `Strategy timeframe: ${item.timeframe}`;
      card.append(p);
    }

    if (item.timeframe_fit !== undefined) {
      const p = document.createElement("p");
      p.textContent = `${t.timeframe}: ${item.timeframe_fit ? t.yes : t.no}`;
      card.append(p);
    }

    if (item.freshness?.stale || item.status === "data_unavailable") {
      const p = document.createElement("p");
      p.className = "strategy-data-warning";
      p.textContent = ar ? "بيانات هذا الإطار غير متاحة أو غير محدثة؛ تم إيقاف التقييم." : "This timeframe's data is unavailable or stale; assessment is blocked.";
      card.append(p);
    }

    if (item.components) {
      const h = document.createElement("h4");
      h.textContent = t.components;
      card.append(h);
      const ul = document.createElement("ul");
      ul.className = "strategy-detail-list";
      for (const key of ["trend", "momentum", "volume", "structure", "volatility"]) {
        const raw = item.components[key];
        if (raw === undefined || raw === null) continue;
        const score = Number(raw);
        if (!Number.isFinite(score)) continue;
        const li = document.createElement("li");
        const label = document.createTextNode(`${t[key]}: `);
        const value = document.createElement("bdi");
        value.dir = "ltr";
        value.style.unicodeBidi = "isolate";
        value.textContent = `${Math.max(0, Math.min(100, score)).toFixed(2).replace(/\.00$/, "")}/100`;
        li.append(label, value);
        ul.append(li);
      }
      card.append(ul);
    }

    const translateStrategyReason = (value) => {
      if (!ar) return cleanAnalysisText(value);
      const exact = {
        "Timeframe is outside this strategy's preferred intervals.": "الإطار الزمني الحالي خارج الفترات المناسبة لهذه الاستراتيجية. اختر إطارًا متوافقًا معها.",
        "Volume confirmation is missing or below the profile threshold.": "تأكيد حجم التداول غير متاح أو أضعف من الحد المطلوب. نحتاج إلى نشاط تداول أوضح قبل اعتبار الاستراتيجية جاهزة.",
        "Volatility is unavailable or above the profile threshold.": "بيانات التذبذب غير متاحة أو أن مستوى التذبذب أعلى من الحد المقبول لهذه الاستراتيجية.",
        "Valid price is unavailable.": "سعر صالح للتحليل غير متاح حاليًا.",
        "Leverage and liquidation risk are not modeled.": "مخاطر الرافعة المالية والتصفية غير محسوبة في هذا التقييم.",
        "High observed ATR volatility.": "التذبذب المقاس بمؤشر ATR مرتفع.",
        "Short-term trend is aligned bullish.": "الاتجاه قصير المدى متوافق مع الصعود.",
        "Short-term trend is aligned bearish.": "الاتجاه قصير المدى متوافق مع الهبوط.",
        "Price is above the long-term EMA200.": "السعر أعلى المتوسط المتحرك طويل المدى EMA200.",
        "Price is below the long-term EMA200.": "السعر أدنى المتوسط المتحرك طويل المدى EMA200.",
        "RSI confirms bullish momentum.": "يؤكد مؤشر RSI زخمًا صعوديًا.",
        "RSI confirms bearish momentum.": "يؤكد مؤشر RSI زخمًا هبوطيًا.",
        "MACD confirms bullish momentum.": "يؤكد مؤشر MACD زخمًا صعوديًا.",
        "MACD confirms bearish momentum.": "يؤكد مؤشر MACD زخمًا هبوطيًا.",
        "Volume confirms the move.": "يدعم حجم التداول الحركة الحالية.",
        "Volume confirmation is weak.": "تأكيد حجم التداول ضعيف.",
        "Price is near recent support.": "السعر قريب من مستوى الدعم الأخير.",
        "Price is near recent resistance.": "السعر قريب من مستوى المقاومة الأخير.",
        "Price is above the recent range midpoint.": "السعر أعلى منتصف النطاق السعري الأخير.",
        "Price is below the recent range midpoint.": "السعر أدنى منتصف النطاق السعري الأخير."
      };
      if (exact[String(value)]) return exact[String(value)];
      const directional = String(value).match(/^Directional evidence is incomplete: (.+)\.$/);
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
        const safeValue = cleanAnalysisText(value, "");
        if (!safeValue) return;
        const li = document.createElement("li");
        const translated = translateStrategyReason(safeValue);
        const parts = String(translated).split(/(-?\d+(?:\.\d+)?%?)/g);
        parts.forEach(part => {
          if (/^-?\d+(?:\.\d+)?%?$/.test(part)) {
            const isolated = document.createElement("bdi");
            isolated.dir = "ltr"; isolated.style.unicodeBidi = "isolate";
            isolated.textContent = part;
            li.append(isolated);
          } else if (part) li.append(document.createTextNode(part));
        });
        ul.append(li);
      });
      card.append(ul);
    };

    addList(t.blockers, item.blockers);
    addList(t.warnings, item.warnings);
    addList(t.missing, item.missing_inputs);

    if (item.risk?.atr_percent != null && Number.isFinite(Number(item.risk.atr_percent))) {
      const p = document.createElement("p");
      p.append(document.createTextNode(t.atr + ": "));
      const atrValue = document.createElement("bdi");
      atrValue.dir = "ltr"; atrValue.style.unicodeBidi = "isolate";
      atrValue.textContent = `${item.risk.atr_percent}%`;
      p.append(atrValue);
      card.append(p);
    }
    for (const [key, label, suffix] of [
      ["atr", t.atrValue, ""],
      ["volume_ratio", t.volumeRatio, "x"]
    ]) {
      const numericValue = Number(item.risk?.[key]);
      if (item.risk?.[key] == null || !Number.isFinite(numericValue)) continue;
      const p = document.createElement("p");
      const value = document.createElement("b");
      value.dir = "ltr";
      value.textContent = `${numericValue}${suffix}`;
      p.append(`${label}: `, value);
      card.append(p);
    }
    addList(t.risks, item.risk?.flags);
    root.append(card);
  }
}


function planToolNumber(value, digits=2) {
  const number=Number(value);
  return Number.isFinite(number) ? number.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits}) : "—";
}
function syncTradePlanTools(plan=latestTradePlan) {
  const ar=currentLanguage==="ar";
  const set=(id,value)=>{const node=byId(id);if(node)node.textContent=value;};
  const mode=byId("risk-mode")?.value||"active";
  const capital=Number(byId("risk-capital")?.value);
  const riskPct=Number(byId("risk-percent")?.value);
  let entry=NaN,stop=NaN,target=NaN,direction="";
  let unavailable=ar?"أدخل رأس المال ونسبة مخاطرة صالحة أولاً.":"Enter valid capital and risk percentage first.";
  if(mode==="active"){
    if(plan?.status==="active_signal"&&hasTradePlanLevels(plan)){
      entry=(Number(plan.entry_low)+Number(plan.entry_high))/2;
      stop=Number(plan.stop_loss);target=Number(plan.take_profit_1);
      direction=String(plan.direction||"").toLowerCase();
    } else unavailable=ar?"لا توجد صفقة نشطة مؤكدة؛ الحساب مقفول حتى اكتمال شروط التفعيل.":"No confirmed active trade; sizing stays locked until activation conditions are met.";
  } else if(mode==="scenario"){
    const key=byId("risk-scenario")?.value;
    const scenario=plan?.status==="no_trade_zone"?plan?.conditional_scenarios?.[key]:null;
    if(scenario){
      entry=Number(scenario.activation);stop=Number(scenario.invalidation);target=Number(scenario.take_profit_1);
      direction=key==="bearish_breakdown"?"bearish":"bullish";
    } else unavailable=ar?"لا يتوفر سيناريو مراقبة صالح لهذه الحالة.":"No valid watch scenario is available for this state.";
  } else {
    entry=Number(byId("risk-manual-entry")?.value);
    stop=Number(byId("risk-manual-stop")?.value);
    target=Number(byId("risk-manual-target")?.value);
    direction=byId("risk-manual-direction")?.value||"bullish";
    unavailable=ar?"أدخل أسعار الدخول والوقف والهدف الأول يدويًا.":"Enter manual entry, stop and first target prices.";
  }
  const long=direction==="bullish"||direction==="bullish "||direction==="long";
  const short=direction==="bearish"||direction==="short";
  const ordered=long?(stop>0&&stop<entry&&target>entry):(short?(target>0&&target<entry&&stop>entry):false);
  const inputsValid=Number.isFinite(capital)&&capital>0&&Number.isFinite(riskPct)&&riskPct>0&&riskPct<=100;
  const valid=inputsValid&&Number.isFinite(entry)&&entry>0&&Number.isFinite(stop)&&stop>0&&Number.isFinite(target)&&target>0&&ordered;
  const riskAmount=valid?capital*riskPct/100:NaN;
  const distance=valid?Math.abs(entry-stop):NaN;
  const quantity=valid&&distance>0?riskAmount/distance:NaN;
  const notional=quantity*entry;
  const reward=quantity*Math.abs(target-entry);
  const rr=distance>0?Math.abs(target-entry)/distance:NaN;
  set("risk-position-size",valid&&Number.isFinite(quantity)?planToolNumber(quantity,6):"—");
  set("risk-position-value",valid&&Number.isFinite(notional)?planToolNumber(notional,2):"—");
  set("risk-loss-estimate",valid?planToolNumber(-riskAmount,2):"—");
  set("risk-profit-estimate",valid&&Number.isFinite(reward)?planToolNumber(reward,2):"—");
  set("risk-reward-ratio",valid&&Number.isFinite(rr)?planToolNumber(rr,2)+" : 1":"—");
  const status=byId("risk-calculator-status");
  if(status){
    status.textContent=valid?(mode==="scenario"?(ar?"سيناريو تقديري / غير مفعّل — لا توجد صفقة نشطة.":"Estimated scenario / not activated — no active trade."):(mode==="manual"?(ar?"حساب يدوي وفق الأسعار المدخلة.":"Manual calculation from entered prices."):(ar?"حساب الصفقة النشطة المؤكدة.":"Confirmed active-trade calculation."))):(!inputsValid?unavailable:(mode==="manual"?unavailable:(ar?"المستويات غير مكتملة أو ترتيب الدخول والوقف والهدف غير صالح؛ لن تُعرض أرقام.":"Levels are missing or entry/stop/target ordering is invalid; no figures shown.")));
    status.dataset.state=valid?(mode==="scenario"?"estimated":"valid"):"waiting";
  }
  return valid;
}
function populateRiskScenarios(plan=latestTradePlan){
  const select=byId("risk-scenario");if(!select)return;
  const ar=currentLanguage==="ar",scenarios=plan?.status==="no_trade_zone"?plan.conditional_scenarios||{}:{};
  const choices=[["bullish_breakout",ar?"اختراق صاعد مشروط":"Conditional bullish breakout"],["bearish_breakdown",ar?"كسر هابط مشروط":"Conditional bearish breakdown"]];
  const validLevel=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value))&&Number(value)>0;
  const available=choices.filter(([key])=>{const item=scenarios[key];return item&&validLevel(item.activation)&&validLevel(item.invalidation)&&validLevel(item.take_profit_1);});
  const previous=select.value;select.replaceChildren();
  available.forEach(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent=label;select.add(option);});
  select.disabled=!available.length;
  if(available.some(([value])=>value===previous))select.value=previous;
  const mode=byId("risk-mode")?.value;
  const scenarioMode=mode==="scenario";
  select.closest(".risk-scenario-field")?.toggleAttribute("hidden",!scenarioMode);
  byId("risk-manual-fields")?.toggleAttribute("hidden",mode!=="manual");
  const status=byId("risk-scenario-status");
  if(status){
    let reason="";
    if(!available.length){
      if(plan?.status==="insufficient_data") reason=ar?"محجوب: بيانات الشموع المكتملة أو قيمة ATR الصالحة غير متوفرة.":"Blocked: completed candles or a valid ATR value are unavailable.";
      else if(plan?.status==="no_trade_zone") reason=ar?"محجوب: سيناريوهات ATR لا تحتوي مستويات دخول/إبطال/هدف أول مكتملة وصالحة.":"Blocked: ATR watch scenarios do not contain complete, valid trigger/invalidation/TP1 levels.";
      else reason=ar?"غير متاح: لا توجد حالة No-Trade Zone مع مستويات ATR مؤكدة تسمح ببناء سيناريو مشروط.":"Unavailable: no No-Trade Zone state with verified ATR levels is available for conditional sizing.";
    } else reason=ar?"المستويات مستمدة من ATR وبنية السعر المؤكدة؛ السيناريو تقديري وغير مفعّل.":"Levels use ATR and confirmed price structure; this scenario is estimated and not activated.";
    status.textContent=reason;
    status.hidden=!scenarioMode;
  }
}
let activeCrowdingController = null;
let crowdingContextKey = "";
async function refreshTradePlanCrowding() {
  const node = byId("crowding-alert");
  if (!node) return;
  const ar = currentLanguage === "ar";
  const symbol = byId("symbol")?.value?.trim().toUpperCase();
  const market = byId("market")?.value || "spot";
  const interval = byId("interval")?.value || "1h";
  if (!symbol) {
    node.textContent = ar ? "اختر زوجًا لطلب بيانات التمويل." : "Select a pair to request funding data.";
    return;
  }
  const key = [symbol, market, interval].join("|");
  crowdingContextKey = key;
  activeCrowdingController?.abort();
  const controller = new AbortController();
  activeCrowdingController = controller;
  node.dir = ar ? "rtl" : "ltr";
  node.style.unicodeBidi = "plaintext";
  node.textContent = ar ? "جارٍ جلب معدل التمويل من مصدر البيانات…" : "Loading funding from the configured provider…";
  try {
    const query = new URLSearchParams({symbol, market, interval, kind:"funding"});
    const data = await fetchJson(apiUrl("/api/live-evidence?" + query), {signal:controller.signal});
    const currentKey = [byId("symbol")?.value?.trim().toUpperCase(), byId("market")?.value || "spot", byId("interval")?.value || "1h"].join("|");
    if (controller.signal.aborted || activeCrowdingController !== controller || key !== currentKey || key !== crowdingContextKey) return;
    const fundingAvailable = data?.funding?.available === true && Number.isFinite(Number(data?.funding?.fundingRate));
    const funding = fundingAvailable ? Number(data.funding.fundingRate) : NaN;
    const provider = String(data?.funding?.exchange || "BINANCE").trim().toUpperCase();
    const direction = String(data?.direction?.trend || "unavailable").toLowerCase();
    const directionProvider = String(data?.direction?.exchange || "binance").toUpperCase();
    const timeframe = String(data?.direction?.timeframe || interval);
    const threshold = 0.0005;
    let messageText;
    const rawDirectionReason = String(data?.direction?.reason || "");
    const reasonArabic = /51001|does not exist|instrument not found/i.test(rawDirectionReason)
      ? "الزوج غير مدرج لدى مصدر الشموع المحدد."
      : /insufficient|not enough/i.test(rawDirectionReason)
        ? "الشموع المكتملة غير كافية لحساب المتوسطات."
        : "تعذر جلب الشموع المكتملة.";
    if (!fundingAvailable) {
      messageText = ar
        ? "معدل التمويل غير متاح على Spot؛ لا توجد بيانات تمويل Spot مباشرة من Binance. أي مرجع للعقود الآجلة ثانوي فقط."
        : "Funding is not available on Spot; Binance provides no direct Spot funding rate. Any Futures reading is secondary reference only.";
    } else if (direction === "unavailable") {
      messageText = ar
        ? "اتجاه السوق غير متاح على إطار " + timeframe + "؛ " + reasonArabic
        : "Market direction unavailable on " + timeframe + ": " + (rawDirectionReason || "No completed candle data");
    } else if (direction === "mixed") {
      messageText = ar ? "اتجاه السوق مختلط؛ لا توجد إشارة ازدحام اتجاهي مؤكدة." : "Market direction is mixed; no directional crowding signal is confirmed.";
    } else if (Math.abs(funding) < threshold) {
      messageText = ar ? "معدل التمويل قريب من الحياد؛ لا يظهر ازدحام واضح." : "Funding is near neutral; no clear crowding signal.";
    } else if (direction === "bullish") {
      messageText = funding > 0
        ? (ar ? "التمويل موجب ومتوافق مع اتجاه السوق الصاعد؛ احتمال ازدحام مراكز الشراء." : "Positive funding aligns with the market's bullish direction; long-side crowding is possible.")
        : (ar ? "التمويل سالب ولا يؤكد ازدحام مراكز الشراء مع اتجاه السوق الصاعد." : "Negative funding does not confirm long-side crowding against the market's bullish direction.");
    } else if (direction === "bearish") {
      messageText = funding < 0
        ? (ar ? "التمويل سالب ومتوافق مع اتجاه السوق الهابط؛ احتمال ازدحام مراكز البيع." : "Negative funding aligns with the market's bearish direction; short-side crowding is possible.")
        : (ar ? "التمويل موجب ولا يؤكد ازدحام مراكز البيع مع اتجاه السوق الهابط." : "Positive funding does not confirm short-side crowding against the market's bearish direction.");
    } else {
      messageText = ar ? "اتجاه السوق غير محدد؛ لا يمكن تأكيد ازدحام المراكز." : "Market direction is undefined; crowding cannot be confirmed.";
    }
    node.replaceChildren(document.createTextNode(messageText + (ar ? " · المنصة: " : " · Source: ")));
    const providerNode = document.createElement("bdi");
    providerNode.dir = "ltr";
    const fundingSourceLabel = fundingAvailable
      ? "BINANCE · FUTURES · SECONDARY REFERENCE"
      : "BINANCE · SPOT · PRIMARY";
    providerNode.textContent = fundingSourceLabel;
    node.append(providerNode);
    if (fundingAvailable) {
      const rateNode = document.createElement("bdi");
      rateNode.dir = "ltr";
      rateNode.className = "whitespace-nowrap";
      rateNode.textContent = (funding * 100).toFixed(4) + "%";
      node.append(document.createTextNode(ar ? " · مرجع تمويل ثانوي للعقود الآجلة: " : " · Secondary Futures funding reference: "), rateNode);
    } else {
      node.append(document.createTextNode(ar ? " · غير متاح على Spot" : " · Not available on Spot"));
    }
    node.append(document.createTextNode(ar ? " · اتجاه السوق (المصدر: " : " · Market direction (source: "));
    const trendNode = document.createElement("bdi");
    trendNode.dir = ar ? "rtl" : "ltr";
    trendNode.textContent = ar
      ? (direction === "bullish" ? "صاعد" : direction === "bearish" ? "هابط" : direction === "mixed" ? "مختلط" : "غير متاح")
      : direction.toUpperCase();
    const directionMarket = String(data?.direction?.market || market).toUpperCase();
    const directionSourceState = direction === "unavailable" ? "UNAVAILABLE" : (data?.direction?.source_fallback ? "FALLBACK" : "PRIMARY");
    const directionSourceLabel = directionProvider + " · " + directionMarket + " · " + directionSourceState;
    node.append(trendNode, document.createTextNode((ar ? " · مصدر الاتجاه: " : " · Direction source: ") + directionSourceLabel + (ar ? " · الإطار: " : " · Timeframe: ")));
    const timeframeNode = document.createElement("bdi");
    timeframeNode.dir = "ltr";
    timeframeNode.textContent = timeframe;
    node.append(timeframeNode);
    if (direction === "unavailable" && rawDirectionReason) {
      const reasonNode = document.createElement("span");
      reasonNode.textContent = ar ? reasonArabic : rawDirectionReason;
      node.append(document.createTextNode(ar ? " · تفاصيل المنصة: " : " · Provider detail: "), reasonNode);
    }
    // Crowding is a separate evidence panel. It must never overwrite the
    // canonical trade-plan source, timestamp, freshness state, or refresh timer.
    const receivedAt = Date.now();
    const timeNode = document.createElement("bdi");
    timeNode.dir = "ltr";
    timeNode.textContent = formatTradePlanTimestamp(receivedAt / 1000);
    node.append(document.createTextNode(ar ? " · وقت استلام الاستجابة: " : " · Response received: "), timeNode);
    node.dataset.receivedAt = String(receivedAt);
    node.dataset.source = provider.toLowerCase();
    node.dataset.direction = direction;
    node.dataset.directionSource = directionProvider.toLowerCase();
    node.dataset.timeframe = timeframe;
    node.dataset.directionReason = rawDirectionReason;
    node.dataset.updatedAt = String(Date.now());
  } catch (error) {
    if (error?.name === "AbortError" || controller.signal.aborted) return;
    const detail = String(error?.message || "Funding provider unavailable").replace(/^HTTP 502:\s*/i, "");
    node.dir = document.documentElement.dir === "rtl" ? "rtl" : "ltr";
    node.style.unicodeBidi = "plaintext";
    node.textContent = ar
      ? "بيانات تمويل Binance Futures الثانوية غير متاحة حاليًا؛ معدل التمويل غير متاح على Spot."
      : "Live funding unavailable: " + detail;
    node.dataset.source = "unavailable";
    node.dataset.direction = "unavailable";
    // Crowding is an independent evidence source; its failure must not mutate Trade Plan freshness or levels.
  } finally {
    if (activeCrowdingController === controller) activeCrowdingController = null;
  }
}

function copyTradePlanSummary() {
  const plan=latestTradePlan;
  if(!hasTradePlanLevels(plan))return;
  const lines=[
    "CryptoScope AI — Trade plan",
    "Pair: "+(byId("symbol")?.value||"—"),
    "Timeframe: "+(byId("interval")?.value||"—"),
    "Direction: "+(plan.direction||"—"),
    "Entry: "+planToolNumber(plan.entry_low,8)+" – "+planToolNumber(plan.entry_high,8),
    "Stop loss: "+planToolNumber(plan.stop_loss,8),
    "TP1: "+planToolNumber(plan.take_profit_1,8),
    "TP2: "+planToolNumber(plan.take_profit_2,8),
    "Confluence: "+(byId("confluence-score")?.textContent||"—"),
    "Venue: "+(byId("trade-plan-source")?.textContent||"—")
  ];
  const status=byId("plan-copy-status");
  navigator.clipboard.writeText(lines.join("\n")).then(()=>{if(status)status.textContent=currentLanguage==="ar"?"تم نسخ ملخص الخطة":"Plan summary copied";}).catch(()=>{if(status)status.textContent=currentLanguage==="ar"?"تعذر النسخ من المتصفح":"Clipboard unavailable";});
}
function syncFavoriteQuickbar() {
  const root=byId("favorite-quickbar"),button=byId("favorite-last-pair");
  if(!root||!button)return;
  let saved="";
  try{saved=localStorage.getItem("cryptoscope-last-selected-pair")||"";}catch{}
  root.hidden=!saved;
  if(saved){button.textContent=saved;button.title=(currentLanguage==="ar"?"فتح آخر زوج مختار: ":"Open last selected pair: ")+saved;}
}
function rememberSelectedPair() {
  const symbol=byId("symbol")?.value?.trim().toUpperCase();
  if(!symbol)return;
  try{localStorage.setItem("cryptoscope-last-selected-pair",symbol);}catch{}
  syncFavoriteQuickbar();
}
let riskCalculatorDebounce=null;
function queueRiskCalculatorUpdate(){if(riskCalculatorDebounce)window.clearTimeout(riskCalculatorDebounce);riskCalculatorDebounce=window.setTimeout(()=>{riskCalculatorDebounce=null;syncTradePlanTools();},90);}
["risk-capital","risk-percent","risk-scenario","risk-manual-entry","risk-manual-stop","risk-manual-target","risk-manual-direction"].forEach(id=>{const node=byId(id);node?.addEventListener("input",queueRiskCalculatorUpdate);node?.addEventListener("change",queueRiskCalculatorUpdate);});
byId("risk-mode")?.addEventListener("change",()=>{populateRiskScenarios();syncTradePlanTools();});
document.querySelectorAll("[data-risk-preset]").forEach(button=>button.addEventListener("click",()=>{const input=byId("risk-percent");if(!input)return;input.value=button.dataset.riskPreset;syncTradePlanTools();}));
byId("risk-reset")?.addEventListener("click",()=>{if(byId("risk-capital"))byId("risk-capital").value="1000";if(byId("risk-percent"))byId("risk-percent").value="1";if(byId("risk-mode"))byId("risk-mode").value="active";if(byId("risk-manual-entry"))byId("risk-manual-entry").value="";if(byId("risk-manual-stop"))byId("risk-manual-stop").value="";if(byId("risk-manual-target"))byId("risk-manual-target").value="";populateRiskScenarios();syncTradePlanTools();});
populateRiskScenarios();
syncTradePlanTools();
byId("plan-copy-summary")?.addEventListener("click",copyTradePlanSummary);
byId("favorite-last-pair")?.addEventListener("click",()=>{
  let saved="";try{saved=localStorage.getItem("cryptoscope-last-selected-pair")||"";}catch{}
  if(!saved||!byId("symbol"))return;
  if(![...byId("symbol").options].some(option=>option.value===saved)){const option=document.createElement("option");option.value=saved;option.textContent=saved;byId("symbol").add(option);}
  byId("symbol").value=saved;byId("symbol").dispatchEvent(new Event("change",{bubbles:true}));
});
byId("symbol")?.addEventListener("change",rememberSelectedPair);
syncFavoriteQuickbar();

let liveTickerTimer = null;
let liveAnalysisTimer = null;
let liveTickerInFlight = false;
let analysisSnapshotReceivedAt = 0;
let analysisLiveCountdownUntil = 0;
let analysisLiveClockTimer = null;

function updateAnalysisLiveBadge() {
  const badge = byId("analysis-live-badge");
  if (!badge) return;
  const ar = currentLanguage === "ar";
  if (!analysisSnapshotReceivedAt) {
    badge.textContent = "SYNC · —";
    badge.dataset.state = "syncing";
    badge.setAttribute("aria-label", ar ? "في انتظار أول تحديث ناجح لبيانات التحليل" : "Waiting for the first successful analysis update");
    return;
  }
  const elapsed = Math.max(0, Math.floor((Date.now() - analysisSnapshotReceivedAt) / 1000));
  const stale = elapsed > 60;
  const countdown = Math.max(0, Math.ceil((analysisLiveCountdownUntil - Date.now()) / 1000));
  badge.textContent = stale ? (ar ? "متأخر" : "STALE") : countdown > 0 ? (ar ? "LIVE · " + countdown : "LIVE · " + countdown) : "LIVE";
  badge.dataset.state = stale ? "stale" : countdown > 0 ? "countdown" : "live";
  badge.setAttribute("aria-label", stale
    ? (ar ? "آخر تحديث ناجح منذ " + elapsed + " ثانية" : "Last successful update " + elapsed + " seconds ago")
    : countdown > 0
      ? (ar ? "يكتمل العد التنازلي للتحديث: " + countdown : "Live update countdown: " + countdown)
      : (ar ? "البيانات المباشرة متصلة" : "Live market data connected"));
}

function startAnalysisLiveClock() {
  if (analysisLiveClockTimer) window.clearInterval(analysisLiveClockTimer);
  updateAnalysisLiveBadge();
  analysisLiveClockTimer = window.setInterval(updateAnalysisLiveBadge, 1000);
}
startAnalysisLiveClock();

function formatMarketTimestamp(timestamp) {
  const date = new Date(Number(timestamp) * 1000);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleTimeString("en-US", {
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });
}

async function refreshLiveTicker() {
  // The analysis response is the canonical price/candle snapshot. Do not overwrite
  // its last-candle close with a separately-timed ticker response.
  const status = byId("price-live-status");
  if (status) status.textContent = currentLanguage === "ar"
    ? "السعر المعروض مأخوذ من آخر شمعة في التحليل"
    : "Displayed price uses the latest analysis candle";

}

function startLiveMarketRefresh() {
  if (liveAnalysisTimer) window.clearInterval(liveAnalysisTimer);
  liveAnalysisTimer = window.setInterval(() => {
    if (!document.hidden) analyzeMarket();
  }, 60000);

}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (byId("price-live-status")) refreshLiveTicker();
    if (byId("six-assets-grid")) refreshSixAssetWatchlist();
    if (byId("chart")) analyzeMarket();
  }
});


function setPriceDisplay(value) {
  const node = byId("price");
  if (!node) return;
  const numeric = node.querySelector("bdi[data-poll-field=\"price\"]");
  if (numeric) numeric.textContent = String(value);
  else node.textContent = String(value);
}

const SIX_ASSET_SYMBOLS = ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "ADAUSDT", "LTCUSDT", "DOGEUSDT", "LINKUSDT"];

function renderSixAssetCards(items = []) {
  const grid = byId("six-assets-grid");
  if (!grid) return;
  const available = new Map((Array.isArray(items) ? items : []).map(item => [item.symbol, item]));
  if (grid.dataset.cardsInitialized === "true") {
    SIX_ASSET_SYMBOLS.forEach(assetSymbol => {
      const button = [...grid.querySelectorAll("button[data-symbol]")].find(node => node.dataset.symbol === assetSymbol);
      const item = available.get(assetSymbol);
      if (!button || !item) return;
      const price = button.querySelector(".six-asset-price bdi");
      const change = button.querySelector(".six-asset-change bdi");
      if (price && item.price !== null && item.price !== undefined && Number.isFinite(Number(item.price)) && Number(item.price) > 0) {
        price.textContent = format(item.price);
      }
      if (change && item.change24h !== null && item.change24h !== undefined && Number.isFinite(Number(item.change24h))) {
        const value = Number(item.change24h);
        change.textContent = (value > 0 ? "+" : "") + value.toFixed(2) + "%";
        const direction = value > 0 ? "positive" : value < 0 ? "negative" : "flat";
        change.parentElement.className = "six-asset-change " + direction;
        button.dataset.direction = direction;
      }
      button.setAttribute("aria-label", assetSymbol + ": " + (price?.textContent || "—"));
    });
    return;
  }
  grid.dataset.cardsInitialized = "true";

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

    const changeValueForArrow = Number(item?.change24h);
    const arrowDirection = !Number.isFinite(changeValueForArrow) || Math.abs(changeValueForArrow) < 0.000001
      ? "flat" : changeValueForArrow > 0 ? "positive" : "negative";
    heading.append(identity);

    const price = document.createElement("strong");
    price.className = "six-asset-price";
    const priceValue = document.createElement("bdi");
    priceValue.dir = "ltr";
    priceValue.dataset.pollSymbol = assetSymbol;
    priceValue.dataset.pollField = "price";
    priceValue.textContent = item ? format(item.price) : "—";
    price.append(priceValue);

    const footer = document.createElement("span");
    footer.className = "six-asset-footer";
    const change = document.createElement("span");
    if (item && Number.isFinite(Number(item.change24h))) {
      const changeValue = Number(item.change24h);
      const direction = changeValue > 0 ? "positive" : changeValue < 0 ? "negative" : "flat";
      change.className = "six-asset-change " + direction;
    } else {
      change.className = "six-asset-change unavailable";
    }
    const changeValue = document.createElement("bdi");
    changeValue.dir = "ltr";
    changeValue.dataset.pollSymbol = assetSymbol;
    changeValue.dataset.pollField = "change24h";
    changeValue.dataset.suffix = "%";
    changeValue.dataset.decimals = "2";
    changeValue.dataset.showSign = "true";
    changeValue.textContent = item && Number.isFinite(Number(item.change24h)) ? ((Number(item.change24h) > 0 ? "+" : "") + Number(item.change24h).toFixed(2) + "%") : (currentLanguage === "ar" ? "غير متاح" : "Unavailable");
    change.append(changeValue);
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
    if (grid) {
      grid.dataset.numericKey = "symbol";
      grid.dataset.numericPollUrl = apiUrl(`/api/markets?${query}`);
      window.CryptoScopeNumericPolling?.register(grid);
    }
    const data = await fetchJson(apiUrl(`/api/markets?${query}`));
    if ((data.requested_exchange || data.exchange) !== byId("exchange").value || data.market !== byId("market").value) return;
    const items = Array.isArray(data.items) ? data.items : [];
    renderSixAssetCards(items);
    const unavailableCount = Array.isArray(data.unavailable)
      ? data.unavailable.length
      : Math.max(0, SIX_ASSET_SYMBOLS.length - items.length);
    if (status) {
      status.textContent = currentLanguage === "ar"
        ? `تم تحديث ${items.length} من 9 أسعار${unavailableCount ? ` · ${unavailableCount} غير متاح` : ""}`
        : `${items.length} of 9 prices updated${unavailableCount ? ` · ${unavailableCount} unavailable` : ""}`;
      const sourceName = String(data.exchange || "binance").toUpperCase();
      const feedState = data.stale || data.partial ? "partial" : (data.connection_status || (data.source_fallback ? "fallback" : "live"));
      status.dataset.freshness = feedState;
      status.dataset.exchange = sourceName;
      status.textContent += currentLanguage === "ar"
        ? (data.stale || data.partial ? " · جزئي" : data.source_fallback ? " · احتياطي " + sourceName : " · BINANCE")
        : (data.stale || data.partial ? " · PARTIAL" : data.source_fallback ? " · FALLBACK " + sourceName : " · BINANCE");
      status.title = String(data.source || "BINANCE public bulk 24h ticker snapshot");
    }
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

let activeTradePlanController = null;
let activeTradePlanPriceController = null;
let tradePlanRefreshTimer = null;
let tradePlanPriceTimer = null;
let tradePlanCountdownTimer = null;
let tradePlanNextRefreshAt = 0;
let tradePlanLastUpdatedAt = 0;
let tradePlanRefreshFailed = false;
let tradePlanFreshnessState = "unknown";
let tradePlanSourceLabel = "—";
let tradePlanTimestampBasis = "exchange";
let tradePlanContextKey = "";
let tradePlanAutoRefreshStarted = false;

function validateTradePlanGeometry(plan) {
  if (!plan || typeof plan !== "object") return { valid: false, reason: "missing_plan" };
  const keys = ["stop_loss", "support", "entry", "resistance", "take_profit_1", "take_profit_2"];
  const values = keys.map(key => Number(plan[key]));
  if (keys.some((key, index) => plan[key] == null || !Number.isFinite(values[index]) || values[index] <= 0))
    return { valid: false, reason: "missing_or_non_positive_level" };
  const direction = String(plan.direction || "").toLowerCase();
  const validLong = direction === "bullish" || direction === "long";
  const validShort = direction === "bearish" || direction === "short";
  const ordered = validLong
    ? values[0] < values[1] && values[1] <= values[2] && values[2] < values[3] && values[3] < values[4] && values[4] < values[5]
    : validShort
      ? values[0] > values[1] && values[1] >= values[2] && values[2] > values[3] && values[3] > values[4] && values[4] > values[5]
      : false;
  if (!ordered) return { valid: false, reason: "invalid_level_order" };
  const entryLow = Number(plan.entry_low), entryHigh = Number(plan.entry_high);
  if (plan.entry_low == null || plan.entry_high == null ||
      !Number.isFinite(entryLow) || !Number.isFinite(entryHigh) || entryLow > entryHigh ||
      entryLow > values[2] || entryHigh < values[2] ||
      (validLong && !(values[1] <= entryLow && entryHigh < values[3])) ||
      (validShort && !(values[3] > entryHigh && entryLow > values[1])))
    return { valid: false, reason: "invalid_entry_zone" };
  const lastClose = Number(plan.last_close), atr = Number(plan.atr);
  if (!Number.isFinite(lastClose) || lastClose <= 0 || !Number.isFinite(atr) || atr <= 0 ||
      values.some(value => Math.abs(value - lastClose) > 4 * atr) ||
      // The engine bounds support/resistance to +/-2 ATR and places the stop
      // another 0.1 ATR beyond support. The maximum legitimate stop-to-entry
      // span can therefore approach 3.9 ATR; keep the client guard consistent.
      Math.abs(values[0] - values[2]) > 4 * atr)
    return { valid: false, reason: "outlier_level_distance" };
  if (![plan.risk_reward_1,plan.risk_reward_2].every(v=>Number.isFinite(Number(v))&&Number(v)>0))
    return { valid: false, reason: "invalid_risk_reward" };
  return { valid: true, reason: null };
}
function hasTradePlanLevels(plan) { return validateTradePlanGeometry(plan).valid; }
let tradePlanUsingPreviousData = false;
function formatTradePlanTimestamp(epochSeconds) {
  const date = new Date(Number(epochSeconds) * 1000);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).format(date);
}
function setTradePlanSnapshotMetadata(data) {
  const node = byId("trade-plan-provenance");
  if (!node) return;
  const ar = currentLanguage === "ar";
  if (!data || typeof data !== "object") {
    node.textContent = ar ? "لا توجد لقطة موثقة متاحة؛ تم إيقاف إنشاء الخطة." : "No verified snapshot available; plan generation is paused.";
    node.dataset.freshness = "error";
    return;
  }
  const closeMs = Number(data.candle_close_time);
  const quoteAge = Number(data.data_age_seconds ?? data.age_seconds);
  const candleAge = Number(data.candle_age_seconds ?? data.candle_freshness?.age_seconds);
  const closeDate = Number.isFinite(closeMs) && closeMs > 0 ? new Date(closeMs) : null;
  const utc = closeDate && Number.isFinite(closeDate.getTime()) ? closeDate.toISOString().replace(".000Z", "Z") : "—";
  const local = closeDate && Number.isFinite(closeDate.getTime()) ? closeDate.toLocaleString(ar ? "ar-EG" : "en-GB", {hour12:false}) : "—";
  const ageText = Number.isFinite(quoteAge) && Number.isFinite(candleAge)
    ? (ar ? "عمر السعر " + quoteAge.toFixed(1) + "ث · عمر الشمعة " + candleAge.toFixed(0) + "ث" : "Quote age " + quoteAge.toFixed(1) + "s · Candle age " + candleAge.toFixed(0) + "s")
    : (ar ? "عمر البيانات غير موثق" : "Data age unverified");
  const timeframe = String(data.interval || byId("interval")?.value || "—");
  const source = String(data.source || "—");
  const role = data.source_role === "external_fallback_reference"
    ? (ar ? " · مرجع خارجي احتياطي؛ لم تُخلط شموع المنصتين" : " · EXTERNAL FALLBACK REFERENCE; venue candles are not mixed") : "";
  node.textContent = (ar ? "المصدر: " : "Source: ") + source + role + (ar ? " · الإطار: " : " · Timeframe: ") + timeframe + (ar ? " · إغلاق UTC: " : " · Candle close UTC: ") + utc + (ar ? " · محلي: " : " · Local: ") + local + " · " + ageText;
  node.dataset.freshness = String(data.status || "unknown");
  node.dataset.sourceRole = String(data.source_role || "primary");
}
function setTradePlanHeader(state, sourceLabel = tradePlanSourceLabel, epochSeconds = null, timestampBasis = tradePlanTimestampBasis, detail = "") {
  tradePlanFreshnessState = state;
  const selectedMarket = byId("market")?.value || "spot";
  const sourceRole = String(latestTradePlan?.source_role || "");
  tradePlanSourceLabel = selectedMarket === "spot" && sourceRole !== "external_fallback_reference"
    ? "BINANCE · SPOT · PRIMARY"
    : String(sourceLabel || "—");
  tradePlanTimestampBasis = timestampBasis || "exchange";
  const ar = currentLanguage === "ar";
  const tradePlanSourceExchange = String(tradePlanSourceLabel.match(/^(OKX|BINANCE|BYBIT)\b/i)?.[1] || "").toLowerCase();
  const source = byId("trade-plan-source");
  if (source) {
    source.replaceChildren();
    const value = document.createElement("bdi");
    value.dir = "ltr"; value.style.unicodeBidi = "isolate"; value.textContent = tradePlanSourceLabel;
    source.append(value);
    source.dataset.freshness = state;
    source.dataset.exchange = tradePlanSourceExchange;
    source.dataset.timestampBasis = tradePlanTimestampBasis;
  }
  const updated = byId("trade-plan-updated");
  if (updated) {
    updated.replaceChildren();
    const stamp = document.createElement("bdi");
    stamp.dir = "ltr";
    stamp.style.unicodeBidi = "isolate";
    stamp.textContent = Number.isFinite(Number(epochSeconds)) && Number(epochSeconds) > 0
      ? formatTradePlanTimestamp(epochSeconds) : "—";
    updated.append(stamp);
    const stateLabel = ar
      ? ({delayed:"متأخر",stale:"قديم",error:"تعذر التحديث"}[state] || state.toUpperCase())
      : state.toUpperCase();
    const suffix = state === "live"
      ? (timestampBasis === "exchange" ? (ar ? " · وقت البورصة" : " · Exchange time") : (ar ? " · وقت استلام البيانات" : " · Response time"))
      : state === "unknown" ? "" : " · " + stateLabel + (detail ? " · " + detail : "");
    updated.append(document.createTextNode(suffix));
    updated.dataset.freshness = state;
    updated.dataset.exchange = tradePlanSourceExchange;
    updated.dataset.timestampBasis = tradePlanTimestampBasis;
  }
}
function syncTradePlanLabelsLanguage() {
  const ar = currentLanguage === "ar";
  const labels = {
    direction: ar ? "الاتجاه" : "Trend",
    "entry-zone": ar ? "منطقة الدخول" : "Entry area",
    support: ar ? "الدعم" : "Support",
    resistance: ar ? "المقاومة" : "Resistance",
    stop: ar ? "وقف الخسارة" : "Stop loss",
    tp1: ar ? "الهدف الأول" : "Target 1",
    tp2: ar ? "الهدف الثاني" : "Target 2",
    "risk-reward": ar ? "العائد إلى المخاطرة" : "Risk / reward",
    confidence: ar ? "ثقة الإعداد" : "Setup confidence"
  };
  Object.entries(labels).forEach(([key, value]) => {
    const node = byId("plan-label-" + key);
    if (node) node.textContent = value;
  });
  // Keep the value container RTL even when no valid plan is currently available.
  // Any rendered number remains explicitly isolated in its own LTR <bdi>.
  const rtl = ar || document.documentElement.dir === "rtl" || document.body?.dir === "rtl";
  ["plan-entry", "plan-target-1", "plan-confidence"].forEach(id => {
    const node = byId(id);
    if (!node) return;
    node.dir = rtl ? "rtl" : "ltr";
    node.style.direction = rtl ? "rtl" : "ltr";
    node.style.unicodeBidi = "isolate";
    const numeric = node.querySelector("bdi[dir='ltr']");
    if (numeric) {
      numeric.dir = "ltr";
      numeric.style.direction = "ltr";
      numeric.style.unicodeBidi = "isolate";
    } else if (!node.textContent.trim() || node.textContent.trim() === "—") {
      const card = node.closest(".trade-plan-grid > div");
      if (card) card.hidden = true;
      node.textContent = "";
    }
  });
}
function syncTradePlanLivebarLanguage() {
  const ar = currentLanguage === "ar";
  syncTradePlanLabelsLanguage();
  const button = byId("trade-plan-refresh");
  if (button) button.textContent = ar ? "إعادة التحميل الآن" : "Reload now";
  setTradePlanHeader(tradePlanFreshnessState, tradePlanSourceLabel,
    tradePlanLastUpdatedAt ? tradePlanLastUpdatedAt / 1000 : null, tradePlanTimestampBasis);
  updateTradePlanCountdown();
}
function renderTradePlan(plan) {
  // Never display a support at/above the reference close or resistance at/below it.
  // This independent UI guard also applies to no-setup responses, where execution
  // geometry is intentionally absent and the full geometry validator cannot run.
  if (plan && typeof plan === "object") {
    const referenceClose = Number(plan.last_close);
    if (Number.isFinite(referenceClose) && referenceClose > 0) {
      const safeReference = { ...plan };
      let changed = false;
      // Validate the displayed swing points independently from support/resistance.
      // No-setup payloads may omit support while still carrying a stale/invalid swing_low.
      if (plan.support != null && (!Number.isFinite(Number(plan.support)) || Number(plan.support) >= referenceClose)) {
        safeReference.support = null;
        changed = true;
      }
      if (plan.swing_low != null && (!Number.isFinite(Number(plan.swing_low)) || Number(plan.swing_low) >= referenceClose)) {
        safeReference.swing_low = null;
        changed = true;
      }
      if (plan.resistance != null && (!Number.isFinite(Number(plan.resistance)) || Number(plan.resistance) <= referenceClose)) {
        safeReference.resistance = null;
        changed = true;
      }
      if (plan.swing_high != null && (!Number.isFinite(Number(plan.swing_high)) || Number(plan.swing_high) <= referenceClose)) {
        safeReference.swing_high = null;
        changed = true;
      }
      if (changed) {
        safeReference.reference_levels_validation = "invalid_side_of_reference_close";
        plan = safeReference;
      }
    }
  }
  const currentKey = [byId("symbol")?.value?.trim().toUpperCase() || "", byId("interval")?.value || "", byId("market")?.value || "spot", byId("exchange")?.value || "binance"].join("|");
  const geometry = validateTradePlanGeometry(plan);
  const safeNoSetup = ["no_setup", "insufficient_data", "no_trade_zone"].includes(String(plan?.status || "").toLowerCase());
  const confirmedStopBreak = geometry.valid && plan?.status === "expired_setup" && plan.stop_loss_broken_on_close === true;
  const incomingPlanIsValid = geometry.valid;
  if (incomingPlanIsValid || confirmedStopBreak) {
    latestTradePlan = plan;
    tradePlanContextKey = currentKey;
  } else {
    // Invalid geometry must never leave cached execution levels visible.
    clearTradePlanExecutionLevels();
    latestTradePlan = null;
    tradePlanContextKey = currentKey;
    if (plan && typeof plan === "object") plan = { ...plan,
      status: safeNoSetup ? String(plan.status).toLowerCase() : (["stale_data","error"].includes(String(plan.status).toLowerCase()) ? String(plan.status).toLowerCase() : "invalid_data"),
      validation_reason: safeNoSetup ? null : geometry.reason,
      ...(safeNoSetup ? {} : {support:null, resistance:null, swing_low:null, swing_high:null}),
      entry:null, entry_low:null, entry_high:null, stop_loss:null, take_profit_1:null, take_profit_2:null,
      risk_reward_1:null, risk_reward_2:null, confidence:null };
  }
  syncTradePlanLivebarLanguage();
  const ar = currentLanguage === "ar";
  const labels = ar
    ? {insufficient_data:"بيانات غير كافية",no_setup:"لا توجد فرصة واضحة",no_trade_zone:"منطقة عدم تداول · سوق عرضي متعارض",expired_setup:"إعداد منتهي / بانتظار إعادة الحساب",active_signal:"إشارة نشطة",watchlist_candidate:"بانتظار التأكيد · غير مكتمل الشروط",invalid_data:"خطة غير صالحة · لا توجد مستويات صالحة",stale_data:"بيانات قديمة · تم إيقاف المستويات",error:"تعذر جلب البيانات · تم إيقاف المستويات",not_ready:"غير جاهزة",no_directional_setup:"لا يوجد إعداد اتجاهي",entry_zone:"السعر في منطقة الدخول المحتملة",wait_for_entry:"انتظار وصول السعر لمنطقة الدخول",Bullish:"صاعد",Bearish:"هابط",Neutral:"عرضي",Unknown:"غير محدد"}
    : {insufficient_data:"Insufficient data",no_setup:"No clear setup",no_trade_zone:"No-Trade Zone · conflicting range",expired_setup:"Expired setup / awaiting recalculation",active_signal:"Active signal",watchlist_candidate:"Awaiting confirmation · conditions incomplete",invalid_data:"Invalid plan · no valid levels",stale_data:"Outdated data · levels blocked",error:"Data unavailable · levels blocked",not_ready:"Not ready",no_directional_setup:"No directional setup",entry_zone:"Price is near the potential entry area",wait_for_entry:"Wait for price to reach the entry area",Bullish:"Bullish",Bearish:"Bearish",Neutral:"Neutral",Unknown:"Unknown"};
  const formatPlanPrice = (value) => {
     if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
     const n = Number(value);
     const decimals = n >= 1 ? 2 : Math.min(8, Math.max(2, Math.ceil(-Math.log10(Math.abs(n))) + 2));
     return n.toLocaleString("en-US", {minimumFractionDigits:2, maximumFractionDigits:decimals});
   };
   const set = (id,value) => {
    const node=byId(id); if(!node) return;
    const rendered = cleanAnalysisText(value, "");
    const missing = !rendered || rendered === "—" || rendered === "-";
    node.textContent = missing ? "" : rendered;
    if (node.closest(".trade-plan-grid")) node.closest("div").hidden = missing;
    if (/^plan-(last-close|swing-low|swing-high|atr|support|resistance|entry|stop|target-1|target-2|risk-reward|confidence)$/.test(id)) {
      node.dir = "ltr";
      node.style.unicodeBidi = "isolate";
    }
  };
  const staleBadge = byId("trade-plan-stale-badge");
  if (staleBadge) {
    staleBadge.hidden = !tradePlanUsingPreviousData;
    staleBadge.textContent = ar ? "بيانات سابقة مؤقتة" : "Previous data · temporary";
  }
  if (!plan) return;
  try {
    const pair = byId("symbol")?.value?.trim().toUpperCase() || "";
    const snapshot = {
      symbol: pair,
      status: String(plan.status || ""),
      direction: String(plan.direction || ""),
      entry_low: plan.entry_low ?? null,
      entry_high: plan.entry_high ?? null,
      stop_loss: plan.stop_loss ?? null,
      take_profit_1: plan.take_profit_1 ?? null,
      last_close: plan.last_close ?? null,
      atr: plan.atr ?? null,
      conditional_scenarios: plan.status === "no_trade_zone" ? (plan.conditional_scenarios || null) : null,
      exchange: byId("exchange")?.value || "binance",
      market: byId("market")?.value || "spot",
      interval: byId("interval")?.value || "1h",
      updated_at: Date.now()
    };
    localStorage.setItem("cryptoscope-risk-plan-v1", JSON.stringify(snapshot));
  } catch (_) {}

  const traceNode = byId("trade-plan-reason-trace");
  const fingerprintNode = byId("trade-plan-reason-fingerprint");
  if (traceNode) {
    traceNode.replaceChildren();
    const trace = Array.isArray(plan.reason_trace) ? plan.reason_trace : [];
    trace.forEach(reason => { const item = document.createElement("li"); item.textContent = cleanAnalysisText(reason, ""); traceNode.append(item); });
    if (!trace.length) { const item = document.createElement("li"); item.textContent = currentLanguage === "ar" ? "لا تتوفر بصمة أسباب موثقة لهذه الحالة." : "No verified reason trace is available for this state."; traceNode.append(item); }
  }
  if (fingerprintNode) fingerprintNode.textContent = plan.reason_fingerprint ? "Fingerprint: " + String(plan.reason_fingerprint) : "";
  const rawStatus = cleanAnalysisText(plan.status, "").toLowerCase();
  const hasLevels = hasTradePlanLevels(plan);
  const displayStatus = hasLevels && ["no_setup", "insufficient_data", "no_trade_zone", "waiting_for_signal"].includes(rawStatus)
    ? "watchlist_candidate" : rawStatus;
  const noClearSetup = ["no_setup", "insufficient_data", "waiting_for_signal", "wait_for_entry", "no_trade_zone", "expired_setup", "invalid_data", "stale_data", "error"].includes(displayStatus);
  set("trade-plan-status", labels[displayStatus] || (noClearSetup
    ? (ar ? "بانتظار بيانات كافية لإعادة الحساب" : "Awaiting sufficient data to recalculate")
    : (displayStatus || "—")));
  const arReasons = {
    "Not enough valid price or volatility data to build a trade plan.":"بيانات السعر أو التذبذب غير كافية لحساب الخطة.",
    "Directional trend is not sufficiently aligned for this market type.":"الاتجاه غير متوافق بما يكفي لإعداد صفقة في نوع السوق الحالي.",
    "Price and EMA20/EMA50/EMA200 are not aligned; wait for a confirmed directional setup.":"السوق عرضي حاليًا؛ انتظر توافق السعر مع EMA20 وEMA50 وتأكيد الاتجاه قبل حساب مستويات التنفيذ.",
    "Spot trading does not support short execution; bearish EMA alignment blocks long levels.":"الاتجاه هابط حاليًا؛ تداول Spot لا يتيح فتح صفقة بيع، لذلك انتظر عودة توافق الاتجاه قبل حساب مستويات الشراء.",
    "A valid risk distance could not be calculated.":"تعذر حساب مسافة مخاطرة صالحة.",
    "Price is near the calculated entry area and volume confirmation is present.":"السعر قريب من منطقة الدخول المحسوبة ويوجد تأكيد من حجم التداول.",
    "Wait for price to approach the entry area and confirm with volume; do not chase price.":"انتظر اقتراب السعر من منطقة الدخول وتأكيد حجم التداول؛ لا تطارد السعر.",
    "The setup is not active: wait for the entry area and volume confirmation.":"الإعداد غير نشط بعد؛ انتظر وصول السعر إلى منطقة الدخول وتأكيد حجم التداول.",
     "Watchlist setup: levels are estimated from current swings and ATR; wait for the listed confirmation.":"إعداد للمراقبة: المستويات تقديرية من القمم والقيعان وATR؛ انتظر شروط التأكيد الموضحة.",
     "All strict trend, momentum, volatility, volume and completed-candle conditions are aligned.":"اكتملت شروط الاتجاه والزخم والتذبذب والحجم وإغلاق الشمعة."
  };
  set("trade-plan-reason", displayStatus === "wait_for_entry"
    ? (ar ? "السعر خارج منطقة الدخول الحالية؛ انتظر عودته إليها ثم أعد تقييم الشروط. لا تطارد السعر." : "Live price is outside the entry area; wait for it to return and reassess the conditions. Do not chase price.")
    : displayStatus === "expired_setup"
    ? (ar ? "أغلقت شمعة مكتملة بعد مستوى وقف الخسارة؛ انتهى الإعداد مع الاحتفاظ بجميع المستويات المرجعية." : "A completed candle closed beyond the stop-loss; the setup expired while all reference levels remain visible.")
    : ["no_setup", "insufficient_data", "no_trade_zone"].includes(displayStatus)
      ? (ar ? (arReasons[cleanAnalysisText(plan.reason, "")] || (cleanAnalysisText(plan.reason, "") ? "لا توجد فرصة مؤكدة حاليًا؛ انتظر تحقق شروط الاتجاه والبيانات." : "—")) : cleanAnalysisText(plan.reason))
      : noClearSetup
        ? (hasLevels
          ? (ar ? "المستويات الفنية متاحة كإعداد للمراقبة؛ شروط التفعيل الصارمة لم تكتمل بعد." : "Technical levels are available as a watchlist setup; strict activation conditions are not all met yet.")
          : (ar ? "خطة غير صالحة: لا توجد مجموعة مستويات مستوفية للترتيب المطلوب؛ تم حجب جميع مستويات التنفيذ." : "Invalid plan: no valid ordered levels are available; execution levels are withheld."))
        : (ar ? (arReasons[cleanAnalysisText(plan.reason, "")] || (cleanAnalysisText(plan.reason, "") ? "الإعداد غير مكتمل؛ راجع شروط التفعيل والبيانات المتاحة." : "—")) : cleanAnalysisText(plan.reason)));
  const labelsByLanguage = ar
    ? {direction:"الاتجاه",lastClose:"آخر إغلاق",swingLow:"قاع التأرجح",swingHigh:"قمة التأرجح",atr:"ATR · سياق التذبذب",entryZone:"منطقة الدخول",support:"الدعم",resistance:"المقاومة",stop:"وقف الخسارة",tp1:"الهدف الأول",tp2:"الهدف الثاني",rr:"العائد إلى المخاطرة",confidence:"ثقة الإعداد"}
    : {direction:"Trend",lastClose:"Last close",swingLow:"Swing low",swingHigh:"Swing high",atr:"ATR · Volatility context",entryZone:"Entry area",support:"Support",resistance:"Resistance",stop:"Stop loss",tp1:"Target 1",tp2:"Target 2",rr:"Risk / reward",confidence:"Setup confidence"};
  Object.entries({lastClose:"last-close",swingLow:"swing-low",swingHigh:"swing-high",atr:"atr",entryZone:"entry-zone",support:"support",resistance:"resistance",stop:"stop",tp1:"tp1",tp2:"tp2",rr:"risk-reward",confidence:"confidence"}).forEach(([key,id])=>set("plan-label-"+id,labelsByLanguage[key]));
  set("plan-label-direction", labelsByLanguage.direction);
  set("plan-direction",labels[plan.direction] || plan.direction || "—");
  set("plan-last-close",formatPlanPrice(plan.last_close));
  set("plan-swing-low","—");
  set("plan-swing-high","—");
  set("plan-atr",formatPlanPrice(plan.atr));
  set("plan-support",formatPlanPrice(plan.support)); set("plan-resistance",formatPlanPrice(plan.resistance));
  const setDirectionalNumber = (id, value) => {
    const node = byId(id);
    if (!node) return;
    const wrapper = node.parentElement;
    const rtl = ar || document.documentElement.dir === "rtl" || document.body?.dir === "rtl";
    if (wrapper) {
      wrapper.dir = rtl ? "rtl" : "ltr";
      wrapper.style.direction = rtl ? "rtl" : "ltr";
      wrapper.style.unicodeBidi = "isolate";
    }
    node.dir = rtl ? "rtl" : "ltr";
    node.style.direction = rtl ? "rtl" : "ltr";
    node.style.unicodeBidi = "isolate";
    node.replaceChildren();
    const formatted = value == null ? "—" : String(value);
    const missing = formatted === "—";
    if (wrapper) wrapper.hidden = missing;
    const card = node.closest(".trade-plan-grid > div");
    if (card) card.hidden = missing;
    if (missing) return;
    const numeric = document.createElement("bdi");
    numeric.dir = "ltr";
    numeric.style.unicodeBidi = "isolate";
    numeric.className = "whitespace-nowrap";
    numeric.textContent = formatted;
    node.append(numeric);
  };
  setDirectionalNumber("plan-last-close", formatPlanPrice(plan.last_close));
  setDirectionalNumber("plan-atr", formatPlanPrice(plan.atr));
  setDirectionalNumber("plan-support", formatPlanPrice(plan.support));
  setDirectionalNumber("plan-resistance", formatPlanPrice(plan.resistance));
  setDirectionalNumber("plan-entry", plan.entry_low == null || plan.entry_high == null ? null : `${formatPlanPrice(plan.entry_low)} – ${formatPlanPrice(plan.entry_high)}`);
  setDirectionalNumber("plan-stop", formatPlanPrice(plan.stop_loss));
  setDirectionalNumber("plan-target-1", plan.take_profit_1 == null ? null : formatPlanPrice(plan.take_profit_1));
  setDirectionalNumber("plan-target-2", formatPlanPrice(plan.take_profit_2));
  setDirectionalNumber("plan-risk-reward", plan.risk_reward_1 == null || plan.risk_reward_2 == null ? null : `1 : ${plan.risk_reward_1} / 1 : ${plan.risk_reward_2}`);
  setDirectionalNumber("plan-confidence", plan.confidence == null ? null : `${plan.confidence}/100`);
  populateRiskScenarios(plan);
  syncTradePlanTools(plan);
  const watchRoot = byId("trade-plan-watch-scenarios");
  if (watchRoot) {
    watchRoot.replaceChildren();
    const scenarios = plan.status === "no_trade_zone" && plan.conditional_scenarios ? plan.conditional_scenarios : null;
    const entries = scenarios ? [
      ["bullish_breakout", ar ? "اختراق صاعد مشروط" : "Conditional bullish breakout", ar ? "صاعد" : "Bullish"],
      ["bearish_breakdown", ar ? "كسر هابط مشروط" : "Conditional bearish breakdown", ar ? "هابط" : "Bearish"]
    ] : [];
    entries.forEach(([key, title, tone]) => {
      const scenario = scenarios[key];
      if (!scenario) return;
      const card = document.createElement("article");
      card.className = "watch-scenario-card";
      card.dataset.direction = key === "bullish_breakout" ? "up" : "down";
      const heading = document.createElement("h4"); heading.textContent = title;
      const grid = document.createElement("dl");
      const fields = [
        [ar ? "مستوى التفعيل" : "Activation", scenario.activation],
        [ar ? "الإبطال / وقف إرشادي" : "Invalidation / guide stop", scenario.invalidation],
        ["TP1", scenario.take_profit_1], ["TP2", scenario.take_profit_2]
      ];
      fields.forEach(([label, value]) => {
        if (value == null || !Number.isFinite(Number(value)) || Number(value) <= 0) return;
        const row = document.createElement("div");
        const dt = document.createElement("dt"); dt.textContent = label;
        const dd = document.createElement("dd");
        const numeric = document.createElement("bdi"); numeric.dir = "ltr";
        numeric.textContent = formatPlanPrice(value); dd.append(numeric);
        row.append(dt, dd); grid.append(row);
      });
      card.append(heading, grid); watchRoot.append(card);
    });
    watchRoot.hidden = watchRoot.childElementCount === 0;
  }
  set("trade-plan-disclaimer",ar ? "مستويات تقديرية مبنية على نقاط التأرجح وATR، وليست أمر تداول أو ضمانًا. لا يتم تنفيذ أي صفقات تلقائيًا." : "Estimated swing/ATR levels, not a trade instruction or guarantee. No trades are executed automatically.");
  const conditions = byId("trade-plan-conditions");
  if (conditions) {
    conditions.replaceChildren();
    const arConditions = {
      "At least 30 valid candles are required.": "يلزم توفر 30 شمعة صحيحة على الأقل.",
       "A completed candle must confirm the proposed direction.": "يجب أن تؤكد شمعة مكتملة الاتجاه المقترح.",
       "EMA20/EMA50 trend alignment and EMA200 context must support the direction.": "يجب أن يدعم توافق EMA20 وEMA50 وسياق EMA200 الاتجاه المقترح.",
       "RSI must be between 48 and 68 for a long, or 32 and 52 for a short.": "يجب أن يكون RSI بين 48 و68 للشراء، أو بين 32 و52 للبيع.",
       "ADX must be at least 18 and volume ratio must be at least 0.8.": "يجب ألا يقل ADX عن 18 ونسبة الحجم عن 0.8.",
       "Price must trade inside the estimated entry zone; do not chase price.": "يجب أن يتحرك السعر داخل منطقة الدخول التقديرية؛ لا تطارد السعر.",
      "A positive last close and ATR value are required.": "يلزم توفر آخر إغلاق صالح وقيمة موجبة لمتوسط المدى الحقيقي.",
      "Wait for a completed candle before reassessing the setup.": "انتظر إغلاق شمعة مكتملة قبل إعادة تقييم الإعداد.",
      "For Spot, wait until price is above EMA20 and EMA20 is above EMA50.": "في السوق الفوري، انتظر أن يكون السعر أعلى EMA20 وأن يكون EMA20 أعلى EMA50.",
      "If EMA200 is available, price must also remain above EMA200.": "إذا توفر EMA200، يجب أن يظل السعر أعلى منه أيضًا.",
      "Wait for a completed candle and volume confirmation.": "انتظر شمعة مكتملة وتأكيدًا من حجم التداول.",
      "Wait for EMA20/EMA50 alignment in one direction.": "انتظر توافق EMA20 وEMA50 في اتجاه واحد.",
      "Wait for price, EMA20 and EMA50 to align, with price on the confirming side of EMA200 when available.": "انتظر توافق السعر مع EMA20 وEMA50 في اتجاه واحد، وأن يكون السعر في الجانب المؤكد من EMA200 إذا كان متاحًا.",
      "If EMA200 is available, price must confirm the same direction.": "إذا توفر EMA200، يجب أن يؤكد السعر الاتجاه نفسه.",
      "Price must enter the calculated entry area.": "يجب أن يصل السعر إلى منطقة الدخول المحسوبة.",
      "Volume ratio must be at least 0.8.": "يجب ألا تقل نسبة حجم التداول عن 0.8.",
      "EMA direction must remain aligned on the selected timeframe.": "يجب أن يظل اتجاه المتوسطات متوافقًا على الإطار الزمني المحدد.",
      "Reassess using a completed candle; do not chase price.": "أعد التقييم بعد إغلاق شمعة مكتملة، ولا تطارد السعر.",
      "Wait until a valid swing level and positive ATR produce a non-zero stop distance.": "انتظر توفر مستوى تأرجح صالح ومتوسط مدى حقيقي موجب لحساب مسافة وقف خسارة غير صفرية.",
       "At least 30 completed candles, a positive close and a valid ATR are required.": "يلزم توفر 30 شمعة مكتملة على الأقل، وإغلاق موجب، وقيمة ATR صالحة.",
       "Wait for the next completed candle before reassessing the setup.": "أعد تقييم الإعداد بعد إغلاق الشمعة التالية.",
       "A valid risk distance could not be calculated.": "تعذر حساب مسافة مخاطرة صالحة؛ راجع مستوى التأرجح ووقف الخسارة.",
       "Not enough valid price, completed candles or volatility data to build a trade plan.": "بيانات السعر أو الشموع المكتملة أو التذبذب غير كافية لبناء خطة تداول."
    };
    const missingRules = Array.isArray(plan.activation_missing) ? plan.activation_missing : [];
    const activationConditions = missingRules.length ? missingRules.map(rule => {
      const v = plan.activation_values || {};
      const labels = ar ? {
        trend_alignment:"توافق الاتجاه EMA20/EMA50/EMA200 غير مكتمل",
        rsi:`RSI خارج النطاق المطلوب: ${Number.isFinite(Number(v.rsi)) ? Number(v.rsi).toFixed(1) : "غير متاح"}`,
        volume:`نسبة الحجم أقل من 0.8: ${Number.isFinite(Number(v.volume_ratio)) ? Number(v.volume_ratio).toFixed(2) : "غير متاح"}`,
        adx:`ADX أقل من 18: ${Number.isFinite(Number(v.adx)) ? Number(v.adx).toFixed(1) : "غير متاح"}`,
        completed_candle:"الشمعة المكتملة لا تؤكد الاتجاه المقترح", entry_zone:"السعر خارج منطقة الدخول المحسوبة"
      } : {
        trend_alignment:"EMA20/EMA50/EMA200 trend alignment is not satisfied",
        rsi:`RSI outside the required band: ${Number.isFinite(Number(v.rsi)) ? Number(v.rsi).toFixed(1) : "unavailable"}`,
        volume:`Volume ratio below 0.8: ${Number.isFinite(Number(v.volume_ratio)) ? Number(v.volume_ratio).toFixed(2) : "unavailable"}`,
        adx:`ADX below 18: ${Number.isFinite(Number(v.adx)) ? Number(v.adx).toFixed(1) : "unavailable"}`,
        completed_candle:"Completed candle does not confirm the proposed direction", entry_zone:"Price is outside the calculated entry zone"
      };
      return labels[rule] || String(rule);
    }) : (Array.isArray(plan.activation_conditions) ? plan.activation_conditions.slice() : []);
    if(noClearSetup&&!activationConditions.length){
      const support=Number(plan.support),resistance=Number(plan.resistance);
      if(plan.direction==="Bullish"&&Number.isFinite(resistance))activationConditions.push(ar?`انتظر إغلاق شمعة مكتملة أعلى المقاومة ${format(resistance)} مع نسبة حجم تداول لا تقل عن 0.8.`:`Wait for a completed candle to close above resistance ${format(resistance)} with a volume ratio of at least 0.8.`);
      else if(plan.direction==="Bearish"&&Number.isFinite(support))activationConditions.push(ar?`انتظر إغلاق شمعة مكتملة أسفل الدعم ${format(support)} مع نسبة حجم تداول لا تقل عن 0.8.`:`Wait for a completed candle to close below support ${format(support)} with a volume ratio of at least 0.8.`);
      else activationConditions.push(ar?`لا يوجد اتجاه مؤكد بعد: انتظر إغلاقًا مكتملًا أعلى المقاومة ${Number.isFinite(resistance)?format(resistance):"—"} لتأكيد سيناريو صاعد، أو أسفل الدعم ${Number.isFinite(support)?format(support):"—"} لتأكيد سيناريو هابط، مع حجم تداول لا يقل عن 0.8.`:`No confirmed direction yet: wait for a completed close above resistance ${Number.isFinite(resistance)?format(resistance):"—"} for a bullish scenario, or below support ${Number.isFinite(support)?format(support):"—"} for a bearish scenario, with volume ratio at least 0.8.`);
    }
    activationConditions.forEach((condition) => {
      const item = document.createElement("li");
      item.textContent = ar ? (arConditions[condition] || condition) : condition;
      conditions.append(item);
    });
  }
  const status=byId("trade-plan-status");
  if(status) {
    status.dataset.state = ["active_signal", "wait_for_entry", "no_trade_zone", "expired_setup"].includes(rawStatus) ? rawStatus : (hasLevels ? "watchlist_candidate" : (plan.status || "unknown"));
    status.setAttribute("aria-label", status.textContent);
  }
}

let activeMarketAnalysisController = null;
let activeChartHistoryController = null;
let chartHistoryContextKey = "";
let chartHistoryCandles = [];
let chartHistoryLoading = false;
let chartHistoryExhausted = false;
let lastMarketAnalysisSignature = "";

function attachChartHistoryLoader() {
  const timeScale = chart?.timeScale?.();
  if (!timeScale || typeof timeScale.subscribeVisibleLogicalRangeChange !== "function" || chartHistoryListenerAttached) return;
  chartHistoryListenerAttached = true;
  timeScale.subscribeVisibleLogicalRangeChange(range => {
    if (range && range.from < 35) loadOlderChartCandles();
  });
}

async function loadOlderChartCandles() {
  if (chartHistoryLoading || chartHistoryExhausted || chartHistoryCandles.length >= 3000 || !chartHistoryCandles.length) return;
  const context = chartHistoryContextKey.split("|");
  if (context.length !== 4) return;
  const [symbol, interval, market, exchange] = context;
  const oldestTime = Number(chartHistoryCandles[0]?.time);
  if (!Number.isFinite(oldestTime) || oldestTime <= 0) { chartHistoryExhausted = true; return; }
  activeChartHistoryController?.abort();
  const controller = new AbortController();
  activeChartHistoryController = controller;
  chartHistoryLoading = true;
  const chartState = byId("chart-state");
  const previousState = chartState?.textContent || "";
  const previousCount = chartHistoryCandles.length;
  if (chartState) chartState.textContent = currentLanguage === "ar" ? "جارٍ تحميل الشموع الأقدم…" : "Loading older candles…";
  try {
    const query = new URLSearchParams({symbol, interval, market, exchange, before: String(oldestTime * 1000), limit: "500"});
    const data = await fetchJson(apiUrl(`/api/candle-history?${query}`), {signal: controller.signal});
    if (controller.signal.aborted || activeChartHistoryController !== controller || chartHistoryContextKey !== context.join("|")) return;
    const older = Array.isArray(data.candles) ? data.candles.filter(c => Number(c.time) < oldestTime) : [];
    if (!older.length) { chartHistoryExhausted = true; return; }
    const visibleRange = chart.timeScale().getVisibleLogicalRange?.();
    const existingTimes = new Set(chartHistoryCandles.map(c => Number(c.time)));
    const uniqueOlder = older.filter(c => !existingTimes.has(Number(c.time)));
    if (!uniqueOlder.length) { chartHistoryExhausted = true; return; }
    chartHistoryCandles = [...uniqueOlder, ...chartHistoryCandles].sort((a,b) => Number(a.time) - Number(b.time)).slice(-3000);
    candleSeries?.setData(chartHistoryCandles);
    updateChartIndicators(chartHistoryCandles);
    if (visibleRange) chart.timeScale().setVisibleLogicalRange({from: visibleRange.from + uniqueOlder.length, to: visibleRange.to + uniqueOlder.length});
    chartHistoryExhausted = data.has_more === false || chartHistoryCandles.length >= 3000;
    if (chartState) chartState.textContent = currentLanguage === "ar"
      ? `${symbol} · ${interval} · ${chartHistoryCandles.length.toLocaleString("en-US")} شمعة · تحميل تاريخي تدريجي`
      : `${symbol} · ${interval} · ${chartHistoryCandles.length.toLocaleString()} candles · lazy history`;
  } catch (error) {
    if (error?.name !== "AbortError") console.warn("Older chart history unavailable:", error);
  } finally {
    if (activeChartHistoryController === controller) {
      activeChartHistoryController = null;
      chartHistoryLoading = false;
      if (chartState && chartHistoryCandles.length === previousCount) chartState.textContent = previousState;
    }
  }
}


function tradePlanRefreshInterval(interval) {
  // Refresh the quote/candle snapshot every 20 seconds regardless of candle size.
  // Only completed candles can change the technical levels; the quote still
  // updates freshness and entry-zone status between candle closes.
  return 20000;
}
function clearTradePlanExecutionLevels() {
  const ids = ["plan-last-close","plan-swing-low","plan-swing-high","plan-atr","plan-support","plan-resistance","plan-entry","plan-stop","plan-target-1","plan-target-2","plan-risk-reward","plan-confidence"];
  ids.forEach(id => {
    const node = byId(id);
    if (!node) return;
    node.textContent = "";
    node.dir = "ltr";
    node.style.unicodeBidi = "isolate";
    const card = node.closest(".trade-plan-grid > div");
    if (card) card.hidden = true;
  });
  latestTradePlan = null;
}
function updateTradePlanCountdown() {
  const node = byId("trade-plan-countdown");
  if (!node) return;
  const ar = currentLanguage === "ar";
  const ageMs = tradePlanLastUpdatedAt ? Date.now() - tradePlanLastUpdatedAt : Infinity;
  if (tradePlanLastUpdatedAt && ageMs > 90000) {
    tradePlanRefreshFailed = true; tradePlanFreshnessState = "stale"; tradePlanNextRefreshAt = 0;
    // Keep the last validated levels visible as explicitly stale references.
    // They are never presented as fresh or active after every source has failed.
    setTradePlanHeader("stale", tradePlanSourceLabel, tradePlanLastUpdatedAt / 1000, tradePlanTimestampBasis,
      ar ? "تجاوز عمر المنصة 90 ثانية" : "source age exceeds 90s");
    const status = byId("trade-plan-status");
    if (status) {
      status.textContent = ar ? "بيانات قديمة · المستويات السابقة مرجعية فقط" : "Stale data · previous levels are reference-only";
      status.dataset.state = "stale_data";
    }
    node.textContent = ar ? "بيانات قديمة · تجاوزت 90 ثانية؛ المستويات مرجعية فقط" : "STALE · older than 90s; levels are reference-only";
    return;
  }
  if (!tradePlanNextRefreshAt) {
    node.textContent = tradePlanFreshnessState === "error"
      ? (ar ? "ERROR · في انتظار إعادة المحاولة" : "ERROR · retry pending")
      : tradePlanFreshnessState === "stale"
        ? (ar ? "بيانات المنصة غير محدثة" : "Source data is outdated")
        : (ar ? "التحميل التالي: —" : "Next refresh: —");
    return;
  }
  const remaining = Math.max(0, Math.ceil((tradePlanNextRefreshAt - Date.now()) / 1000));
  const label = Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0");
  const prefix = tradePlanFreshnessState === "error"
    ? (ar ? "ERROR · إعادة المحاولة خلال: " : "ERROR · retry in: ")
    : tradePlanFreshnessState === "stale"
      ? (ar ? "بيانات غير محدثة · إعادة المحاولة خلال: " : "OUTDATED · retry in: ")
      : (ar ? "التحميل التالي: " : "Next refresh: ");
  node.replaceChildren(document.createTextNode(prefix));
  const value = document.createElement("bdi");
  value.dir = "ltr"; value.style.unicodeBidi = "isolate";
  value.className = "whitespace-nowrap"; value.textContent = label;
  node.append(value);
}
async function refreshTradePlanLivePrice() {
  if (!byId("trade-plan") || !byId("symbol")) return false;
  activeTradePlanPriceController?.abort();
  const controller = new AbortController();
  activeTradePlanPriceController = controller;
  const symbol = byId("symbol").value.trim().toUpperCase();
  const market = byId("market")?.value || "spot";
  const currentPriceExchange = () => {
    const planSource = String(tradePlanSourceLabel || "").split(" · ")[0].trim().toLowerCase();
    return ["binance", "bybit", "okx"].includes(planSource) ? planSource : String(byId("price-live-status")?.dataset.exchange || byId("exchange")?.value || "binance").toLowerCase();
  };
  const exchange = currentPriceExchange();
  const contextKey = [symbol, market, exchange].join("|");
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const query = new URLSearchParams({ symbol, market, exchange });
    const data = await fetchJson(apiUrl("/api/ticker?" + query), { signal: controller.signal });
    const currentKey = [
      byId("symbol")?.value.trim().toUpperCase(),
      byId("market")?.value || "spot",
      currentPriceExchange()
    ].join("|");
    if (controller.signal.aborted || activeTradePlanPriceController !== controller || contextKey !== currentKey) return false;
    const price = Number(data?.price);
    if (!Number.isFinite(price) || price <= 0) throw new Error("Ticker response did not contain a valid live price.");
    const priceNode = byId("price");
    if (priceNode) setPriceDisplay(format(price));
    const liveStatus = byId("price-live-status");
    if (liveStatus) window.CryptoScopeSetMarketFeedStatus?.(liveStatus, data);
    return true;
  } catch (error) {
    if (error?.name !== "AbortError" && activeTradePlanPriceController === controller) {
      const liveStatus = byId("price-live-status");
      if (liveStatus) window.CryptoScopeSetMarketFeedStatus?.(liveStatus, {connection_status:"reconnecting"});
      console.warn("Trade-plan live price refresh unavailable:", error);
    }
    return false;
  } finally {
    window.clearTimeout(timeout);
    if (activeTradePlanPriceController === controller) activeTradePlanPriceController = null;
  }
}
async function refreshTradePlan(force = false) {
  if (!byId("trade-plan") || !byId("symbol") || !byId("interval")) return false;
  // Deduplicate scheduled/visibility refreshes. A manual force refresh may
  // replace the in-flight request; pair/timeframe changes abort it below.
  if (activeTradePlanController && !force && !activeTradePlanController.signal?.aborted) return false;
  if (force) activeTradePlanController?.abort();
  const controller = new AbortController(); activeTradePlanController = controller;
  const symbol = byId("symbol").value.trim().toUpperCase(), interval = byId("interval").value, market = byId("market")?.value || "spot";
  const exchange = byId("exchange")?.value || "binance";
  const key = [symbol, interval, market, exchange].join("|");
  let requestTimedOut = false;
  const timeout = window.setTimeout(() => { requestTimedOut = true; controller.abort(); }, 18000);
  try {
    const exchange = byId("exchange")?.value || "binance";
    const query = new URLSearchParams({symbol, interval, market, exchange});
    const data = await fetchJson(apiUrl("/api/trade-plan?" + query), {signal:controller.signal});
    const current = [byId("symbol").value.trim().toUpperCase(), byId("interval").value, byId("market")?.value || "spot", byId("exchange")?.value || "binance"].join("|");
    if (controller.signal.aborted || activeTradePlanController !== controller || key !== current) return false;
    if (!data?.plan) throw new Error("Trade Plan response is missing the plan object.");

    const incoming = data.plan;
    setTradePlanSnapshotMetadata(data);
    const snapshotAsOf = Number(data.as_of);
    const snapshotAgeMs = Number.isFinite(snapshotAsOf) ? Date.now() - snapshotAsOf * 1000 : Infinity;
    const candleCloseTime = Number(data.candle_close_time);
    const candleAsOf = Number(data.candle_as_of ?? data.candle_freshness?.as_of);
    const ttlSeconds = Number(data.ttl_seconds);
    const candleTimestampMismatch = !Number.isFinite(candleCloseTime) || !Number.isFinite(candleAsOf) ||
      Math.abs(candleCloseTime - candleAsOf) > 1000;
    const candleStale = data.candle_freshness?.stale === true || candleTimestampMismatch;
    const ttlInvalid = !Number.isFinite(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 90;
    const staleResponse = snapshotAgeMs > Number(data.max_age_seconds || 90) * 1000 ||
      data.status === "stale" || data.cache_used === true || candleStale || ttlInvalid;
    if (!Number.isFinite(snapshotAsOf) || snapshotAgeMs < -60000 || staleResponse) {
      tradePlanLastUpdatedAt = Number.isFinite(snapshotAsOf) ? snapshotAsOf * 1000 : 0;
      tradePlanRefreshFailed = true;
      const cachedKey = [symbol, interval, market, exchange].join("|");
      const hasPreviousPlan = hasTradePlanLevels(latestTradePlan) && tradePlanContextKey === cachedKey;
      if (!hasPreviousPlan) latestTradePlan = null;
      tradePlanNextRefreshAt = Date.now() + 15000;
      const state = staleResponse ? "stale" : "error";
      tradePlanFreshnessState = state;
      tradePlanSourceLabel = data.source || tradePlanSourceLabel;
      tradePlanTimestampBasis = data.timestamp_basis || "exchange";
      if (hasPreviousPlan) {
        tradePlanUsingPreviousData = true;
        renderTradePlan(latestTradePlan);
        tradePlanUsingPreviousData = true;
        syncTradePlanTools(latestTradePlan);
      } else {
        renderTradePlan({status: state === "stale" ? "stale_data" : "error", direction:"Unknown", activation_conditions:[]});
      }
      setTradePlanHeader(state, tradePlanSourceLabel,
        Number.isFinite(snapshotAsOf) ? snapshotAsOf : null, tradePlanTimestampBasis,
        state === "stale" ? (currentLanguage === "ar" ? "عمر المنصة تجاوز 90 ثانية" : "source age exceeds 90s") : "invalid source timestamp");
      updateTradePlanCountdown();
      return false;
    }
    const incomingValid = hasTradePlanLevels(incoming);
    const confirmedExpired = incoming?.status === "expired_setup" && incoming.stop_loss_broken_on_close === true;
    const requestedExchange = String(data.source_exchange || byId("exchange")?.value || "").trim().toUpperCase();
    const rawSource = String(data.source || requestedExchange || "—").trim();
    const sourceParts = rawSource.split(/\s*[\/]\s*/).filter(Boolean);
    const uniqueSourceParts = [...new Set(sourceParts.map(part => part.toUpperCase()))];
    tradePlanSourceLabel = uniqueSourceParts.length > 1 && uniqueSourceParts.every(part => part === requestedExchange)
      ? requestedExchange
      : (uniqueSourceParts.length ? uniqueSourceParts.join(" / ") : requestedExchange || "—");
    tradePlanTimestampBasis = data.timestamp_basis || "exchange";
    tradePlanLastUpdatedAt = snapshotAsOf * 1000;
    const safeNoSetup = ["no_setup", "insufficient_data", "no_trade_zone"].includes(String(incoming.status || "").toLowerCase());
    tradePlanRefreshFailed = !incomingValid && !confirmedExpired && !safeNoSetup;
    if (!tradePlanRefreshFailed) window.__tradePlanRetryCount = 0;
    tradePlanFreshnessState = incomingValid || confirmedExpired || safeNoSetup
      ? (data.status === "delayed" || Number(data.age_seconds) >= 30 ? "delayed" : "live")
      : "error";
    tradePlanNextRefreshAt = Date.now() + tradePlanRefreshInterval(interval);
    tradePlanUsingPreviousData = false;
    renderTradePlan(incoming);
    syncTradePlanTools(latestTradePlan || incoming);
    void refreshTradePlanCrowding();
    if (!incomingValid && !confirmedExpired && hasTradePlanLevels(latestTradePlan)) {
      console.warn("Trade-plan response was incomplete or temporary; retaining the last valid levels.");
    }
    setTradePlanHeader(incomingValid || confirmedExpired || safeNoSetup ? tradePlanFreshnessState : "error",
      tradePlanSourceLabel, snapshotAsOf, tradePlanTimestampBasis,
      tradePlanRefreshFailed ? "invalid plan geometry; levels blocked" : "");
    updateTradePlanCountdown();
    const priceNode = byId("price"); if (priceNode && Number(data.price) > 0) setPriceDisplay(format(Number(data.price)));
    return incomingValid || confirmedExpired;
  } catch (error) {
    if (requestTimedOut || error?.name !== "AbortError") {
      tradePlanRefreshFailed = true;
      console.warn("Trade plan refresh failed; retaining the last validated snapshot when available:", error);
      const message = String(error?.message || "");
      const snapshotAge = tradePlanLastUpdatedAt > 0 ? Date.now() - tradePlanLastUpdatedAt : Infinity;
      const staleFailure = snapshotAge > 90000;
      const hasPreviousPlan = hasTradePlanLevels(latestTradePlan) && tradePlanContextKey === key;
      tradePlanFreshnessState = staleFailure ? "stale" : (hasPreviousPlan ? "delayed" : "error");
      const selectedExchange = String(byId("exchange")?.value || "binance").trim().toLowerCase();
      const supportedExchange = ["okx", "binance"].includes(selectedExchange)
        ? selectedExchange.toUpperCase() : "";
      const selectedMarket = (byId("market")?.value || "spot") === "spot" ? "Spot" : "Futures";
      if (!hasPreviousPlan) {
        tradePlanSourceLabel = supportedExchange
          ? supportedExchange + " · " + selectedMarket
          : (currentLanguage === "ar" ? "المنصة غير متاحة" : "Venue unavailable");
      }
      if (!hasPreviousPlan) {
        renderTradePlan({status: staleFailure ? "stale_data" : "error",direction:"Unknown",activation_conditions:[]});
      } else {
        tradePlanUsingPreviousData = true;
        const badge = byId("trade-plan-stale-badge");
        if (badge) {
          badge.hidden = false;
          badge.textContent = currentLanguage === "ar" ? "مستويات آخر لقطة موثوقة · تحديث متأخر" : "Last validated levels · refresh delayed";
        }
        const status = byId("trade-plan-status");
        if (status) {
          status.textContent = currentLanguage === "ar" ? "تحديث متأخر · المستويات السابقة مؤقتة" : "Delayed refresh · previous levels are temporary";
          status.dataset.state = "delayed";
        }
      }
      // Exponential retry backoff is bounded to 30 seconds.
      const retryDelay = Math.min(30000, Math.max(5000, 5000 * (2 ** Math.min(Number(window.__tradePlanRetryCount || 0), 3))));
      window.__tradePlanRetryCount = Math.min(4, Number(window.__tradePlanRetryCount || 0) + 1);
      tradePlanNextRefreshAt = Date.now() + retryDelay;
      setTradePlanHeader(tradePlanFreshnessState, tradePlanSourceLabel,
        tradePlanLastUpdatedAt ? tradePlanLastUpdatedAt / 1000 : null, tradePlanTimestampBasis,
        staleFailure ? (currentLanguage === "ar" ? "المنصة أقدم من 90 ثانية" : "source older than 90s") :
          (currentLanguage === "ar" ? "تعذر تحديث المنصة الحي" : "live source unavailable"));
      updateTradePlanCountdown();
    }
    return false;
  } finally {
    window.clearTimeout(timeout);
    if (activeTradePlanController === controller) activeTradePlanController = null;
  }
}
function scheduleTradePlanRefresh(delay = null) {
  if (tradePlanRefreshTimer) clearTimeout(tradePlanRefreshTimer);
  const interval = Math.min(delay ?? tradePlanRefreshInterval(byId("interval")?.value || "1h"), 30000);
  tradePlanNextRefreshAt = tradePlanRefreshFailed
    ? Math.max(tradePlanNextRefreshAt || 0, Date.now() + 5000)
    : Date.now() + interval;
  if (tradePlanNextRefreshAt <= Date.now()) tradePlanNextRefreshAt = Date.now() + 1000;
  updateTradePlanCountdown();
  const waitMs = Math.max(1000, tradePlanNextRefreshAt - Date.now());
  tradePlanRefreshTimer = window.setTimeout(async () => {
    if (!document.hidden) await refreshTradePlan();
    scheduleTradePlanRefresh();
  }, waitMs);
}
function startTradePlanAutoRefresh() {
  if (!byId("trade-plan") || tradePlanAutoRefreshStarted) return;
  tradePlanAutoRefreshStarted = true;
  syncTradePlanLivebarLanguage();
  const run = async () => {
    await refreshTradePlan();
    scheduleTradePlanRefresh();
  };
  void run();
  tradePlanPriceTimer = window.CryptoScopeNumericPolling?.schedule("trade-plan-price", refreshTradePlanLivePrice);
  tradePlanCountdownTimer = window.setInterval(updateTradePlanCountdown, 1000);
  ["symbol", "interval", "market", "exchange"].forEach(id => byId(id)?.addEventListener("change", () => {
    activeTradePlanController?.abort();
    activeTradePlanPriceController?.abort();
    activeCrowdingController?.abort();
    tradePlanContextKey = "";
    latestTradePlan = null;
    tradePlanUsingPreviousData = false;
    tradePlanNextRefreshAt = 0;
    tradePlanLastUpdatedAt = 0;
    tradePlanRefreshFailed = false;
    tradePlanFreshnessState = "unknown"; tradePlanSourceLabel = "—"; tradePlanTimestampBasis = "exchange";
    const sourceNode = byId("trade-plan-source");
    const selectedSource = String(byId("exchange")?.value || "binance").toUpperCase() + " · " +
      ((byId("market")?.value || "spot") === "spot" ? "Spot" : "Futures");
    tradePlanSourceLabel = selectedSource;
    if (sourceNode) {
      sourceNode.replaceChildren(document.createTextNode(currentLanguage === "ar" ? "المنصة: " : "Source: "));
      const sourceValue = document.createElement("bdi");
      sourceValue.dir = "ltr"; sourceValue.style.unicodeBidi = "isolate";
      sourceValue.textContent = selectedSource; sourceNode.append(sourceValue);
      sourceNode.dataset.freshness = "error";
      sourceNode.dataset.exchange = String(byId("exchange")?.value || "binance").toLowerCase();
      sourceNode.dataset.timestampBasis = "exchange";
    }
    const updatedNode = byId("trade-plan-updated");
    if (updatedNode) {
      updatedNode.replaceChildren(document.createTextNode(currentLanguage === "ar" ? "وقت اللقطة: " : "Last updated: "));
      const waiting = document.createElement("bdi");
      waiting.dir = "ltr"; waiting.style.unicodeBidi = "isolate";
      waiting.textContent = currentLanguage === "ar" ? "بانتظار لقطة جديدة" : "Awaiting fresh snapshot";
      updatedNode.append(waiting, document.createTextNode(" · ERROR"));
      updatedNode.dataset.freshness = "error";
      updatedNode.dataset.exchange = String(byId("exchange")?.value || "binance").toLowerCase();
      updatedNode.dataset.timestampBasis = "exchange";
    }
    renderTradePlan({status:"error", direction:"Unknown", activation_conditions:["Wait for a fresh snapshot from the selected exchange."]});
    syncTradePlanTools(latestTradePlan);
    updateTradePlanCountdown();
    void run();
  }));
  byId("trade-plan-refresh")?.addEventListener("click", async () => {
    if (tradePlanRefreshTimer) clearTimeout(tradePlanRefreshTimer);
    await refreshTradePlan(true);
    scheduleTradePlanRefresh(20000);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void run();
      refreshTradePlanLivePrice();
    }
  });
}


let marketCompatibilityRequestId = 0;
let marketCompatibilityContext = "";

function applyMarketCompatibility(evidenceData) {
  renderMarketConfluence({
    symbol: evidenceData.symbol || byId("symbol")?.value || "BTCUSDT",
    confluence: { ...(evidenceData.confluence || {}), unified: evidenceData.unified || {} }
  });
  const updated = byId("unified-updated-at");
  if (updated) {
    const rawTimestamp = Number(evidenceData.as_of);
    const timestampMillis = Number.isFinite(rawTimestamp) ? (rawTimestamp < 1e12 ? rawTimestamp * 1000 : rawTimestamp) : NaN;
    const stamp = Number.isFinite(timestampMillis) && timestampMillis > 0
      ? new Date(timestampMillis).toLocaleString("en-US") : "—";
    const sourceLabel = cleanAnalysisText(evidenceData.source, currentLanguage === "ar" ? "غير متاح" : "Unavailable");
    const ar = currentLanguage === "ar";
    updated.dir = ar ? "rtl" : "ltr";
    updated.replaceChildren(document.createTextNode(ar ? "وقت اللقطة: " : "Updated: "));
    const value = document.createElement("bdi");
    value.dir = "ltr"; value.className = "whitespace-nowrap"; value.textContent = stamp;
    updated.append(value, document.createTextNode(" · " + (ar ? "المنصة: " : "Source: ") + sourceLabel));
  }
  const v = evidenceData.indicators || {};
  const method = byId("unified-method");
  if (method) method.textContent = currentLanguage === "ar"
    ? "RSI " + (v.rsi14 == null ? "—" : Number(v.rsi14).toFixed(1)) + " · EMA20 " + (v.ema20 == null ? "—" : format(v.ema20)) + " · EMA50 " + (v.ema50 == null ? "—" : format(v.ema50)) + " · نسبة الحجم " + (v.volume_ratio == null ? "—" : Number(v.volume_ratio).toFixed(2) + "x")
    : "RSI " + (v.rsi14 == null ? "—" : Number(v.rsi14).toFixed(1)) + " · EMA20 " + (v.ema20 == null ? "—" : format(v.ema20)) + " · EMA50 " + (v.ema50 == null ? "—" : format(v.ema50)) + " · Volume ratio " + (v.volume_ratio == null ? "—" : Number(v.volume_ratio).toFixed(2) + "x");
}

function loadMarketCompatibility(context = null) {
  if (!byId("market-confluence-panel")) return;
  const selected = context || {
    symbol: byId("symbol")?.value?.trim().toUpperCase() || "BTCUSDT",
    interval: byId("interval")?.value || "1h",
    market: byId("market")?.value || "spot",
    exchange: byId("exchange")?.value || "binance"
  };
  const key = [selected.symbol, selected.interval, selected.market, selected.exchange].join("|");
  marketCompatibilityContext = key;
  const requestId = ++marketCompatibilityRequestId;
  const url = apiUrl("/api/evidence-intelligence?" + new URLSearchParams(selected));
  // A cached snapshot paints immediately; stale data is refreshed in the background.
  fetchJsonCached(url, 5000).then(data => {
    if (requestId !== marketCompatibilityRequestId || marketCompatibilityContext !== key) return;
    applyMarketCompatibility(data);
  }).catch(error => {
    if (requestId === marketCompatibilityRequestId) console.warn("Market compatibility refresh unavailable; retaining last snapshot:", error);
  });
}

window.addEventListener("cryptoscope:api-refreshed", event => {
  let path = "";
  try { path = new URL(event.detail?.url || "", location.href).pathname; } catch {}
  if (path === "/api/evidence-intelligence" && byId("market-confluence-panel")) loadMarketCompatibility();
});

let activeMarketAnalysisContextKey = "";

async function analyzeMarket() {
  const button = byId("go");
  const symbol = byId("symbol")?.value?.trim().toUpperCase() || "";
  if (!symbol) {
    setStatus(message("Enter a trading pair, for example BTCUSDT."), true);
    return;
  }
  const requestContextKey = [
    symbol,
    byId("interval")?.value || "1h",
    byId("market")?.value || "spot",
    byId("exchange")?.value || "binance",
    byId("strategy")?.value || "all"
  ].join("|");
  // A periodic refresh must never cancel an identical request and leave its
  // loading state stranded. Only a genuine context change supersedes it.
  if (activeMarketAnalysisController && activeMarketAnalysisContextKey === requestContextKey) return;
  activeMarketAnalysisController?.abort();
  const requestController = new AbortController();
  activeMarketAnalysisController = requestController;
  activeMarketAnalysisContextKey = requestContextKey;
  const requestSignal = requestController.signal;
  setLoading(button, true, "Analyze market");
  const pageRoot=document.querySelector(".page-content");if(pageRoot){pageRoot.classList.add("is-analysis-loading");pageRoot.setAttribute("aria-busy","true");}
  setStatus(message("Loading market data…"));
  const chartStateLoading=byId("chart-state");
  const isLoadingCandles = true;
  const visibleCandles = Array.isArray(chartHistoryCandles) ? chartHistoryCandles : [];
  if(isLoadingCandles && visibleCandles.length === 0 && chartStateLoading) chartStateLoading.textContent=currentLanguage==="ar"?"جارٍ تحميل بيانات الشموع والرسم البياني…":"Loading candle data and chart…";
  try {
    const interval = byId("interval").value;
    const market = byId("market").value;
    const exchange = byId("exchange").value;
    const hasDeferredStrategyPanel = Boolean(byId("strategy-intelligence"));
    const selectedStrategy = byId("strategy").value;
    const contextKey = [symbol, interval, market, exchange].join("|");
    loadMarketCompatibility({ symbol, interval, market, exchange });
    if (chartHistoryContextKey !== contextKey) {
      activeChartHistoryController?.abort();
      chartHistoryContextKey = contextKey;
      chartHistoryCandles = [];
      chartHistoryExhausted = false;
      chartHistoryLoading = false;
      lastMarketAnalysisSignature = "";
    }
    const query = new URLSearchParams({ symbol, interval, market, exchange, strategy: selectedStrategy, include_strategy: hasDeferredStrategyPanel ? "false" : "true", limit: "500" });
    const tickerQuery = new URLSearchParams({ symbol, market, exchange });
    const analysisPromise = fetchJsonCached(apiUrl(`/api/analyze?${query}`), 5000, { signal: requestSignal });
    const tickerPromise = fetchJsonCached(apiUrl(`/api/ticker?${tickerQuery}`), 2500, { signal: requestSignal });
    const [analysisResult, tickerResult] = await Promise.allSettled([analysisPromise, tickerPromise]);
    if (requestSignal.aborted || activeMarketAnalysisController !== requestController) return;
    if (analysisResult.status === "rejected") throw analysisResult.reason;
    const data = analysisResult.value;
    analysisSnapshotReceivedAt = Date.now();
    analysisLiveCountdownUntil = analysisSnapshotReceivedAt + 5000;
    updateAnalysisLiveBadge();
    let tickerData = tickerResult.status === "fulfilled" ? tickerResult.value : null;
    const candleSource = String(data.exchange || exchange).toLowerCase();
    if (!tickerData || String(tickerData.exchange || "").toLowerCase() !== candleSource) {
      try {
        const matchingTickerQuery = new URLSearchParams({symbol, market, exchange:candleSource});
        tickerData = await fetchJsonCached(apiUrl(`/api/ticker?${matchingTickerQuery}`), 2500, { signal: requestSignal });
      } catch {
        tickerData = null;
      }
    }
    const latestCandle = Array.isArray(data.candles) && data.candles.length ? data.candles[data.candles.length - 1] : null;
    const analysisSignature = [contextKey, selectedStrategy, latestCandle?.time, latestCandle?.close].join("|");
    if (analysisSignature === lastMarketAnalysisSignature) {
      if (tickerData && Number(tickerData.price) > 0) {
        setPriceDisplay(format(Number(tickerData.price)));
        const liveStatus = byId("price-live-status");
        if (liveStatus) window.CryptoScopeSetMarketFeedStatus?.(liveStatus, tickerData);
      } else {
        const liveStatus = byId("price-live-status");
        if (liveStatus) window.CryptoScopeSetMarketFeedStatus?.(liveStatus, {connection_status:"reconnecting"});
      }
      setStatus(currentLanguage === "ar" ? "تم تحديث التحليل؛ لم تتغير الشمعة المكتملة الأخيرة." : message(`Analysis updated for ${symbol}; latest completed candle unchanged.`));
      return;
    }
    lastMarketAnalysisSignature = analysisSignature;
    localStorage.setItem("cryptoscope-last-analysis-context", JSON.stringify({symbol, interval, market, exchange}));
    if (hasDeferredStrategyPanel && typeof deferDashboardSection === "function" && typeof loadDashboardStrategyAnalysis === "function") {
      deferDashboardSection("#strategy-intelligence", () => loadDashboardStrategyAnalysis({ symbol, interval, market, exchange, strategy: selectedStrategy }));
    } else if (data.strategy_analysis) {
      renderStrategyAnalysis({...data.strategy_analysis,data_source:data.strategy_analysis?.data_source||String(data.exchange||"").toUpperCase()+" "+market+" public completed candles",candle_count:data.strategy_analysis?.candle_count||data.candles?.length||0});
    }
    if (!byId("trade-plan-source")) renderTradePlan(data.trade_plan);
    void refreshTradePlanCrowding();
    syncTradePlanTools(data.trade_plan);
    if (typeof renderMarketRegime === "function") {
      const regime = data.market_regime;
      const fallback = data.regime_analysis || {};
      const fallbackKind = String(fallback.regime || "").toLowerCase();
      const bias = String(data.bias || "").toLowerCase();
      const fallbackRegime = fallbackKind.includes("high volatility") ? "high_volatility" : fallbackKind.includes("range") ? "ranging" : fallbackKind === "trending" ? (bias === "bullish" ? "bullish_trend" : bias === "bearish" ? "bearish_trend" : "transition") : "transition";
      const view = regime && regime.regime !== "insufficient_data" ? regime : {
        regime: fallbackRegime, direction: bias === "bullish" ? "bullish" : bias === "bearish" ? "bearish" : "mixed",
        trend_strength: fallback.adx14, volatility: fallback.atr_percent, volatility_percentile: null,
        reasons: (data.reasons || []).slice(0, 3).map(reason => currentLanguage==="ar" ? translateAnalysisReason(reason) : reason)
      };
      renderMarketRegime(buildMarketRegimeView({...data,market_regime:view,interval:data.interval||byId("interval").value,market:byId("market").value}));
    }
    if (typeof checkSmartAlerts === "function") checkSmartAlerts(data);
    if (byId("derivatives")) loadDerivativesAndBook();
    byId("pair").textContent = data.symbol;
    const completedCandle=Array.isArray(data.candles)&&data.candles.length?data.candles[data.candles.length-1]:null;
    const canonicalPrice=Number(completedCandle?.close ?? data.indicators.price);
    if(Number.isFinite(canonicalPrice)&&canonicalPrice>0)data.indicators.price=canonicalPrice;
    setPriceDisplay(tickerData && Number(tickerData.price) > 0 ? format(Number(tickerData.price)) : format(data.indicators.price));
    const priceStatus=byId("price-live-status");if(priceStatus)window.CryptoScopeSetMarketFeedStatus?.(priceStatus,tickerData||{connection_status:"reconnecting"});
    const closeStatus=byId("price-candle-close");if(closeStatus)closeStatus.textContent=currentLanguage==="ar"?`إغلاق آخر شمعة مكتملة · ${data.interval||interval}: ${format(data.indicators.price)}`:`Last completed candle close · ${data.interval||interval}: ${format(data.indicators.price)}`;
    byId("score").textContent = `${data.score}/100`;
    byId("bias").textContent = translated(data.bias);
    byId("bias").className = `score-bias ${data.bias.toLowerCase()}`;
    byId("risk").textContent = translated(data.risk);
    const riskNode=byId("risk");
    if(riskNode){const riskText=String(data.risk||"").toLowerCase(),bias=String(data.bias||"").toLowerCase();riskNode.dataset.level=riskText.includes("high")||riskText.includes("elevated")?"high":riskText.includes("moderate")?"medium":riskText.includes("lower")||riskText.includes("low")?"low":"unknown";riskNode.dataset.direction=bias.includes("bear")?"bearish":bias.includes("bull")?"bullish":"neutral";const note=byId("risk-context-note");if(note)note.textContent=currentLanguage==="ar"?(bias.includes("bear")?"الأحمر يوضح الاتجاه الهابط؛ مستوى المخاطر مصنف منفصلًا.":bias.includes("bull")?"الأخضر يوضح الاتجاه الصاعد؛ مستوى المخاطر مصنف منفصلًا.":"اللون يوضح اتجاه السوق وليس مستوى المخاطر وحده."):(bias.includes("bear")?"Red reflects bearish direction; risk level is stated separately.":bias.includes("bull")?"Green reflects bullish direction; risk level is stated separately.":"Color reflects market direction, not risk severity alone.");}
    byId("explain").textContent = currentLanguage === "ar" ? `${data.symbol} لديه تقييم فني ${translated(data.bias)} (${data.score}/100). هذا التقييم ليس احتمالًا للربح.` : data.explanation;

    const indicators = byId("indicators");
    indicators.replaceChildren();
    Object.entries(data.indicators).forEach(([key, value]) => {
      const indicatorNamesAr={volume:"حجم التداول",volume_avg20:"متوسط حجم التداول 20",volume_sma20:"متوسط حجم التداول 20",volume_avg_20:"متوسط حجم التداول 20"};
      addDefinitionRow(indicators, currentLanguage==="ar"?(indicatorNamesAr[key]||indicatorLabel(key)):indicatorLabel(key), value);
      const valueNode=indicators.lastElementChild?.querySelector("dd");
      if(!valueNode)return;
      valueNode.classList.add("indicator-badge");
      valueNode.dir="ltr";
      valueNode.style.unicodeBidi="isolate";
      const numeric=Number(value);
      if(!Number.isFinite(numeric))return;
      if(key==="rsi14")valueNode.dataset.tone=numeric>=70?"negative":numeric<=30?"positive":"neutral";
      else if(key==="adx14")valueNode.dataset.tone=numeric>=25?"positive":"neutral";
      else if(key==="macd_histogram")valueNode.dataset.tone=numeric>0?"positive":numeric<0?"negative":"neutral";
      else if(key==="volume_ratio")valueNode.dataset.tone=numeric>=1.5?"positive":numeric<0.7?"negative":"neutral";
    });

    const levels = byId("levels");
    levels.replaceChildren();
    const keyLevels = data.key_levels && typeof data.key_levels === "object" ? data.key_levels : null;
    const freshness = byId("levels-freshness");
    const expectedClose = Number(data.candle_close_time);
    const reportedClose = Number(keyLevels?.candle_close_time);
    const chartLatestOpen = Number(latestCandle?.time) * 1000;
    const reportedOpen = Number(data.candle_open_time);
    const levelsMismatch = !keyLevels || keyLevels.stale === true || keyLevels.symbol !== symbol || keyLevels.timeframe !== interval || !Number.isFinite(expectedClose) || !Number.isFinite(reportedClose) || reportedClose !== expectedClose || !Number.isFinite(chartLatestOpen) || !Number.isFinite(reportedOpen) || chartLatestOpen !== reportedOpen;
    if (freshness) {
      freshness.textContent = levelsMismatch
        ? (currentLanguage === "ar" ? "تقرير غير محدث · تم إيقاف مستويات السوق حتى وصول شمعة حديثة" : "OUTDATED REPORT · key levels are paused until a recent candle arrives")
        : (currentLanguage === "ar"
          ? `${keyLevels.symbol} · ${keyLevels.timeframe} · ${new Date(Number(keyLevels.as_of)).toLocaleString("ar-EG")}`
          : `${keyLevels.symbol} · ${keyLevels.timeframe} · ${new Date(Number(keyLevels.as_of)).toLocaleString("en-US")}`);
      freshness.dataset.stale = levelsMismatch ? "true" : "false";
      freshness.classList.toggle("is-error", levelsMismatch);
      freshness.setAttribute("role", levelsMismatch ? "alert" : "status");
    }
    addDefinitionRow(levels, translated("Support"), levelsMismatch ? null : keyLevels.support);
    addDefinitionRow(levels, translated("Resistance"), levelsMismatch ? null : keyLevels.resistance);
    addDefinitionRow(levels, currentLanguage === "ar" ? "المرجع الصاعد" : "Ascending reference", levelsMismatch ? null : keyLevels.ascending_reference);
    addDefinitionRow(levels, currentLanguage === "ar" ? "المرجع الهابط" : "Descending reference", levelsMismatch ? null : keyLevels.descending_reference);
    [...levels.children].forEach((row,index)=>{const value=row.querySelector("dd");if(value){value.classList.add("level-badge");value.dataset.tone=index===0?"positive":index===1?"negative":"neutral";value.dir="ltr";value.style.unicodeBidi="isolate";}});

    renderConfluence(data);

    // Unified order-book/derivatives evidence is loaded after core results render.

    const reasons = byId("reasons");
    reasons.replaceChildren();
    data.reasons.forEach((reason) => {
      const item = document.createElement("li");
      const translatedReason = translateAnalysisReason(reason);
      item.dir = currentLanguage === "ar" ? "rtl" : "ltr";
      item.style.unicodeBidi = "plaintext";
      if (currentLanguage === "ar") {
        translatedReason.split(/(RSI\(14\)|EMA\d+|ADX\(14\)|\d+(?:\.\d+)?(?:[–-]\d+(?:\.\d+)?)?%?)/g).forEach(part => {
          if (/^(?:RSI\(14\)|EMA\d+|ADX\(14\)|\d)/.test(part)) {
            const isolated = document.createElement("bdi");
            isolated.dir = "ltr";
            isolated.textContent = part;
            item.append(isolated);
          } else item.append(document.createTextNode(part));
        });
      } else item.textContent = translatedReason;
      reasons.append(item);
    });
    if (!data.reasons.length) {
      const item = document.createElement("li");
      item.textContent = translated("No indicator signals were available for this candle set.");
      reasons.append(item);
    }

    if (candleSeries) {
      const incomingCandles = Array.isArray(data.candles) ? data.candles : [];
      const priorCandles = chartHistoryContextKey === contextKey ? chartHistoryCandles : [];
      const mergedByTime = new Map(priorCandles.map(candle => [Number(candle.time), candle]));
      incomingCandles.forEach(candle => mergedByTime.set(Number(candle.time), candle));
      chartHistoryCandles = [...mergedByTime.values()].sort((a,b) => Number(a.time) - Number(b.time)).slice(-3000);
      const candles = chartHistoryCandles;
      attachChartHistoryLoader();
      candleSeries.setData(candles);
      updateChartIndicators(candles);
      if (candles.length) {
        const candleCount = candles.length;
        if (!priorCandles.length) chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, candleCount - 300),
          to: Math.max(300, candleCount + 8),
        });
        byId("chart-state").textContent = currentLanguage === "ar"
          ? `${data.symbol} · ${data.interval} · ${candleCount.toLocaleString("en-US")} شمعة · ${(data.exchange || "binance").toUpperCase()}`
          : `${data.symbol} · ${data.interval} · ${candleCount.toLocaleString()} candles · ${(data.exchange || "binance").toUpperCase()}`;
      } else {
        byId("chart-state").textContent = currentLanguage === "ar"
          ? "بيانات الشموع غير متاحة حاليًا لهذا الزوج والإطار الزمني."
          : "Candlestick data is unavailable for this pair and timeframe.";
      }
    }
    loadMarketCompatibility({ symbol, interval, market, exchange });
    setStatus(message(`Analysis updated for ${data.symbol}.`));
  } catch (error) {
    if (requestSignal.aborted || activeMarketAnalysisController !== requestController || error?.name === "AbortError") return;
    const chartState = byId("chart-state");
    if (chartState) chartState.textContent = currentLanguage === "ar"
      ? "تعذر تحميل الرسم البياني؛ تحقق من اتصال البيانات ثم أعد المحاولة."
      : "Chart could not load. Check the data connection and retry.";
    const freshness = byId("levels-freshness");
    if (freshness) {
      freshness.textContent = currentLanguage === "ar" ? "تقرير غير محدث · تعذر جلب شموع حديثة" : "OUTDATED REPORT · recent candles are unavailable";
      freshness.dataset.stale = "true";
      freshness.classList.add("is-error");
      freshness.setAttribute("role", "alert");
    }
    byId("levels")?.querySelectorAll("dd").forEach(value => { value.textContent = "—"; });
    setStatus(message(error.message || "Unable to analyze this market."), true);
  } finally {
    if (activeMarketAnalysisController === requestController) {
      activeMarketAnalysisController = null;
      activeMarketAnalysisContextKey = "";
      const pageRoot=document.querySelector(".page-content");if(pageRoot){pageRoot.classList.remove("is-analysis-loading");pageRoot.removeAttribute("aria-busy");}
      setLoading(button, false, "Analyze market");
    }
  }
}


const SCANNER_SNAPSHOT_STORAGE_KEY = "cryptoscope-scanner-last-valid-v1";
let scannerItems = [];
let scannerHasValidSnapshot = false;
let scannerSnapshotKey = null;
function scannerSnapshotIdentity(exchange, market, interval) {
  return [exchange, market, interval].join(":");
}
function restoreScannerSnapshot(identity) {
  if (scannerSnapshotKey === identity) return;
  scannerSnapshotKey = identity;
  scannerItems = [];
  scannerHasValidSnapshot = false;
  try {
    const saved = JSON.parse(localStorage.getItem(SCANNER_SNAPSHOT_STORAGE_KEY) || "null");
    if (saved?.identity === identity && Array.isArray(saved.items) && saved.items.length) {
      scannerItems = saved.items.filter(item => item && typeof item === "object" && item.status !== "failed");
      scannerHasValidSnapshot = scannerItems.length > 0;
    }
  } catch {}
}
function persistScannerSnapshot(identity, items) {
  if (!Array.isArray(items) || !items.length) return;
  try {
    localStorage.setItem(SCANNER_SNAPSHOT_STORAGE_KEY, JSON.stringify({
      identity, savedAt: Date.now(), items: items.filter(item => item && typeof item === "object" && item.status !== "failed")
    }));
  } catch {}
}
let scannerRequestSequence = 0;
let scannerRequestController = null;
let scannerFilter = "all";
let scannerSortKey = "quality_score";
let scannerSortDirection = "desc";
let scannerView = "table";

function scannerDirection(item) { return item.strategy_direction || item.technical_bias || "Neutral"; }
function scannerFilteredItems() {
  const query = (byId("scanner-search")?.value || "").trim().toUpperCase();
  return scannerItems.filter(item => {
    if (query && !String(item.symbol || "").toUpperCase().includes(query)) return false;
    if (scannerFilter === "volume_breakout" && item.volume_breakout !== true) return false;
    if (scannerFilter === "rsi_extreme" && !["overbought", "oversold"].includes(item.rsi_state)) return false;
    if (scannerFilter === "strong_bullish" && !(scannerDirection(item) === "Bullish" && Number(item.quality_score) >= 65)) return false;
    return true;
  }).sort((a,b) => {
    const av = scannerSortKey === "direction" ? scannerDirection(a) : scannerSortKey === "rsi14" ? a.evidence_indicators?.rsi14 : a[scannerSortKey];
    const bv = scannerSortKey === "direction" ? scannerDirection(b) : scannerSortKey === "rsi14" ? b.evidence_indicators?.rsi14 : b[scannerSortKey];
    const an = Number(av), bn = Number(bv);
    const cmp = Number.isFinite(an) && Number.isFinite(bn) ? an - bn : String(av ?? "").localeCompare(String(bv ?? ""));
    return cmp * (scannerSortDirection === "asc" ? 1 : -1);
  });
}
function scannerLabel(value) {
  if (currentLanguage !== "ar") return value;
  return ({
    "Spot":"فوري", "Perpetual":"عقود دائمة", "Bullish":"صاعد", "Bearish":"هابط", "Neutral":"محايد",
    "overbought":"تشبع شرائي", "oversold":"تشبع بيعي", "neutral":"طبيعي", "unavailable":"غير متاح",
    "N/A · Spot":"غير منطبق · فوري"
  })[value] || value;
}
function scannerOpenPair(symbol) {
  if (!symbol) return;
  window.location.assign("/analysis?symbol=" + encodeURIComponent(symbol) + "&exchange=" +
    encodeURIComponent(byId("scanner-exchange")?.value || "binance") + "&market=" +
    encodeURIComponent(byId("scanner-market")?.value || "spot"));
}
function syncScannerLanguage() {
  const ar = currentLanguage === "ar";
  const set = (id, value) => { const node = byId(id); if (node) node.textContent = value; };
  set("scanner-market-label", ar ? "نوع السوق" : "MARKET");
  set("scanner-exchange-label", ar ? "المنصة" : "EXCHANGE");
  set("scanner-interval-label", ar ? "الإطار الزمني" : "TIMEFRAME");
  set("scanner-limit-label", ar ? "عدد الأزواج" : "PAIRS TO SCAN");
  set("scanner-search-label", ar ? "ابحث بالرمز" : "SEARCH SYMBOL");
  const search = byId("scanner-search");
  if (search) search.placeholder = ar ? "BTC أو ETH أو SOL…" : "BTC, ETH, SOL…";
  const filterLabels = ar
    ? {all:"الكل",volume_breakout:"اختراق بحجم",rsi_extreme:"تشبع RSI",strong_bullish:"صاعد قوي"}
    : {all:"All",volume_breakout:"Volume breakout",rsi_extreme:"RSI extreme",strong_bullish:"Strong bullish"};
  document.querySelectorAll(".scanner-filter").forEach(button => { button.textContent = filterLabels[button.dataset.filter] || button.dataset.filter; });
  document.querySelectorAll(".scanner-view").forEach(button => {
    button.textContent = ar ? (button.dataset.view === "table" ? "جدول" : "بطاقات") : (button.dataset.view === "table" ? "Table" : "Cards");
  });
  const exchange = (byId("scanner-exchange")?.value || "binance").toUpperCase();
  const marketSelect = byId("scanner-market");
  if (marketSelect) { marketSelect.options[0].textContent = ar ? "فوري" : "Spot"; marketSelect.options[1].textContent = ar ? "عقود دائمة" : "Perpetual futures"; }
  const limitSelect = byId("scanner-limit");
  if (limitSelect) Array.from(limitSelect.options).forEach(option => { option.textContent = ar ? option.value + " زوجًا" : option.value + " pairs"; });
  const headers = ar
    ? ["الزوج","السوق","الإطار","الاتجاه","السعر","تغير 24س","الحجم 24س","التمويل","التوافق","البعد عن EMA20","البعد عن الدعم","RSI","الجودة","الأدلة الفنية"]
    : ["PAIR","MARKET","TIMEFRAME","DIRECTION","PRICE","24H CHANGE","24H VOLUME","FUNDING","ALIGNMENT","EMA20 DIST.","SUPPORT DIST.","RSI","QUALITY","TECHNICAL EVIDENCE"];
  document.querySelectorAll(".scanner-table thead th").forEach((node,index) => { if (headers[index]) node.textContent = headers[index]; });
  set("scanner-source", ar
    ? "المنصة: " + exchange + " · أزواج USDT مباشرة · شموع مكتملة · التمويل للعقود الدائمة فقط."
    : "Source: " + exchange + " live USDT markets · completed candles · funding for Perpetual only.");
}
function scannerMakeCell(row, label, value, className) {
  const td = document.createElement("td");
  td.dataset.label = label;
  const text = value == null || value === "" ? "—" : String(value);
  const parts = text.split(/([+\-−]?\d[\d,]*(?:\.\d+)?(?:\/\d+)?(?:%|\s?(?:USDT|USD|BTC|ETH))?)/g);
  parts.forEach(part => {
    if (/^[+\-−]?\d[\d,]*(?:\.\d+)?(?:\/\d+)?(?:%|\s?(?:USDT|USD|BTC|ETH))?$/.test(part)) {
      const numeric = document.createElement("bdi"); numeric.dir = "ltr"; numeric.className = "whitespace-nowrap"; numeric.textContent = part; td.append(numeric);
    } else td.append(document.createTextNode(part));
  });
  if (className) td.className = className;
  row.append(td);
}
function renderScannerResults() {
  const body = byId("scanner"), cards = byId("scanner-cards");
  if (!body) return;
  const ar = currentLanguage === "ar";
  const market = byId("scanner-market")?.value || "spot";
  const interval = byId("scanner-interval")?.value || "4h";
  const items = scannerFilteredItems();
  const scannerStatus = byId("scanner-status");
  if (!items.length && scannerStatus?.dataset.refreshing === "true" && scannerHasValidSnapshot) return;
  body.replaceChildren(); cards?.replaceChildren();
  const labels = ar
    ? ["الزوج","السوق","الإطار","الاتجاه","السعر","تغير 24س","الحجم 24س","التمويل","التوافق","البعد عن EMA20","البعد عن الدعم","RSI","الجودة","الأدلة الفنية"]
    : ["Pair","Market","Timeframe","Direction","Price","24h change","24h volume","Funding","Alignment","EMA20 distance","Support distance","RSI","Quality","Technical evidence"];
  if (!items.length) {
    const row = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 14; td.className = "muted";
    td.textContent = ar ? "لا توجد نتائج مطابقة للفلاتر الحالية." : "No markets match the current filters.";
    row.append(td); body.append(row);
  }
  items.forEach(item => {
    if (item.status === "failed") {
      const row = document.createElement("tr"), cell = document.createElement("td");
      cell.colSpan = 14; cell.className = "muted scanner-failure";
      const pair = document.createElement("strong");
      pair.dir = "ltr"; pair.className = "whitespace-nowrap";
      pair.textContent = String(item.symbol || item.pair || item.market || (ar ? "زوج غير محدد" : "Unknown pair"));
      const reason = document.createElement("span");
      reason.textContent = " · " + String(item.error || item.reason || item.message || (ar ? "تعذر تحليل هذا الزوج." : "Pair analysis failed."));
      cell.append(pair, reason); row.append(cell); body.append(row);
      return;
    }
    const direction = scannerDirection(item), directionText = scannerLabel(direction);
    const funding = market === "spot" ? (ar ? "غير متاح (فوري)" : "N/A (Spot)")
      : item.funding_rate == null ? "—" : (Number(item.funding_rate) * 100).toFixed(4) + "%";
    const change = Number(item.change24h);
    const changeText = Number.isFinite(change) ? (change > 0 ? "+" : "") + change.toFixed(2) + "%" : "—";
    const volume = Number(item.quote_volume_24h);
    const volumeText = Number.isFinite(volume) ? new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(volume) : "—";
    const rsiValue = item.evidence_indicators?.rsi14;
    const rsiText = rsiValue == null ? "—" : Number(rsiValue).toFixed(1) + " · " + scannerLabel(item.rsi_state || "unavailable");
    const quality = item.quality_score == null ? "—" : Math.round(Number(item.quality_score)) + "/100";
    const values = [
      item.symbol, scannerLabel(market === "spot" ? "Spot" : "Perpetual"), interval, directionText,
      format(item.price), changeText, volumeText, funding,
      item.directional_alignment_percent == null ? "—" : Math.round(Number(item.directional_alignment_percent)) + "%",
      item.ema20_distance_pct == null ? "—" : Number(item.ema20_distance_pct).toFixed(2) + "%",
      item.support_distance_pct == null ? "—" : Number(item.support_distance_pct).toFixed(2) + "%",
      rsiText, quality, radarEvidenceText(item.evidence_summary || "—")
    ];
    const row = document.createElement("tr"); row.className = "scanner-row"; row.dataset.symbol = item.symbol;
    values.forEach((value,index) => scannerMakeCell(row, labels[index], value,
      index === 3 ? (direction === "Bullish" ? "bullish" : direction === "Bearish" ? "bearish" : "") :
      index === 5 ? (change > 0 ? "positive" : change < 0 ? "negative" : "") :
      index === 12 ? "scanner-quality" : index === 13 ? "radar-evidence" : ""));
    const pairCell = row.firstElementChild; pairCell.replaceChildren();
    const pairButton = document.createElement("button");
    pairButton.type = "button"; pairButton.className = "scanner-pair-link"; pairButton.textContent = item.symbol;
    pairButton.addEventListener("click", () => scannerOpenPair(item.symbol)); pairCell.append(pairButton);
    row.addEventListener("dblclick", () => scannerOpenPair(item.symbol)); body.append(row);

    if (cards) {
      const card = document.createElement("button");
      card.type = "button"; card.className = "scanner-card"; card.addEventListener("click", () => scannerOpenPair(item.symbol));
      const head = document.createElement("span"); head.className = "scanner-card-head";
      const pair = document.createElement("strong"); pair.textContent = item.symbol;
      const score = document.createElement("b"); score.textContent = quality; head.append(pair, score);
      const sub = document.createElement("span"); sub.className = "scanner-card-sub";
      sub.textContent = directionText + " · " + format(item.price) + " · " + changeText;
      const metrics = document.createElement("span"); metrics.className = "scanner-card-metrics";
      metrics.textContent = "EMA20: " + values[9] + " · " + (ar ? "الدعم" : "Support") + ": " + values[10] + " · RSI: " + rsiText + " · " + (ar ? "التمويل" : "Funding") + ": " + funding;
      const evidence = document.createElement("span"); evidence.className = "scanner-card-evidence";
      evidence.textContent = radarEvidenceText(item.evidence_summary || "—");
      card.append(head, sub, metrics, evidence); cards.append(card);
    }
  });
  const tableView = byId("scanner-table-view");
  if (tableView) tableView.hidden = scannerView !== "table";
  if (cards) cards.hidden = scannerView !== "cards";
  document.querySelectorAll(".scanner-filter").forEach(button => button.classList.toggle("is-active", button.dataset.filter === scannerFilter));
  document.querySelectorAll(".scanner-view").forEach(button => {
    const active = button.dataset.view === scannerView;
    button.classList.toggle("is-active", active); button.setAttribute("aria-pressed", String(active));
  });
}
async function refreshScanner() {
  const button = byId("scan"), status = byId("scanner-status");
  if (!button || !status || !byId("scanner")) return;
  scannerRequestController?.abort();
  const controller = new AbortController(); scannerRequestController = controller;
  const requestId = ++scannerRequestSequence;
  const market = byId("scanner-market")?.value || "spot";
  const exchange = byId("scanner-exchange")?.value || "binance";
  const interval = byId("scanner-interval")?.value || "4h";
  const limit = byId("scanner-limit")?.value || "10";
  const snapshotIdentity = scannerSnapshotIdentity(exchange, market, interval);
  restoreScannerSnapshot(snapshotIdentity);
  setLoading(button, true, "Refreshing…");
  status.classList.remove("is-error");
  status.dataset.refreshing = "true";
  status.dataset.loaded = scannerHasValidSnapshot ? "true" : "false";
  status.textContent = currentLanguage === "ar" ? "جارٍ فحص الأزواج الأعلى سيولة من بيانات المنصة…" : "Scanning the highest-liquidity venue pairs…";
  let requestTimedOut = false;
  const requestTimeout = window.setTimeout(() => { requestTimedOut = true; controller.abort(); }, 20000);
  try {
    const q = new URLSearchParams({interval, market, limit, min_volume:"1000000", exchange, compact:"true"});
    const requestUrl = apiUrl("/api/opportunity-radar?" + q);
    let data = await fetchJson(requestUrl, { signal: controller.signal });
    if (requestId !== scannerRequestSequence) return;
    let sourceItems = Array.isArray(data.items) ? data.items : (Array.isArray(data.results) ? data.results : []);
    let validItems = sourceItems.filter(item => item && typeof item === "object" && item.status !== "failed");
    let failedRows = Array.isArray(data.failures) ? data.failures.slice() : sourceItems.filter(item => item?.status === "failed");
    const initialFailureRows = failedRows.slice();
    const retainedRows = new Map(scannerItems.filter(item => item && item.status !== "failed").map(item => [item.symbol, item]));
    validItems.forEach(item => retainedRows.set(item.symbol, item));
    // Retry only failed symbols; never clear the successful rows while retrying.
    const retrySymbols = [...new Set(failedRows.map(item => String(item.symbol || "").toUpperCase()).filter(Boolean))];
    let retrySucceeded = 0;
    if (retrySymbols.length) {
      status.textContent = currentLanguage === "ar"
        ? "نحتفظ بالصفوف السليمة؛ إعادة محاولة " + retrySymbols.length + " أزواج متعثرة فقط…"
        : "Keeping valid rows; retrying only " + retrySymbols.length + " failed pairs…";
      const retryQuery = new URLSearchParams({ interval, market, limit: String(retrySymbols.length), min_volume: "1000000", exchange, symbols: retrySymbols.join(","), compact: "true" });
      try {
        const retryData = await fetchJson(apiUrl("/api/opportunity-radar?" + retryQuery), { signal: controller.signal, forceNetwork: true });
        if (requestId !== scannerRequestSequence) return;
        const retried = Array.isArray(retryData.items) ? retryData.items.filter(item => item && item.status !== "failed") : [];
        retried.forEach(item => retainedRows.set(item.symbol, item));
        retrySucceeded = retried.length;
        failedRows = Array.isArray(retryData.failures) ? retryData.failures.slice() : [];
        data = { ...data, exchange: retryData.exchange || data.exchange, source_fallback: retryData.source_fallback || data.source_fallback };
      } catch (retryError) {
        if (controller.signal.aborted || requestId !== scannerRequestSequence) return;
        failedRows = failedRows.map(item => ({ ...item, retry_error: retryError?.message || String(retryError) }));
      }
    }
    scannerItems = [...retainedRows.values()];
    validItems = scannerItems;
    if (validItems.length) {
      scannerHasValidSnapshot = true;
      persistScannerSnapshot(snapshotIdentity, validItems);
    }
    status.dataset.loaded = "true";
    syncScannerLanguage(); renderScannerResults();
    const failed = failedRows.length || (retrySymbols.length ? Math.max(0, Number(data.failed || 0) - retrySucceeded) : Number(data.failed || 0));
    const completed = scannerItems.length;
    const failureKinds = initialFailureRows.reduce((counts, item) => {
      const errorText = String(item.error || item.retry_error || "");
      const kind = item.failure_kind || (/429|rate.?limit|too many/i.test(errorText) ? "rate_limit"
        : /timeout|timed out|deadline/i.test(errorText) ? "timeout"
        : /symbol|instrument|not found/i.test(errorText) ? "invalid_symbol" : "provider_error");
      counts[kind] = (counts[kind] || 0) + 1;
      return counts;
    }, {});
    const failureSummary = Object.entries(failureKinds).map(([kind, count]) => kind.replaceAll("_", " ") + ": " + count).join(", ");
    const failureExamples = initialFailureRows.slice(0, 2).map(item => String(item.symbol || "?") + ": " + String(item.error || item.retry_error || "provider did not return details")).join(" · ");
    const actualExchange = String(data.exchange || exchange).toUpperCase();
    const fallbackNote = data.source_fallback ? (currentLanguage === "ar" ? ` · تحويل تلقائي إلى ${actualExchange} بعد تعذر Binance` : ` · automatic fallback to ${actualExchange} after Binance unavailable`) : "";
    const failureNote = failed > 0
      ? (currentLanguage === "ar"
        ? " · بقي " + failed + " بعد إعادة المحاولة؛ أسباب الإخفاق الأولي: " + (failureSummary || "سبب غير محدد") + " · " + failureExamples
        : " · " + failed + " remain after retry; initial causes: " + (failureSummary || "provider error") + " · " + failureExamples)
      : (retrySucceeded > 0
        ? (currentLanguage === "ar"
          ? " · نجحت إعادة محاولة " + retrySucceeded + "/" + retrySymbols.length + "؛ أسباب الإخفاق الأولي: " + (failureSummary || "غير محدد") + " · " + failureExamples
          : " · retry recovered " + retrySucceeded + "/" + retrySymbols.length + "; initial causes: " + (failureSummary || "provider error") + " · " + failureExamples)
        : "");
    const emptyReason = data.empty_reason === "no_pairs_above_min_volume"
      ? (currentLanguage === "ar" ? "الأزواج النشطة موجودة، لكن لا زوج تجاوز حد حجم التداول." : "Active pairs were found, but none met the minimum quote-volume threshold.")
      : data.empty_reason === "no_eligible_usdt_pairs"
        ? (currentLanguage === "ar" ? "لم توجد أزواج USDT مؤهلة بعد استبعاد العملات المستقرة." : "No eligible USDT pairs remained after stablecoin filtering.")
        : (currentLanguage === "ar" ? "لم يعثر الفحص على نتائج صالحة." : "The scan returned no valid results.");
    const universeCount = Number(data.discovered_universe_size ?? 0);
    const eligibleCount = Number(data.eligible_universe_size ?? 0);
    const diagnostic = data.empty_reason
      ? (currentLanguage === "ar"
        ? ` · الكون: ${universeCount} · المؤهل للسيولة: ${eligibleCount} · الحد الأدنى: ${Number(data.min_volume || 0).toLocaleString("en-US")} USDT`
        : ` · Universe: ${universeCount} · liquidity-eligible: ${eligibleCount} · minimum: ${Number(data.min_volume || 0).toLocaleString("en-US")} USDT`)
      : "";
    const emptyStatus = scannerHasValidSnapshot
      ? (currentLanguage === "ar" ? "لم تصل نتائج جديدة صالحة؛ نحتفظ بآخر صفوف سليمة." : "No new valid rows; keeping the last valid scanner results.")
      : emptyReason;
    status.textContent = validItems.length
      ? (currentLanguage === "ar"
        ? `اكتمل فحص ${completed} من ${data.requested ?? limit} زوجًا · ${actualExchange} · ${market === "spot" ? "فوري" : "عقود دائمة"}${failureNote}${fallbackNote}.`
        : `${completed} of ${data.requested ?? limit} pairs analyzed · ${actualExchange} · ${market}${failureNote}${fallbackNote}.`)
      : `${emptyStatus}${diagnostic}${failureNote}${fallbackNote}.`;
    const cacheInfo = getApiCacheInfo(requestUrl);
    setDataStatusBadge(status, cacheInfo.stale ? "cached" : "live", cacheInfo.stale ? (currentLanguage === "ar" ? "لقطة محفوظة" : "CACHED") : "LIVE");
    if (data.source_fallback) setSourceFallbackBadge(status, data.requested_exchange || exchange, data.exchange || actualExchange, currentLanguage === "ar");
    else if (Number(data.universe_ticker_failures) > 0) setDataStatusBadge(status, "partial", currentLanguage === "ar" ? `بيانات جزئية · ${data.universe_ticker_failures} أزواج غير متاحة` : `PARTIAL · ${data.universe_ticker_failures} tickers unavailable`);
  } catch (error) {
    if (requestId !== scannerRequestSequence || (controller.signal.aborted && !requestTimedOut)) return;
    console.warn("Market scanner request failed:", error);
    status.classList.add("is-error");
    status.dataset.loaded = scannerHasValidSnapshot ? "true" : "false";
    const detail = error?.message || (currentLanguage === "ar" ? "سبب غير محدد" : "Unknown error");
    status.textContent = requestTimedOut
      ? (currentLanguage === "ar" ? "انتهت مهلة التحميل (20 ثانية)؛ تم إيقاف الطلب ويمكن إعادة المحاولة." : "Refresh timed out after 20 seconds; request stopped. Retry is available.")
      : scannerHasValidSnapshot
        ? (currentLanguage === "ar" ? `تعذر التحميل؛ نحتفظ بآخر الأزواج المعروضة. السبب: ${detail}` : `Refresh unavailable; keeping the last displayed pairs. Cause: ${detail}`)
        : (currentLanguage === "ar" ? `تعذر تحميل الماسح. السبب: ${detail}` : `Scanner request failed. Cause: ${detail}`);
  } finally {
    window.clearTimeout(requestTimeout);
    if (requestId === scannerRequestSequence) {
      status.dataset.refreshing = "false";
      setLoading(button, false, currentLanguage === "ar" ? "تحديث الماسح" : "Refresh scanner");
    }
  }
}
byId("scan")?.addEventListener("click", refreshScanner);
["scanner-market","scanner-exchange","scanner-interval","scanner-limit"].forEach(id => byId(id)?.addEventListener("change", refreshScanner));
byId("scanner-search")?.addEventListener("input", renderScannerResults);
document.querySelectorAll(".scanner-filter").forEach(button => button.addEventListener("click", () => { scannerFilter = button.dataset.filter || "all"; renderScannerResults(); }));
document.querySelectorAll(".scanner-view").forEach(button => button.addEventListener("click", () => { scannerView = button.dataset.view || "table"; renderScannerResults(); }));
document.querySelectorAll(".scanner-table thead th[data-sort]").forEach(header => header.addEventListener("click", () => {
  const key = header.dataset.sort;
  if (scannerSortKey === key) scannerSortDirection = scannerSortDirection === "desc" ? "asc" : "desc";
  else { scannerSortKey = key; scannerSortDirection = key === "symbol" ? "asc" : "desc"; }
  renderScannerResults();
}));
document.addEventListener("cryptoscope:language-changed", () => {
  syncScannerLanguage();
  renderScannerResults();
  syncTradePlanLivebarLanguage();
  if (latestTradePlan) {
    renderTradePlan(latestTradePlan);
    syncTradePlanTools(latestTradePlan);
  }
  // Re-localize independent funding evidence even when the Trade Plan is unavailable.
  void refreshTradePlanCrowding();
});
if (byId("scanner")) {
  syncScannerLanguage(); refreshScanner();
  window.CryptoScopeNumericPolling?.schedule("scanner-market", refreshScanner);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshScanner(); });
}

let lastValidMtfRows={},activeMtfController=null;
async function runMultiTimeframeCheck(){
 const button=byId("mtf-refresh"),root=byId("mtf-results"),status=byId("mtf-status");if(!button||!root||!status)return;
 activeMtfController?.abort();const controller=new AbortController();activeMtfController=controller;
 const symbol=byId("symbol").value.trim().toUpperCase(),market=byId("market").value,frames=["15m","1h","4h","1d"],ar=currentLanguage==="ar";
 button.disabled=true;status.textContent=ar?"جارٍ فحص أربعة أطر زمنية من شموع Binance المكتملة…":"Fetching four completed Binance candle timeframes…";
 try{
  const results=await Promise.allSettled(frames.map(tf=>{const q=new URLSearchParams({symbol:symbol,interval:tf,market:market,exchange:"binance",limit:"500",include_strategy:"false"});return fetchJson(apiUrl("/api/analyze?"+q),{signal:controller.signal});}));
  if(controller.signal.aborted||symbol!==byId("symbol").value.trim().toUpperCase()||market!==byId("market").value)return;
  const rows=[];
  results.forEach((result,i)=>{const tf=frames[i];if(result.status==="fulfilled"){const x=result.value.indicators||{},price=Number(x.price),e20=Number(x.ema20),e50=Number(x.ema50),rsi=Number(x.rsi14);if([price,e20,e50,rsi].every(Number.isFinite))lastValidMtfRows[tf]={direction:price>e20&&e20>e50?"Bullish":price<e20&&e20<e50?"Bearish":"Neutral",ema20:e20,ema50:e50,rsi:rsi};}rows.push({tf:tf,item:lastValidMtfRows[tf],fresh:result.status==="fulfilled"&&Boolean(lastValidMtfRows[tf])});});
  root.replaceChildren();
  rows.forEach(({tf,item,fresh})=>{const row=document.createElement("div");row.className="unified-evidence-item";const title=document.createElement("strong");title.textContent=tf;title.dir="ltr";const detail=document.createElement("span");if(item){const d=ar?({Bullish:"صاعد",Bearish:"هابط",Neutral:"محايد"}[item.direction]):item.direction;detail.textContent=d+" · RSI "+item.rsi.toFixed(1)+(fresh?"":(ar?" · آخر قراءة سليمة":" · last valid reading"));detail.title="EMA20 "+format(item.ema20)+" · EMA50 "+format(item.ema50);}else detail.textContent=ar?"جارٍ إعادة محاولة هذا الإطار":"Retrying this timeframe";detail.dir="ltr";detail.style.unicodeBidi="isolate";row.append(title,detail);root.append(row);});
  const valid=rows.filter(x=>x.item),bull=valid.filter(x=>x.item.direction==="Bullish").length,bear=valid.filter(x=>x.item.direction==="Bearish").length,aligned=Math.max(bull,bear),bias=bull>bear?(ar?"ميل صاعد":"Bullish bias"):bear>bull?(ar?"ميل هابط":"Bearish bias"):(ar?"توازن / حياد":"Balanced / neutral");
  status.textContent=bias+" · "+(ar?"نسبة التوافق ":"Alignment ")+aligned+"/4 · "+(ar?"قراءات صالحة ":"valid readings ")+valid.length+"/4 · Binance";status.dataset.hasResult="true";
 }catch(e){if(e?.name!=="AbortError")console.warn("MTF refresh failed; keeping last valid readings:",e);}
 finally{if(activeMtfController===controller){activeMtfController=null;button.disabled=false;}}
}
byId("mtf-refresh")?.addEventListener("click",runMultiTimeframeCheck);




function restoreSignalAnalysisContext(){
  if(!byId("unified-intelligence")) return;
  try {
    const saved=JSON.parse(localStorage.getItem("cryptoscope-last-analysis-context")||"{}")||{};
    if(saved.symbol&&/^[A-Z0-9]{3,20}$/.test(saved.symbol)&&byId("symbol")){
      if(![...byId("symbol").options].some(option=>option.value===saved.symbol)){
        const option=document.createElement("option");option.value=saved.symbol;option.textContent=saved.symbol;byId("symbol").add(option);
      }
      byId("symbol").value=saved.symbol;
    }
    ["interval","market"].forEach(key=>{if(saved[key]&&byId(key))byId(key).value=saved[key];});
    if(byId("exchange"))byId("exchange").value="binance";
  } catch {}
}
restoreSignalAnalysisContext();
if (byId("trade-plan")) startTradePlanAutoRefresh();
if (byId("market-confluence-panel")) loadMarketCompatibility();
