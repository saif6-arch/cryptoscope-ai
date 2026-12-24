/* Local virtual portfolio: simulated holdings only, no exchange account or order execution. */
const PORTFOLIO_STORAGE_KEY = "cryptoscope-virtual-portfolio-v1";
function normalizePortfolioHoldings(saved) {
  const rows = Array.isArray(saved) ? saved : Array.isArray(saved?.holdings) ? saved.holdings : [];
  return rows.filter(item =>
    item && /^[A-Z0-9]{1,16}USDT$/.test(String(item.symbol || "")) &&
    Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 &&
    Number.isFinite(Number(item.entryPrice)) && Number(item.entryPrice) > 0
  ).slice(0, 20).map(item => ({
    symbol: String(item.symbol).toUpperCase(),
    quantity: Number(item.quantity),
    entryPrice: Number(item.entryPrice)
  }));
}
function readPortfolioHoldings() {
  let emptySnapshot = null;
  const storages = [];
  try { storages.push(window.localStorage); } catch {}
  try { storages.push(window.sessionStorage); } catch {}
  for (const storage of storages) {
    try {
      const raw = storage.getItem(PORTFOLIO_STORAGE_KEY);
      if (!raw) continue;
      const parsed = normalizePortfolioHoldings(JSON.parse(raw));
      if (parsed.length) return parsed;
      emptySnapshot = parsed;
    } catch {}
  }
  return emptySnapshot || [];
}
let portfolioHoldings = readPortfolioHoldings();
let portfolioPrices = {};
let portfolioPriceController = null;
let portfolioPriceRequestId = 0;

window.addEventListener("storage", event => {
  if (event.key !== PORTFOLIO_STORAGE_KEY || event.newValue == null) return;
  try {
    const next = normalizePortfolioHoldings(JSON.parse(event.newValue));
    if (!next.length && portfolioHoldings.length) {
      try { const preserved = JSON.stringify({version:1, holdings:portfolioHoldings}); window.localStorage.setItem(PORTFOLIO_STORAGE_KEY, preserved); window.sessionStorage.setItem(PORTFOLIO_STORAGE_KEY, preserved); } catch {}
      return;
    }
    portfolioHoldings = next;
    try { window.sessionStorage.setItem(PORTFOLIO_STORAGE_KEY, event.newValue); } catch {}
    renderPortfolio();
    refreshPortfolioPrices();
  } catch {}
});
window.addEventListener("cryptoscope:account-data-loaded", (event) => {
  if (event.detail?.namespace !== "portfolio" || !Array.isArray(event.detail.payload)) return;
  const cloudHoldings = normalizePortfolioHoldings(event.detail.payload);
  const recoveredLocal = normalizePortfolioHoldings(event.detail.localPayload);
  // Empty cloud snapshots and reinitialization events are never authoritative over local holdings.
  if (!cloudHoldings.length && (recoveredLocal.length || portfolioHoldings.length)) {
    const preserved = new Map(recoveredLocal.map(item => [item.symbol, item]));
    portfolioHoldings.forEach(item => preserved.set(item.symbol, item));
    portfolioHoldings = [...preserved.values()].slice(0, 20);
    savePortfolio();
    renderPortfolio();
    refreshPortfolioPrices();
    return;
  }
  const merged = new Map(cloudHoldings.map(item => [item.symbol, item]));
  recoveredLocal.forEach(item => merged.set(item.symbol, item));
  portfolioHoldings.forEach(item => merged.set(item.symbol, item));
  portfolioHoldings = [...merged.values()].slice(0, 20);
  savePortfolio();
  renderPortfolio();
  refreshPortfolioPrices();
});

function savePortfolio() {
  const serialized = JSON.stringify({ version: 1, holdings: normalizePortfolioHoldings(portfolioHoldings) });
  try { window.localStorage.setItem(PORTFOLIO_STORAGE_KEY, serialized); } catch {}
  try { window.sessionStorage.setItem(PORTFOLIO_STORAGE_KEY, serialized); } catch {}
  window.CryptoScopeAccountData?.save?.("portfolio", portfolioHoldings);
}
function setPortfolioLtrValue(node, value) {
  if (!node) return;
  const bdi = document.createElement("bdi");
  bdi.dir = "ltr"; bdi.className = "whitespace-nowrap"; bdi.style.unicodeBidi = "isolate";
  bdi.textContent = String(value ?? "—");
  node.replaceChildren(bdi);
  node.dir = "ltr";
  node.classList.add("whitespace-nowrap");
}

function portfolioMoney(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(amount) + " USDT";
}

function portfolioCostBasis(quantity, entryPrice) {
  const units = Number(quantity), price = Number(entryPrice);
  if (!Number.isFinite(units) || units <= 0 || !Number.isFinite(price) || price <= 0) return null;
  const cost = units * price;
  return Number.isFinite(cost) ? cost : null;
}

function portfolioPercent(value) {
  return Number.isFinite(Number(value)) ? `${Number(value) >= 0 ? "+" : ""}${Number(value).toFixed(2)}%` : "—";
}

function syncPortfolioPairOptions(options = []) {
  const select = byId("portfolio-pair-select");
  const datalist = byId("portfolio-pair-options");
  const current = byId("portfolio-symbol")?.value?.trim().toUpperCase();
  const unique = new Map();
  options.forEach(item => {
    const symbol = String(item.symbol || "").toUpperCase();
    if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol)) return;
    const base = item.baseAsset || coinBaseSymbol(symbol);
    unique.set(symbol, coinDisplayName(base) + " · " + symbol);
  });
  if (current && /^[A-Z0-9]{1,16}USDT$/.test(current) && !unique.has(current)) {
    unique.set(current, coinDisplayName(coinBaseSymbol(current)) + " · " + current);
  }
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = currentLanguage === "ar" ? "اختر عملة متاحة للمحفظة…" : "Choose an available coin…";
  if (select) {
    select.replaceChildren(placeholder, ...[...unique.entries()].map(([symbol, label]) => {
      const option = document.createElement("option"); option.value = symbol; option.textContent = label; return option;
    }));
    select.value = unique.has(current) ? current : "";
  }
  if (datalist) {
    datalist.replaceChildren(...[...unique.entries()].map(([symbol, label]) => {
      const option = document.createElement("option"); option.value = symbol; option.label = label; return option;
    }));
  }
  const status = byId("portfolio-pairs-status");
  if (status) status.textContent = currentLanguage === "ar"
    ? "الأزواج المتاحة من المصدر النشط: " + options.length + " · يمكنك البحث بالرمز أو الاسم."
    : options.length + " available pairs from the active venue · Search by symbol or asset name.";
}

let portfolioPairsRequestId = 0;
async function loadPortfolioAvailablePairs() {
  const exchange = byId("exchange")?.value || "binance";
  const market = byId("market")?.value || "spot";
  const requestId = ++portfolioPairsRequestId;
  const query = new URLSearchParams({ exchange, market, search: "", page: "1", page_size: "100", sort: "volume", order: "desc" });
  const url = apiUrl("/api/market-universe?" + query);
  try {
    const data = await fetchJsonCached(url, 45000);
    if (requestId !== portfolioPairsRequestId || data.exchange !== exchange || data.market !== market) return;
    syncPortfolioPairOptions(Array.isArray(data.items) ? data.items : []);
  } catch (error) {
    if (requestId === portfolioPairsRequestId) {
      const status = byId("portfolio-pairs-status");
      if (status) status.textContent = currentLanguage === "ar"
        ? "تعذر تحميل قائمة الأزواج الآن؛ يمكنك كتابة رمز زوج USDT صالح يدويًا."
        : "Pair list is temporarily unavailable; you can still type a valid USDT pair.";
    }
    console.warn("Portfolio pair universe unavailable:", error);
  }
}
window.addEventListener("cryptoscope:api-refreshed", event => {
  let path = "";
  try { path = new URL(event.detail?.url || "", location.href).pathname; } catch {}
  if (path === "/api/market-universe" && byId("portfolio-pair-select")) loadPortfolioAvailablePairs();
});

byId("portfolio-pair-select")?.addEventListener("change", event => {
  if (!event.target.value) return;
  byId("portfolio-symbol").value = event.target.value;
  updatePortfolioSymbolPreview();
});

function updatePortfolioSymbolPreview() {
  const input = byId("portfolio-symbol");
  const image = byId("portfolio-symbol-logo");
  const fallback = byId("portfolio-symbol-fallback");
  const label = byId("portfolio-symbol-name");
  if (!input || !image || !fallback || !label) return;
  const symbol = input.value.trim().toUpperCase().replace(/\\s+/g, "");
  const base = coinBaseSymbol(symbol);
  const name = (base ? coinDisplayName(base) : (currentLanguage === "ar" ? "اختر العملة" : "Choose an asset"));
  label.textContent = base ? `${name} · ${symbol}` : name;
  fallback.textContent = (base || "?").slice(0, 1);
  image.onerror = () => { image.style.display = "none"; fallback.style.display = "grid"; };
  image.onload = () => { image.style.display = "block"; fallback.style.display = "none"; };
  image.src = coinLogoUrl(symbol);
}
byId("portfolio-symbol")?.addEventListener("input", updatePortfolioSymbolPreview);
byId("portfolio-symbol")?.addEventListener("change", updatePortfolioSymbolPreview);
updatePortfolioSymbolPreview();

function setPortfolioStatus(text, isError = false) {
  const node = byId("portfolio-status");
  if (!node) return;
  node.textContent = text;
  node.classList.toggle("is-error", isError);
}

function renderPortfolio() {
  const ar = currentLanguage === "ar";
  const holdingsNode = byId("portfolio-holdings");
  if (!holdingsNode) return;
  holdingsNode.replaceChildren();
  const priced = portfolioHoldings.map(item => {
    const market = portfolioPrices[item.symbol];
    const candidatePrice = market ? Number(market.price) : null;
    const currentPrice = Number.isFinite(candidatePrice) && candidatePrice > 0 ? candidatePrice : null;
    const quantity = Number(item.quantity);
    const cost = portfolioCostBasis(quantity, item.entryPrice);
    const value = currentPrice == null ? null : quantity * currentPrice;
    return { ...item, quantity, cost, currentPrice, value, pnl: value == null || cost == null ? null : value - cost, change24h: market?.change24h ?? null };
  });
  const pricedRows = priced.filter(item => item.value != null);
  const totalValue = pricedRows.reduce((sum, item) => sum + item.value, 0);
  const totalCost = priced.reduce((sum, item) => sum + (item.cost ?? 0), 0);
  const allPriced = pricedRows.length === priced.length && priced.length > 0;
  const totalPnl = allPriced ? totalValue - totalCost : null;
  const totalReturn = totalPnl == null || totalCost <= 0 ? null : totalPnl / totalCost * 100;
  setPortfolioLtrValue(byId("portfolio-current-value"), pricedRows.length ? portfolioMoney(totalValue) : (priced.length ? (ar ? "بانتظار السعر" : "Awaiting price") : "—"));
  setPortfolioLtrValue(byId("portfolio-cost-value"), portfolioMoney(totalCost));
  setPortfolioLtrValue(byId("portfolio-pnl-value"), totalPnl == null ? (priced.length ? (ar ? "بانتظار السعر" : "Awaiting price") : "—") : portfolioMoney(totalPnl));
  setPortfolioLtrValue(byId("portfolio-return-value"), totalReturn == null ? (priced.length ? (ar ? "بانتظار السعر" : "Awaiting price") : "—") : portfolioPercent(totalReturn));
  byId("portfolio-pnl-value").classList.toggle("portfolio-positive", totalPnl > 0);
  byId("portfolio-pnl-value").classList.toggle("portfolio-negative", totalPnl < 0);
  byId("portfolio-return-value").classList.toggle("portfolio-positive", totalReturn > 0);
  byId("portfolio-return-value").classList.toggle("portfolio-negative", totalReturn < 0);
  ["portfolio-current-value", "portfolio-cost-value", "portfolio-pnl-value", "portfolio-return-value", "portfolio-assets", "portfolio-largest", "portfolio-top3", "portfolio-move"].forEach(id => byId(id)?.setAttribute("dir", "ltr"));

  if (!priced.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = ar ? "لا توجد أصول بعد. أضف أول مركز افتراضي من الأعلى." : "No holdings yet. Add your first simulated holding above.";
    holdingsNode.append(empty);
  } else {
    priced.forEach(item => {
      const row = document.createElement("div");
      row.className = "portfolio-holding";
      const asset = document.createElement("div");
      asset.className = "portfolio-asset";
      const identity = document.createElement("div");
      identity.className = "portfolio-asset-identity";
      const logoWrap = document.createElement("span");
      logoWrap.className = "portfolio-asset-logo";
      const logo = document.createElement("img");
      logo.src = coinLogoUrl(item.symbol);
      logo.alt = "";
      logo.loading = "lazy";
      const fallback = document.createElement("span");
      fallback.textContent = coinBaseSymbol(item.symbol).slice(0, 1) || "?";
      logo.onerror = () => { logo.remove(); logoWrap.classList.add("logo-unavailable"); };
      logoWrap.append(logo, fallback);
      const copy = document.createElement("span");
      copy.className = "portfolio-asset-copy";
      const name = document.createElement("strong");
      name.textContent = coinDisplayName(item.symbol);
      const pair = document.createElement("small");
      pair.textContent = item.symbol;
      copy.append(name, pair);
      identity.append(logoWrap, copy);
      const details = document.createElement("span");
      details.className = "portfolio-asset-details";
      details.setAttribute("dir", "ltr");
      details.style.unicodeBidi = "isolate";
      const quantity = document.createElement("bdi"); quantity.dir = "ltr"; quantity.className = "whitespace-nowrap"; quantity.textContent = format(item.quantity);
      const entryPrice = document.createElement("bdi"); entryPrice.dir = "ltr"; entryPrice.className = "whitespace-nowrap"; entryPrice.textContent = portfolioMoney(item.entryPrice);
      details.replaceChildren(quantity, document.createTextNode(` · ${ar ? "متوسط الشراء" : "Avg. buy"}: `), entryPrice);
      asset.append(identity, details);
      const price = document.createElement("div");
      price.className = "portfolio-holding-price";
      price.setAttribute("dir", "ltr");
      const current = document.createElement("strong");
      current.dir = "ltr"; current.className = "whitespace-nowrap"; current.textContent = item.currentPrice == null ? "—" : portfolioMoney(item.value);
      const pnl = document.createElement("span");
      if (item.pnl == null) pnl.textContent = ar ? "السعر غير متاح" : "Price unavailable";
      else {
        const pnlMoney = document.createElement("bdi"); pnlMoney.dir = "ltr"; pnlMoney.className = "whitespace-nowrap"; pnlMoney.textContent = portfolioMoney(item.pnl);
        const pnlPercent = document.createElement("bdi"); pnlPercent.dir = "ltr"; pnlPercent.className = "whitespace-nowrap"; pnlPercent.textContent = portfolioPercent(item.pnl / item.cost * 100);
        pnl.replaceChildren(pnlMoney, document.createTextNode(" · "), pnlPercent);
      }
      pnl.classList.toggle("portfolio-positive", item.pnl > 0);
      pnl.classList.toggle("portfolio-negative", item.pnl < 0);
      price.append(current, pnl);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "portfolio-remove";
      remove.dataset.symbol = item.symbol;
      remove.textContent = ar ? "حذف" : "Remove";
      remove.setAttribute("aria-label", `${ar ? "حذف" : "Remove"} ${item.symbol}`);
      row.append(asset, price, remove);
      holdingsNode.append(row);
    });
  }

  const sorted = pricedRows.slice().sort((a,b) => b.value - a.value);
  const concentration = allPriced && totalValue > 0 ? sorted.map(item => item.value / totalValue * 100) : [];
  const largest = concentration[0] ?? null;
  const top3 = concentration.slice(0,3).reduce((sum,value) => sum + value,0);
  const allMovesKnown = allPriced && pricedRows.every(item => item.change24h != null && Number.isFinite(Number(item.change24h)));
  const weightedMove = allMovesKnown && totalValue > 0
    ? pricedRows.reduce((sum,item) => sum + item.value / totalValue * Number(item.change24h),0) : null;
  const risk = largest == null ? null : largest >= 50 || top3 >= 85 ? "high" : largest >= 30 || top3 >= 70 ? "moderate" : "lower";
  const assetCount = byId("portfolio-assets"); assetCount.replaceChildren();
  const assetCountValue = document.createElement("bdi"); assetCountValue.dir = "ltr"; assetCountValue.className = "whitespace-nowrap"; assetCountValue.textContent = String(portfolioHoldings.length); assetCount.append(assetCountValue);
  const largestNode = byId("portfolio-largest"); largestNode.replaceChildren();
  if (largest == null) largestNode.textContent = priced.length ? (ar ? "بانتظار السعر" : "Awaiting price") : "—";
  else { largestNode.append(document.createTextNode(`${coinDisplayName(sorted[0].symbol)} (${sorted[0].symbol}) · `)); const value=document.createElement("bdi"); value.dir="ltr"; value.className="whitespace-nowrap"; value.textContent=`${largest.toFixed(1)}%`; largestNode.append(value); }
  const top3Node = byId("portfolio-top3"); top3Node.replaceChildren();
  if (largest == null) top3Node.textContent = priced.length ? (ar ? "بانتظار السعر" : "Awaiting price") : "—";
  else { const value=document.createElement("bdi"); value.dir="ltr"; value.className="whitespace-nowrap"; value.textContent=`${top3.toFixed(1)}%`; top3Node.append(value); }
  const moveNode = byId("portfolio-move"); moveNode.replaceChildren();
  if (weightedMove == null) moveNode.textContent = priced.length ? (ar ? "بانتظار السعر" : "Awaiting price") : "—";
  else { const moveValue = document.createElement("bdi"); moveValue.dir = "ltr"; moveValue.className = "whitespace-nowrap"; moveValue.textContent = portfolioPercent(weightedMove); moveNode.append(moveValue); }
  byId("portfolio-move").classList.toggle("portfolio-positive", weightedMove > 0);
  byId("portfolio-move").classList.toggle("portfolio-negative", weightedMove < 0);
  byId("portfolio-risk-level").textContent = risk == null ? (priced.length ? (ar ? "بانتظار السعر" : "Awaiting price") : "—") : ar
    ? ({high:"تركيز مرتفع",moderate:"تركيز متوسط",lower:"تركيز أقل"}[risk])
    : ({high:"High concentration",moderate:"Moderate concentration",lower:"Lower concentration"}[risk]);
  byId("portfolio-risk-level").className = risk ? `portfolio-risk-${risk}` : "";

  const allocationNode = byId("portfolio-allocation");
  if (allocationNode) {
    allocationNode.replaceChildren();
    if (!priced.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = ar ? "أضف أصولًا لعرض توزيع المحفظة." : "Add holdings to see portfolio allocation.";
      allocationNode.append(empty);
    } else {
      const knownRows = priced.filter(item => item.value != null).sort((a, b) => b.value - a.value);
      const knownTotal = knownRows.reduce((sum, item) => sum + item.value, 0);
      knownRows.forEach(item => {
        const share = knownTotal > 0 ? item.value / knownTotal * 100 : 0;
        const row = document.createElement("div");
        row.className = "portfolio-allocation-row";
        const head = document.createElement("div");
        head.className = "portfolio-allocation-head";
        const name = document.createElement("strong");
        name.textContent = item.symbol;
        const value = document.createElement("span");
        const money=document.createElement("bdi"); money.dir="ltr"; money.className="whitespace-nowrap"; money.textContent=portfolioMoney(item.value);
        const percent=document.createElement("bdi"); percent.dir="ltr"; percent.className="whitespace-nowrap"; percent.textContent=`${share.toFixed(1)}%`;
        value.replaceChildren(money,document.createTextNode(" · "),percent);
        head.append(name, value);
        const track = document.createElement("div");
        track.className = "portfolio-allocation-track";
        track.setAttribute("role", "meter");
        track.setAttribute("aria-label", `${item.symbol} allocation`);
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        track.setAttribute("aria-valuenow", share.toFixed(1));
        const fill = document.createElement("span");
        fill.style.width = `${Math.max(0, Math.min(100, share))}%`;
        track.append(fill);
        row.append(head, track);
        allocationNode.append(row);
      });
      const unpriced = priced.filter(item => item.value == null);
      unpriced.forEach(item => {
        const missing = document.createElement("div");
        missing.className = "portfolio-allocation-row portfolio-allocation-pending";
        const head = document.createElement("div");
        head.className = "portfolio-allocation-head";
        const name = document.createElement("strong");
        name.textContent = item.symbol;
        const value = document.createElement("span");
        value.dir = "ltr";
        value.textContent = ar ? "بانتظار السعر" : "Awaiting price";
        head.append(name, value);
        missing.append(head);
        allocationNode.append(missing);
      });
      const note = byId("portfolio-allocation-coverage");
      if (note) note.textContent = ar
        ? `التوزيع محسوب من قيمة الأصول ذات الأسعار المتاحة فقط (${knownRows.length} من ${priced.length}).`
        : `Allocation uses priced assets only (${knownRows.length} of ${priced.length}).`;
    }
  }
}

async function refreshPortfolioPrices() {
  if (!portfolioHoldings.length) { renderPortfolio(); return; }
  const symbols = [...new Set(portfolioHoldings.map(item => item.symbol))];
  portfolioPriceController?.abort();
  const controller = new AbortController(); portfolioPriceController = controller;
  const requestId = ++portfolioPriceRequestId;
  const query = new URLSearchParams({
    symbols: symbols.join(","),
    market: byId("market").value,
    exchange: byId("exchange").value
  });
  const button = byId("portfolio-refresh");
  button.disabled = true;
  try {
    const data = await fetchJson(apiUrl(`/api/markets?${query}`), { signal: controller.signal });
    if (requestId !== portfolioPriceRequestId || controller.signal.aborted || data.market !== byId("market").value) return;
    const refreshedPrices = Object.fromEntries((data.items || []).map(item => [item.symbol, {
      price: Number(item.price), change24h: item.change24h == null ? null : Number(item.change24h)
    }]).filter(([, item]) => Number.isFinite(item.price) && item.price > 0));
    portfolioPrices = { ...portfolioPrices, ...refreshedPrices };
    renderPortfolio();
    const ar = currentLanguage === "ar";
    const updatedAt = new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const status = byId("portfolio-status");
    if (status) {
      const before = ar
        ? `تم تحديث أسعار ${Object.keys(refreshedPrices).length} من ${symbols.length} أصول من ${data.exchange.toUpperCase()} · آخر تحديث `
        : `Updated ${Object.keys(refreshedPrices).length} of ${symbols.length} assets from ${data.exchange.toUpperCase()} · Last update `;
      const stamp = document.createElement("bdi");
      stamp.dir = "ltr"; stamp.className = "whitespace-nowrap";
      stamp.style.unicodeBidi = "isolate";
      stamp.textContent = updatedAt;
      status.replaceChildren(document.createTextNode(before), stamp, document.createTextNode(ar
        ? ` · TTL 60 ثانية${data.source_fallback ? " · مصدر احتياطي بعد تعذر OKX" : ""}.`
        : ` · 60s TTL${data.source_fallback ? " · fallback after OKX unavailable" : ""}.`));
      status.classList.remove("is-error");
    }
  } catch (error) {
    if (requestId !== portfolioPriceRequestId || controller.signal.aborted) return;
    setPortfolioStatus(currentLanguage === "ar" ? "تعذر تحديث الأسعار الآن. آخر أسعار صالحة محفوظة، وبيانات الشراء لم تتغير." : `Prices could not be refreshed. Last valid prices and your entries are retained. ${error.message}`, true);
    renderPortfolio();
  } finally {
    button.disabled = false;
  }
}

byId("portfolio-form")?.addEventListener("submit", event => {
  event.preventDefault();
  const symbol = byId("portfolio-symbol").value.trim().toUpperCase();
  const quantity = Number(byId("portfolio-quantity").value);
  const entryPrice = Number(byId("portfolio-entry").value);
  if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol) || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(entryPrice) || entryPrice <= 0) {
    setPortfolioStatus(currentLanguage === "ar" ? "أدخل زوجًا صحيحًا ينتهي بـ USDT مع الكمية وسعر الشراء." : "Use a valid USDT pair, quantity and average buy price.", true);
    return;
  }
  const existing = portfolioHoldings.find(item => item.symbol === symbol);
  if (existing) {
    const combinedQuantity = Number(existing.quantity) + quantity;
    existing.entryPrice = (Number(existing.quantity) * Number(existing.entryPrice) + quantity * entryPrice) / combinedQuantity;
    existing.quantity = combinedQuantity;
  } else if (portfolioHoldings.length >= 20) {
    setPortfolioStatus(currentLanguage === "ar" ? "الحد الأقصى 20 أصلًا في المحفظة." : "A portfolio can contain up to 20 assets.", true);
    return;
  } else {
    portfolioHoldings.push({ symbol, quantity, entryPrice });
  }
  savePortfolio();
  byId("portfolio-form").reset();
  byId("portfolio-symbol").value = symbol;
  updatePortfolioSymbolPreview();
  setPortfolioStatus(currentLanguage === "ar" ? "تم حفظ المركز الافتراضي في هذا المتصفح." : "Simulated holding saved in this browser.");
  renderPortfolio();
  refreshPortfolioPrices();
});

byId("portfolio-holdings")?.addEventListener("click", event => {
  const button = event.target.closest("button[data-symbol]");
  if (!button) return;
  portfolioHoldings = portfolioHoldings.filter(item => item.symbol !== button.dataset.symbol);
  delete portfolioPrices[button.dataset.symbol];
  savePortfolio();
  renderPortfolio();
  setPortfolioStatus(currentLanguage === "ar" ? "تم حذف المركز الافتراضي." : "Simulated holding removed.");
});

byId("portfolio-refresh")?.addEventListener("click", refreshPortfolioPrices);
if (byId("portfolio-holdings")) {
  byId("exchange")?.addEventListener("change", () => { refreshPortfolioPrices(); loadPortfolioAvailablePairs(); });
  byId("market")?.addEventListener("change", () => { refreshPortfolioPrices(); loadPortfolioAvailablePairs(); });
}
renderPortfolio();
loadPortfolioAvailablePairs();
refreshPortfolioPrices();
window.setInterval(() => { if (document.visibilityState === "visible") refreshPortfolioPrices(); }, 60_000);


