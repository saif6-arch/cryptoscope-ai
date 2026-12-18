function applyIntelligenceLanguage(lang) {
  const ar = lang === "ar";
  const pairSearch = byId("pair-search");
  if (pairSearch) pairSearch.placeholder = ar ? "ابحث باسم العملة أو الرمز" : "Search symbol or coin";
  const marketSelect = byId("market");
  if (marketSelect) Array.from(marketSelect.options).forEach(option => {
    option.textContent = ar ? ({spot:"السوق الفوري",futures:"العقود الآجلة"}[option.value] || option.value) : ({spot:"Spot",futures:"Futures"}[option.value] || option.value);
  });
  const strategySelect = byId("strategy");
  if (strategySelect) Array.from(strategySelect.options).forEach(option => {
    const labels = ar ? {all:"كل الاستراتيجيات",scalping:"مضاربة سريعة",intraday:"تداول يومي",swing:"تداول متوسط المدى"} : {all:"All strategies",scalping:"Scalping",intraday:"Intraday",swing:"Swing"};
    option.textContent = labels[option.value] || option.value;
  });
  const pairStatus = byId("pair-picker-status");
  if (pairStatus) pairStatus.textContent = ar ? "اختر زوجًا من الأزواج المتاحة" : "Choose from available trading pairs";
  const portfolioLabels = {
    eyebrow: ar ? "إدارة المخاطر" : "RISK MANAGEMENT",
    title: ar ? "المحفظة الافتراضية" : "Virtual Portfolio",
    badge: ar ? "محفوظة في هذا المتصفح" : "SAVED IN THIS BROWSER",
    description: ar ? "تابع محفظة تجريبية باستخدام أسعار السوق العامة. لا يتم إرسال أي أوامر إلى منصة تداول." : "Track a simulated portfolio using public market prices. Nothing is sent to an exchange.",
    symbol: ar ? "زوج التداول" : "TRADING PAIR",
    quantity: ar ? "الكمية" : "QUANTITY",
    entry: ar ? "متوسط سعر الشراء (USDT)" : "AVERAGE BUY PRICE (USDT)",
    add: ar ? "إضافة للمحفظة" : "Add to portfolio",
    refresh: ar ? "تحديث الأسعار" : "Refresh prices",
    holdings: ar ? "الأصول في محفظتك" : "Your holdings",
    current: ar ? "القيمة الحالية" : "CURRENT VALUE",
    cost: ar ? "تكلفة الشراء" : "COST BASIS",
    pnl: ar ? "الربح / الخسارة غير المحققة" : "UNREALIZED P&L",
    returns: ar ? "العائد الإجمالي" : "TOTAL RETURN",
    riskEyebrow: ar ? "ملخص مخاطر المحفظة" : "PORTFOLIO RISK SNAPSHOT",
    riskTitle: ar ? "التركيز والتعرض للسوق" : "Concentration & market exposure",
    assets: ar ? "عدد الأصول" : "ASSETS",
    largest: ar ? "أكبر مركز" : "LARGEST HOLDING",
    top3: ar ? "تركيز أكبر 3 أصول" : "TOP 3 CONCENTRATION",
    move: ar ? "التغير المرجح خلال 24 ساعة" : "WEIGHTED 24H MOVE",
    note: ar ? "المؤشرات تقديرات مبسطة لتركيز المحفظة وحركة السوق خلال 24 ساعة، وليست توقعًا أو نموذجًا كاملًا للتذبذب." : "Risk indicators are simple portfolio concentration and 24h market-move estimates, not a forecast or a full volatility model.",
    disclaimer: ar ? "مراكز افتراضية فقط. تُحفظ البيانات في هذا المتصفح؛ ومسح بيانات المتصفح يحذفها. لا يوجد ربط بحساب تداول أو محفظة رقمية أو أوامر تداول." : "Simulated holdings only. Data is saved in this browser; clearing browser storage removes it. No exchange account, wallet, or trading orders are connected."
  };
  const portfolio = byId("portfolio");
  if (portfolio) {
    portfolio.querySelector(".eyebrow").textContent = portfolioLabels.eyebrow;
    portfolio.querySelector("h3").textContent = portfolioLabels.title;
    portfolio.querySelector(".portfolio-local-badge").textContent = portfolioLabels.badge;
    portfolio.querySelector(".portfolio-description").textContent = portfolioLabels.description;
    portfolio.querySelector("#portfolio-symbol-label").textContent = portfolioLabels.symbol;
    portfolio.querySelector("#portfolio-quantity-label").textContent = portfolioLabels.quantity;
    portfolio.querySelector("#portfolio-entry-label").textContent = portfolioLabels.entry;
    portfolio.querySelector("#portfolio-add").textContent = portfolioLabels.add;
    portfolio.querySelector("#portfolio-refresh").textContent = portfolioLabels.refresh;
    portfolio.querySelector("#portfolio-holdings-title").textContent = portfolioLabels.holdings;
    portfolio.querySelector("#portfolio-value-label").textContent = portfolioLabels.current;
    portfolio.querySelector("#portfolio-cost-label").textContent = portfolioLabels.cost;
    portfolio.querySelector("#portfolio-pnl-label").textContent = portfolioLabels.pnl;
    portfolio.querySelector("#portfolio-return-label").textContent = portfolioLabels.returns;
    portfolio.querySelector(".portfolio-risk .eyebrow").textContent = portfolioLabels.riskEyebrow;
    portfolio.querySelector("#portfolio-risk-title").textContent = portfolioLabels.riskTitle;
    portfolio.querySelector("#portfolio-assets-label").textContent = portfolioLabels.assets;
    portfolio.querySelector("#portfolio-largest-label").textContent = portfolioLabels.largest;
    portfolio.querySelector("#portfolio-top3-label").textContent = portfolioLabels.top3;
    portfolio.querySelector("#portfolio-move-label").textContent = portfolioLabels.move;
    portfolio.querySelector("#portfolio-risk-note").textContent = portfolioLabels.note;
    portfolio.querySelector(".portfolio-disclaimer").textContent = portfolioLabels.disclaimer;
    renderPortfolio();
  }

  const watchlist = byId("six-asset-watchlist");
  if (watchlist) {
    watchlist.querySelector(".eyebrow").textContent = ar ? "قائمة متابعة متعددة العملات" : "MULTI-ASSET SPOT WATCHLIST";
    watchlist.querySelector("h2").textContent = ar ? "متابعة 9 عملات" : "Nine-Asset Watchlist";
    watchlist.querySelector(".section-description").textContent = ar
      ? "أسعار مباشرة وتغير 24 ساعة لتسعة أزواج رئيسية. اختر أي عملة لفتح تحليلها الكامل وخطة الصفقة."
      : "Live prices and 24h changes for nine major USDT markets. Select any asset to open its full analysis and trade plan.";
    watchlist.querySelector("#six-assets-refresh").textContent = ar ? "تحديث الأسعار" : "Refresh prices";
    watchlist.querySelector(".six-assets-note").textContent = ar
      ? "هذه قائمة متابعة فقط؛ لا يوجد ضمان لانخفاض التذبذب. مستويات التحليل مرجعية فنية وليست تعليمات أو ضمانات."
      : "Market selection only; lower volatility is not guaranteed. Trade levels are technical references, not instructions or guarantees.";
  }
  const text = (id, value) => { const node = byId(id); if (node) node.textContent = value; };
  const nav = document.querySelector('.main-nav[aria-label="Main navigation"] .nav-link[href="/market-breadth"]');
  if (nav) nav.innerHTML = ar ? '<span>◉</span> اتساع السوق' : '<span>◉</span> Market Breadth';
  text("breadth-refresh", ar ? "تحديث الاتساع" : "Refresh breadth");
  text("derivatives-refresh", ar ? "تحديث" : "Refresh");
  const breadth = byId("market-intelligence");
  if (breadth) {
    breadth.querySelector(".eyebrow").textContent = ar ? "اتساع السوق عبر المنصات" : "CROSS-MARKET BREADTH";
    breadth.querySelector("h2").textContent = ar ? "حالة السوق واتساعه" : "Market Regime & Breadth";
    breadth.querySelectorAll(".metric-card .eyebrow").forEach((node, i) => {
      node.textContent = (ar ? ["ارتفاع", "انخفاض", "متوسط تغير 24 ساعة", "حجم تداول 24 ساعة"] : ["ADVANCING", "DECLINING", "AVG 24H CHANGE", "24H QUOTE VOLUME"])[i];
    });
    breadth.querySelectorAll(".breadth-lists h3").forEach((node, i) => node.textContent = (ar ? ["الأداء الأقوى", "الأداء الأضعف"] : ["Top performers", "Weakest performers"])[i]);
  }
  const workspace = byId("professional-workspace");
  if (workspace) {
    workspace.querySelector(".professional-workspace-heading h2").textContent = ar ? "مساحة المحترفين" : "Professional Workspace";
    workspace.querySelector(".professional-workspace-heading p").textContent = ar
      ? "مساحة موحدة لاتساع السوق والماسح متعدد الأصول والمشتقات ودفتر الأوامر والتنبيهات."
      : "One workspace for market breadth, multi-asset scanning, derivatives, order-book context and alerts.";
    workspace.querySelector(".workspace-live-indicator").innerHTML = `<i></i>${ar ? "مصادر البيانات متصلة" : "DATA CONNECTED"}`;
    const backButton = workspace.querySelector(".workspace-back-button span");
    if (backButton) backButton.textContent = ar ? "العودة للوحة الرئيسية" : "Back to dashboard";
    const quickLabels = ar
      ? ["التوافق", "اتساع السوق", "الماسح الذكي", "المشتقات ودفتر الأوامر", "التنبيهات الذكية", "المحفظة"]
      : ["Confluence", "Market breadth", "Smart scanner", "Derivatives & order book", "Smart alerts", "Portfolio"];
    workspace.querySelectorAll(".workspace-quick-nav a").forEach((link, i) => {
      const number = String(i + 1).padStart(2, "0");
      link.innerHTML = `<span>${number}</span> ${quickLabels[i]}`;
    });
  }
  const confluencePanel = byId("market-confluence-panel");
  if (confluencePanel) {
    confluencePanel.querySelector(".eyebrow").textContent = ar ? "التحقق من توافق الإشارات" : "CROSS-SIGNAL VALIDATION";
    confluencePanel.querySelector("h3").textContent = ar ? "توافق السوق" : "Market Confluence";
  }
  const derivatives = byId("derivatives");
  if (derivatives) {
    const refresh = byId("derivatives-refresh");
    if (refresh) refresh.textContent = ar ? "تحديث البيانات" : "Refresh data";
    const derivativesStatus = byId("derivatives-status");
    if (derivativesStatus && /Select Futures|Loading live derivatives|اختر العقود|جارٍ تحميل بيانات المشتقات/.test(derivativesStatus.textContent)) {
      derivativesStatus.textContent = ar ? "بيانات عامة للعقود الدائمة للزوج المحدد." : "Public perpetual-contract metrics for the selected pair.";
    }
    const fundingNext = byId("funding-next");
    if (fundingNext && /Next funding|التمويل القادم/.test(fundingNext.textContent)) fundingNext.textContent = ar ? "التمويل القادم: —" : "Next funding: —";
    const interestUnit = byId("open-interest-unit");
    if (interestUnit && /Venue-native|وحدة المنصة/.test(interestUnit.textContent)) interestUnit.textContent = ar ? "وحدات العقود لدى المنصة" : "Venue-native contract units";
    const indexPrice = byId("index-price");
    if (indexPrice && /Index: —|المؤشر: —/.test(indexPrice.textContent)) indexPrice.textContent = ar ? "المؤشر: —" : "Index: —";
    const orderbookStatus = byId("orderbook-status");
    if (orderbookStatus && /Order-book snapshot not loaded|لم يتم تحميل لقطة دفتر الأوامر/.test(orderbookStatus.textContent)) orderbookStatus.textContent = ar ? "لم يتم تحميل لقطة دفتر الأوامر بعد." : "Order-book snapshot not loaded.";
    const spread = byId("book-spread");
    if (spread && /Spread: —|الفارق: —/.test(spread.textContent)) spread.textContent = ar ? "الفارق: —" : "Spread: —";
    derivatives.querySelector(".eyebrow").textContent = ar ? "مراكز سوق العقود الدائمة" : "PERPETUAL MARKET POSITIONING";
    derivatives.querySelector("h3").textContent = ar ? "استخبارات المشتقات" : "Derivatives Intelligence";
    derivatives.querySelectorAll(".derivatives-metrics .eyebrow").forEach((node, i) => node.textContent = (ar ? ["معدل التمويل", "الفائدة المفتوحة", "سعر العلامة / المؤشر"] : ["FUNDING RATE", "OPEN INTEREST", "MARK / INDEX"])[i]);
    derivatives.querySelector(".orderbook-block .eyebrow").textContent = ar ? "بنية السوق الدقيقة" : "MARKET MICROSTRUCTURE";
    derivatives.querySelector(".orderbook-block h3").textContent = ar ? "اختلال دفتر الأوامر" : "Order Book Imbalance";
    derivatives.querySelector(".data-caveat").textContent = ar ? "لقطات عامة فقط. لا تتضمن هذه البيانات أحداث التصفية أو مراكز حسابات المتداولين." : "Public snapshots only. Liquidation events and account-level positioning are not included in this feed.";
  }
  applyGlobalMarketPageLanguage(lang);
}

function applyGlobalMarketPageLanguage(lang) {
  const ar = lang === "ar";
  const set = (selector, value) => {
    const node = document.querySelector(selector);
    if (node) node.textContent = value;
  };
  const setHTML = (selector, value) => {
    const node = document.querySelector(selector);
    if (node) node.innerHTML = value;
  };
  const labels = ar ? {
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(1)": '<span>◫</span> نظرة عامة على السوق',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(2)": '<span>⌁</span> تحليل الأصول',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(3)": '<span>◎</span> سوق العملات العالمي',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(4)": '<span>⌕</span> الماسح الذكي',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(5)": '<span>↗</span> فرص مباشرة',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(6)": '<span>◉</span> اتساع السوق',
    ".main-nav[aria-label='Signal navigation'] .nav-link": '<span>✧</span> الإشارات والتوافق',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(1)": '<span>◈</span> المشتقات',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(2)": '<span>♧</span> التنبيهات الذكية',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(3)": '<span>▤</span> المحفظة',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(4)": '<span>⌁</span> مختبر الاستراتيجيات',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(5)": '<span>✦</span> مساحة المحترفين'
  } : {
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(1)": '<span>◫</span> Market Overview',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(2)": '<span>⌁</span> Asset Intelligence',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(3)": '<span>◎</span> Global Crypto Market',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(4)": '<span>⌕</span> Smart Scanner',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(5)": '<span>↗</span> Live Opportunities',
    ".main-nav[aria-label='Main navigation'] .nav-link:nth-child(6)": '<span>◉</span> Market Breadth',
    ".main-nav[aria-label='Signal navigation'] .nav-link": '<span>✧</span> Signals &amp; Confluence',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(1)": '<span>◈</span> Derivatives',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(2)": '<span>♧</span> Smart Alerts',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(3)": '<span>▤</span> Portfolio',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(4)": '<span>⌁</span> Strategy Lab',
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(5)": '<span>✦</span> Professional Workspace'
  };
  Object.entries(labels).forEach(([selector, value]) => setHTML(selector, value));
  set(".system-status", ar ? "محرك التحليل جاهز" : "Analysis engine ready");
  set(".topbar h1", ar ? "سوق العملات الرقمية العالمي" : "Global Crypto Market");
  set(".market-status", ar ? "بيانات السوق المباشرة" : "Live market data");
  set(".user-mode", ar ? "مساحة المحترفين" : "PRO WORKSPACE");
  set(".section-heading .eyebrow", ar ? "جميع أزواج التداول" : "ALL TRADING PAIRS");
  set("#global-market h2", ar ? "سوق العملات الرقمية العالمي" : "Global Crypto Market");
  set("#global-market-refresh", ar ? "تحديث السوق" : "Refresh market");
  set("#global-market .section-description", ar ? "استكشف أزواج تداول USDT النشطة عبر منصات التداول المدعومة." : "Explore active USDT trading pairs across supported exchanges.");
  const search = document.getElementById("global-market-search");
  if (search) search.placeholder = ar ? "ابحث عن العملة أو الرمز" : "Search coin or symbol";
  const sort = document.getElementById("global-market-sort");
  if (sort) Array.from(sort.options).forEach(option => option.textContent = ar ? ({volume:"حجم التداول خلال 24 ساعة",change:"التغير خلال 24 ساعة",price:"السعر",symbol:"الرمز"}[option.value] || option.value) : ({volume:"24h Volume",change:"24h Change",price:"Price",symbol:"Symbol"}[option.value] || option.value));
  const order = document.getElementById("global-market-order");
  if (order) Array.from(order.options).forEach(option => option.textContent = ar ? ({desc:"تنازلي",asc:"تصاعدي"}[option.value] || option.value) : ({desc:"Descending",asc:"Ascending"}[option.value] || option.value));
  const headers = document.querySelectorAll("#global-market thead th");
  ["ASSET","PRICE","24H CHANGE","24H VOLUME"].forEach((value, i) => { if (headers[i]) headers[i].textContent = ar ? ["الأصل","السعر","التغير 24 ساعة","حجم التداول 24 ساعة"][i] : value; });
  set("#global-market-status", ar ? "ستظهر بيانات السوق هنا." : "Market data will appear here.");
  set("#global-market-list .muted", ar ? "لم يبدأ تحميل بيانات السوق بعد." : "Loading market is not started yet.");
  set("#global-market-more", ar ? "عرض المزيد" : "Show more");
  set("#global-market-prev", ar ? "السابق" : "Previous");
  set("#global-market-next", ar ? "التالي" : "Next");
  const page = document.getElementById("global-market-page");
  if (page) page.textContent = ar ? "الصفحة 1" : "Page 1";
  set("footer.disclaimer", ar ? "تحليل تعليمي فقط، وليس نصيحة استثمارية. التقييمات مبنية على توافق المؤشرات الفنية ولا تمثل احتمالات للربح. لا توجد نتائج مضمونة. لا يتم احتساب تأثير الرافعة المالية أو التصفية في العقود الآجلة." : "Educational analysis only — not investment advice. Scores represent rule-based technical confluence, not probabilities of profit. No outcome is guaranteed. Futures leverage and liquidation are not modeled.");
}

function applyPlatformLanguage(lang) {
  const ar = lang === "ar";
  const setText = (selector, value) => {
    const node = document.querySelector(selector);
    if (node) node.textContent = value;
  };
  const setHTML = (selector, value) => {
    const node = document.querySelector(selector);
    if (node) node.innerHTML = value;
  };
  const labels = ar ? {
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(4)": "مختبر الاستراتيجيات",
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(5)": "مساحة المحترفين",
    "#strategy-lab .eyebrow": "التحقق التاريخي",
    "#backtest-title": "مختبر الاستراتيجيات · اختبار السوق الفوري",
    "#backtest-caption": "شموع تاريخية عامة من Binance · لا توجد أوامر حقيقية",
    "#backtest-description": "اختبر تقاطع EMA على شموع Binance Spot المكتملة. تُحسب الإشارة عند إغلاق الشمعة ويكون التنفيذ عند افتتاح الشمعة التالية، مع احتساب الرسوم والانزلاق السعري.",
    "#backtest-status": "لم يتم تشغيل اختبار تاريخي بعد.",
    "#live-opportunities .eyebrow": "سوق Binance الفوري · شموع مكتملة",
    "#live-opportunities-title": "فرص التداول المباشرة",
    "#opportunity-scan": "ابحث عن إشارات جديدة",
    "#opportunity-history-title": "سجل الإشارات",
    "#live-opportunities .data-caveat": "Binance Spot فقط · دون رافعة مالية · لا تُرسل أوامر إلى منصة التداول. إذا لامست شمعة واحدة وقف الخسارة والهدف معًا، يُسجّل وقف الخسارة أولًا.",
    "#professional-workspace .professional-workspace-heading h2": "مساحة المحترفين",
    "#professional-workspace .professional-workspace-heading p": "مساحة موحدة لمتابعة السوق والماسح متعدد الأصول والمشتقات ودفتر الأوامر والتنبيهات.",
    "#professional-workspace .workspace-back-button span": "العودة إلى لوحة التحكم",
    "#professional-workspace .workspace-live-indicator": "مصادر البيانات متصلة",
    ".pair-search-field input": "ابحث باسم العملة أو الرمز (اختياري)",
    "#asset-back": "العودة إلى سوق العملات",
    "footer.disclaimer": "تحليل تعليمي فقط، وليس نصيحة استثمارية. التقييمات مبنية على توافق المؤشرات الفنية ولا تمثل احتمالات للربح. لا توجد نتائج مضمونة."
  } : {
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(4)": "Strategy Lab",
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(5)": "Professional Workspace",
    "#strategy-lab .eyebrow": "HISTORICAL VALIDATION",
    "#backtest-title": "Strategy Lab · Spot Backtest",
    "#backtest-caption": "Binance public historical candles · No live orders",
    "#backtest-description": "Test a transparent EMA crossover against completed Binance Spot candles. Signals are evaluated at candle close and filled at the next candle open, with fees and slippage included.",
    "#backtest-status": "No backtest has been run yet.",
    "#live-opportunities .eyebrow": "BINANCE SPOT · COMPLETED CANDLES",
    "#live-opportunities-title": "Live Spot Opportunities",
    "#opportunity-scan": "Scan for new signals",
    "#opportunity-history-title": "Signal history",
    "#live-opportunities .data-caveat": "Binance Spot only · No leverage · No orders are sent to an exchange. If one candle touches both stop and target, the tracker records the stop first.",
    "#professional-workspace .professional-workspace-heading h2": "Professional Workspace",
    "#professional-workspace .professional-workspace-heading p": "One workspace for market breadth, multi-asset scanning, derivatives, order-book context and alerts.",
    "#professional-workspace .workspace-back-button span": "Back to dashboard",
    "#professional-workspace .workspace-live-indicator": "DATA CONNECTED",
    "footer.disclaimer": "Educational analysis only — not investment advice. Scores represent rule-based technical confluence, not probabilities of profit. No outcome is guaranteed."
  };
  Object.entries(labels).forEach(([selector, value]) => {
    if (selector === ".pair-search-field input") {
      const node = document.querySelector(selector);
      if (node) node.placeholder = value;
    } else if (selector === "#professional-workspace .workspace-live-indicator") {
      const node = document.querySelector(selector);
      if (node) node.innerHTML = `<i></i>${value}`;
    } else if (selector.startsWith(".main-nav")) {
      const node = document.querySelector(selector);
      if (node) node.lastChild.textContent = " " + value;
    } else {
      setText(selector, value);
    }
  });
  const liveHeaders = document.querySelectorAll("#live-opportunities thead th");
  const liveAr = ["الزوج", "الدخول", "وقف الخسارة", "الهدف", "السعر الحالي", "الحالة"];
  const liveEn = ["PAIR", "ENTRY", "STOP", "TARGET", "LAST PRICE", "STATUS"];
  liveHeaders.forEach((node, i) => { node.textContent = (ar ? liveAr : liveEn)[i] || node.textContent; });
  const historyHeaders = document.querySelectorAll("#opportunity-history-title + .table-wrap thead th");
  const historyAr = ["الزوج", "تاريخ الإنشاء", "الدخول", "الخروج", "النتيجة"];
  const historyEn = ["PAIR", "CREATED", "ENTRY", "EXIT", "RESULT"];
  historyHeaders.forEach((node, i) => { node.textContent = (ar ? historyAr : historyEn)[i] || node.textContent; });
  const navLive = document.querySelector('.main-nav[aria-label="Main navigation"] .nav-link[href="#live-opportunities"]');
  if (navLive) navLive.lastChild.textContent = ar ? " فرص التداول المباشرة" : " Live Opportunities";
}

function applyLanguage(lang) {
  currentLanguage = lang;
  localStorage.setItem("cryptoscope-language", lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  if (typeof applySidebarLanguage === "function") applySidebarLanguage(lang);
  Object.entries(uiTranslations[lang]).forEach(([selector, value]) => {
    const element = document.querySelector(selector);
    if (element) element.innerHTML = value;
  });
  languageButton.textContent = lang === "ar" ? "English" : "العربية";
  if (byId("alerts") && typeof applyAlertLanguage === "function") applyAlertLanguage(lang);
  if (typeof applyGlobalMarketLanguage === "function") applyGlobalMarketLanguage(lang);
  if (typeof applyIntelligenceLanguage === "function") applyIntelligenceLanguage(lang);
  if (typeof applyPlatformLanguage === "function") applyPlatformLanguage(lang);
  if (typeof applyBacktestLanguage === "function") applyBacktestLanguage(lang);
  const symbolSelect = byId("symbol");
  if (symbolSelect && typeof renderCoinPicker === "function") renderCoinPicker(pairPickerOptions, symbolSelect.value);
  if (byId("strategy-cards") && typeof renderStrategyAnalysis === "function") renderStrategyAnalysis(latestStrategyAnalysis);
}



/* Translate every shared sidebar item consistently on every page. */
function applySidebarLanguage(lang) {
  const ar = lang === "ar";
  const labels = {
    "/dashboard": ["نظرة عامة على السوق", "Market Overview"],
    "/analysis": ["تحليل الأصول", "Asset Intelligence"],
    "/global-market": ["سوق العملات العالمي", "Global Crypto Market"],
    "/scanner": ["ماسح الأسواق الذكي", "Smart Scanner"],
    "/opportunities": ["فرص التداول المباشرة", "Live Opportunities"],
    "/market-breadth": ["اتساع السوق", "Market Breadth"],
    "/signals": ["الإشارات وتوافق الأدلة", "Signals & Confluence"],
    "/derivatives": ["المشتقات", "Derivatives"],
    "/alerts": ["التنبيهات الذكية", "Smart Alerts"],
    "/portfolio": ["المحفظة", "Portfolio"],
    "/strategy-lab": ["مختبر الاستراتيجيات", "Strategy Lab"],
    "/workspace": ["مساحة العمل الاحترافية", "Professional Workspace"]
  };
  document.querySelectorAll("#primary-sidebar .nav-link").forEach((link) => {
    const pair = labels[new URL(link.href, location.href).pathname];
    if (!pair) return;
    const icon = link.querySelector("span");
    const label = document.createTextNode(" " + pair[ar ? 0 : 1]);
    link.replaceChildren(...(icon ? [icon, label] : [label]));
  });
  const sectionLabels = document.querySelectorAll("#primary-sidebar .sidebar-label");
  if (sectionLabels[0]) sectionLabels[0].textContent = ar ? "مساحة العمل" : "WORKSPACE";
  if (sectionLabels[1]) sectionLabels[1].textContent = ar ? "الذكاء المتقدم" : "INTELLIGENCE";
  const status = document.querySelector("#primary-sidebar .system-status");
  if (status) {
    const dot = status.querySelector(".status-dot");
    status.replaceChildren(...(dot ? [dot, document.createTextNode(ar ? " محرك التحليل جاهز" : " Analysis engine ready")] : [document.createTextNode(ar ? "محرك التحليل جاهز" : "Analysis engine ready")]));
  }
  const nav = document.querySelector("#primary-sidebar nav[aria-label]");
  if (nav) nav.setAttribute("aria-label", ar ? "القائمة الرئيسية" : "Main navigation");
}
