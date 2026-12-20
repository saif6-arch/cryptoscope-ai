async function loadMarketBreadth() {
  const status = byId("breadth-status");
  if (!status) return;
  status.textContent = currentLanguage === "ar" ? "جارٍ حساب اتساع السوق من بيانات المنصة…" : "Calculating breadth from venue market data…";
  const query = new URLSearchParams({ market: byId("market").value, exchange: byId("exchange").value });
  try {
    const data = await fetchJson(apiUrl(`/api/market-intelligence?${query}`));
    setLtrText(byId("breadth-advancing"), format(data.advancing));
    setLtrText(byId("breadth-declining"), format(data.declining));
    setLtrText(byId("breadth-average"), `${Number(data.averageChange24h).toFixed(2)}%`);
    byId("breadth-average").className = Number(data.averageChange24h) > 0 ? "positive numeric-ltr" : Number(data.averageChange24h) < 0 ? "negative numeric-ltr" : "neutral numeric-ltr";
    setLtrText(byId("breadth-volume"), globalVolumeFormat.format(Number(data.totalQuoteVolume24h || 0)));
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
        change.textContent = `${Number(item.change24h) > 0 ? "+" : ""}${Number(item.change24h).toFixed(2)}%`;
        change.dir = "ltr"; change.classList.add("numeric-ltr");
        change.dir = "ltr"; change.classList.add("numeric-ltr");
        row.append(symbol, change);
        root.append(row);
      });
    };
    renderList("breadth-leaders", data.leaders || []);
    renderList("breadth-laggards", data.laggards || []);
    status.textContent = currentLanguage === "ar"
      ? `${Number(data.universeSize).toLocaleString("en-US")} زوج USDT نشط · ${data.exchange.toUpperCase()} · ${byId("market").value === "spot" ? "فوري" : "عقود آجلة"} · بيانات 24 ساعة`
      : `${data.universeSize} active USDT pairs · ${data.exchange.toUpperCase()} ${data.market.toUpperCase()} · 24h venue data`;
    byId("breadth-method").textContent = currentLanguage === "ar"
      ? "المتوسط متساوي الأوزان للأزواج النشطة المقومة بـ USDT على المنصة المختارة؛ لا يمثل السوق العالمي بالكامل."
      : data.method;
  } catch (error) {
    status.textContent = error.message || (currentLanguage === "ar" ? "بيانات اتساع السوق غير متاحة." : "Market breadth unavailable.");
  }
}

async function loadDerivativesAndBook() {
  const symbol = byId("symbol").value.trim().toUpperCase();
  const exchange = byId("exchange").value;
  const market = byId("market").value;
  const derivativesStatus = byId("derivatives-status");
  const bookStatus = byId("orderbook-status");
  const ar = currentLanguage === "ar";
  const requestId = ++derivativesRequestSequence;

  // Perpetual derivatives are independent of the chart's Spot/Futures selector.
  // Always request the derivatives feed; the selector only controls the order book.
  derivativesStatus.textContent = ar ? "جارٍ تحميل بيانات المشتقات…" : "Loading live derivatives data…";
  try {
    const data = await fetchJson(apiUrl(`/api/derivatives?${new URLSearchParams({ symbol, exchange })}`));
    if (requestId !== derivativesRequestSequence) return;
    const fundingRate = Number(data.fundingRate);
    const openInterest = Number(data.openInterest);
    setLtrText(byId("funding-rate"), Number.isFinite(fundingRate) ? `${(fundingRate * 100).toFixed(4)}%` : "—");
    byId("funding-rate").className = Number.isFinite(fundingRate) ? (fundingRate > 0 ? "positive numeric-ltr" : fundingRate < 0 ? "negative numeric-ltr" : "neutral numeric-ltr") : "";
    setMixedText(byId("funding-next"), data.nextFundingTime
      ? `${ar ? "التمويل القادم" : "Next funding"}: ${new Date(Number(data.nextFundingTime)).toLocaleString("en-US")}`
      : (ar ? "موعد التمويل غير متاح" : "Funding time unavailable"));
    setLtrText(byId("open-interest"), Number.isFinite(openInterest) ? globalVolumeFormat.format(openInterest) : "—");
    byId("open-interest-unit").textContent = data.openInterestUnit || (ar ? "وحدة المنصة" : "Venue-native units");
    setLtrText(byId("mark-price"), data.markPrice == null || !Number.isFinite(Number(data.markPrice)) ? "—" : format(data.markPrice));
    setMixedText(byId("index-price"), data.indexPrice == null || !Number.isFinite(Number(data.indexPrice))
      ? (ar ? "سعر المؤشر غير متاح من هذه المنصة" : "Index price unavailable on this venue")
      : `${ar ? "المؤشر" : "Index"}: ${format(data.indexPrice)}`);
    derivativesStatus.textContent = `${data.symbol} · ${data.exchange.toUpperCase()} · ${ar ? "بيانات العقود الدائمة العامة" : "Public perpetual-contract data"}`;
  } catch (error) {
    if (requestId !== derivativesRequestSequence) return;
    console.warn("Derivatives feed unavailable:", error);
    derivativesStatus.textContent = ar ? "بيانات المشتقات غير متاحة لهذا الزوج على هذه المنصة حاليًا." : "Derivatives data is currently unavailable for this pair on this exchange.";
    ["funding-rate", "open-interest", "mark-price"].forEach((id) => {
      byId(id).textContent = "—";
      byId(id).className = "";
    });
    byId("funding-next").textContent = ar ? "لا توجد بيانات تمويل" : "No funding data";
    byId("open-interest-unit").textContent = "—";
    byId("index-price").textContent = "—";
  }

  try {
    const data = await fetchJson(apiUrl(`/api/order-book?${new URLSearchParams({ symbol, market, exchange, limit: "20" })}`));
    if (requestId !== derivativesRequestSequence) return;
    const setLabelValue = (node, label, value) => {
      const caption = document.createElement("span");
      caption.textContent = label;
      const numeric = document.createElement("b");
      setLtrText(numeric, value);
      node.replaceChildren(caption, numeric);
    };
    setLabelValue(byId("book-spread"), ar ? "الفارق: " : "Spread: ", `${format(data.spread)} (${Number(data.spreadBps || 0).toFixed(2)} bps)`);
    setLabelValue(byId("bid-depth"), ar ? "عمق الشراء: " : "Bid depth: ", globalVolumeFormat.format(data.bidDepthQuote));
    setLabelValue(byId("ask-depth"), ar ? "عمق البيع: " : "Ask depth: ", globalVolumeFormat.format(data.askDepthQuote));
    const imbalance = Number(data.imbalance || 0);
    const depthTrack = byId("bid-depth-bar").parentElement;
    depthTrack.dataset.bias = imbalance > 0.02 ? "positive" : imbalance < -0.02 ? "negative" : "neutral";
    const imbalanceNode = byId("book-imbalance");
    imbalanceNode.replaceChildren();
    const imbalanceLabel = document.createElement("span");
    imbalanceLabel.textContent = ar ? "اختلال التوازن: " : "Imbalance: ";
    const imbalanceValue = document.createElement("b");
    setLtrText(imbalanceValue, `${(imbalance * 100).toFixed(1)}%`);
    imbalanceNode.append(imbalanceLabel, imbalanceValue);
    const imbalanceBias = imbalance > 0.02 ? "positive" : imbalance < -0.02 ? "negative" : "neutral";
    imbalanceNode.dataset.bias = imbalanceBias;
    imbalanceNode.className = `orderbook-imbalance ${imbalanceBias}`;
    const bidShare = data.bidDepthQuote + data.askDepthQuote > 0 ? data.bidDepthQuote / (data.bidDepthQuote + data.askDepthQuote) * 100 : 50;
    byId("bid-depth-bar").style.width = `${bidShare}%`;
    byId("ask-depth-bar").style.width = `${100 - bidShare}%`;
    depthTrack.setAttribute("aria-label", ar ? `اختلال دفتر الأوامر ${(imbalance * 100).toFixed(1)}%` : `Order-book imbalance ${(imbalance * 100).toFixed(1)}%`);
    bookStatus.textContent = `${data.symbol} · ${data.exchange.toUpperCase()} · ${data.levels} ${ar ? "مستوى لكل جانب" : "levels per side"} · ${ar ? "لقطة دفتر الأوامر" : "Order-book snapshot"}`;
  } catch (error) {
    if (requestId !== derivativesRequestSequence) return;
    console.warn("Order-book feed unavailable:", error);
    bookStatus.textContent = ar ? "بيانات دفتر الأوامر غير متاحة حاليًا لهذا الزوج والسوق." : "Order-book data is currently unavailable for this pair and market.";
    ["book-spread", "bid-depth", "ask-depth", "book-imbalance"].forEach((id) => { byId(id).textContent = "—"; byId(id).className = "neutral"; byId(id).dataset.bias = "neutral"; });
    byId("bid-depth-bar").style.width = "50%";
    byId("ask-depth-bar").style.width = "50%";
    byId("bid-depth-bar").parentElement.dataset.bias = "neutral";
  }
}

byId("breadth-refresh")?.addEventListener("click", loadMarketBreadth);
byId("derivatives-refresh")?.addEventListener("click", loadDerivativesAndBook);


