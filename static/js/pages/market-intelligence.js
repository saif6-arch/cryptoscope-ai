let lastBreadthUpdatedAt = null;
let breadthRequestId = 0, breadthController = null;
let marketIntelController = null;

async function loadMarketBreadth() {
  const status = byId("breadth-status");
  if (!status) return;
  breadthController?.abort();
  const controller = new AbortController(); breadthController = controller;
  const requestId = ++breadthRequestId;
  status.textContent = currentLanguage === "ar" ? "جارٍ حساب اتساع السوق من بيانات المنصة…" : "Calculating breadth from venue market data…";
  const query = new URLSearchParams({ market: byId("market").value, exchange: byId("exchange").value });
  try {
    const data = await fetchJson(apiUrl(`/api/market-intelligence?${query}`), { signal: controller.signal });
    if (requestId !== breadthRequestId) return;
    setLtrMetricValue(byId("breadth-advancing"), format(data.advancing));
    setLtrMetricValue(byId("breadth-declining"), format(data.declining));
    setLtrMetricValue(byId("breadth-average"), `${Number(data.averageChange24h).toFixed(2)}%`);
    byId("breadth-average").className = Number(data.averageChange24h) >= 0 ? "positive" : "negative";
    setLtrMetricValue(byId("breadth-volume"), globalVolumeFormat.format(Number(data.totalQuoteVolume24h || 0)));
    const renderList = (id, rows) => {
      const root = byId(id);
      root.replaceChildren();
      rows.forEach((item) => {
        const row = document.createElement("div");
        row.className = "breadth-row";
        const symbol = document.createElement("strong");
        symbol.textContent = item.symbol;
        const change = document.createElement("span");
        change.className = Number(item.change24h) >= 0 ? "positive" : "negative";
        change.dir = "ltr"; change.className += " whitespace-nowrap"; change.style.whiteSpace = "nowrap"; change.textContent = `${Number(item.change24h) > 0 ? "+" : ""}${Number(item.change24h).toFixed(2)}%`;
        row.append(symbol, change);
        root.append(row);
      });
    };
    renderList("breadth-leaders", data.leaders || []);
    renderList("breadth-laggards", data.laggards || []);
    lastBreadthUpdatedAt = Date.now();
    const breadthTime = new Date(lastBreadthUpdatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const fallbackNote = data.source_fallback ? (currentLanguage === "ar" ? ` · مصدر احتياطي ${data.exchange.toUpperCase()} بعد تعذر OKX` : ` · ${data.exchange.toUpperCase()} fallback after OKX unavailable`) : "";
    status.dir = currentLanguage === "ar" ? "rtl" : "ltr";
    setStatusTime(status,
      currentLanguage === "ar"
        ? `${Number(data.universeSize).toLocaleString("en-US")} زوج USDT نشط · ${data.exchange.toUpperCase()} · ${byId("market").value === "spot" ? "فوري" : "عقود آجلة"} · آخر تحديث `
        : `${data.universeSize} active USDT pairs · ${data.exchange.toUpperCase()} ${data.market.toUpperCase()} · Last update `,
      breadthTime, ` · TTL 60s${fallbackNote}`);
    byId("breadth-method").textContent = currentLanguage === "ar"
      ? "المتوسط متساوي الأوزان للأزواج النشطة المقومة بـ USDT على المنصة المختارة؛ لا يمثل السوق العالمي بالكامل."
      : data.method;
  } catch (error) {
    if (requestId !== breadthRequestId || controller.signal.aborted) return;
    const breadthTime = lastBreadthUpdatedAt ? new Date(lastBreadthUpdatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null;
    if (breadthTime) setStatusTime(status, currentLanguage === "ar" ? "تعذر التحديث؛ آخر بيانات محفوظة " : "Refresh failed; retaining last data from ", breadthTime);
    else status.textContent = error.message || (currentLanguage === "ar" ? "بيانات اتساع السوق غير متاحة." : "Market breadth unavailable.");
  }
}

const derivativesSnapshots = new Map();
const orderBookSnapshots = new Map();
const orderBookImbalanceHistory = new Map();
const ORDER_BOOK_SMOOTHING_SNAPSHOTS = 5;

function renderFundingNext(node, timestamp, ar) {
  if (!node) return;
  node.replaceChildren(); node.dir = ar ? "rtl" : "ltr"; node.style.unicodeBidi = "plaintext";
  if (!timestamp) { node.textContent = ar ? "موعد التمويل غير متاح" : "Funding time unavailable"; return; }
  const label = document.createElement("span"); label.textContent = ar ? "التمويل القادم" : "Next funding";
  const value = document.createElement("bdi"); value.dir = "ltr"; value.style.unicodeBidi = "isolate";
  value.textContent = new Date(Number(timestamp)).toLocaleString("en-US");
  value.className = "whitespace-nowrap"; node.append(label, document.createTextNode(": "), value);
}

function setLtrMetricValue(node, value) {
  if (!node) return;
  const span = document.createElement("span");
  span.dir = "ltr";
  span.className = "whitespace-nowrap";
  span.style.whiteSpace = "nowrap";
  span.textContent = value == null || value === "" ? "—" : String(value);
  node.replaceChildren(span);
}
function setOrderBookMetric(id, fullText) {
  const node = byId(id);
  if (!node) return;
  const text = String(fullText ?? "—");
  const split = text.indexOf(":");
  if (split < 0) { setLtrMetricValue(node, text); return; }
  const label = document.createTextNode(text.slice(0, split + 1) + " ");
  const value = document.createElement("span");
  value.dir = "ltr";
  value.className = "whitespace-nowrap";
  value.style.whiteSpace = "nowrap";
  value.textContent = text.slice(split + 1).trim() || "—";
  node.replaceChildren(label, value);
}
function setStatusTime(node, before, time, after = "") {
  if (!node) return;
  node.replaceChildren();
  const leadingCount = String(before).match(/^(\d[\d,]*)(.*)$/);
  if (leadingCount) { const count=document.createElement("bdi"); count.dir="ltr"; count.className="whitespace-nowrap"; count.textContent=leadingCount[1]; node.append(count,document.createTextNode(leadingCount[2])); }
  else node.append(document.createTextNode(before));
  if (time) {
    const value = document.createElement("bdi");
    value.dir = "ltr";
    value.className = "whitespace-nowrap";
    value.style.whiteSpace = "nowrap";
    value.style.unicodeBidi = "isolate";
    value.textContent = time;
    node.append(value);
  }
  node.append(document.createTextNode(after));
}

async function loadDerivativesAndBook() {
  const symbol = byId("symbol").value.trim().toUpperCase();
  const exchange = byId("exchange").value;
  const market = byId("market").value;
  const derivativesStatus = byId("derivatives-status");
  const bookStatus = byId("orderbook-status");
  const ar = currentLanguage === "ar";
  ["funding-rate", "open-interest", "mark-price", "index-price"].forEach(id => { const node = byId(id); if (node) { node.dir = "ltr"; node.style.unicodeBidi = "isolate"; } });
  marketIntelController?.abort();
  const controller = new AbortController(); marketIntelController = controller;
  const requestId = ++derivativesRequestSequence;
  const derivativesKey = `${exchange}:${symbol}`;
  const bookKey = `${exchange}:${market}:${symbol}`;
  const cachedDerivatives = derivativesSnapshots.get(derivativesKey);
  const cachedBook = orderBookSnapshots.get(bookKey);

  // Never carry values across a symbol, exchange, or market switch.
  if (cachedDerivatives) {
    setLtrMetricValue(byId("funding-rate"), cachedDerivatives.fundingRate);
    byId("funding-rate").className = cachedDerivatives.fundingClass;
    renderFundingNext(byId("funding-next"), cachedDerivatives.fundingTimestamp, ar);
    setLtrMetricValue(byId("open-interest"), cachedDerivatives.openInterest);
    byId("open-interest-unit").textContent = /^USD\s+notional$/i.test(String(cachedDerivatives.openInterestUnit || ""))
      ? (ar ? "القيمة الاسمية" : "Notional value") : cachedDerivatives.openInterestUnit;
    byId("open-interest-unit").dir = "auto";
    setLtrMetricValue(byId("mark-price"), cachedDerivatives.markPrice);
    setLtrMetricValue(byId("index-price"), cachedDerivatives.indexPrice);
  } else {
    ["funding-rate", "funding-next", "open-interest", "open-interest-unit", "mark-price", "index-price"].forEach(id => { byId(id).textContent = "—"; });
    byId("funding-rate").className = "";
  }
  if (cachedBook) {
    setOrderBookMetric("book-spread", cachedBook.spread);
    setOrderBookMetric("bid-depth", cachedBook.bidDepth);
    setOrderBookMetric("ask-depth", cachedBook.askDepth);
    setOrderBookMetric("book-imbalance", cachedBook.imbalanceText);
    byId("bid-depth-bar").style.width = `${cachedBook.bidShare}%`;
    byId("ask-depth-bar").style.width = `${100 - cachedBook.bidShare}%`;
    byId("bid-depth-bar").parentElement.dataset.bias = cachedBook.bias;
  } else {
    ["book-spread", "bid-depth", "ask-depth", "book-imbalance"].forEach(id => { byId(id).textContent = "—"; });
    byId("bid-depth-bar").style.width = "50%";
    byId("ask-depth-bar").style.width = "50%";
    byId("bid-depth-bar").parentElement.dataset.bias = "neutral";
  }

  // Perpetual derivatives are independent of the chart's Spot/Futures selector.
  // Always request the derivatives feed; the selector only controls the order book.
  const shouldRefreshDerivatives = !cachedDerivatives || Date.now() - cachedDerivatives.updatedAt >= 60_000;
  if (shouldRefreshDerivatives) derivativesStatus.textContent = ar ? "جارٍ تحميل بيانات المشتقات…" : "Loading live derivatives data…";
  if (shouldRefreshDerivatives) try {
    const data = await fetchJson(apiUrl(`/api/derivatives?${new URLSearchParams({ symbol, exchange })}`), { signal: controller.signal });
    if (requestId !== derivativesRequestSequence) return;
    const fundingRate = data.fundingRate == null ? null : Number(data.fundingRate);
    const openInterest = data.openInterest == null ? null : Number(data.openInterest);
    setLtrMetricValue(byId("funding-rate"), Number.isFinite(fundingRate) ? `${(fundingRate * 100).toFixed(4)}%` : "—");
    byId("funding-rate").className = Number.isFinite(fundingRate) ? (fundingRate >= 0 ? "positive" : "negative") : "";
    renderFundingNext(byId("funding-next"), data.nextFundingTime, ar);
    setLtrMetricValue(byId("open-interest"), Number.isFinite(openInterest) ? new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(openInterest) : "—");
    const rawOpenInterestUnit = String(data.openInterestUnit || "");
    byId("open-interest-unit").textContent = /^USD\s+notional$/i.test(rawOpenInterestUnit)
      ? (ar ? "القيمة الاسمية" : "Notional value")
      : (rawOpenInterestUnit || (ar ? "وحدة المنصة" : "Venue-native units"));
    byId("open-interest-unit").dir = "auto";
    setLtrMetricValue(byId("mark-price"), data.markPrice == null || !Number.isFinite(Number(data.markPrice)) ? "—" : format(data.markPrice));
    if (data.indexPrice == null || !Number.isFinite(Number(data.indexPrice))) byId("index-price").textContent = ar ? "سعر المؤشر غير متاح من هذه المنصة" : "Index price unavailable on this venue";
    else setOrderBookMetric("index-price", `${ar ? "المؤشر" : "Index"}: ${format(data.indexPrice)}`);
    const derivativesUpdatedAt = Date.now();
    derivativesSnapshots.set(derivativesKey, {
      fundingRate: byId("funding-rate").textContent,
      fundingClass: byId("funding-rate").className,
      fundingTimestamp: data.nextFundingTime ? Number(data.nextFundingTime) : null,
      openInterest: byId("open-interest").textContent,
      openInterestUnit: byId("open-interest-unit").textContent,
      markPrice: byId("mark-price").textContent,
      indexPrice: byId("index-price").textContent,
      updatedAt: derivativesUpdatedAt
    });
    const derivativesTime = new Date(derivativesUpdatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const fallbackNote = data.source_fallback ? (ar ? ` · مصدر احتياطي ${data.exchange.toUpperCase()} بعد تعذر OKX` : ` · ${data.exchange.toUpperCase()} fallback after OKX unavailable`) : "";
    derivativesStatus.dir = ar ? "rtl" : "ltr"; derivativesStatus.style.unicodeBidi = "plaintext";
    setStatusTime(derivativesStatus,
      `${data.symbol} · ${data.exchange.toUpperCase()} · ${ar ? "بيانات العقود الدائمة العامة" : "Public perpetual-contract data"} · ${ar ? "آخر تحديث" : "Last update"} `,
      derivativesTime, ` · TTL 60s${fallbackNote}`);
  } catch (error) {
    if (requestId !== derivativesRequestSequence) return;
    console.warn("Derivatives feed unavailable:", error);
    const derivativesTime = derivativesSnapshots.has(derivativesKey) ? new Date(derivativesSnapshots.get(derivativesKey).updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null;
    if (derivativesTime) setStatusTime(derivativesStatus, ar ? "تعذر التحديث؛ آخر قراءة محفوظة " : "Refresh failed; retaining last snapshot from ", derivativesTime);
    else derivativesStatus.textContent = ar ? "بيانات المشتقات غير متاحة لهذا الزوج على هذه المنصة حاليًا." : "Derivatives data is currently unavailable for this pair on this exchange.";
    // Preserve the last displayed values during a temporary feed failure.
  }

  try {
    const data = await fetchJson(apiUrl(`/api/order-book?${new URLSearchParams({ symbol, market, exchange, limit: "20" })}`), { signal: controller.signal });
    if (requestId !== derivativesRequestSequence) return;
    setOrderBookMetric("book-spread", `${ar ? "الفارق" : "Spread"}: ${format(data.spread)} (${Number(data.spreadBps || 0).toFixed(2)} bps)`);
    setOrderBookMetric("bid-depth", `${ar ? "عمق الشراء" : "Bid depth"}: ${globalVolumeFormat.format(data.bidDepthQuote)}`);
    setOrderBookMetric("ask-depth", `${ar ? "عمق البيع" : "Ask depth"}: ${globalVolumeFormat.format(data.askDepthQuote)}`);
    const rawImbalance = Number(data.imbalance);
    const history = orderBookImbalanceHistory.get(bookKey) || [];
    if (Number.isFinite(rawImbalance)) {
      const previousEma = history.length ? history[history.length - 1] : rawImbalance;
      history.push(0.45 * rawImbalance + 0.55 * previousEma);
      if (history.length > ORDER_BOOK_SMOOTHING_SNAPSHOTS) history.shift();
      orderBookImbalanceHistory.set(bookKey, history);
    }
    const imbalance = history.length ? history[history.length - 1] : 0;
    const depthTrack = byId("bid-depth-bar").parentElement;
    depthTrack.dataset.bias = imbalance > 0.02 ? "positive" : imbalance < -0.02 ? "negative" : "neutral";
    setOrderBookMetric("book-imbalance", `${ar ? "اختلال التوازن" : "Imbalance"}: ${(imbalance * 100).toFixed(1)}%`);
    const bidShare = data.bidDepthQuote + data.askDepthQuote > 0 ? data.bidDepthQuote / (data.bidDepthQuote + data.askDepthQuote) * 100 : 50;
    byId("bid-depth-bar").style.width = `${bidShare}%`;
    byId("ask-depth-bar").style.width = `${100 - bidShare}%`;
    const orderBookUpdatedAt = Date.now();
    orderBookSnapshots.set(bookKey, {
      spread: byId("book-spread").textContent,
      bidDepth: byId("bid-depth").textContent,
      askDepth: byId("ask-depth").textContent,
      imbalanceText: byId("book-imbalance").textContent,
      bidShare,
      bias: depthTrack.dataset.bias,
      updatedAt: orderBookUpdatedAt
    });
    const bookTime = new Date(orderBookUpdatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const bookFallback = data.source_fallback ? (ar ? ` · تم التحويل إلى ${data.exchange.toUpperCase()} بعد تعذر توثيق عمق OKX` : ` · switched to ${data.exchange.toUpperCase()} because OKX depth was unavailable or unverified`) : "";
    bookStatus.dir = ar ? "rtl" : "ltr"; bookStatus.style.unicodeBidi = "plaintext";
    setStatusTime(bookStatus,
      `${data.symbol} · ${data.exchange.toUpperCase()} · ${data.levels} ${ar ? "مستوى لكل جانب" : "levels per side"} · ±1% ${ar ? "حول السعر المتوسط" : "from mid-price"} · ${ar ? "تنعيم EMA قصير" : "short EMA smoothing"} · ${ar ? "آخر تحديث" : "Last update"} `,
      bookTime, ` · TTL 15s${bookFallback}`);
  } catch (error) {
    if (requestId !== derivativesRequestSequence || controller.signal.aborted) return;
    console.warn("Order-book feed unavailable:", error);
    const bookTime = orderBookSnapshots.has(bookKey) ? new Date(orderBookSnapshots.get(bookKey).updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null;
    if (bookTime) setStatusTime(bookStatus, ar ? "تعذر التحديث؛ آخر قراءة محفوظة " : "Refresh failed; retaining last snapshot from ", bookTime);
    else bookStatus.textContent = ar ? "بيانات دفتر الأوامر غير متاحة حاليًا لهذا الزوج والسوق." : "Order-book data is currently unavailable for this pair and market.";
    // Keep the last valid order-book snapshot visible during temporary feed failures.
  }
}

byId("breadth-refresh")?.addEventListener("click", loadMarketBreadth);
byId("derivatives-refresh")?.addEventListener("click", loadDerivativesAndBook);
if (byId("breadth-status")) {
  loadMarketBreadth();
  ["exchange", "market"].forEach(id => byId(id)?.addEventListener("change", loadMarketBreadth));
  window.setInterval(() => { if (document.visibilityState === "visible") loadMarketBreadth(); }, 60_000);
}
if (byId("derivatives-status")) {
  loadDerivativesAndBook();
  window.setInterval(() => { if (document.visibilityState === "visible") loadDerivativesAndBook(); }, 15_000);
  ["symbol", "exchange", "market"].forEach(id => byId(id)?.addEventListener("change", loadDerivativesAndBook));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { loadMarketBreadth(); loadDerivativesAndBook(); } });
}

