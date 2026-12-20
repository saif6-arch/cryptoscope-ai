/* Local virtual portfolio: simulated holdings only, no exchange account or order execution. */
const PORTFOLIO_STORAGE_KEY = "cryptoscope-virtual-portfolio-v1";
let portfolioHoldings = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(PORTFOLIO_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter(item =>
      item && /^[A-Z0-9]{1,16}USDT$/.test(item.symbol) &&
      Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 &&
      Number.isFinite(Number(item.entryPrice)) && Number(item.entryPrice) > 0
    ).slice(0, 20) : [];
  } catch { return []; }
})();
let portfolioPrices = {};

window.addEventListener("cryptoscope:account-data-loaded", (event) => {
  if (event.detail?.namespace !== "portfolio" || !Array.isArray(event.detail.payload)) return;
  portfolioHoldings = event.detail.payload.filter(item =>
    item && /^[A-Z0-9]{1,16}USDT$/.test(item.symbol) &&
    Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 &&
    Number.isFinite(Number(item.entryPrice)) && Number(item.entryPrice) > 0
  ).slice(0, 20);
  savePortfolio();
  renderPortfolio();
  refreshPortfolioPrices();
});

function savePortfolio() {
  localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(portfolioHoldings));
  window.CryptoScopeAccountData?.save?.("portfolio", portfolioHoldings);
}

function portfolioMoney(value) {
  if (!Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(value)) + " USDT";
}

function portfolioPercent(value) {
  return Number.isFinite(Number(value)) ? `${Number(value) >= 0 ? "+" : ""}${Number(value).toFixed(2)}%` : "—";
}

function syncPortfolioPairOptions(options = []) {
  const select = byId("portfolio-pair-select");
  if (!select) return;
  const current = byId("portfolio-symbol")?.value?.trim().toUpperCase();
  const unique = new Map();
  options.forEach(item => {
    const symbol = String(item.symbol || "").toUpperCase();
    if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol)) return;
    const base = item.baseAsset || coinBaseSymbol(symbol);
    unique.set(symbol, `${coinDisplayName(base)} · ${symbol}`);
  });
  if (current && /^[A-Z0-9]{1,16}USDT$/.test(current) && !unique.has(current)) {
    const base = coinBaseSymbol(current);
    unique.set(current, `${coinDisplayName(base)} · ${current}`);
  }
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = currentLanguage === "ar" ? "اختر عملة متاحة للمحفظة…" : "Choose an available coin…";
  select.replaceChildren(placeholder, ...[...unique.entries()].map(([symbol, label]) => {
    const option = document.createElement("option");
    option.value = symbol;
    option.textContent = label;
    return option;
  }));
  select.value = unique.has(current) ? current : "";
}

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
    const currentPrice = market ? Number(market.price) : null;
    const quantity = Number(item.quantity);
    const cost = quantity * Number(item.entryPrice);
    const value = currentPrice == null ? null : quantity * currentPrice;
    return { ...item, quantity, cost, currentPrice, value, pnl: value == null ? null : value - cost, change24h: market?.change24h ?? null };
  });
  const pricedRows = priced.filter(item => item.value != null);
  const totalValue = pricedRows.reduce((sum, item) => sum + item.value, 0);
  const totalCost = priced.reduce((sum, item) => sum + item.cost, 0);
  const allPriced = pricedRows.length === priced.length && priced.length > 0;
  const totalPnl = allPriced ? totalValue - totalCost : null;
  const totalReturn = totalPnl == null || totalCost <= 0 ? null : totalPnl / totalCost * 100;
  setLtrText(byId("portfolio-current-value"), allPriced ? portfolioMoney(totalValue) : "—");
  setLtrText(byId("portfolio-cost-value"), portfolioMoney(totalCost));
  setLtrText(byId("portfolio-pnl-value"), totalPnl == null ? "—" : portfolioMoney(totalPnl));
  setLtrText(byId("portfolio-return-value"), totalReturn == null ? "—" : portfolioPercent(totalReturn));
  byId("portfolio-pnl-value").classList.toggle("portfolio-positive", totalPnl > 0);
  byId("portfolio-pnl-value").classList.toggle("portfolio-negative", totalPnl < 0);
  byId("portfolio-return-value").classList.toggle("portfolio-positive", totalReturn > 0);
  byId("portfolio-return-value").classList.toggle("portfolio-negative", totalReturn < 0);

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
      setMixedText(details, `${format(item.quantity)} · ${ar ? "متوسط الشراء" : "Avg. buy"}: ${portfolioMoney(item.entryPrice)}`);
      asset.append(identity, details);
      const price = document.createElement("div");
      price.className = "portfolio-holding-price";
      const current = document.createElement("strong");
      setLtrText(current, item.currentPrice == null ? "—" : portfolioMoney(item.value));
      const pnl = document.createElement("span");
      pnl.textContent = item.pnl == null ? (ar ? "السعر غير متاح" : "Price unavailable") : `${portfolioMoney(item.pnl)} · ${portfolioPercent(item.pnl / item.cost * 100)}`;
      if (item.pnl != null) { pnl.dir = "ltr"; pnl.classList.add("numeric-ltr"); }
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
  const weightedMove = allPriced && totalValue > 0
    ? pricedRows.reduce((sum,item) => sum + item.value / totalValue * Number(item.change24h || 0),0) : null;
  const risk = largest == null ? null : largest >= 50 || top3 >= 85 ? "high" : largest >= 30 || top3 >= 70 ? "moderate" : "lower";
  setLtrText(byId("portfolio-assets"), String(portfolioHoldings.length));
  setMixedText(byId("portfolio-largest"), largest == null ? "—" : `${coinDisplayName(sorted[0].symbol)} (${sorted[0].symbol}) · ${largest.toFixed(1)}%`);
  setLtrText(byId("portfolio-top3"), largest == null ? "—" : `${top3.toFixed(1)}%`);
  setLtrText(byId("portfolio-move"), weightedMove == null ? "—" : portfolioPercent(weightedMove));
  byId("portfolio-risk-level").textContent = risk == null ? "—" : ar
    ? ({high:"تركيز مرتفع",moderate:"تركيز متوسط",lower:"تركيز أقل"}[risk])
    : ({high:"High concentration",moderate:"Moderate concentration",lower:"Lower concentration"}[risk]);
  byId("portfolio-risk-level").className = risk ? `portfolio-risk-${risk}` : "";
}

async function refreshPortfolioPrices() {
  if (!portfolioHoldings.length) { renderPortfolio(); return; }
  const symbols = [...new Set(portfolioHoldings.map(item => item.symbol))];
  const query = new URLSearchParams({
    symbols: symbols.join(","),
    market: byId("market").value,
    exchange: byId("exchange").value
  });
  const button = byId("portfolio-refresh");
  button.disabled = true;
  try {
    const data = await fetchJson(apiUrl(`/api/markets?${query}`));
    if (data.exchange !== byId("exchange").value || data.market !== byId("market").value) return;
    portfolioPrices = Object.fromEntries((data.items || []).map(item => [item.symbol, {
      price: Number(item.price), change24h: Number(item.change24h)
    }]));
    renderPortfolio();
    const ar = currentLanguage === "ar";
    setPortfolioStatus(ar
      ? `تم تحديث أسعار ${Object.keys(portfolioPrices).length} من ${symbols.length} أصول من ${data.exchange.toUpperCase()}.`
      : `Updated prices for ${Object.keys(portfolioPrices).length} of ${symbols.length} assets from ${data.exchange.toUpperCase()}.`);
  } catch (error) {
    setPortfolioStatus(currentLanguage === "ar" ? "تعذر تحديث الأسعار الآن. بيانات الشراء محفوظة." : `Prices could not be refreshed. Your entries are saved. ${error.message}`, true);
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
  byId("exchange")?.addEventListener("change", refreshPortfolioPrices);
  byId("market")?.addEventListener("change", refreshPortfolioPrices);
}
renderPortfolio();
refreshPortfolioPrices();
window.setInterval(refreshPortfolioPrices, 30_000);


