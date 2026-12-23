function applyIntelligenceLanguage(lang) {
  const ar = lang === "ar";
  const indicatorClose = document.querySelector("[data-indicator-menu-close]");
  if (indicatorClose) indicatorClose.textContent = ar ? "إلغاء" : "Cancel";
  const mtfTitle = byId("mtf-title");
  if (mtfTitle) mtfTitle.textContent = ar ? "تأكيد الاتجاه عبر الأطر الزمنية" : "Multi-timeframe confirmation";
  const mtfButton = byId("mtf-refresh");
  if (mtfButton) mtfButton.textContent = ar ? "فحص 1س · 4س · يومي" : "Check 1h · 4h · 1d";
  const mtfStatus = byId("mtf-status");
  if (mtfStatus && !mtfStatus.dataset.hasResult) mtfStatus.textContent = ar ? "قارن هيكل المتوسطات المتحركة عبر ثلاثة أطر زمنية مكتملة. يتم الفحص عند الطلب فقط." : "Compare EMA structure across three completed timeframes. This check runs only when requested.";
  const mtfDisclaimer = byId("mtf-disclaimer");
  if (mtfDisclaimer) mtfDisclaimer.textContent = ar ? "سياق اتجاهي فقط — ليس احتمالًا للربح أو توصية شراء أو بيع." : "Directional context only — not a probability of profit or a buy/sell recommendation.";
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
    allocationTitle: ar ? "توزيع المحفظة" : "Portfolio allocation",
    allocationNote: ar ? "التوزيع محسوب من الأصول ذات الأسعار المتاحة فقط." : "Allocation uses priced assets only.",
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
    const allocationTitle = portfolio.querySelector("#portfolio-allocation-title");
    if (allocationTitle) allocationTitle.textContent = portfolioLabels.allocationTitle;
    const allocationCoverage = portfolio.querySelector("#portfolio-allocation-coverage");
    if (allocationCoverage) allocationCoverage.textContent = portfolioLabels.allocationNote;
    portfolio.querySelector("#portfolio-value-label").textContent = portfolioLabels.current;
    portfolio.querySelector("#portfolio-cost-label").textContent = portfolioLabels.cost;
    portfolio.querySelector("#portfolio-pnl-label").textContent = portfolioLabels.pnl;
    portfolio.querySelector("#portfolio-return-label").textContent = portfolioLabels.returns;
    const allocationEyebrow = portfolio.querySelector(".portfolio-allocation-wrap .eyebrow");
    if (allocationEyebrow) allocationEyebrow.textContent = ar ? "توزيع الأصول" : "ASSET DISTRIBUTION";
    portfolio.querySelector(".portfolio-risk .eyebrow").textContent = portfolioLabels.riskEyebrow;
    portfolio.querySelector("#portfolio-risk-title").textContent = portfolioLabels.riskTitle;
    portfolio.querySelector("#portfolio-assets-label").textContent = portfolioLabels.assets;
    portfolio.querySelector("#portfolio-largest-label").textContent = portfolioLabels.largest;
    portfolio.querySelector("#portfolio-top3-label").textContent = portfolioLabels.top3;
    portfolio.querySelector("#portfolio-move-label").textContent = portfolioLabels.move;
    portfolio.querySelector("#portfolio-risk-note").textContent = portfolioLabels.note;
    const portfolioStatus = portfolio.querySelector("#portfolio-status");
    if (portfolioStatus && (!Array.isArray(portfolioHoldings) || !portfolioHoldings.length || /Add your first simulated holding to get started|أضف أول مركز افتراضي للبدء/.test(portfolioStatus.textContent))) {
      portfolioStatus.textContent = ar ? "أضف أول مركز افتراضي للبدء" : "Add your first simulated holding to get started";
    }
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
    workspace.querySelector(".professional-workspace-heading p:not(.eyebrow)").textContent = ar
      ? "مساحة موحدة لمتابعة اتساع السوق والماسح متعدد الأصول والمشتقات ودفتر الأوامر والتنبيهات."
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

  const radar = byId("opportunity-radar");
  if (radar) {
    radar.querySelector(".eyebrow").textContent = ar ? "فحص مباشر متعدد مصادر السوق" : "LIVE MULTI-MODULE MARKET SCAN";
    radar.querySelector("h2").textContent = ar ? "رادار الفرص" : "Opportunity Radar";
    const radarButton = byId("radar-refresh");
    if (radarButton && !radarButton.disabled) radarButton.textContent = ar ? "ابدأ الفحص" : "Run radar";
    const radarStatus = byId("radar-status");
    if (radarStatus && !radar.querySelector("#radar-results tr details")) {
      radarStatus.textContent = ar
        ? "يرتب أزواج USDT الأعلى سيولة باستخدام الشموع المكتملة وملاءمة الاستراتيجية والسياق المشتق وعمق دفتر الأوامر الموثوق."
        : "Ranks liquid USDT markets using completed candles, technical strategy fit, derivatives context and verified order-book depth.";
    }
    const filterLabels = ar
      ? ["المنصة", "السوق", "الإطار الزمني", "عدد الأسواق", "الحد الأدنى لحجم التداول خلال 24 ساعة"]
      : ["EXCHANGE", "MARKET", "TIMEFRAME", "TOP MARKETS", "MIN 24H QUOTE VOLUME"];
    radar.querySelectorAll(".radar-toolbar .field span").forEach((node, i) => { node.textContent = filterLabels[i] || node.textContent; });
    const marketOptions = radar.querySelector("#radar-market");
    if (marketOptions) Array.from(marketOptions.options).forEach(option => { option.textContent = ar ? ({futures:"العقود الآجلة",spot:"السوق الفوري"}[option.value] || option.value) : ({futures:"Futures",spot:"Spot"}[option.value] || option.value); });
    const headers = ar
      ? ["الزوج", "حجم 24 ساعة", "التقييم الفني", "التوافق الاتجاهي", "الاستراتيجية", "الاتجاه", "الوحدات", "جودة البيانات"]
      : ["PAIR", "24H VOLUME", "TECHNICAL", "ALIGNMENT", "STRATEGY", "DIRECTION", "MODULES", "DATA QUALITY"];
    radar.querySelectorAll("thead th").forEach((node, i) => { node.textContent = headers[i] || node.textContent; });
    const caveat = radar.querySelector(".data-caveat");
    if (caveat) caveat.textContent = ar
      ? "يعتمد الترتيب على توافق الأدلة وتغطية البيانات، وليس احتمال الربح. تُستبعد الوحدات غير المتاحة أو غير الموثقة بدل اعتبارها محايدة. لا تُحتسب مخاطر الرافعة المالية والتصفية في العقود الآجلة."
      : "Ranking is based on evidence alignment and data coverage, not probability of profit. Missing or unverified modules are excluded rather than treated as neutral votes. Futures leverage and liquidation risk are not modeled.";
  }
  document.dispatchEvent(new CustomEvent("cryptoscope:language-changed", { detail: { lang } }));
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
    ".professional-workspace-heading .eyebrow": "عمليات السوق المتقدمة",
    "#portfolio-symbol-label": "زوج التداول",
    "#portfolio-pair-select": "اختر عملة متاحة…",
    "#backtest-export": "تصدير CSV",
    "#backtest-save-compare": "حفظ للمقارنة",
    "#portfolio-quantity-label": "الكمية",
    "#portfolio-entry-label": "متوسط سعر الشراء (USDT)",
    "#portfolio-add": "إضافة إلى المحفظة",
    "#portfolio-value-label": "القيمة الحالية",
    "#portfolio-cost-label": "التكلفة",
    "#portfolio-pnl-label": "الربح / الخسارة غير المحققة",
    "#portfolio-return-label": "إجمالي العائد",
    "#portfolio-holdings-title": "الأصول المملوكة",
    "#portfolio-refresh": "تحديث الأسعار",
    "#portfolio-allocation-title": "توزيع المحفظة",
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
    "#professional-workspace .professional-workspace-heading p:not(.eyebrow)": "مساحة موحدة لمتابعة اتساع السوق والماسح متعدد الأصول والمشتقات ودفتر الأوامر والتنبيهات.",
    "#professional-workspace .workspace-back-button span": "العودة إلى لوحة التحكم",
    "#professional-workspace .workspace-live-indicator": "مصادر البيانات متصلة",
    ".pair-search-field input": "ابحث باسم العملة أو الرمز (اختياري)",
    "#asset-back": "العودة إلى سوق العملات",
    "footer.disclaimer": "تحليل تعليمي فقط، وليس نصيحة استثمارية. التقييمات مبنية على توافق المؤشرات الفنية ولا تمثل احتمالات للربح. لا توجد نتائج مضمونة."
  } : {
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(4)": "Strategy Lab",
    ".main-nav[aria-label='Intelligence navigation'] .nav-link:nth-child(5)": "Professional Workspace",
    "#strategy-lab .eyebrow": "HISTORICAL VALIDATION",
    ".professional-workspace-heading .eyebrow": "ADVANCED MARKET OPERATIONS",
    "#portfolio-symbol-label": "TRADING PAIR",
    "#portfolio-pair-select": "Choose an available coin…",
    "#portfolio-quantity-label": "QUANTITY",
    "#portfolio-entry-label": "AVERAGE BUY PRICE (USDT)",
    "#portfolio-add": "Add to portfolio",
    "#portfolio-value-label": "CURRENT VALUE",
    "#portfolio-cost-label": "COST BASIS",
    "#portfolio-pnl-label": "UNREALIZED P&L",
    "#portfolio-return-label": "TOTAL RETURN",
    "#portfolio-holdings-title": "Your holdings",
    "#portfolio-refresh": "Refresh prices",
    "#portfolio-allocation-title": "Portfolio allocation",
    "#backtest-title": "Strategy Lab · Spot Backtest",
    "#backtest-caption": "Binance public historical candles · No live orders",
    "#backtest-description": "Test a transparent EMA crossover against completed Binance Spot candles. Signals are evaluated at candle close and filled at the next candle open, with fees and slippage included.",
    "#backtest-status": "No backtest has been run yet.",
    "#live-opportunities .eyebrow": "SPOT · COMPLETED CANDLES",
    "#live-opportunities-title": "Live Spot Opportunities",
    "#opportunity-scan": "Scan for new signals",
    "#opportunity-history-title": "Signal history",
    "#live-opportunities .data-caveat": "Spot only · Venue shown per signal · No leverage or exchange orders. If one candle touches both stop and target, the tracker records the stop first.",
    "#professional-workspace .professional-workspace-heading h2": "Professional Workspace",
    "#professional-workspace .professional-workspace-heading p:not(.eyebrow)": "One workspace for market breadth, multi-asset scanning, derivatives, order-book context and alerts.",
    "#professional-workspace .workspace-back-button span": "Back to dashboard",
    "#professional-workspace .workspace-live-indicator": "DATA CONNECTED",
    "footer.disclaimer": "Educational analysis only — not investment advice. Scores represent rule-based technical confluence, not probabilities of profit. No outcome is guaranteed."
  };
  Object.entries(labels).forEach(([selector, value]) => {
    if (selector === ".pair-search-field input") {
      const node = document.querySelector(selector);
      if (node) node.placeholder = value;
    } else if (selector === "#portfolio-pair-select") {
      const node = document.querySelector(selector);
      if (node?.options?.[0]) node.options[0].textContent = value;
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
  const confluence = byId("market-confluence-panel");
  if (confluence) {
    const coverage = byId("confluence-coverage");
    if (coverage && /Technical only|التحليل الفني فقط/.test(coverage.textContent)) coverage.textContent = ar ? "التحليل الفني فقط" : "Technical only";
    confluence.querySelectorAll(".market-confluence-facts > div > span").forEach((node, i) => {
      node.textContent = (ar ? ["التحليل الفني", "دفتر الأوامر", "سياق معدل التمويل"] : ["Technical", "Order book", "Funding context"])[i] || node.textContent;
    });
    const direction = byId("confluence-direction");
    if (direction && /Awaiting analysis|في انتظار التحليل/.test(direction.textContent)) direction.textContent = ar ? "في انتظار التحليل" : "Awaiting analysis";
    const description = byId("confluence-description");
    if (description && /Cross-check technical structure/.test(description.textContent)) description.textContent = ar
      ? "قارن الهيكل الفني ببيانات بنية السوق الموثّقة عند توفرها."
      : "Cross-check technical structure against validated market microstructure data when available.";
    const caveat = byId("confluence-caveat");
    if (caveat && /Order-book and funding snapshots/.test(caveat.textContent)) caveat.textContent = ar
      ? "بيانات دفتر الأوامر والتمويل سياق مساعد وليست توقعات أو احتمالات."
      : "Order-book and funding snapshots are contextual inputs, not predictions or probabilities.";
  }
  const unified = byId("unified-intelligence");
  if (unified) {
    const eyebrow = unified.querySelector(".unified-intelligence-heading .eyebrow");
    const title = unified.querySelector(".unified-intelligence-heading h4");
    const quality = byId("unified-quality");
    if (eyebrow) eyebrow.textContent = ar ? "محرك الأدلة الموحّد" : "UNIFIED EVIDENCE ENGINE";
    if (title) title.textContent = ar ? "التحقق من الإشارات والمخاطر" : "Signal validation & risk";
    if (quality && /Awaiting data|في انتظار البيانات/.test(quality.textContent)) quality.textContent = ar ? "في انتظار البيانات" : "Awaiting data";
    unified.querySelectorAll(".unified-metrics > div > span").forEach((node, i) => {
      node.textContent = (ar ? ["التقييم العام", "التوافق الاتجاهي", "جودة البيانات", "مستوى المخاطر"] : ["Overall assessment", "Directional alignment", "Data quality", "Risk level"])[i] || node.textContent;
    });
    unified.querySelectorAll(".unified-evidence-grid article h5").forEach((node, i) => {
      node.textContent = (ar ? ["وحدات الأدلة", "التعارضات ومؤشرات المخاطر"] : ["Evidence modules", "Conflicts & risk flags"])[i] || node.textContent;
    });
    const evidencePlaceholder = unified.querySelector("#unified-evidence > p");
    if (evidencePlaceholder && /Run an analysis to load evidence/.test(evidencePlaceholder.textContent)) evidencePlaceholder.textContent = ar ? "شغّل التحليل لتحميل الأدلة." : "Run an analysis to load evidence.";
    const conflictPlaceholder = unified.querySelector("#unified-conflicts > p");
    if (conflictPlaceholder && /No validation data yet/.test(conflictPlaceholder.textContent)) conflictPlaceholder.textContent = ar ? "لا توجد بيانات تحقق بعد." : "No validation data yet.";
    const method = byId("unified-method");
    if (method && /Unverified order-book depth is excluded from directional scoring/.test(method.textContent)) method.textContent = ar
      ? "يُستبعد عمق دفتر الأوامر غير الموثّق من احتساب الاتجاه. بيانات التمويل والفائدة المفتوحة تُستخدم كسياق فقط."
      : "Unverified order-book depth is excluded from directional scoring. Funding and open-interest data are context only.";
    const updated = byId("unified-updated-at");
    if (updated && /No evidence snapshot loaded yet/.test(updated.textContent)) updated.textContent = ar ? "لم يتم تحميل لقطة للأدلة بعد." : "No evidence snapshot loaded yet.";
  }
  const mtf = byId("multi-timeframe-panel");
  if (mtf) {
    const eyebrow = mtf.querySelector(".advanced-signal-context");
    const title = byId("mtf-title");
    const refresh = byId("mtf-refresh");
    const status = byId("mtf-status");
    const empty = byId("mtf-results")?.querySelector("p");
    const disclaimer = byId("mtf-disclaimer");
    if (eyebrow) eyebrow.textContent = ar ? "سياق الإشارات المتقدم" : "ADVANCED SIGNAL CONTEXT";
    if (title) title.textContent = ar ? "تأكيد متعدد الأطر الزمنية" : "Multi-timeframe confirmation";
    if (refresh) refresh.textContent = ar ? "تحقق من 1س · 4س · يوم" : "Check 1h · 4h · 1d";
    if (status && /Compare the live EMA structure/.test(status.textContent)) status.textContent = ar
      ? "قارن بنية EMA المباشرة عبر ثلاثة أطر زمنية مكتملة. لا يعمل هذا الفحص إلا عند طلبه."
      : "Compare the live EMA structure across three completed timeframes. This check runs only when requested.";
    if (empty && /No multi-timeframe check has been run/.test(empty.textContent)) empty.textContent = ar ? "لم يتم إجراء فحص متعدد الأطر الزمنية بعد." : "No multi-timeframe check has been run.";
    if (disclaimer) disclaimer.textContent = ar ? "سياق اتجاهي فقط، وليس احتمالًا للربح أو توصية بالشراء أو البيع." : "Directional context only — not a probability of profit or a buy/sell recommendation.";
  }

  const liveHeaders = document.querySelectorAll("#live-opportunities thead th");
  const liveAr = ["الزوج", "المنصة", "الدخول", "وقف الخسارة", "الهدف", "السعر الحالي", "الحالة"];
  const liveEn = ["PAIR", "EXCHANGE", "ENTRY", "STOP", "TARGET", "LAST PRICE", "STATUS"];
  liveHeaders.forEach((node, i) => { node.textContent = (ar ? liveAr : liveEn)[i] || node.textContent; });
  const historyHeaders = document.querySelectorAll("#opportunity-history-title + .table-wrap thead th");
  const historyAr = ["الزوج", "المنصة", "تاريخ الإنشاء", "الدخول", "الخروج", "النتيجة"];
  const historyEn = ["PAIR", "EXCHANGE", "CREATED", "ENTRY", "EXIT", "RESULT"];
  historyHeaders.forEach((node, i) => { node.textContent = (ar ? historyAr : historyEn)[i] || node.textContent; });
  document.querySelectorAll("#live-opportunities thead th, #opportunity-history-title + .table-wrap thead th").forEach(node => {
    if (node.textContent.trim().toUpperCase() === "STATUS") node.textContent = ar ? "الحالة" : "STATUS";
  });
  const navLive = document.querySelector('.main-nav[aria-label="Main navigation"] .nav-link[href="#live-opportunities"]');
  if (navLive) navLive.lastChild.textContent = ar ? " فرص التداول المباشرة" : " Live Opportunities";
}

function applyLanguage(lang) {
  currentLanguage = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  try { localStorage.setItem("cryptoscope-language", lang); } catch {}
  if (typeof applySidebarLanguage === "function") applySidebarLanguage(lang);
  Object.entries(uiTranslations[lang]).forEach(([selector, value]) => {
    const element = document.querySelector(selector);
    if (element) element.innerHTML = value;
  });
  languageButton.textContent = lang === "ar" ? "English" : "العربية";
  const dashboardTabs=document.querySelectorAll(".dashboard-section-tabs a");
  const tabLabels=lang==="ar"?["نظرة عامة","التحليل الفني","الاستراتيجيات","الأخبار"]:["Overview","Technical","Strategies","News"];
  dashboardTabs.forEach((node,index)=>{if(tabLabels[index])node.textContent=tabLabels[index];});
  const chartButtons={"ema20-toggle":["المتوسط EMA 20","EMA"],"ema50-toggle":["المتوسط EMA 50","EMA"],"ema200-toggle":["المتوسط EMA 200","EMA"],"sma-toggle":["المتوسط SMA","SMA"],"bb-toggle":["نطاقات بولينجر","Bollinger Bands"],"rsi-toggle":["مؤشر RSI","RSI"],"macd-toggle":["مؤشر MACD","MACD"],"atr-toggle":["مؤشر ATR","ATR"],"stochastic-toggle":["مؤشر Stochastic","Stochastic"],"adx-toggle":["مؤشر ADX","ADX"],"chart-fit":["ملاءمة الرسم","Fit chart"]};
  Object.entries(chartButtons).forEach(([id,labels])=>{const node=byId(id);if(node)node.textContent=labels[lang==="ar"?0:1];});
  const indicatorMenu=document.querySelector(".chart-indicator-menu summary");if(indicatorMenu)indicatorMenu.textContent=lang==="ar"?"المؤشرات · الإعدادات":"Indicators · Settings";
  document.querySelectorAll(".indicator-setting-row label").forEach(label=>{const input=label.querySelector("input");if(!input)return;const key=input.dataset.param||input.dataset.periodFor;const names=lang==="ar"?{"ema20":"الفترة","ema50":"الفترة","ema200":"الفترة","sma":"الفترة","rsi":"الفترة","bb":"الفترة","atr":"الفترة","adx":"الفترة","macd-fast":"سريع","macd-slow":"بطيء","macd-signal":"الإشارة","bb-multiplier":"الانحراف المعياري","stoch-k":"%K","stoch-d":"%D"}:{"ema20":"Period","ema50":"Period","ema200":"Period","sma":"Period","rsi":"Period","bb":"Period","atr":"Period","adx":"Period","macd-fast":"Fast","macd-slow":"Slow","macd-signal":"Signal","bb-multiplier":"Std dev","stoch-k":"%K","stoch-d":"%D"};if(label.firstChild&&label.firstChild.nodeType===3)label.firstChild.nodeValue=names[key]+" ";});
  document.querySelectorAll(".chart-timeframes").forEach(node=>node.setAttribute("aria-label",lang==="ar"?"الإطار الزمني للرسم":"Chart timeframe"));
  document.querySelectorAll(".chart-indicator-settings").forEach(node=>node.setAttribute("aria-label",lang==="ar"?"إعدادات المؤشرات الفنية":"Technical indicator settings"));
  document.querySelectorAll(".indicator-settings-note").forEach(node=>node.textContent=lang==="ar"?"تُحسب المؤشرات من الشموع المكتملة للمنصة والإطار المحددين. تظهر مؤشرات الاتجاه فوق السعر ومؤشرات التذبذب في اللوحة السفلية.":"Uses completed candles from the selected exchange and timeframe. Overlay indicators appear on price; oscillators appear in the lower pane.");
  if (byId("alerts") && typeof applyAlertLanguage === "function") applyAlertLanguage(lang);
  if (typeof applyGlobalMarketLanguage === "function") applyGlobalMarketLanguage(lang);
  if (typeof applyIntelligenceLanguage === "function") applyIntelligenceLanguage(lang);
  if (typeof applyPlatformLanguage === "function") applyPlatformLanguage(lang);
  if (typeof applyBacktestLanguage === "function") applyBacktestLanguage(lang);
  if (typeof applyRadarLanguage === "function") applyRadarLanguage(lang);
  if (typeof refreshDashboardLanguage === "function") refreshDashboardLanguage();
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


function applyRadarLanguage(lang){const ar=lang==="ar",set=(id,v)=>{const n=byId(id);if(n)n.textContent=v;},scanner=byId("scanner-section");if(scanner){set("scan",ar?"تحديث الماسح":"Refresh scanner");const d=scanner.querySelector(".section-description");if(d)d.textContent=ar?"رتّب أزواج USDT النشطة وفق التوافق الفني وبيانات السوق المباشرة.":"Rank active USDT pairs using technical alignment and live market data.";const l=ar?["السوق","المنصة","الإطار الزمني"]:["MARKET","EXCHANGE","TIMEFRAME"];scanner.querySelectorAll(".radar-controls .field > span").forEach((n,i)=>n.textContent=l[i]);const h=ar?["الزوج","السوق","الإطار","الاتجاه","السعر","تغير 24 ساعة","حجم 24 ساعة","التمويل","التوافق","الدليل الفني"]:["PAIR","MARKET","TIMEFRAME","DIRECTION","PRICE","24H CHANGE","24H VOLUME","FUNDING","ALIGNMENT","TECHNICAL EVIDENCE"];scanner.querySelectorAll("thead th").forEach((n,i)=>n.textContent=h[i]||n.textContent);}const opp=byId("live-opportunities");if(opp){const l=ar?["السوق","المنصة","الإطار الزمني"]:["MARKET","EXCHANGE","TIMEFRAME"];opp.querySelectorAll(".radar-controls .field > span").forEach((n,i)=>n.textContent=l[i]);const h=ar?["الزوج","السوق","الإطار","الاتجاه","السعر","تغير 24 ساعة","حجم 24 ساعة","التمويل","الدليل الفني"]:["PAIR","MARKET","TIMEFRAME","DIRECTION","PRICE","24H CHANGE","24H VOLUME","FUNDING","TECHNICAL EVIDENCE"];opp.querySelectorAll(".radar-table thead th").forEach((n,i)=>n.textContent=h[i]||n.textContent);}const sig=byId("unified-intelligence");if(sig){const l=ar?["التقييم العام","التوافق الاتجاهي","جودة البيانات","مستوى المخاطر"]:["Overall assessment","Directional alignment","Data quality","Risk level"];sig.querySelectorAll(".unified-metrics > div > span").forEach((n,i)=>n.textContent=l[i]||n.textContent);const h=sig.querySelectorAll(".unified-evidence-grid h5");if(h[0])h[0].textContent=ar?"وحدات الأدلة":"Evidence modules";if(h[1])h[1].textContent=ar?"التعارضات ومؤشرات المخاطر":"Conflicts & risk flags";const e=byId("unified-evidence"),c=byId("unified-conflicts");if(e&&/Run an analysis to load evidence|شغّل التحليل لتحميل الأدلة/.test(e.textContent))e.textContent=ar?"شغّل التحليل لتحميل الأدلة":"Run an analysis to load evidence";if(c&&/No validation data yet|لا توجد بيانات تحقق بعد/.test(c.textContent))c.textContent=ar?"لا توجد بيانات تحقق بعد":"No validation data yet";set("unified-updated-at",ar?"جارٍ تحميل بيانات التوافق…":"Loading evidence snapshot…");set("confluence-direction",ar?"في انتظار التحليل":"Awaiting analysis");set("mtf-title",ar?"تأكيد متعدد الأطر الزمنية":"Multi-timeframe confirmation");const mtf=byId("mtf-results");if(mtf&&/No multi-timeframe check has been run/.test(mtf.textContent))mtf.textContent=ar?"لم يتم إجراء فحص متعدد الأطر الزمنية بعد":"No multi-timeframe check has been run";}}


function radarEvidenceText(value){if(currentLanguage!=="ar")return value;return String(value).replaceAll("EMA20 > EMA50","EMA20 أعلى من EMA50").replaceAll("EMA20 < EMA50","EMA20 أقل من EMA50").replaceAll("EMA20 = EMA50","EMA20 يساوي EMA50").replaceAll("RSI14","مؤشر RSI14").replaceAll("Volume","الحجم").replaceAll("Technical indicators unavailable","المؤشرات الفنية غير متاحة");}
