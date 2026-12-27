let lastBreadthUpdatedAt = null;
let breadthRequestId = 0, breadthController = null;
let marketIntelController = null;

async function loadMarketBreadth() {
  const status = byId("breadth-status");
  if (!status) return;
  breadthController?.abort();
  const controller = new AbortController(); breadthController = controller;
  const requestId = ++breadthRequestId;
  const query = new URLSearchParams({ market: byId("market").value, exchange: byId("exchange").value });
  const requestUrl = apiUrl(`/api/market-intelligence?${query}`);
  const cachedBefore = getApiCacheInfo(requestUrl);
  status.textContent = cachedBefore.cached
    ? (currentLanguage === "ar" ? "عرض آخر لقطة محفوظة؛ جارٍ التحقق من التحديث…" : "Showing cached snapshot; checking for updates…")
    : (currentLanguage === "ar" ? "جارٍ حساب اتساع السوق من بيانات المنصة…" : "Calculating breadth from venue market data…");
  try {
    const data = await fetchJson(requestUrl, { signal: controller.signal });
    if (requestId !== breadthRequestId) return;
    setLtrMetricValue(byId("breadth-advancing"), format(data.advancing), "advancing", "__singleton__");
    setLtrMetricValue(byId("breadth-declining"), format(data.declining), "declining", "__singleton__");
    setLtrMetricValue(byId("breadth-average"), `${Number(data.averageChange24h).toFixed(2)}%`, "averageChange24h", "__singleton__");
    byId("breadth-average").className = Number(data.averageChange24h) >= 0 ? "positive" : "negative";
    setLtrMetricValue(byId("breadth-volume"), globalVolumeFormat.format(Number(data.totalQuoteVolume24h || 0)), "totalQuoteVolume24h", "__singleton__");
    const breadthRoot = byId("market-intelligence");
    if (breadthRoot) {
      breadthRoot.dataset.numericKey = "__singleton__";
      breadthRoot.dataset.numericPollUrl = requestUrl;
      window.CryptoScopeNumericPolling?.stop(breadthRoot);
      window.CryptoScopeNumericPolling?.register(breadthRoot);
    }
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
    const breadthCache = getApiCacheInfo(requestUrl);
    setDataStatusBadge(status, breadthCache.stale ? "cached" : "live", breadthCache.stale ? (currentLanguage === "ar" ? "لقطة محفوظة" : "CACHED") : "LIVE");
    if (data.source_fallback) setSourceFallbackBadge(status, data.requested_exchange || query.get("exchange"), data.exchange, currentLanguage === "ar");
    else {
      const coreDataLoaded = Number(data.universeSize) > 0 &&
        [data.advancing, data.declining, data.averageChange24h, data.totalQuoteVolume24h]
          .every(value => value !== null && value !== undefined && Number.isFinite(Number(value)));
      if (data.partial && !coreDataLoaded) {
        setDataStatusBadge(status, "partial", currentLanguage === "ar" ? `بيانات جزئية · ${data.missingTickerCount || 0} غير متاحة` : `PARTIAL · ${data.missingTickerCount || 0} tickers missing`);
      }
    }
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

function setLtrMetricValue(node, value, pollField = null, pollSymbol = null, multiplier = null) {
  if (!node) return;
  let span = pollField ? node.querySelector('bdi[data-poll-field="' + pollField + '"]') : null;
  if (!span) {
    span = document.createElement(pollField ? "bdi" : "span");
    span.dir = "ltr";
    span.className = "whitespace-nowrap";
    span.style.whiteSpace = "nowrap";
    if (pollField) {
      span.dataset.pollSymbol = pollSymbol || "";
      span.dataset.pollField = pollField;
      if (pollField === "averageChange24h") { span.dataset.decimals = "2"; span.dataset.suffix = "%"; }
      if (pollField === "fundingRate") { span.dataset.decimals = "4"; span.dataset.suffix = "%"; }
      if (pollField === "openInterest") span.dataset.decimals = "2";
      if (multiplier != null) span.dataset.multiplier = String(multiplier);
    }
    node.replaceChildren(span);
  }
  const raw = value == null || value === "" ? "—" : String(value);
  span.textContent = pollField === "averageChange24h" ? raw.replace(/%$/, "") : pollField === "fundingRate" ? (Number(raw) * 100).toFixed(4) : raw;
}
function setOrderBookMetric(id, fullText, pollField = null, pollSymbol = null) {
  const node = byId(id);
  if (!node) return;
  const text = String(fullText ?? "—");
  const split = text.indexOf(":");
  if (split < 0) { setLtrMetricValue(node, text, pollField, pollSymbol); return; }
  const existing = pollField ? node.querySelector('bdi[data-poll-field="' + pollField + '"]') : null;
  const numericText = text.slice(split + 1).trim() || "—";
  if (existing) { existing.textContent = numericText; return; }
  const label = document.createTextNode(text.slice(0, split + 1) + " ");
  const value = document.createElement(pollField ? "bdi" : "span");
  value.dir = "ltr";
  value.className = "whitespace-nowrap";
  value.style.whiteSpace = "nowrap";
  if (pollField) { value.dataset.pollSymbol = pollSymbol || ""; value.dataset.pollField = pollField; }
  value.textContent = numericText;
  node.replaceChildren(label, value);
}
function appendLtrTokens(node, text) {
  const parts = String(text ?? "").split(/(\d[\d,]*(?:\.\d+)?(?:%|[a-zA-Z]{1,6})?)/g);
  parts.forEach(part => {
    if (/^\d[\d,]*(?:\.\d+)?(?:%|[a-zA-Z]{1,6})?$/.test(part)) {
      const value = document.createElement("bdi");
      value.dir = "ltr"; value.className = "whitespace-nowrap"; value.style.unicodeBidi = "isolate";
      value.textContent = part; node.append(value);
    } else if (part) node.append(document.createTextNode(part));
  });
}
function setStatusTime(node, before, time, after = "") {
  if (!node) return;
  node.replaceChildren();
  appendLtrTokens(node, before);
  if (time) {
    const value = document.createElement("bdi");
    value.dir = "ltr"; value.className = "whitespace-nowrap";
    value.style.whiteSpace = "nowrap"; value.style.unicodeBidi = "isolate";
    value.textContent = time; node.append(value);
  }
  appendLtrTokens(node, after);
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
      ? (ar ? "القيمة الاسمية بالدولار" : "USD notional") : cachedDerivatives.openInterestUnit;
    byId("open-interest-unit").dir = "auto";
    setLtrMetricValue(byId("mark-price"), cachedDerivatives.markPrice);
    setLtrMetricValue(byId("index-price"), cachedDerivatives.indexPrice);
    const cachedTime = new Date(cachedDerivatives.updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setStatusTime(derivativesStatus, `${symbol} · ${cachedDerivatives.sourceExchange || exchange} · ${ar ? "آخر قراءة محفوظة " : "Cached reading "}`, cachedTime);
    setDataStatusBadge(derivativesStatus, "cached", ar ? "لقطة محفوظة" : "CACHED");
    if (cachedDerivatives.sourceFallback) setSourceFallbackBadge(derivativesStatus, cachedDerivatives.requestedExchange, cachedDerivatives.sourceExchange, ar);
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
    const cachedBookTime = new Date(cachedBook.updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setStatusTime(bookStatus, `${symbol} · ${cachedBook.sourceExchange || exchange} · ${ar ? "آخر قراءة محفوظة " : "Cached reading "}`, cachedBookTime);
    setDataStatusBadge(bookStatus, "cached", ar ? "لقطة محفوظة" : "CACHED");
    if (cachedBook.sourceFallback) setSourceFallbackBadge(bookStatus, cachedBook.requestedExchange, cachedBook.sourceExchange, ar);
  } else {
    ["book-spread", "bid-depth", "ask-depth", "book-imbalance"].forEach(id => { byId(id).textContent = "—"; });
    byId("bid-depth-bar").style.width = "50%";
    byId("ask-depth-bar").style.width = "50%";
    byId("bid-depth-bar").parentElement.dataset.bias = "neutral";
  }

  // Perpetual derivatives are independent of the chart's Spot/Futures selector.
  // Always request the derivatives feed; the selector only controls the order book.
  if (!cachedDerivatives) derivativesStatus.textContent = ar ? "جارٍ تحميل بيانات المشتقات…" : "Loading live derivatives data…";
  const refreshDerivatives = async () => {
  try {
    const derivativesUrl = apiUrl(`/api/derivatives?${new URLSearchParams({ symbol, exchange })}`);
    const data = await fetchJson(derivativesUrl, { signal: controller.signal });
    if (requestId !== derivativesRequestSequence) return;
    const fundingRate = data.fundingRate == null ? null : Number(data.fundingRate);
    const openInterest = data.openInterest == null ? null : Number(data.openInterest);
    setLtrMetricValue(byId("funding-rate"), Number.isFinite(fundingRate) ? fundingRate : null, "fundingRate", symbol, 100);
    byId("funding-rate").className = Number.isFinite(fundingRate) ? (fundingRate >= 0 ? "positive" : "negative") : "";
    renderFundingNext(byId("funding-next"), data.nextFundingTime, ar);
    setLtrMetricValue(byId("open-interest"), Number.isFinite(openInterest) ? new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(openInterest) : null, "openInterest", symbol);
    const derivativesRoot = byId("derivatives");
    if (derivativesRoot) {
      derivativesRoot.dataset.numericKey = "symbol";
      derivativesRoot.dataset.numericPollUrl = derivativesUrl;
      window.CryptoScopeNumericPolling?.stop(derivativesRoot);
      window.CryptoScopeNumericPolling?.register(derivativesRoot);
    }
    const rawOpenInterestUnit = String(data.openInterestUnit || "");
    byId("open-interest-unit").textContent = /^USD\s+notional$/i.test(rawOpenInterestUnit)
      ? (ar ? "القيمة الاسمية بالدولار" : "USD notional")
      : (rawOpenInterestUnit || (ar ? "وحدة المنصة" : "Venue-native units"));
    byId("open-interest-unit").dir = "auto";
    setLtrMetricValue(byId("mark-price"), data.markPrice == null || !Number.isFinite(Number(data.markPrice)) ? null : format(data.markPrice), "markPrice", symbol);
    if (data.indexPrice == null || !Number.isFinite(Number(data.indexPrice))) byId("index-price").textContent = ar ? "سعر المؤشر غير متاح من هذه المنصة" : "Index price unavailable on this venue";
    else setOrderBookMetric("index-price", `${ar ? "المؤشر" : "Index"}: ${format(data.indexPrice)}`, "indexPrice", symbol);
    const derivativesUpdatedAt = Date.now();
    derivativesSnapshots.set(derivativesKey, {
      fundingRate: byId("funding-rate").textContent,
      fundingClass: byId("funding-rate").className,
      fundingTimestamp: data.nextFundingTime ? Number(data.nextFundingTime) : null,
      openInterest: byId("open-interest").textContent,
      markPrice: byId("mark-price").textContent,
      indexPrice: byId("index-price").textContent,
      updatedAt: getApiCacheInfo(derivativesUrl).storedAt || derivativesUpdatedAt,
      sourceExchange: data.exchange || exchange,
      requestedExchange: data.requested_exchange || exchange,
      sourceFallback: data.source_fallback || null,
      openInterestUnit: byId("open-interest-unit").textContent
    });
    const derivativesCacheInfo = getApiCacheInfo(derivativesUrl);
    const derivativesTime = new Date(derivativesCacheInfo.storedAt || derivativesUpdatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const fallbackNote = data.source_fallback ? (ar ? ` · مصدر احتياطي ${data.exchange.toUpperCase()} بعد تعذر OKX` : ` · ${data.exchange.toUpperCase()} fallback after OKX unavailable`) : "";
    derivativesStatus.dir = ar ? "rtl" : "ltr"; derivativesStatus.style.unicodeBidi = "plaintext";
    setStatusTime(derivativesStatus,
      `${data.symbol} · ${data.exchange.toUpperCase()} · ${ar ? "بيانات العقود الدائمة العامة" : "Public perpetual-contract data"} · ${ar ? "آخر تحديث" : "Last update"} `,
      derivativesTime, ` · TTL 60s${fallbackNote}`);
    setDataStatusBadge(derivativesStatus, derivativesCacheInfo.stale ? "cached" : "live", derivativesCacheInfo.stale ? (ar ? "لقطة محفوظة" : "CACHED") : "LIVE");
    if (data.source_fallback) setSourceFallbackBadge(derivativesStatus, data.requested_exchange || exchange, data.exchange, ar);
  } catch (error) {
    if (requestId !== derivativesRequestSequence) return;
    console.warn("Derivatives feed unavailable:", error);
    const derivativesTime = derivativesSnapshots.has(derivativesKey) ? new Date(derivativesSnapshots.get(derivativesKey).updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null;
    if (derivativesTime) setStatusTime(derivativesStatus, ar ? "تعذر التحديث؛ آخر قراءة محفوظة " : "Refresh failed; retaining last snapshot from ", derivativesTime);
    else derivativesStatus.textContent = ar ? "بيانات المشتقات غير متاحة لهذا الزوج على هذه المنصة حاليًا." : "Derivatives data is currently unavailable for this pair on this exchange.";
    // Preserve the last displayed values during a temporary feed failure.
  }
  };
  const refreshOrderBook = async () => {
  try {
    const bookUrl = apiUrl(`/api/order-book?${new URLSearchParams({ symbol, market, exchange, limit: "20" })}`);
    const data = await fetchJson(bookUrl, { signal: controller.signal });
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
      updatedAt: getApiCacheInfo(bookUrl).storedAt || orderBookUpdatedAt,
      sourceExchange: data.exchange || exchange,
      requestedExchange: data.requested_exchange || exchange,
      sourceFallback: data.source_fallback || null
    });
    const bookCacheInfo = getApiCacheInfo(bookUrl);
    const bookTime = new Date(bookCacheInfo.storedAt || orderBookUpdatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const bookFallback = data.source_fallback ? (ar ? ` · تم التحويل إلى ${data.exchange.toUpperCase()} بعد تعذر توثيق عمق OKX` : ` · switched to ${data.exchange.toUpperCase()} because OKX depth was unavailable or unverified`) : "";
    bookStatus.dir = ar ? "rtl" : "ltr"; bookStatus.style.unicodeBidi = "plaintext";
    setStatusTime(bookStatus,
      `${data.symbol} · ${data.exchange.toUpperCase()} · ${data.levels} ${ar ? "مستوى لكل جانب" : "levels per side"} · ±1% ${ar ? "حول السعر المتوسط" : "from mid-price"} · ${ar ? "تنعيم EMA قصير" : "short EMA smoothing"} · ${ar ? "آخر تحديث" : "Last update"} `,
      bookTime, ` · TTL 15s${bookFallback}`);
    setDataStatusBadge(bookStatus, bookCacheInfo.stale ? "cached" : "live", bookCacheInfo.stale ? (ar ? "لقطة محفوظة" : "CACHED") : "LIVE");
    if (data.source_fallback) setSourceFallbackBadge(bookStatus, data.requested_exchange || exchange, data.exchange, ar);
  } catch (error) {
    if (requestId !== derivativesRequestSequence || controller.signal.aborted) return;
    console.warn("Order-book feed unavailable:", error);
    const bookTime = orderBookSnapshots.has(bookKey) ? new Date(orderBookSnapshots.get(bookKey).updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null;
    if (bookTime) setStatusTime(bookStatus, ar ? "تعذر التحديث؛ آخر قراءة محفوظة " : "Refresh failed; retaining last snapshot from ", bookTime);
    else bookStatus.textContent = ar ? "بيانات دفتر الأوامر غير متاحة حاليًا لهذا الزوج والسوق." : "Order-book data is currently unavailable for this pair and market.";
    // Keep the last valid order-book snapshot visible during temporary feed failures.
  }
  };
  await Promise.allSettled([refreshDerivatives(), refreshOrderBook()]);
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

