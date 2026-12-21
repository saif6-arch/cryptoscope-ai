const languageButton = document.getElementById("language-toggle");
let currentLanguage = localStorage.getItem("cryptoscope-language") === "ar" ? "ar" : "en";

const uiTranslations = {
  ar: {
    ".sidebar-label:nth-of-type(1)": "مساحة العمل",
    ".sidebar-label:nth-of-type(2)": "الذكاء المتقدم",
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(1)': '<span>◫</span> نظرة عامة على السوق',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(2)': '<span>⌁</span> تحليل الأصول',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(4)': '<span>⌕</span> ماسح الأسواق الذكي',

    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(3)': '<span>◎</span> سوق العملات العالمي',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(5)': '<span>↗</span> فرص التداول المباشرة',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(6)': '<span>◉</span> اتساع السوق',
    '.main-nav[aria-label="Signal navigation"] .nav-link': '<span>✧</span> الإشارات وتوافق الأدلة',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(4)': '<span>⌁</span> مختبر الاستراتيجيات',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(5)': '<span>✦</span> مساحة العمل الاحترافية',
    "#market-pulse .section-title h2": "نبض السوق",
    "#market-pulse .section-title .eyebrow": "اتساع السوق المباشر",
    "#market-news .section-heading h2": "أخبار السوق",
    "#market-news .section-heading .eyebrow": "أحدث أخبار العملات الرقمية",
    "#market-news .section-description": "أحدث العناوين من مصادر إخبارية متخصصة. افتح المصدر الأصلي لقراءة الخبر كاملًا.",
    "#news-refresh": "تحديث الأخبار",

    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(1)': '<span>◈</span> المشتقات',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(2)': '<span>♧</span> التنبيهات الذكية',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(3)': '<span>▤</span> المحفظة',
    ".system-status": '<span class="status-dot"></span> محرك التحليل جاهز',
    ".topbar .eyebrow": "منصة ذكاء الأسواق",
    ".topbar h1": "مركز ذكاء الأسواق",
    ".market-status": '<span class="status-dot"></span> بيانات السوق المباشرة',
    ".user-mode": "مساحة المحترفين",
    ".hero-banner .eyebrow": "رؤية السوق بالبيانات",
    ".hero-banner h2": "راقب السوق.<br><span>وافهم الإشارات.</span>",
    ".hero-content > p:last-child": "استكشف حركة السوق من خلال تحليل فني واضح وإشارات منظمة وسياق لإدارة المخاطر.",
    "#strategy-intelligence .eyebrow": "ذكاء الاستراتيجيات",
    "#strategy-intelligence h2": "تحليل استراتيجيات التداول",
    "#strategy-intelligence .section-caption": "مضاربة سريعة · تداول يومي · تداول متوسط المدى",
    "#strategy-disclaimer": "التقييمات تقيس توافق الأدلة وليست احتمالات ربح أو تعليمات تداول.",
    "#trade-plan .eyebrow": "إعداد الصفقة",
    "#trade-plan h2": "خطة التداول",
    "#trade-plan .section-caption": "الدخول · وقف الخسارة · الأهداف",
    "#trade-plan-status": "شغّل التحليل لحساب خطة التداول.",
    "#trade-plan-reason": "تُحسب المستويات من القمم والقيعان الأخيرة ومتوسط المدى الحقيقي.",
    ".trade-plan-grid > div:nth-child(1) span": "الاتجاه",
    ".trade-plan-grid > div:nth-child(2) span": "آخر إغلاق",
    ".trade-plan-grid > div:nth-child(3) span": "القاع الأخير",
    ".trade-plan-grid > div:nth-child(4) span": "القمة الأخيرة",
    ".trade-plan-grid > div:nth-child(5) span": "متوسط المدى الحقيقي ATR",
    ".trade-plan-grid > div:nth-child(6) span": "الدعم",
    ".trade-plan-grid > div:nth-child(7) span": "المقاومة",
    ".trade-plan-grid > div:nth-child(8) span": "منطقة الدخول",
    ".trade-plan-grid > div:nth-child(9) span": "وقف الخسارة",
    ".trade-plan-grid > div:nth-child(10) span": "الهدف الأول",
    ".trade-plan-grid > div:nth-child(11) span": "الهدف الثاني",
    ".trade-plan-grid > div:nth-child(12) span": "العائد إلى المخاطرة",
    "#trade-plan-conditions-title": "شروط التفعيل",
    "#trade-plan-disclaimer": "سيناريو تقديري فقط؛ لا يتم تنفيذ أوامر تداول تلقائيًا.",
    "#asset-back": "← العودة إلى سوق العملات",
    "#chart-fit": "ملاءمة الرسم",
    "#analysis .intelligence-breakdown .eyebrow": "نموذج متعدد العوامل",
    "#analysis .intelligence-breakdown h3": "توافق الإشارات",
    "#analysis .context-strip > div:nth-child(1) span": "ATR إلى السعر",
    "#analysis .context-strip > div:nth-child(2) span": "موضع النطاق",
    "#analysis .context-strip > div:nth-child(3) span": "قوة الاتجاه",
    ".pair-search-field > span": "ابحث عن زوج (اختياري)",
    ".symbol-field > span": "اختار زوج التداول",
    "label.field:has(#interval) > span": "الإطار الزمني",
    "label.field:has(#market) > span": "نوع السوق",
    "label.field:has(#exchange) > span": "البورصة",
    "label.field:has(#strategy) > span": "الاستراتيجية",
    "#go": "حلّل السوق",
    '.section-block[aria-label="Market overview"] .eyebrow': "ملخص السوق",
    '.section-block[aria-label="Market overview"] h2': "نظرة عامة على السوق",
    ".metric-card:nth-child(1) .eyebrow": "آخر سعر",
    ".metric-card:nth-child(2) .eyebrow": "التقييم الفني",
    ".metric-card:nth-child(3) .eyebrow": "سياق المخاطر",
    "#bias": "في انتظار التحليل",
    ".metric-card:nth-child(3) .muted": "مخاطر مستندة إلى تقلبات السوق",
    "#analysis .section-title .eyebrow": "تحليل الأصول",
    "#analysis .section-title h2": "التحليل الفني",
    "#analysis .section-caption": "هيكل السعر وسلوك السوق",
    "#analysis .section-heading .eyebrow": "هيكل السعر",
    "#analysis .section-heading h3": "حركة السعر",
    "#chart-state": "الرسم البياني للشموع",
    ".detail-grid article:first-child .eyebrow": "الزخم والاتجاه",
    ".detail-grid article:first-child h3": "المؤشرات الفنية",
    ".detail-grid article:last-child .eyebrow": "مستويات السعر",
    ".detail-grid article:last-child h3": "مستويات السوق الرئيسية",
    "#analysis > article .eyebrow": "ذكاء الإشارات",
    "#analysis > article h3": "لماذا حصلنا على هذا التقييم؟",
    "#analysis > article .section-description": "تعرف على العوامل الفنية التي ساهمت في التقييم الحالي.",
    "#scanner-section .section-heading .eyebrow": "تحليل عدة أصول",
    "#scanner-section .section-heading h2": "ماسح الأسواق الذكي",
    "#scan": "تحديث الماسح",
    "#scanner-section .section-description": "قارن الاتجاهات والتقييمات ومستويات المخاطر عبر الأسواق المختارة.",
    "#scanner-section .table-wrap th:nth-child(1)": "العملة",
    "#scanner-section .table-wrap th:nth-child(2)": "حالة الإعداد",
    "#scanner-section .table-wrap th:nth-child(3)": "الاستراتيجية / الاتجاه",
    "#scanner-section .table-wrap th:nth-child(4)": "تقييم الاستراتيجية",
    "#scanner-section .table-wrap th:nth-child(5)": "توافق الأدلة",
    ".table-wrap .muted": "لم يتم تشغيل الماسح بعد.",
    "#derivatives .eyebrow": "بيانات السوق المتقدمة",
    "#derivatives h3": "ذكاء المشتقات",
    "#derivatives > p": "معدلات التمويل والفائدة المفتوحة والتصفية وسياق العقود الآجلة.",
    "#derivatives .module-status": "بيانات المشتقات ودفتر الأوامر متاحة",
    "#confluence-description": "مقارنة التحليل الفني ببيانات دفتر الأوامر والتمويل عند توافرها والتحقق منها.",
    "#unified-intelligence .unified-intelligence-heading .eyebrow": "محرك الأدلة الموحد",
    "#unified-intelligence h4": "التحقق من الإشارات والمخاطر",
    "#unified-quality": "في انتظار البيانات",
    "#unified-intelligence .unified-metrics > div:nth-child(1) span": "التقييم العام",
    "#unified-intelligence .unified-metrics > div:nth-child(2) span": "التوافق الاتجاهي",
    "#unified-intelligence .unified-metrics > div:nth-child(3) span": "جودة البيانات",
    "#unified-intelligence .unified-metrics > div:nth-child(4) span": "مستوى المخاطر",
    "#unified-intelligence .unified-evidence-grid article:first-child h5": "وحدات الأدلة",
    "#unified-intelligence .unified-evidence-grid article:last-child h5": "التعارضات ومؤشرات المخاطر",
    "#unified-method": "معدلات التمويل والفائدة المفتوحة بيانات سياقية فقط. لا تدخل بيانات عمق دفتر الأوامر غير المتحقق منها في التقييم الاتجاهي.",
    "#alerts .eyebrow": "مراقبة الإشارات",
    "#alerts h3": "التنبيهات الذكية",
    "#portfolio .eyebrow": "إدارة المخاطر",
    "#portfolio h3": "ذكاء المحفظة",
    "#portfolio > p": "قوائم المراقبة وتتبع المحفظة الافتراضية وتحليل مخاطرها.",
    "#portfolio .module-status": "وحدة قيد التخطيط",
    "footer.disclaimer": "تحليل تعليمي فقط، وليس نصيحة استثمارية. التقييمات مبنية على توافق المؤشرات الفنية وفق قواعد محددة، ولا تمثل احتمالات للربح. لا توجد نتائج مضمونة. لا يتم احتساب تأثير الرافعة المالية أو التصفية في العقود الآجلة."
  },
  en: {
    ".sidebar-label:nth-of-type(1)": "WORKSPACE",
    ".sidebar-label:nth-of-type(2)": "INTELLIGENCE",
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(1)': '<span>◫</span> Market Overview',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(2)': '<span>⌁</span> Asset Intelligence',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(4)': '<span>⌕</span> Smart Scanner',

    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(3)': '<span>◎</span> Global Crypto Market',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(5)': '<span>↗</span> Live Opportunities',
    '.main-nav[aria-label="Main navigation"] .nav-link:nth-child(6)': '<span>◉</span> Market Breadth',
    '.main-nav[aria-label="Signal navigation"] .nav-link': '<span>✧</span> Signals &amp; Confluence',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(4)': '<span>⌁</span> Strategy Lab',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(5)': '<span>✦</span> Professional Workspace',
    "#market-pulse .section-title h2": "Market Pulse",
    "#market-pulse .section-title .eyebrow": "LIVE MARKET BREADTH",
    "#market-news .section-heading h2": "Market News",
    "#market-news .section-heading .eyebrow": "CRYPTO MARKET HEADLINES",
    "#market-news .section-description": "Recent headlines from specialist publishers. Open the original source to read the full story.",
    "#news-refresh": "Refresh news",

    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(1)': '<span>◈</span> Derivatives',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(2)': '<span>♧</span> Smart Alerts',
    '.main-nav[aria-label="Intelligence navigation"] .nav-link:nth-child(3)': '<span>▤</span> Portfolio',
    ".system-status": '<span class="status-dot"></span> Analysis engine ready',
    ".topbar .eyebrow": "MARKET INTELLIGENCE PLATFORM",
    ".topbar h1": "Intelligence Terminal",
    ".market-status": '<span class="status-dot"></span> Live market data',
    ".user-mode": "PRO WORKSPACE",
    ".hero-banner .eyebrow": "DATA-DRIVEN MARKET CONTEXT",
    ".hero-banner h2": "See the market.<br><span>Understand the signal.</span>",
    ".hero-content > p:last-child": "Explore market behavior through explainable technical analysis, structured signals and risk context.",
    ".symbol-field > span": "TRADING PAIR",
    "label.field:has(#interval) > span": "TIMEFRAME",
    "label.field:has(#market) > span": "MARKET TYPE",
    "label.field:has(#exchange) > span": "EXCHANGE",
    "label.field:has(#strategy) > span": "STRATEGY",
    "#go": "Analyze market",
    '.section-block[aria-label="Market overview"] .eyebrow': "MARKET SNAPSHOT",
    '.section-block[aria-label="Market overview"] h2': "Market Overview",
    ".metric-card:nth-child(1) .eyebrow": "LAST PRICE",
    ".metric-card:nth-child(2) .eyebrow": "TECHNICAL SCORE",
    ".metric-card:nth-child(3) .eyebrow": "RISK CONTEXT",
    "#bias": "Awaiting analysis",
    ".metric-card:nth-child(3) .muted": "Volatility-based context",
    "#analysis .section-title .eyebrow": "ASSET INTELLIGENCE",
    "#analysis .section-title h2": "Technical Analysis",
    "#analysis .section-caption": "Price structure and market behavior",
    "#analysis .section-heading .eyebrow": "PRICE STRUCTURE",
    "#analysis .section-heading h3": "Price Action",
    "#chart-state": "Candlestick chart",
    ".detail-grid article:first-child .eyebrow": "MOMENTUM & TREND",
    ".detail-grid article:first-child h3": "Technical Indicators",
    ".detail-grid article:last-child .eyebrow": "PRICE LEVELS",
    ".detail-grid article:last-child h3": "Key Market Levels",
    "#analysis > article .eyebrow": "SIGNAL INTELLIGENCE",
    "#analysis > article h3": "Why This Score?",
    "#analysis > article .section-description": "Understand which technical factors contributed to the current assessment.",
    "#scanner-section .section-heading .eyebrow": "MULTI-ASSET INTELLIGENCE",
    "#scanner-section .section-heading h2": "Smart Market Scanner",
    "#scan": "Refresh scanner",
    "#scanner-section .section-description": "Compare technical bias, scores and risk context across selected markets.",
    "#scanner-section .table-wrap th:nth-child(1)": "Asset",
    "#scanner-section .table-wrap th:nth-child(2)": "Setup",
    "#scanner-section .table-wrap th:nth-child(3)": "Strategy / Direction",
    "#scanner-section .table-wrap th:nth-child(4)": "Strategy Score",
    "#scanner-section .table-wrap th:nth-child(5)": "Evidence Alignment",
    ".table-wrap .muted": "Scanner has not run yet.",
    "#derivatives .eyebrow": "ADVANCED MARKET DATA",
    "#derivatives h3": "Derivatives Intelligence",
    "#derivatives > p": "Funding rates, open interest, liquidations and futures market context.",
    "#derivatives .module-status": "LIVE MARKET DATA",
    "#confluence-description": "Cross-check technical analysis against order-book and funding data when available and validated.",
    "#unified-intelligence .unified-intelligence-heading .eyebrow": "UNIFIED EVIDENCE ENGINE",
    "#unified-intelligence h4": "Signal validation & risk",
    "#unified-quality": "Awaiting data",
    "#unified-intelligence .unified-metrics > div:nth-child(1) span": "Overall assessment",
    "#unified-intelligence .unified-metrics > div:nth-child(2) span": "Directional alignment",
    "#unified-intelligence .unified-metrics > div:nth-child(3) span": "Data quality",
    "#unified-intelligence .unified-metrics > div:nth-child(4) span": "Risk level",
    "#unified-intelligence .unified-evidence-grid article:first-child h5": "Evidence modules",
    "#unified-intelligence .unified-evidence-grid article:last-child h5": "Conflicts & risk flags",
    "#unified-method": "Funding and open-interest snapshots are context only. Unverified order-book depth is excluded from directional scoring.",
    "#alerts .eyebrow": "SIGNAL MONITORING",
    "#alerts h3": "Smart Alerts",
    "#portfolio .eyebrow": "RISK MANAGEMENT",
    "#portfolio h3": "Portfolio Intelligence",
    "#portfolio > p": "Watchlists, virtual portfolio tracking and portfolio risk insights.",
    "#portfolio .module-status": "PLANNED MODULE",
    "footer.disclaimer": "Educational analysis only — not investment advice. Scores represent rule-based technical confluence, not probabilities of profit. No outcome is guaranteed. Futures leverage and liquidation are not modeled."
  }
};


const dynamicTranslations = {
  ar: {
    "Bullish": "صعودي",
    "Bearish": "هبوطي",
    "Neutral": "محايد",
    "Mixed / Neutral": "مختلط / محايد",
    "Complete": "مكتملة",
    "Partial": "جزئية",
    "Unavailable": "غير متاحة",
    "available": "متاح",
    "context_only": "سياق فقط",
    "normalized": "تم التحقق من الوحدات",
    "unavailable_or_unverified_units": "غير متاح أو وحداته غير مؤكدة",
    "High": "مرتفع",
    "Moderate": "متوسط",
    "Lower": "منخفض",
    "Elevated Futures risk — leverage/liquidation not modeled": "مخاطر العقود الآجلة مرتفعة — الرافعة والتصفية غير محسوبتين",
    "Price > EMA20 > EMA50.": "السعر أعلى من EMA20 وEMA50 بترتيب صعودي.",
    "Price < EMA20 < EMA50.": "السعر أقل من EMA20 وEMA50 بترتيب هبوطي.",
    "Price is above EMA20.": "السعر أعلى من EMA20.",
    "Price is below EMA20.": "السعر أقل من EMA20.",
    "Price is above EMA200.": "السعر أعلى من EMA200.",
    "Price is below EMA200.": "السعر أقل من EMA200.",
    "RSI indicates positive, not extreme momentum.": "مؤشر RSI يشير إلى زخم إيجابي غير مبالغ فيه.",
    "RSI is overbought.": "مؤشر RSI يشير إلى تشبع شرائي.",
    "RSI is oversold; bounce is unconfirmed.": "مؤشر RSI يشير إلى تشبع بيعي، والارتداد غير مؤكد.",
    "RSI is below its midpoint.": "مؤشر RSI أقل من نقطة المنتصف.",
    "MACD is above signal.": "مؤشر MACD أعلى من خط الإشارة.",
    "MACD is below signal.": "مؤشر MACD أقل من خط الإشارة.",
    "Volume is at least 1.5x its 20-candle average.": "حجم التداول يبلغ 1.5 مرة على الأقل من متوسط 20 شمعة.",
    "Volume is below 70% of its 20-candle average.": "حجم التداول أقل من 70% من متوسط 20 شمعة.",
    "No indicator signals were available for this candle set.": "لا توجد إشارات مؤشرات متاحة لهذه الشموع.",
    "Support": "الدعم",
    "Resistance": "المقاومة",
    "Lower": "منخفض",
    "Limited": "محدود",
    "Technical": "التحليل الفني",
    "Order book": "دفتر الأوامر",
    "Funding context": "سياق معدل التمويل",
    "STATUS": "الحالة",
    "Waiting for data": "بانتظار البيانات",
    "Waiting for a complete signal": "بانتظار إشارة مكتملة",
    "Order book imbalance": "اختلال دفتر الأوامر",
    "Technical only": "التحليل الفني فقط",
    "Upside reference": "المستوى المرجعي الصاعد",
    "Downside reference": "المستوى المرجعي الهابط",
    "price": "السعر",
    "ema20": "المتوسط المتحرك EMA20",
    "ema50": "المتوسط المتحرك EMA50",
    "ema200": "المتوسط المتحرك EMA200",
    "rsi14": "مؤشر RSI (14)",
    "macd": "مؤشر MACD",
    "macd_signal": "خط إشارة MACD",
    "atr14": "متوسط المدى الحقيقي ATR (14)",
    "volume_ratio": "نسبة حجم التداول"
  }
};

function translated(value) {
  if (currentLanguage !== "ar" || value == null) return value;
  return dynamicTranslations.ar[value] || value;
}

function message(key) {
  const messages = {
    ar: {
      "Analyze market": "حلّل السوق",
      "Loading…": "جارٍ التحميل…",
      "Loading market data…": "جارٍ تحميل بيانات السوق…",
      "Enter a trading pair, for example BTCUSDT.": "أدخل زوج تداول، مثل BTCUSDT.",
      "Unable to analyze this market.": "تعذر تحليل هذا السوق.",
      "Analysis updated": "تم تحديث التحليل",
      "Refreshing…": "جارٍ التحديث…",
      "Refresh scanner": "تحديث الماسح",
      "Scanning selected markets…": "جارٍ فحص الأسواق المحددة…",
      "No market data could be loaded. Try again shortly.": "تعذر تحميل بيانات السوق. حاول مرة أخرى بعد قليل.",
      "Scanner unavailable.": "الماسح غير متاح حاليًا.",
      "Chart library unavailable": "مكتبة الرسم البياني غير متاحة",
      "Candlestick chart": "الرسم البياني للشموع",
      "Awaiting analysis": "في انتظار التحليل",
      "Scanner has not run yet.": "لم يتم تشغيل الماسح بعد.",
      "Market data service is temporarily unavailable. Please try again.": "خدمة بيانات السوق غير متاحة مؤقتًا؛ ستتم إعادة المحاولة، حاول بعد لحظات.",
      "The server could not complete this request. Please try again.": "تعذر على الخادم إكمال الطلب. حاول مرة أخرى بعد قليل."
    },
    en: {}
  };
  if (currentLanguage !== "ar") return key;
  if (key.startsWith("Analysis updated for ")) {
    return `تم تحديث التحليل لـ ${key.slice(21).replace(/\\.$/, "")}.`;
  }
  return messages.ar[key] || key;
}

function indicatorLabel(key) {
  const normalized = key.toLowerCase();
  const extraArabic = {
    adx14: "قوة الاتجاه ADX", plus_di14: "مؤشر الاتجاه الموجب",
    minus_di14: "مؤشر الاتجاه السالب", bb_upper: "الحد العلوي لبولينجر",
    bb_middle: "متوسط بولينجر", bb_lower: "الحد السفلي لبولينجر",
    stochastic_k: "مؤشر ستوكاستك"
  };
  return currentLanguage === "ar"
    ? (dynamicTranslations.ar[normalized] || extraArabic[normalized] || key.replaceAll("_", " ").toUpperCase())
    : key.replaceAll("_", " ").toUpperCase();
}

function applyAlertLanguage(lang) {
  const ar = lang === "ar";

  byId("alerts").querySelector(".section-description").textContent =
    ar ? "أنشئ تنبيهات وراقب ظروف السوق تلقائيًا." : "Create alerts and monitor market conditions automatically.";

  byId("alert-type").previousElementSibling.textContent =
    ar ? "نوع التنبيه" : "ALERT TYPE";

  const options = {
    score: ["وصول التقييم الفني إلى", "Technical score reaches"],
    bullish: ["إشارة صعودية", "Bullish signal"],
    bearish: ["إشارة هبوطية", "Bearish signal"],
    price_above: ["ارتفاع السعر فوق", "Price rises above"],
    price_below: ["هبوط السعر تحت", "Price falls below"]
  };

  Array.from(byId("alert-type").options).forEach((option) => {
    option.textContent = options[option.value]?.[ar ? 0 : 1] || option.value;
  });

  byId("add-alert").textContent = ar ? "إنشاء تنبيه" : "Create alert";
  byId("clear-alerts").textContent = ar ? "مسح الكل" : "Clear all";

  updateAlertValueField();
  renderAlerts();
}


