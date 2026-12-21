let globalMarketPage = 1;
let globalMarketPages = 1;
let globalMarketTimer = null;
let derivativesRequestSequence = 0;
let globalMarketExpanded = false;
let globalMarketCurrentItems = [];
let globalMarketRequestId = 0;

let pairSearchTimer = null;
let pairLoadSequence = 0;
let pairPickerOptions = [];
let pairPickerExpanded = false;
let pairPickerLoadingMore = false;
const PAIR_OPTIONS_CACHE_KEY = "cryptoscope:pair-options:v1";
const pairOptionsCache = new Map();

function readTradingPairCache(key) {
  if (pairOptionsCache.has(key)) return pairOptionsCache.get(key).map(item => ({ ...item }));
  try {
    const stored = JSON.parse(localStorage.getItem(PAIR_OPTIONS_CACHE_KEY) || "{}");
    const options = stored && Array.isArray(stored[key]) ? stored[key] : null;
    if (!options) return null;
    const safe = options.filter(item => item && /^[A-Z0-9]{3,24}$/.test(String(item.symbol || "")))
      .map(item => ({
        symbol: String(item.symbol),
        baseAsset: String(item.baseAsset || coinBaseSymbol(item.symbol)),
        quoteAsset: String(item.quoteAsset || "USDT"),
        label: String(item.label || `${item.baseAsset || coinBaseSymbol(item.symbol)} / ${item.quoteAsset || "USDT"} · ${item.symbol}`)
      }));
    pairOptionsCache.set(key, safe);
    return safe.map(item => ({ ...item }));
  } catch {
    return null;
  }
}

function writeTradingPairCache(key, options) {
  const safe = options.slice(0, 500).map(item => ({ ...item }));
  pairOptionsCache.set(key, safe);
  try {
    const stored = JSON.parse(localStorage.getItem(PAIR_OPTIONS_CACHE_KEY) || "{}");
    stored[key] = safe;
    const keys = Object.keys(stored);
    while (keys.length > 24) delete stored[keys.shift()];
    localStorage.setItem(PAIR_OPTIONS_CACHE_KEY, JSON.stringify(stored));
  } catch {
    // The in-memory cache still protects the active page when storage is unavailable.
  }
}

const COIN_DISPLAY_NAMES = {
  BTC: "Bitcoin", ETH: "Ethereum", BNB: "BNB", SOL: "Solana", XRP: "XRP",
  ADA: "Cardano", LTC: "Litecoin", DOGE: "Dogecoin", TRX: "TRON", TON: "Toncoin",
  LINK: "Chainlink", AVAX: "Avalanche", DOT: "Polkadot", BCH: "Bitcoin Cash",
  ZEC: "Zcash", USD1: "World Liberty Financial USD", HYPE: "Hyperliquid",
  NEAR: "NEAR Protocol", SUI: "Sui", UNI: "Uniswap", XLM: "Stellar",
  AAVE: "Aave", ETC: "Ethereum Classic", FIL: "Filecoin", ATOM: "Cosmos",
  WLD: "Worldcoin", OP: "Optimism", ARB: "Arbitrum", INJ: "Injective",
  ICP: "Internet Computer", FET: "Artificial Superintelligence", RENDER: "Render",
  TIA: "Celestia", SEI: "Sei", PEPE: "Pepe", SHIB: "Shiba Inu",
  BONK: "Bonk", WIF: "dogwifhat", MATIC: "Polygon", POL: "Polygon",
  GRT: "The Graph", VET: "VeChain", ALGO: "Algorand", EOS: "EOS",
  XTZ: "Tezos", SAND: "The Sandbox", MANA: "Decentraland", CRV: "Curve DAO",
  COMP: "Compound", MKR: "Maker", LDO: "Lido DAO", SNX: "Synthetix",
  RUNE: "THORChain", KAS: "Kaspa", TAO: "Bittensor", JUP: "Jupiter",
  PENDLE: "Pendle", PYTH: "Pyth Network", ENA: "Ethena", ONDO: "Ondo",
  PAXG: "PAX Gold", XAUT: "Tether Gold", DAI: "Dai", USDC: "USD Coin",
  USDT: "Tether", BERA: "Berachain", APT: "Aptos", EGLD: "MultiversX",
  IOTA: "IOTA", FLOW: "Flow", HBAR: "Hedera", XMR: "Monero"
};
const COIN_DISPLAY_NAMES_AR = {
  BTC: "بيتكوين", ETH: "إيثيريوم", BNB: "باينانس كوين", SOL: "سولانا", XRP: "ريبل",
  ADA: "كاردانو", LTC: "لايتكوين", DOGE: "دوجكوين", LINK: "تشين لينك"
};
function coinBaseSymbol(pair) {
  const clean = String(pair || "").toUpperCase();
  return clean.endsWith("USDT") ? clean.slice(0, -4) : clean.replace(/[^A-Z0-9]/g, "");
}
function coinDisplayName(pair) {
  const base = coinBaseSymbol(pair);
  if (currentLanguage === "ar") return COIN_DISPLAY_NAMES_AR[base] || COIN_DISPLAY_NAMES[base] || base;
  return COIN_DISPLAY_NAMES[base] || base;
}
function coinLogoUrl(pair) {
  const base = coinBaseSymbol(pair).toLowerCase();
  return base ? `https://assets.coincap.io/assets/icons/${base}@2x.png` : "";
}
function renderCoinPicker(options, selectedSymbol) {
  const trigger = byId("coin-picker-trigger");
  const menu = byId("coin-picker-menu");
  const native = byId("symbol");
  if (!trigger || !menu || !native) return;
  const selected = options.find(item => item.symbol === selectedSymbol) || {symbol:selectedSymbol || "BTCUSDT"};
  const base = selected.baseAsset || coinBaseSymbol(selected.symbol);
  const quote = selected.quoteAsset || "USDT";
  const currentLogo = byId("coin-picker-current-logo");
  currentLogo.src = coinLogoUrl(base);
  currentLogo.alt = "";
  currentLogo.style.display = "";
  byId("coin-picker-current-name").textContent = coinDisplayName(base);
  byId("coin-picker-current-pair").textContent = base + " / " + quote + " · " + selected.symbol;
  menu.replaceChildren();

  const visibleOptions = pairPickerExpanded ? options.slice() : options.slice(0, 5);
  if (!pairPickerExpanded && selected.symbol && !visibleOptions.some(item => item.symbol === selected.symbol)) {
    const selectedItem = options.find(item => item.symbol === selected.symbol);
    if (selectedItem && visibleOptions.length) visibleOptions[visibleOptions.length - 1] = selectedItem;
  }

  visibleOptions.forEach(item => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "coin-picker-option";
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(item.symbol === selected.symbol));
    row.dataset.symbol = item.symbol;
    const logoWrap = document.createElement("span");
    logoWrap.className = "coin-picker-option-logo";
    const logo = document.createElement("img");
    logo.src = coinLogoUrl(item.baseAsset || item.symbol);
    logo.alt = "";
    logo.loading = "lazy";
    logo.onerror = () => { logo.style.display = "none"; logoWrap.classList.add("logo-unavailable"); };
    logoWrap.append(logo);
    const copy = document.createElement("span");
    copy.className = "coin-picker-option-copy";
    const name = document.createElement("strong");
    name.textContent = coinDisplayName(item.baseAsset || item.symbol);
    const pair = document.createElement("small");
    pair.textContent = (item.baseAsset || coinBaseSymbol(item.symbol)) + " / " + (item.quoteAsset || "USDT") + " · " + item.symbol;
    copy.append(name, pair);
    const check = document.createElement("span");
    check.className = "coin-picker-check";
    check.textContent = item.symbol === selected.symbol ? "✓" : "";
    row.append(logoWrap, copy, check);
    menu.append(row);
  });

  if (options.length > 5) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "coin-picker-more";
    more.dataset.action = pairPickerExpanded ? "show-less" : "show-more";
    more.disabled = pairPickerLoadingMore;
    const ar = currentLanguage === "ar";
    more.textContent = pairPickerLoadingMore
      ? (ar ? "جارٍ تحميل بقية العملات…" : "Loading remaining pairs…")
      : pairPickerExpanded
        ? (ar ? "عرض أقل" : "Show less")
        : (ar ? "عرض المزيد من العملات" : "Show more assets");
    menu.append(more);
  }
}

async function expandTradingPairList() {
  if (pairPickerExpanded || pairPickerLoadingMore) return;
  pairPickerLoadingMore = true;
  const requestId = pairLoadSequence;
  renderCoinPicker(pairPickerOptions, byId("symbol").value);
  try {
    const params = new URLSearchParams({
      exchange: byId("exchange").value,
      market: byId("market").value,
      search: byId("pair-search").value.trim(),
      page: "1",
      page_size: "100",
      sort: "volume",
      order: "desc"
    });
    const firstPage = await fetchJson(apiUrl("/api/market-universe?" + params));
    if (requestId !== pairLoadSequence) return;
    const pages = Math.max(1, Number(firstPage.pages) || 1);
    const allItems = [...(firstPage.items || [])];
    // Fetch pages sequentially to avoid bursting the hosting server or venue APIs.
    for (let page = 2; page <= pages; page++) {
      const pageParams = new URLSearchParams(params);
      pageParams.set("page", String(page));
      const result = await fetchJson(apiUrl("/api/market-universe?" + pageParams));
      if (requestId !== pairLoadSequence) return;
      allItems.push(...(result.items || []));
    }
    const seen = new Set();
    pairPickerOptions = allItems.flatMap(item => {
      const symbol = String(item.symbol || "").replace(/[^A-Z0-9]/g, "");
      if (!symbol || seen.has(symbol)) return [];
      seen.add(symbol);
      const baseAsset = item.baseAsset || symbol.replace(/USDT$/, "");
      const quoteAsset = item.quoteAsset || "USDT";
      return [{symbol, baseAsset, quoteAsset, label: baseAsset + " / " + quoteAsset + " · " + symbol}];
    });
    pairPickerExpanded = true;
    const nativeSelect = byId("symbol");
    const existingSymbols = new Set([...nativeSelect.options].map(option => option.value));
    pairPickerOptions.forEach(item => {
      if (existingSymbols.has(item.symbol)) return;
      const option = document.createElement("option");
      option.value = item.symbol;
      option.dataset.baseAsset = item.baseAsset;
      option.dataset.quoteAsset = item.quoteAsset;
      option.textContent = item.label;
      nativeSelect.append(option);
    });
    if (typeof syncPortfolioPairOptions === "function") syncPortfolioPairOptions(pairPickerOptions);
  } catch (error) {
    const status = byId("pair-picker-status");
    if (status) status.textContent = currentLanguage === "ar"
      ? "تعذر تحميل بقية العملات. حاول مرة أخرى."
      : "Could not load the remaining pairs. Please try again.";
  } finally {
    pairPickerLoadingMore = false;
    renderCoinPicker(pairPickerOptions, byId("symbol").value);
  }
}

async function loadTradingPairs() {
  const select = byId("symbol");
  const search = byId("pair-search");
  const status = byId("pair-picker-status");
  if (!select || !search || !status) return;

  const requestId = ++pairLoadSequence;
  const currentSymbol = select.value || "BTCUSDT";
  const term = search.value.trim();
  const exchange = byId("exchange").value;
  const market = byId("market").value;
  const cacheKey = [exchange, market, term.toUpperCase()].join("|");
  const cachedOptions = readTradingPairCache(cacheKey);
  const ar = currentLanguage === "ar";

  function applyOptions(sourceOptions) {
    const options = sourceOptions.map(item => ({ ...item }));
    const seen = new Set(options.map(item => item.symbol));
    if (!term && currentSymbol && !seen.has(currentSymbol)) {
      const baseAsset = coinBaseSymbol(currentSymbol);
      options.unshift({ symbol: currentSymbol, baseAsset, quoteAsset: "USDT", label: `${baseAsset} / USDT · ${currentSymbol}` });
    }
    select.replaceChildren();
    if (!options.length) {
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = ar ? "لا توجد أزواج مطابقة" : "No matching pairs";
      select.append(empty);
      select.value = "";
      pairPickerOptions = [];
      renderCoinPicker([], "");
      return options;
    }
    options.forEach(item => {
      const option = document.createElement("option");
      option.value = item.symbol;
      option.dataset.baseAsset = item.baseAsset || coinBaseSymbol(item.symbol);
      option.dataset.quoteAsset = item.quoteAsset || "USDT";
      option.textContent = item.label;
      select.append(option);
    });
    const preserved = options.some(item => item.symbol === currentSymbol);
    select.value = preserved ? currentSymbol : (term ? "" : options[0].symbol);
    if (term && !preserved) {
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = ar ? "اختر زوجًا من النتائج" : "Choose a pair from results";
      select.insertBefore(placeholder, select.firstChild);
      select.value = "";
    }
    pairPickerOptions = options;
    pairPickerExpanded = false;
    renderCoinPicker(options, select.value);
    if (typeof syncPortfolioPairOptions === "function") syncPortfolioPairOptions(options);
    return options;
  }

  if (cachedOptions?.length) {
    applyOptions(cachedOptions);
    status.textContent = ar ? "تم عرض قائمة الأزواج المحفوظة؛ جارٍ تحديثها." : "Showing saved trading pairs while refreshing.";
  } else {
    status.textContent = ar ? "جارٍ تحميل أزواج التداول المتاحة…" : "Loading available trading pairs…";
  }

  const params = new URLSearchParams({
    exchange, market, search: term, page: "1", page_size: "100", sort: "volume", order: "desc"
  });
  try {
    const data = await fetchJson(apiUrl(`/api/market-universe?${params}`));
    if (requestId !== pairLoadSequence) return;
    const items = Array.isArray(data.items) ? data.items : [];
    const options = [];
    const seen = new Set();
    items.forEach(item => {
      const symbol = String(item.symbol || "").replace(/[^A-Z0-9]/g, "");
      if (!symbol || seen.has(symbol)) return;
      seen.add(symbol);
      const base = item.baseAsset || symbol.replace(/USDT$/, "");
      const quote = item.quoteAsset || symbol.slice(base.length) || "USDT";
      options.push({ symbol, baseAsset: base, quoteAsset: quote, label: `${base} / ${quote} · ${symbol}` });
    });
    if (!term && currentSymbol && !seen.has(currentSymbol)) {
      const baseAsset = coinBaseSymbol(currentSymbol);
      options.unshift({ symbol: currentSymbol, baseAsset, quoteAsset: "USDT", label: `${baseAsset} / USDT · ${currentSymbol}` });
    }
    const applied = applyOptions(options);
    if (applied.length) writeTradingPairCache(cacheKey, applied);
    if (!applied.length) {
      status.textContent = ar ? "جرّب اسم عملة أو رمزًا آخر." : "Try another coin name or symbol.";
      return;
    }
    status.textContent = ar
      ? `تم تحميل ${items.length} زوجًا متاحًا على ${String(data.exchange || exchange).toUpperCase()}.`
      : `${items.length} available pairs loaded from ${String(data.exchange || exchange).toUpperCase()}.`;
  } catch (error) {
    if (requestId !== pairLoadSequence) return;
    const fallback = cachedOptions?.length ? cachedOptions : (!term ? [{
      symbol: currentSymbol || "BTCUSDT",
      baseAsset: coinBaseSymbol(currentSymbol || "BTCUSDT"),
      quoteAsset: "USDT",
      label: `${coinBaseSymbol(currentSymbol || "BTCUSDT")} / USDT · ${currentSymbol || "BTCUSDT"}`
    }] : pairPickerOptions);
    if (fallback.length) {
      const applied = applyOptions(fallback);
      writeTradingPairCache(cacheKey, applied);
      status.textContent = ar
        ? "تم الاحتفاظ بقائمة الأزواج المحفوظة والزوج المحدد."
        : "Saved trading pairs and the selected asset were kept available.";
    } else {
      status.textContent = ar ? "تعذر تحديث نتائج البحث؛ احتفظنا بالاختيار الحالي." : "Could not refresh pair search; the current selection was kept.";
    }
  }
}

byId("coin-picker-trigger")?.addEventListener("click", () => {
  const menu = byId("coin-picker-menu");
  const opening = menu.hidden;
  menu.hidden = !opening;
  byId("coin-picker-trigger").setAttribute("aria-expanded", String(opening));
});
byId("coin-picker-menu")?.addEventListener("click", async event => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "show-more") { await expandTradingPairList(); return; }
  if (action === "show-less") { pairPickerExpanded = false; renderCoinPicker(pairPickerOptions, byId("symbol").value); return; }
  const option = event.target.closest("[data-symbol]");
  if (!option) return;
  const select = byId("symbol");
  select.value = option.dataset.symbol;
  const options = [...select.options].filter(item => item.value).map(item => ({
    symbol: item.value, label: item.textContent,
    baseAsset: item.dataset.baseAsset || coinBaseSymbol(item.value),
    quoteAsset: item.dataset.quoteAsset || "USDT"
  }));
  renderCoinPicker(options, select.value);
  byId("coin-picker-menu").hidden = true;
  byId("coin-picker-trigger").setAttribute("aria-expanded", "false");
  select.dispatchEvent(new Event("change", {bubbles:true}));
});
document.addEventListener("click", event => {
  const picker = byId("coin-picker");
  if (picker && !picker.contains(event.target)) {
    byId("coin-picker-menu").hidden = true;
    byId("coin-picker-trigger").setAttribute("aria-expanded", "false");
  }
});

function scheduleTradingPairSearch() {
  window.clearTimeout(pairSearchTimer);
  pairSearchTimer = window.setTimeout(loadTradingPairs, 300);
}

byId("pair-search")?.addEventListener("input", scheduleTradingPairSearch);
byId("symbol")?.addEventListener("change", () => {
  if (!byId("symbol").value) return;
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
  else if (byId("unified-intelligence")) loadSignalsPage();
});

const globalVolumeFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2
});

function applyGlobalMarketLanguage(lang) {
  const ar = lang === "ar";
  const setText = (id, value) => {
    const element = byId(id);
    if (element) element.textContent = value;
  };

  const navLink = document.querySelector(
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(3)'
  );
  if (navLink) navLink.innerHTML = ar
    ? '<span>◎</span> سوق العملات الشامل'
    : '<span>◎</span> Global Crypto Market';

  setText("global-market-refresh", ar ? "تحديث السوق" : "Refresh market");
  setText("global-market-prev", ar ? "السابق" : "Previous");
  setText("global-market-next", ar ? "التالي" : "Next");

  const section = byId("global-market");
  if (!section) return;

  const eyebrow = section.querySelector(".eyebrow");
  const heading = section.querySelector("h2");
  const description = section.querySelector(".section-description");
  const search = byId("global-market-search");
  const sort = byId("global-market-sort");
  const order = byId("global-market-order");
  const headers = section.querySelectorAll("thead th");

  if (eyebrow) eyebrow.textContent = ar ? "جميع أزواج التداول" : "ALL TRADING PAIRS";
  if (heading) heading.textContent = ar ? "سوق العملات الرقمية الشامل" : "Global Crypto Market";
  if (description) description.textContent = ar
    ? "استكشف أزواج USDT النشطة عبر منصات التداول المدعومة."
    : "Explore active USDT trading pairs across supported exchanges.";

  if (search) search.placeholder = ar ? "ابحث عن العملة أو الرمز" : "Search coin or symbol";

  if (sort) {
    const labels = ar
      ? ["حجم التداول خلال 24 ساعة", "التغير خلال 24 ساعة", "السعر", "الرمز"]
      : ["24h Volume", "24h Change", "Price", "Symbol"];
    Array.from(sort.options).forEach((option, i) => option.textContent = labels[i]);
  }

  if (order) {
    order.options[0].textContent = ar ? "تنازلي" : "Descending";
    order.options[1].textContent = ar ? "تصاعدي" : "Ascending";
  }

  const labels = ar
    ? ["العملة", "السعر", "التغير 24 ساعة", "حجم التداول 24 ساعة"]
    : ["ASSET", "PRICE", "24H CHANGE", "24H VOLUME"];
  headers.forEach((header, i) => header.textContent = labels[i]);
  updateGlobalMarketMoreButton();
}

function escapeMarketText(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function renderGlobalMarketRows(items) {
  const body = byId("global-market-list");
  if (!body) return;
  const ar = currentLanguage === "ar";
  if (!items.length) {
    body.innerHTML = '<tr><td colspan="4" class="muted">' + (ar ? "لا توجد عملات مطابقة." : "No matching trading pairs found.") + '</td></tr>';
    return;
  }
  const visible = globalMarketExpanded ? items : items.slice(0, 20);
  body.innerHTML = visible.map(item => {
    const symbol = String(item.symbol || "").replace(/[^A-Z0-9]/g, "");
    if (!symbol) return "";
    const base = item.baseAsset || symbol.replace(/USDT$/, "");
    const quote = item.quoteAsset || "USDT";
    const safeSymbol = escapeMarketText(symbol);
    const safeBase = escapeMarketText(base);
    const safeQuote = escapeMarketText(quote);
    const safeName = escapeMarketText(coinDisplayName(base));
    const change = Number(item.change24h);
    const changeText = Number.isFinite(change) ? (change > 0 ? "+" : "") + change.toFixed(2) + "%" : "—";
    const changeClass = change > 0 ? "positive" : change < 0 ? "negative" : "";
    const priceText = escapeMarketText(format(item.price));
    const volumeText = Number.isFinite(Number(item.volume)) ? escapeMarketText(globalVolumeFormat.format(Number(item.volume))) : "—";
    const logo = escapeMarketText(coinLogoUrl(base));
    return '<tr class="global-market-row" data-symbol="' + safeSymbol + '" tabindex="0" role="button">' +
      '<td><div class="global-market-asset"><span class="asset-mark"><span class="asset-fallback">' + safeBase.slice(0, 2) + '</span><img src="' + logo + '" alt="" loading="lazy" onerror="this.style.display=&quot;none&quot;"></span>' +
      '<span class="asset-details"><strong>' + safeName + '</strong><span class="muted">' + safeBase + ' / ' + safeQuote + '</span></span></div></td>' +
      '<td data-label="' + (ar ? "السعر" : "Price") + '"><span dir="ltr" class="numeric-ltr">' + priceText + '</span></td><td data-label="' + (ar ? "تغير 24س" : "24h change") + '" class="' + changeClass + '"><span dir="ltr" class="numeric-ltr">' + changeText + '</span></td><td data-label="' + (ar ? "حجم 24س" : "24h volume") + '"><span dir="ltr" class="numeric-ltr">' + volumeText + '</span></td></tr>';
  }).join("");
}

function updateGlobalMarketMoreButton() {
  const button = byId("global-market-more");
  if (!button) return;
  const available = globalMarketCurrentItems.length;
  button.hidden = available <= 20;
  const ar = currentLanguage === "ar";
  button.textContent = globalMarketExpanded
    ? (ar ? "عرض أقل" : "Show less")
    : (ar ? "عرض المزيد · " + available + " عملة" : "Show more · " + available + " assets");
  button.setAttribute("aria-expanded", String(globalMarketExpanded));
}

async function loadGlobalMarket() {
  const body = byId("global-market-list");
  const status = byId("global-market-status");
  if (!body || !status) return;

  const requestId = ++globalMarketRequestId;
  const ar = currentLanguage === "ar";
  status.textContent = ar ? "جارٍ تحميل بيانات السوق…" : "Loading global market data…";
  body.innerHTML = `<tr><td colspan="4" class="muted">${ar ? "جارٍ التحميل…" : "Loading…"}</td></tr>`;

  const params = new URLSearchParams({
    exchange: byId("exchange").value,
    market: byId("market").value,
    search: byId("global-market-search").value.trim(),
    page: String(globalMarketPage),
    page_size: "100",
    sort: byId("global-market-sort").value,
    order: byId("global-market-order").value
  });

  try {
    const data = await fetchJson(apiUrl(`/api/market-universe?${params}`));
    if (requestId !== globalMarketRequestId) return;
    globalMarketPages = Math.max(1, Number(data.pages) || 1);

    globalMarketCurrentItems = Array.isArray(data.items) ? data.items : [];
    globalMarketExpanded = false;
    renderGlobalMarketRows(globalMarketCurrentItems);
    updateGlobalMarketMoreButton();

    status.textContent = ar
      ? `عدد الأزواج: ${Number(data.total || 0).toLocaleString("en-US")} · ${byId("exchange").value.toUpperCase()} · ${byId("market").value === "spot" ? "فوري" : "عقود آجلة"}`
      : `${Number(data.total || 0).toLocaleString("en-US")} pairs · ${byId("exchange").value.toUpperCase()} · ${byId("market").value.toUpperCase()}`;

    byId("global-market-page").textContent = ar
      ? `صفحة ${globalMarketPage} من ${globalMarketPages}`
      : `Page ${globalMarketPage} of ${globalMarketPages}`;
    byId("global-market-prev").disabled = globalMarketPage <= 1;
    byId("global-market-next").disabled = globalMarketPage >= globalMarketPages;
  } catch (error) {
    if (requestId !== globalMarketRequestId) return;
    console.warn("Global market loading failed:", error);
    status.textContent = ar
      ? "تعذر تحميل السوق. حاول مرة أخرى."
      : "Unable to load global market. Please try again.";
    body.innerHTML = `<tr><td colspan="4" class="muted">${ar ? "بيانات السوق غير متاحة حاليًا." : "Market data is currently unavailable."}</td></tr>`;
  }
}

function resetGlobalMarketPage() {
  globalMarketExpanded = false;
  globalMarketPage = 1;
  loadGlobalMarket();
}

byId("global-market-refresh")?.addEventListener("click", resetGlobalMarketPage);
byId("global-market-more")?.addEventListener("click", () => {
  globalMarketExpanded = !globalMarketExpanded;
  renderGlobalMarketRows(globalMarketCurrentItems);
  updateGlobalMarketMoreButton();
});
byId("global-market-prev")?.addEventListener("click", () => {
  if (globalMarketPage > 1) {
    globalMarketPage--;
    loadGlobalMarket();
  }
});
byId("global-market-next")?.addEventListener("click", () => {
  if (globalMarketPage < globalMarketPages) {
    globalMarketPage++;
    loadGlobalMarket();
  }
});
byId("global-market-search")?.addEventListener("input", () => {
  window.clearTimeout(globalMarketTimer);
  globalMarketTimer = window.setTimeout(resetGlobalMarketPage, 350);
});
byId("global-market-sort")?.addEventListener("change", resetGlobalMarketPage);
byId("global-market-order")?.addEventListener("change", resetGlobalMarketPage);
const TIMEFRAMES_BY_EXCHANGE = {
  binance: ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"],
  bybit:   ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d", "1w", "1M"],
  okx:     ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d", "3d", "1w", "1M"]
};

function updateTimeframeOptions() {
  const select = byId("interval");
  const current = select.value;
  const supported = TIMEFRAMES_BY_EXCHANGE[byId("exchange").value] || TIMEFRAMES_BY_EXCHANGE.binance;

  select.replaceChildren(...supported.map((interval) => {
    const option = document.createElement("option");
    option.value = interval;
    option.textContent = interval;
    return option;
  }));

  select.value = supported.includes(current) ? current : "1h";
}

updateTimeframeOptions();
byId("exchange")?.addEventListener("change", () => {
  updateTimeframeOptions();
  loadTradingPairs();
  if (byId("global-market-list")) resetGlobalMarketPage();
  if (byId("breadth-status")) loadMarketBreadth();
  if (byId("derivatives")) loadDerivativesAndBook();
  if (byId("chart")) analyzeMarket();
  else if (byId("overview")) loadDashboardSnapshot();
  else if (byId("unified-intelligence")) loadSignalsPage();
  if (byId("scanner")) refreshScanner();
});
if (byId("global-market-list")) byId("market")?.addEventListener("change", resetGlobalMarketPage);

function openAssetPage(symbol) {
  if (!byId("analysis") || !byId("chart")) {
    window.location.assign(`/analysis?symbol=${encodeURIComponent(symbol)}`);
    return;
  }
  const pairSelect = byId("symbol");
  if (![...pairSelect.options].some((option) => option.value === symbol)) {
    const option = document.createElement("option");
    option.value = symbol;
    option.dataset.baseAsset = coinBaseSymbol(symbol);
    option.dataset.quoteAsset = "USDT";
    option.textContent = symbol;
    pairSelect.add(option);
  }
  pairSelect.value = symbol;
  const pickerOptions = [...pairSelect.options].filter(option => option.value).map(option => ({
    symbol:option.value, label:option.textContent,
    baseAsset:option.dataset.baseAsset || coinBaseSymbol(option.value),
    quoteAsset:option.dataset.quoteAsset || "USDT"
  }));
  renderCoinPicker(pickerOptions, symbol);
  document.querySelector(".app-shell").classList.add("asset-detail-mode");
  byId("analysis").scrollIntoView({ behavior: "instant", block: "start" });
  if (chart) {
    requestAnimationFrame(() => chart.applyOptions({
      width: byId("chart").clientWidth,
    }));
  }
  analyzeMarket();
}

function closeAssetPage() {
  document.querySelector(".app-shell").classList.remove("asset-detail-mode");
  byId("global-market").scrollIntoView({ behavior: "smooth", block: "start" });
  if (chart) {
    requestAnimationFrame(() => chart.applyOptions({
      width: byId("chart").clientWidth,
    }));
  }
}

byId("asset-back")?.addEventListener("click", closeAssetPage);

byId("global-market-list")?.addEventListener("click", (event) => {
  const row = event.target.closest(".global-market-row");
  if (!row) return;
  openAssetPage(row.dataset.symbol);
});

byId("global-market-list")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    const row = event.target.closest(".global-market-row");
    if (row) {
      event.preventDefault();
      row.click();
    }
  }
});


byId("ema20-toggle")?.addEventListener("click", () => {
  const button = byId("ema20-toggle");
  button.classList.toggle("active");
  if (ema20Series) ema20Series.applyOptions({ visible: button.classList.contains("active") });
});

byId("ema50-toggle")?.addEventListener("click", () => {
  const button = byId("ema50-toggle");
  button.classList.toggle("active");
  if (ema50Series) ema50Series.applyOptions({ visible: button.classList.contains("active") });
});

byId("chart-fit")?.addEventListener("click", () => {
  if (chart) chart.timeScale().fitContent();
});

byId("go")?.addEventListener("click", () => {
  if (byId("chart")) analyzeMarket();
  else if (byId("unified-intelligence")) loadSignalsPage();
  else if (byId("overview")) loadDashboardSnapshot();
});
byId("scan")?.addEventListener("click", refreshScanner);
byId("interval")?.addEventListener("change", () => {
  if (byId("chart")) analyzeMarket();
  else if (byId("unified-intelligence")) loadSignalsPage();
  else if (byId("overview")) loadDashboardSnapshot();
  if (byId("scanner")) refreshScanner();
});
byId("market")?.addEventListener("change", () => {
  loadTradingPairs();
  if (byId("chart")) analyzeMarket();
  else if (byId("unified-intelligence")) loadSignalsPage();
  else if (byId("overview")) loadDashboardSnapshot();
  if (byId("scanner")) refreshScanner();
  if (byId("breadth-status")) loadMarketBreadth();
});

