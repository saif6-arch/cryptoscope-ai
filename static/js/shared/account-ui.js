/* Optional Free account UI. Public market pages remain accessible without sign-in. */
(() => {
  "use strict";
  if (document.getElementById("cs-account-trigger")) return;
  const apiBase = (window.CRYPTOSCOPE_API_BASE || "").replace(/\/+$/, "");
  const url = (path) => apiBase + path;
  const ar = () => document.documentElement.lang === "ar" || document.documentElement.dir === "rtl";
  const copy = () => ar() ? {
    account:"الحساب", signIn:"تسجيل الدخول", create:"إنشاء حساب", email:"البريد الإلكتروني",
    password:"كلمة المرور", submitIn:"دخول", submitUp:"إنشاء الحساب", google:"المتابعة باستخدام Google",
    googleOff:"تسجيل Google غير مُعدّ حاليًا", free:"الخطة الأساسية", planLimits:"حدود خطتك", alertsLimit:"التنبيهات", holdingsLimit:"أصول المحفظة", candlesLimit:"شموع الاختبار", watchlistPlanLimit:"رموز قائمة المتابعة", watchlistTitle:"قائمة المتابعة", watchlistAdd:"إضافة", watchlistPlaceholder:"مثال: BTCUSDT", watchlistEmpty:"لا توجد أصول في قائمة المتابعة بعد.", watchlistLimit:"الحد الأقصى", logout:"تسجيل الخروج",
    close:"إغلاق", switchIn:"لديك حساب؟ سجّل الدخول", switchUp:"ليس لديك حساب؟ أنشئ حسابًا",
    minPass:"كلمة المرور يجب ألا تقل عن 12 حرفًا.", loading:"جارٍ التنفيذ…",
    publicNote:"التحليل الأساسي متاح للعامة. بعض أدوات التحليل المتقدم وحدود الاستخدام تعتمد على الخطة.",
    planCatalogTitle:"مقارنة الخطط", planCatalogNote:"مقارنة المزايا والحدود. لا يتم تفعيل الاشتراكات المدفوعة من هذه الشاشة.", planFeatures:"المزايا", planLimitsTitle:"حدود الاستخدام", featureNames:{market_regime:"تصنيف حالة السوق",multi_timeframe:"تأكيد الاتجاه عبر الأطر الزمنية",advanced_signal_context:"سياق الإشارات المتقدم",basic_analysis:"التحليل الأساسي",market_scanner:"ماسح الأسواق",portfolio_analytics:"تحليلات المحفظة",smart_alerts:"التنبيهات الذكية",backtesting:"الاختبار التاريخي"}, included:"متاح", notIncluded:"غير متاح",
    welcome:"أنت مسجّل الدخول", profile:"الملف الشخصي", exchangeTab:"منصات التداول", settings:"الإعدادات", language:"لغة الواجهة", arabic:"العربية", english:"English", saved:"تم حفظ الإعدادات", error:"تعذّر إكمال الطلب. حاول مرة أخرى.",
    googleSetup:"تسجيل Google غير متاح حتى يكتمل إعداد بيانات OAuth في الاستضافة.",
    exchange:"ربط منصة تداول", testnetOnly:"Binance Spot Testnet فقط — أموال تجريبية وليست حقيقية.",
    apiKey:"مفتاح API التجريبي", apiSecret:"المفتاح السري", connectExchange:"تحقق واربط",
    mfaTitle:"المصادقة الثنائية", mfaOff:"فعّل تطبيق المصادقة قبل ربط منصة التداول أو إرسال الأوامر.", mfaSetup:"إعداد المصادقة الثنائية", mfaCode:"رمز المصادقة المكوّن من 6 أرقام", mfaEnable:"تأكيد وتفعيل", mfaOn:"المصادقة الثنائية مفعّلة. أدخل رمزًا جديدًا لكل عملية حساسة.", mfaSecret:"احفظ هذا المفتاح في تطبيق Authenticator، ولن نعرضه مرة أخرى.",
    disconnectExchange:"فصل الحساب", refreshBalance:"تحديث الرصيد", noExchange:"لا يوجد حساب Binance تجريبي مربوط.",
    testnetCreate:"أنشئ مفاتيح Spot Testnet من موقع Binance الرسمي. لا تستخدم مفاتيح حسابك الحقيقي هنا.",
    connected:"تم الاتصال بحساب Binance التجريبي", balances:"الأرصدة التجريبية",
    symbol:"زوج التداول", side:"الاتجاه", buy:"شراء", sell:"بيع", orderType:"نوع الأمر",
    market:"سوق", limit:"محدد", quantity:"الكمية", price:"السعر", confirmOrder:"أؤكد إرسال هذا الأمر التجريبي",
    sendOrder:"إرسال أمر تجريبي", orderAccepted:"قبلت Binance الأمر التجريبي", orderUncertain:"حالة الأمر غير مؤكدة؛ راجع سجل Testnet قبل أي محاولة أخرى.",
    noWithdraw:"صلاحية السحب غير مطلوبة ولا تُستخدم.", checkOrder:"تحقق من حالة الأمر", disconnectWarning:"فصل الربط لا يلغي الأوامر المفتوحة على Binance Testnet؛ ألغِها من سجل الأوامر أولًا.", history:"سجل الأوامر التجريبية", noOrders:"لا توجد أوامر مسجلة حتى الآن."
  } : {
    account:"Account", signIn:"Sign in", create:"Create free account", email:"Email address",
    password:"Password", submitIn:"Sign in", submitUp:"Create account", google:"Continue with Google",
    googleOff:"Google sign-in is not configured", free:"Free plan", planLimits:"Plan limits", alertsLimit:"Alerts", holdingsLimit:"Portfolio assets", candlesLimit:"Backtest candles", watchlistPlanLimit:"Watchlist symbols", watchlistTitle:"Watchlist", watchlistAdd:"Add", watchlistPlaceholder:"Example: BTCUSDT", watchlistEmpty:"Your watchlist is empty.", watchlistLimit:"Maximum", logout:"Sign out",
    close:"Close", switchIn:"Already have an account? Sign in", switchUp:"New here? Create an account",
    minPass:"Password must be at least 12 characters.", loading:"Working…",
    publicNote:"Basic analysis remains public. Advanced analysis features and usage limits depend on your plan.",
    planCatalogTitle:"Plan comparison", planCatalogNote:"Compare included features and usage limits. Paid subscriptions cannot be activated from this screen.", planFeatures:"Features", planLimitsTitle:"Usage limits", featureNames:{market_regime:"Market regime detection",multi_timeframe:"Multi-timeframe confirmation",advanced_signal_context:"Advanced signal context",basic_analysis:"Basic analysis",market_scanner:"Market scanner",portfolio_analytics:"Portfolio analytics",smart_alerts:"Smart alerts",backtesting:"Backtesting"}, included:"Included", notIncluded:"Not included",
    welcome:"You are signed in", profile:"Profile", exchangeTab:"Exchanges", settings:"Settings", language:"Interface language", arabic:"العربية", english:"English", saved:"Settings saved", error:"The request could not be completed. Please try again.",
    googleSetup:"Google sign-in is unavailable until OAuth credentials are configured in hosting.",
    exchange:"Exchange connection", testnetOnly:"Binance Spot Testnet only — simulated funds, not real money.",
    apiKey:"Testnet API key", apiSecret:"API secret", connectExchange:"Verify and connect",
    mfaTitle:"Two-factor authentication", mfaOff:"Enable an authenticator app before linking an exchange or submitting orders.", mfaSetup:"Set up authenticator", mfaCode:"6-digit authenticator code", mfaEnable:"Verify and enable", mfaOn:"Authenticator MFA is enabled. Enter a fresh code for each sensitive action.", mfaSecret:"Save this secret in your authenticator app. It will not be shown again.",
    disconnectExchange:"Disconnect", refreshBalance:"Refresh balances", noExchange:"No Binance Testnet account connected.",
    testnetCreate:"Create Spot Testnet keys on Binance's official Testnet site. Never use your real account keys here.",
    connected:"Connected to Binance Testnet", balances:"Testnet balances",
    symbol:"Trading pair", side:"Side", buy:"Buy", sell:"Sell", orderType:"Order type",
    market:"Market", limit:"Limit", quantity:"Quantity", price:"Price", confirmOrder:"I confirm this test order",
    sendOrder:"Submit test order", orderAccepted:"Binance accepted the Testnet order", orderUncertain:"Order status is uncertain; check Testnet order history before any retry.",
    noWithdraw:"Withdrawal permission is neither requested nor used.", checkOrder:"Check order status", disconnectWarning:"Disconnecting does not cancel open Binance Testnet orders; cancel them in Binance order history first.", history:"Testnet order history", noOrders:"No recorded orders yet."
  };
  const style = document.createElement("style");
  style.id = "cs-account-styles";
  style.textContent = [
    "#cs-account-trigger{display:inline-flex;align-items:center;justify-content:center;gap:7px;flex:0 0 auto;min-width:max-content;min-height:40px;padding:0 12px;white-space:nowrap;overflow-wrap:normal;word-break:keep-all;border:1px solid #6A5125;border-radius:9px;background:#211A0D;color:#F0D18C;font-size:10px;font-weight:800}",
    "#cs-account-modal{position:fixed;inset:0;z-index:1000;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;padding:18px;box-sizing:border-box;overflow-x:clip;background:#000b}",
    "#cs-account-modal[hidden]{display:none!important}",
    "#cs-account-modal,#cs-account-modal *{box-sizing:border-box;min-width:0;max-width:100%}",
    "#cs-account-modal{inset:0;left:0;right:0;width:100vw;max-width:100vw;display:block;padding:8px;overflow-x:clip;overflow-y:auto}",
    ".cs-account-card{box-sizing:border-box;min-width:0;width:100%;max-width:430px;margin:0 auto;padding:24px;overflow-x:clip;border:1px solid #6A5125;border-radius:16px;background:#111319;color:#E6E8ED;box-shadow:0 24px 80px #000b}",
    ".cs-account-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}",
    ".cs-account-head h2{margin:0;color:#fff;font-size:20px}",
    ".cs-account-close{min-width:34px;min-height:34px;padding:0;background:#20232B;color:#fff}",
    ".cs-account-form{display:grid;gap:12px}",
    ".cs-account-form label{display:grid;gap:6px;color:#B7B7B7;font-size:11px}",
    ".cs-account-form input{min-height:43px;padding:0 11px;border:1px solid #30343E;border-radius:8px;background:#17191F;color:#fff}",
    ".cs-account-submit,.cs-account-google{width:100%;min-height:43px;border-radius:9px;font-weight:800}",
    ".cs-account-submit{background:linear-gradient(135deg,#D6A84B,#8F6B2A);color:#111}",
    ".cs-account-google{border:1px solid #454545;background:#20232B;color:#fff}",
    ".cs-account-switch{display:block;margin:14px 0 0;padding:0;border:0;background:none;color:#F0D18C;text-align:start;font-size:11px}",
    ".cs-account-note,.cs-account-status{margin:12px 0 0;color:#A7A7A7;font-size:11px;line-height:1.65}",
    ".cs-account-status[data-error=true]{color:#E34D59}",
    ".cs-account-user{display:grid;gap:9px}.cs-account-user strong{color:#fff;overflow-wrap:anywhere}",
    ".cs-account-free{color:#F0D18C;font-size:11px;font-weight:800}",
    "@media(max-width:600px){.cs-account-card{padding:19px}.cs-plan-catalog-grid{grid-template-columns:minmax(0,1fr)!important;width:100%;max-width:100%;overflow-x:clip}.cs-plan-catalog-grid>article{width:100%;min-width:0;max-width:100%;overflow-wrap:anywhere}}"
  ].join("");
  document.head.append(style);

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.id = "cs-account-trigger";
  const renderTrigger = (label) => {
    trigger.replaceChildren();
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor"); icon.setAttribute("stroke-width", "1.8");
    icon.setAttribute("stroke-linecap", "round"); icon.setAttribute("stroke-linejoin", "round");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = '<circle cx="12" cy="8" r="3.5"></circle><path d="M5 20c.8-3.4 3.1-5.1 7-5.1s6.2 1.7 7 5.1"></path>';
    const labelNode = document.createElement("span"); labelNode.textContent = label; trigger.append(icon, labelNode);
  };
  renderTrigger(copy().account);
  const topbar = document.querySelector(".topbar-right");
  if (topbar) topbar.append(trigger);

  const modal = document.createElement("div");
  modal.id = "cs-account-modal";
  modal.hidden = true;
  modal.innerHTML = '<section class="cs-account-card" role="dialog" aria-modal="true" aria-labelledby="cs-account-title">' +
    '<div class="cs-account-head"><h2 id="cs-account-title"></h2><button type="button" class="cs-account-close" aria-label="Close">×</button></div>' +
    '<div id="cs-account-body"></div><p class="cs-account-status" id="cs-account-status" role="status" aria-live="polite"></p></section>';
  document.body.append(modal);
  const body = modal.querySelector("#cs-account-body");
  const title = modal.querySelector("#cs-account-title");
  const status = modal.querySelector("#cs-account-status");
  const close = () => { modal.hidden = true; trigger.focus(); };
  const show = () => { modal.hidden = false; modal.querySelector("input")?.focus(); };
  modal.querySelector(".cs-account-close").addEventListener("click", close);
  modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.hidden) close(); });
  trigger.addEventListener("click", async () => { show(); await refreshAccount(); });
  // Deep links from account-gated tools must open the sign-in/profile surface immediately.
  if (window.location.hash === "#account" ||
      new URLSearchParams(window.location.search).get("account") === "login") {
    window.setTimeout(() => trigger.click(), 0);
  }

  let mode = "login";
  let currentUser = null;
  let currentEntitlements = null;
  let currentPlanCatalog = null;
  let googleReady = false;
  const setStatus = (message, error) => {
    status.textContent = message || "";
    status.dataset.error = error ? "true" : "false";
  };
  const button = (label, cls, action) => {
    const node = document.createElement("button");
    node.type = "button"; node.className = cls; node.textContent = label;
    node.addEventListener("click", action);
    return node;
  };
  async function request(path, options) {
    const response = await fetch(url(path), Object.assign({credentials:"include",headers:{"Accept":"application/json"}}, options || {}));
    let data = null;
    try { data = response.status === 204 ? null : await response.json(); } catch (_) {}
    if (!response.ok) { const error = new Error(data && data.detail ? data.detail : copy().error); error.status = response.status; throw error; }
    return data;
  }
  const ACCOUNT_DATA_KEYS = {
    preferences: "cryptoscope-account-preferences",
    alerts: "cryptoscope-smart-alerts",
    portfolio: "cryptoscope-virtual-portfolio-v1",
    watchlist: "cryptoscope-watchlist-v1"
  };
  const lastSavedAccountData = new Map();
  async function saveAccountData(namespace, payload) {
    if (!currentUser || !Object.prototype.hasOwnProperty.call(ACCOUNT_DATA_KEYS, namespace)) return;
    const serialized = JSON.stringify(payload);
    if (lastSavedAccountData.get(namespace) === serialized) return;
    lastSavedAccountData.set(namespace, serialized);
    try {
      await request("/api/account/data/" + namespace, {
        method: "PUT",
        headers: {"Accept":"application/json","Content-Type":"application/json"},
        body: JSON.stringify({payload})
      });
    } catch (error) {
      lastSavedAccountData.delete(namespace);
      console.warn("Could not sync saved account data:", namespace, error);
    }
  }
  async function syncAccountData() {
    if (!currentUser) return;
    for (const [namespace, storageKey] of Object.entries(ACCOUNT_DATA_KEYS)) {
      const remote = await request("/api/account/data/" + namespace);
      let localPayload = null;
      try {
        const localRaw = localStorage.getItem(storageKey);
        if (localRaw !== null) localPayload = JSON.parse(localRaw);
      } catch (_) {}
      const localPortfolio = namespace === "portfolio"
        ? (Array.isArray(localPayload) ? localPayload : Array.isArray(localPayload?.holdings) ? localPayload.holdings : [])
        : null;
      if (remote.payload === null) {
        if (localPayload !== null) await saveAccountData(namespace, namespace === "portfolio" ? localPortfolio : localPayload);
        continue;
      }
      // A fresh/empty cloud account must not replace a populated browser portfolio.
      const remotePortfolio = namespace === "portfolio"
        ? (Array.isArray(remote.payload) ? remote.payload : Array.isArray(remote.payload?.holdings) ? remote.payload.holdings : [])
        : null;
      const localAlerts = namespace === "alerts" && Array.isArray(localPayload) ? localPayload : [];
      const remoteAlerts = namespace === "alerts" && Array.isArray(remote.payload) ? remote.payload : null;
      const resolvedPayload = namespace === "portfolio" && remotePortfolio.length === 0 && localPortfolio?.length
        ? localPortfolio
        : namespace === "alerts" && remoteAlerts && remoteAlerts.length === 0 && localAlerts.length
          ? localAlerts
          : (namespace === "portfolio" ? remotePortfolio : remote.payload);
      const serialized = JSON.stringify(resolvedPayload);
      if (resolvedPayload === remote.payload) lastSavedAccountData.set(namespace, serialized);
      else lastSavedAccountData.delete(namespace);
      localStorage.setItem(storageKey, namespace === "portfolio"
        ? JSON.stringify({version: 1, holdings: resolvedPayload})
        : serialized);
      window.dispatchEvent(new CustomEvent("cryptoscope:account-data-loaded", {
        detail: {namespace, payload: resolvedPayload, localPayload}
      }));
      if (resolvedPayload !== remote.payload) await saveAccountData(namespace, resolvedPayload);
    }
  }
  window.CryptoScopeAccountData = {save: saveAccountData};

  async function loadGoogleStatus() {
    try { const result = await request("/api/auth/google/status"); googleReady = !!result.configured; }
    catch (_) { googleReady = false; }
  }
  async function refreshAccount() {
    setStatus("");
    try { currentUser = await request("/api/auth/me"); }
    catch (_) { currentUser = null; }
    currentEntitlements = null;
    try { currentPlanCatalog = (await request("/api/auth/plans"))?.plans || null; } catch (_) { currentPlanCatalog = null; }
    if (currentUser) {
      try { currentEntitlements = await request("/api/auth/entitlements"); }
      catch (_) { currentEntitlements = null; }
    }
    await loadGoogleStatus();
    render();
    if (currentUser) {
      try { await syncAccountData(); }
      catch (error) { setStatus(error.message || copy().error, true); }
    }
  }
  async function renderExchange(panel, t) {
    const section = document.createElement("section");
    section.className = "cs-exchange-panel";
    section.style.cssText = "display:grid;gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid #39332A";
    const heading = document.createElement("strong");
    heading.textContent = t.exchange;
    const note = document.createElement("p");
    note.className = "cs-account-note";
    note.textContent = t.testnetOnly + " " + t.testnetCreate + " " + t.noWithdraw + " " + t.disconnectWarning;
    const state = document.createElement("p");
    state.className = "cs-account-status";
    state.setAttribute("role", "status");
    const field = (labelText, type, name, required = true) => {
      const label = document.createElement("label");
      label.style.cssText = "display:grid;gap:6px;color:#B7B7B7;font-size:11px";
      label.textContent = labelText;
      const input = document.createElement("input");
      input.type = type; input.name = name; input.required = required;
      input.autocomplete = "off"; input.maxLength = 128;
      input.style.cssText = "min-height:40px;padding:0 10px;border:1px solid #30343E;border-radius:8px;background:#17191F;color:#fff";
      label.append(input);
      return {label, input};
    };
    const action = (label, callback, cls = "cs-account-submit") => {
      const node = button(label, cls, callback);
      node.style.cssText = "min-height:39px;padding:8px 12px;border:1px solid #6A5125;border-radius:8px;background:#211A0D;color:#F0D18C;font-weight:800";
      return node;
    };
    section.append(heading, note);
    const mfaBox = document.createElement("div");
    mfaBox.className = "cs-account-note";
    const mfaHeading = document.createElement("strong"); mfaHeading.textContent = t.mfaTitle;
    const mfaState = document.createElement("p");
    const mfaCode = field(t.mfaCode, "text", "mfa_code");
    mfaCode.input.inputMode = "numeric"; mfaCode.input.maxLength = 6; mfaCode.input.pattern = "[0-9]{6}";
    mfaBox.append(mfaHeading, mfaState);
    let mfaEnabled = false;
    try { mfaEnabled = (await request("/api/auth/mfa/status")).enabled === true; } catch (_) {}
    if (!mfaEnabled) {
      mfaState.textContent = t.mfaOff;
      const setupButton = action(t.mfaSetup, async () => {
        setupButton.disabled = true;
        try {
          const setup = await request("/api/auth/mfa/setup", {method:"POST"});
          const secretNode = document.createElement("code"); secretNode.textContent = setup.secret;
          const secretNote = document.createElement("p"); secretNote.textContent = t.mfaSecret;
          const enableButton = action(t.mfaEnable, async () => {
            enableButton.disabled = true;
            try {
              await request("/api/auth/mfa/enable", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:mfaCode.input.value})});
              section.replaceWith(await buildExchangePanel(panel, t));
            } catch (error) { mfaState.textContent = error.message || t.error; enableButton.disabled = false; }
          });
          mfaBox.append(secretNote, secretNode, mfaCode.label, enableButton);
          setupButton.remove();
        } catch (error) { mfaState.textContent = error.message || t.error; setupButton.disabled = false; }
      });
      mfaBox.append(setupButton);
    } else {
      mfaState.textContent = t.mfaOn;
      mfaBox.append(mfaCode.label);
    }
    section.append(mfaBox);
    if (!mfaEnabled) { panel.append(section); return; }
    let connection;
    try { connection = await request("/api/exchanges/binance/status"); }
    catch (error) { state.textContent = error.message || t.error; state.dataset.error = "true"; section.append(state); panel.append(section); return; }
    if (!connection.connected) {
      state.textContent = t.noExchange;
      const form = document.createElement("form");
      form.className = "cs-account-form";
      const key = field(t.apiKey, "password", "api_key");
      const secret = field(t.apiSecret, "password", "api_secret"); secret.input.maxLength = 256;
      const submit = document.createElement("button");
      submit.type = "submit"; submit.className = "cs-account-submit"; submit.textContent = t.connectExchange;
      form.append(key.label, secret.label);
      if (mfaEnabled) form.append(mfaCode.label);
      form.append(submit);
      form.addEventListener("submit", async (event) => {
        event.preventDefault(); submit.disabled = true; state.textContent = t.loading;
        try {
          await request("/api/exchanges/binance/connect", {
            method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify({api_key:key.input.value,api_secret:secret.input.value,mfa_code:mfaCode.input.value})
          });
          key.input.value = ""; secret.input.value = "";
          state.textContent = t.connected; state.dataset.error = "false";
          section.replaceWith(await buildExchangePanel(panel, t));
        } catch (error) { key.input.value = ""; secret.input.value = ""; state.textContent = error.message || t.error; state.dataset.error = "true"; submit.disabled = false; }
      });
      section.append(state, form);
      panel.append(section);
      return;
    }
    state.textContent = t.connected + " (" + (connection.api_key_hint || "••••") + ")";
    const balanceBox = document.createElement("div");
    balanceBox.className = "cs-account-note";
    const refresh = action(t.refreshBalance, async () => {
      refresh.disabled = true; balanceBox.textContent = t.loading;
      try {
        const data = await request("/api/exchanges/binance/account");
        balanceBox.replaceChildren();
        const titleNode = document.createElement("strong"); titleNode.textContent = t.balances;
        balanceBox.append(titleNode);
        for (const item of data.balances || []) {
          const line = document.createElement("div");
          line.textContent = item.asset + ": " + item.free + " (locked: " + item.locked + ")";
          balanceBox.append(line);
        }
        if (!data.balances || !data.balances.length) balanceBox.append(document.createTextNode("—"));
      } catch (error) { balanceBox.textContent = error.message || t.error; }
      refresh.disabled = false;
    });
    const orderForm = document.createElement("form");
    orderForm.className = "cs-account-form";
    const symbol = field(t.symbol, "text", "symbol"); symbol.input.value = "BTCUSDT"; symbol.input.maxLength = 20;
    const side = document.createElement("select");
    side.style.cssText = "min-height:40px;background:#17191F;color:#fff;border:1px solid #30343E;border-radius:8px";
    for (const [value,label] of [["BUY",t.buy],["SELL",t.sell]]) { const option=document.createElement("option"); option.value=value; option.textContent=label; side.append(option); }
    const sideLabel = document.createElement("label"); sideLabel.textContent=t.side; sideLabel.append(side);
    const type = document.createElement("select");
    type.style.cssText = side.style.cssText;
    for (const [value,label] of [["MARKET",t.market],["LIMIT",t.limit]]) { const option=document.createElement("option"); option.value=value; option.textContent=label; type.append(option); }
    const typeLabel = document.createElement("label"); typeLabel.textContent=t.orderType; typeLabel.append(type);
    const quantity = field(t.quantity, "text", "quantity"); quantity.input.inputMode="decimal"; quantity.input.placeholder="0.001";
    const price = field(t.price, "text", "price", false); price.input.inputMode="decimal"; price.input.placeholder="optional";
    type.addEventListener("change", () => { price.label.hidden = type.value !== "LIMIT"; price.input.required = type.value === "LIMIT"; });
    price.label.hidden = true;
    const confirmLabel = document.createElement("label");
    confirmLabel.style.cssText = "display:flex;align-items:center;gap:8px;color:#F0D18C;font-size:11px";
    const confirm = document.createElement("input"); confirm.type="checkbox"; confirm.required=true;
    confirmLabel.append(confirm, document.createTextNode(t.confirmOrder));
    const send = document.createElement("button"); send.type="submit"; send.className="cs-account-submit"; send.textContent=t.sendOrder;
    orderForm.append(symbol.label, sideLabel, typeLabel, quantity.label, price.label);
    if (mfaEnabled) orderForm.append(mfaCode.label);
    orderForm.append(confirmLabel, send);
    let pendingOrderKey = null;
    const reconcile = action(t.checkOrder, async () => {
      if (!pendingOrderKey) return;
      reconcile.disabled = true;
      try {
        const result = await request("/api/exchanges/binance/order-intents/" + encodeURIComponent(pendingOrderKey));
        state.textContent = t.orderAccepted + ": " + result.exchange_order_id + " — " + result.status;
        state.dataset.error = "false";
        pendingOrderKey = null;
        reconcile.hidden = true;
      } catch (error) {
        state.textContent = error.message || t.orderUncertain;
        state.dataset.error = "true";
      }
      reconcile.disabled = false;
    });
    reconcile.hidden = true;
    orderForm.addEventListener("submit", async (event) => {
      event.preventDefault(); send.disabled=true; state.textContent=t.loading;
      try {
        if (!pendingOrderKey) pendingOrderKey = Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2,"0")).join("");
        const payload = {symbol:symbol.input.value,side:side.value,order_type:type.value,quantity:quantity.input.value,confirm:confirm.checked,mfa_code:mfaCode.input.value};
        if (type.value === "LIMIT") payload.price = price.input.value;
        const result = await request("/api/exchanges/binance/orders", {
          method:"POST", headers:{"Content-Type":"application/json","Idempotency-Key":pendingOrderKey},
          body:JSON.stringify(payload)
        });
        state.textContent = t.orderAccepted + ": " + result.exchange_order_id + " — " + result.status;
        pendingOrderKey = null;
        reconcile.hidden = true;
        state.dataset.error = "false";
      } catch (error) { state.textContent = error.message || t.orderUncertain; state.dataset.error = "true"; if (error.status && error.status >= 400 && error.status < 500 && error.status !== 409) { pendingOrderKey = null; reconcile.hidden = true; } else { reconcile.hidden = !pendingOrderKey; } }
      confirm.checked = false;
      send.disabled=false;
    });
    const historyBox = document.createElement("div");
    historyBox.className = "cs-account-note";
    const historyButton = action(t.history, async () => {
      historyButton.disabled = true;
      historyBox.textContent = t.loading;
      try {
        const data = await request("/api/exchanges/binance/orders/history");
        historyBox.replaceChildren();
        const heading = document.createElement("strong"); heading.textContent = t.history;
        historyBox.append(heading);
        if (!data.orders || !data.orders.length) historyBox.append(document.createTextNode(t.noOrders));
        for (const item of data.orders || []) {
          const line = document.createElement("div");
          line.style.cssText = "padding:8px 0;border-bottom:1px solid #30343E;overflow-wrap:anywhere";
          line.textContent = [item.created_at, item.symbol, item.side, item.type, item.quantity, item.price || "", item.status, "#" + item.exchange_order_id].filter(Boolean).join(" · ");
          historyBox.append(line);
        }
      } catch (error) { historyBox.textContent = error.message || t.error; }
      historyButton.disabled = false;
    });
    const disconnect = action(t.disconnectExchange, async () => {
      if (!window.confirm(t.disconnectExchange + "?")) return;
      disconnect.disabled=true;
      try { await request("/api/exchanges/binance/disconnect", {method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:mfaCode.input.value})}); section.replaceWith(await buildExchangePanel(panel,t)); }
      catch (error) { state.textContent=error.message || t.error; state.dataset.error="true"; disconnect.disabled=false; }
    });
    section.append(state, refresh, balanceBox, orderForm, reconcile, historyButton, historyBox, disconnect);
    return section;
  }
  async function buildExchangePanel(panel, t) {
    const holder = document.createElement("div");
    await renderExchange(holder, t);
    return holder.firstElementChild;
  }
  async function render() {
    const t = copy();
    renderTrigger(currentUser ? t.account + " · " + (currentUser.email || "") : t.account);
    body.replaceChildren();
    if (currentUser) {
      title.textContent = t.account;
      const panel = document.createElement("div"); panel.className = "cs-account-user";
      const greeting = document.createElement("strong"); greeting.textContent = currentUser.email || "";
      const plan = document.createElement("span"); plan.className = "cs-account-free";
      const planCode = currentEntitlements?.plan || "free";
      plan.textContent = planCode === "premium" ? "Premium" : planCode === "pro" ? "Pro" : t.free;
      const planLimits = document.createElement("p"); planLimits.className = "cs-account-note";
      const limits = currentEntitlements?.limits || {};
      planLimits.textContent = t.planLimits + ": " + t.alertsLimit + " " + (limits.active_alerts ?? "—") + " · " + t.holdingsLimit + " " + (limits.portfolio_holdings ?? "—") + " · " + t.watchlistPlanLimit + " " + (limits.watchlist_symbols ?? "—") + " · " + t.candlesLimit + " " + (limits.backtest_candles ?? "—");
      const note = document.createElement("p"); note.className = "cs-account-note"; note.textContent = t.welcome;
      const logout = button(t.logout, "cs-account-submit", async () => {
        logout.disabled = true;
        try { await request("/api/auth/logout", {method:"POST"}); currentUser = null; lastSavedAccountData.clear(); render(); setStatus(""); }
        catch (error) { setStatus(error.message, true); logout.disabled = false; }
      });
      const tabs = document.createElement("div");
      tabs.style.cssText = "display:flex;gap:7px;flex-wrap:wrap;margin:12px 0";
      const views = {};
      const makeTab = (key, label) => {
        const tab = button(label, "cs-account-switch", () => {
          for (const [name, view] of Object.entries(views)) view.hidden = name !== key;
          for (const item of tabs.querySelectorAll("button")) item.setAttribute("aria-pressed", String(item === tab));
        });
        tab.style.cssText = "margin:0;padding:8px 11px;border:1px solid #6A5125;border-radius:8px;background:#211A0D;color:#F0D18C";
        tab.setAttribute("aria-pressed", String(key === "profile"));
        tabs.append(tab);
      };
      const profileView = document.createElement("section");
      profileView.className = "cs-account-user";
      profileView.append(greeting, plan, planLimits, note);
      const profileHint = document.createElement("p");
      profileHint.className = "cs-account-note";
      profileHint.textContent = t.publicNote;
      profileView.append(profileHint);

      const catalogSection = document.createElement("section");
      catalogSection.style.cssText = "display:grid;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid #30343E";
      const catalogTitle = document.createElement("strong");
      catalogTitle.textContent = t.planCatalogTitle;
      const catalogNote = document.createElement("p");
      catalogNote.className = "cs-account-note";
      catalogNote.textContent = t.planCatalogNote;
      catalogSection.append(catalogTitle, catalogNote);
      const catalogGrid = document.createElement("div");
      catalogGrid.className = "cs-plan-catalog-grid";
      catalogGrid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,175px),1fr));gap:9px;min-width:0;max-width:100%;width:100%;overflow-x:clip;box-sizing:border-box";
      const catalog = currentPlanCatalog && typeof currentPlanCatalog === "object" ? currentPlanCatalog : {};
      const featureKeys = ["basic_analysis","market_scanner","portfolio_analytics","smart_alerts","backtesting","market_regime","multi_timeframe","advanced_signal_context"];
      const limitKeys = [["watchlist_symbols",t.watchlistPlanLimit],["active_alerts",t.alertsLimit],["portfolio_holdings",t.holdingsLimit],["backtest_candles",t.candlesLimit]];
      for (const planKey of ["free","pro","premium"]) {
        const planData = catalog[planKey];
        if (!planData || typeof planData !== "object") continue;
        const card = document.createElement("article");
        card.style.cssText = "display:grid;align-content:start;gap:7px;min-width:0;max-width:100%;padding:11px;border:1px solid #30343E;border-radius:10px;background:#17191F;overflow-wrap:anywhere";
        const heading = document.createElement("strong");
        heading.textContent = planKey === "premium" ? "Premium" : planKey === "pro" ? "Pro" : t.free;
        const featureHeading = document.createElement("span");
        featureHeading.style.cssText = "color:#F0D18C;font-size:10px;font-weight:800";
        featureHeading.textContent = t.planFeatures;
        const featureList = document.createElement("ul");
        featureList.style.cssText = "min-width:0;margin:0;padding-inline-start:18px;color:#B7B7B7;font-size:10px;line-height:1.7;overflow-wrap:anywhere";
        for (const featureKey of featureKeys) {
          const item = document.createElement("li");
          const available = planData.features && planData.features[featureKey] === true;
          item.textContent = (t.featureNames[featureKey] || featureKey) + ": " + (available ? t.included : t.notIncluded);
          item.style.color = available ? "#D8E8E0" : "#888";
          featureList.append(item);
        }
        const limitsHeading = document.createElement("span");
        limitsHeading.style.cssText = "color:#F0D18C;font-size:10px;font-weight:800";
        limitsHeading.textContent = t.planLimitsTitle;
        const limitsList = document.createElement("ul");
        limitsList.style.cssText = "min-width:0;margin:0;padding-inline-start:18px;color:#B7B7B7;font-size:10px;line-height:1.7;overflow-wrap:anywhere";
        for (const [key,label] of limitKeys) {
          const item = document.createElement("li");
          item.textContent = label + ": " + (planData.limits && planData.limits[key] != null ? planData.limits[key] : "—");
          limitsList.append(item);
        }
        card.append(heading, featureHeading, featureList, limitsHeading, limitsList);
        catalogGrid.append(card);
      }
      catalogSection.append(catalogGrid);
      if (catalogGrid.childElementCount) profileView.append(catalogSection);

      const watchlistSection = document.createElement("section");
      watchlistSection.className = "cs-account-user";
      watchlistSection.style.cssText = "margin-top:14px;padding-top:12px;border-top:1px solid #30343E";
      const watchlistHeading = document.createElement("strong");
      watchlistHeading.textContent = t.watchlistTitle;
      const watchlistLimit = Number(currentEntitlements?.limits?.watchlist_symbols || 10);
      const watchlistStatus = document.createElement("p");
      watchlistStatus.className = "cs-account-note";
      const watchlistForm = document.createElement("form");
      watchlistForm.style.cssText = "display:flex;gap:7px;flex-wrap:wrap";
      const watchlistInput = document.createElement("input");
      watchlistInput.type = "text";
      watchlistInput.maxLength = 20;
      watchlistInput.placeholder = t.watchlistPlaceholder;
      watchlistInput.setAttribute("aria-label", t.watchlistPlaceholder);
      watchlistInput.style.cssText = "flex:1;min-width:130px;min-height:40px;padding:0 10px;border:1px solid #30343E;border-radius:8px;background:#17191F;color:#fff";
      const watchlistAdd = document.createElement("button");
      watchlistAdd.type = "submit";
      watchlistAdd.className = "cs-account-switch";
      watchlistAdd.textContent = t.watchlistAdd;
      watchlistForm.append(watchlistInput, watchlistAdd);
      const watchlistList = document.createElement("div");
      watchlistList.style.cssText = "display:grid;gap:6px";
      let watchlistItems = [];
      const renderWatchlist = () => {
        watchlistList.replaceChildren();
        watchlistStatus.textContent = t.watchlistLimit + ": " + watchlistItems.length + "/" + watchlistLimit;
        if (!watchlistItems.length) {
          const empty = document.createElement("p");
          empty.className = "cs-account-note";
          empty.textContent = t.watchlistEmpty;
          watchlistList.append(empty);
        }
        watchlistItems.forEach((item, index) => {
          const row = document.createElement("div");
          row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border:1px solid #30343E;border-radius:8px";
          const symbol = document.createElement("strong");
          symbol.textContent = item.symbol;
          const remove = button("×", "cs-account-switch", async () => {
            remove.disabled = true;
            const next = watchlistItems.filter((_, itemIndex) => itemIndex !== index);
            try {
              await request("/api/account/data/watchlist", {method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({payload:next})});
              watchlistItems = next;
              localStorage.setItem(ACCOUNT_DATA_KEYS.watchlist, JSON.stringify(next));
              lastSavedAccountData.set("watchlist", JSON.stringify(next));
              renderWatchlist();
            } catch (error) { watchlistStatus.textContent = error.message || t.error; remove.disabled = false; }
          });
          remove.setAttribute("aria-label", "Remove " + item.symbol);
          row.append(symbol, remove);
          watchlistList.append(row);
        });
      };
      watchlistForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const symbol = watchlistInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (!symbol) return;
        if (watchlistItems.some(item => item.symbol === symbol)) { watchlistStatus.textContent = symbol + " already exists."; return; }
        if (watchlistItems.length >= watchlistLimit) { watchlistStatus.textContent = t.watchlistLimit + ": " + watchlistLimit; return; }
        watchlistAdd.disabled = true;
        const next = [...watchlistItems, {symbol}];
        try {
          await request("/api/account/data/watchlist", {method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({payload:next})});
          watchlistItems = next;
          localStorage.setItem(ACCOUNT_DATA_KEYS.watchlist, JSON.stringify(next));
          lastSavedAccountData.set("watchlist", JSON.stringify(next));
          watchlistInput.value = "";
          renderWatchlist();
        } catch (error) { watchlistStatus.textContent = error.message || t.error; }
        watchlistAdd.disabled = false;
      });
      watchlistSection.append(watchlistHeading, watchlistStatus, watchlistForm, watchlistList);
      profileView.append(watchlistSection);
      try {
        const savedWatchlist = await request("/api/account/data/watchlist");
        watchlistItems = Array.isArray(savedWatchlist.payload) ? savedWatchlist.payload.filter(item => item && typeof item.symbol === "string") : [];
      } catch (_) {
        try { watchlistItems = JSON.parse(localStorage.getItem(ACCOUNT_DATA_KEYS.watchlist) || "[]"); } catch (_) { watchlistItems = []; }
      }
      renderWatchlist();

      const exchangeView = document.createElement("section");
      const settingsView = document.createElement("section");
      settingsView.className = "cs-account-form";
      const languageLabel = document.createElement("label");
      languageLabel.textContent = t.language;
      const languageSelect = document.createElement("select");
      languageSelect.style.cssText = "min-height:42px;padding:0 10px;border:1px solid #30343E;border-radius:8px;background:#17191F;color:#fff";
      for (const [value, label] of [["ar", t.arabic], ["en", t.english]]) {
        const option = document.createElement("option"); option.value = value; option.textContent = label; languageSelect.append(option);
      }
      languageSelect.value = ar() ? "ar" : "en";
      languageLabel.append(languageSelect);
      const settingsStatus = document.createElement("p"); settingsStatus.className = "cs-account-note";
      languageSelect.addEventListener("change", async () => {
        const lang = languageSelect.value;
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
        const prefs = {language: lang};
        try {
          localStorage.setItem(ACCOUNT_DATA_KEYS.preferences, JSON.stringify(prefs));
          await saveAccountData("preferences", prefs);
          settingsStatus.textContent = t.saved;
        } catch (error) { settingsStatus.textContent = error.message || t.error; }
      });
      settingsView.append(languageLabel, settingsStatus);
      views.profile = profileView; views.exchange = exchangeView; views.settings = settingsView;
      makeTab("profile", t.profile); makeTab("exchange", t.exchangeTab); makeTab("settings", t.settings);
      body.append(tabs, profileView, exchangeView, settingsView);
      renderExchange(exchangeView, t).catch(error => setStatus(error.message || t.error, true));
      const prefs = (() => { try { return JSON.parse(localStorage.getItem(ACCOUNT_DATA_KEYS.preferences) || "{}"); } catch (_) { return {}; } })();
      if (prefs.language === "ar" || prefs.language === "en") {
        languageSelect.value = prefs.language;
        document.documentElement.lang = prefs.language;
        document.documentElement.dir = prefs.language === "ar" ? "rtl" : "ltr";
      }
      profileView.append(logout);
      return;
    }
    title.textContent = mode === "login" ? t.signIn : t.create;
    const form = document.createElement("form"); form.className = "cs-account-form";
    const emailLabel = document.createElement("label"); emailLabel.textContent = t.email;
    const email = document.createElement("input"); email.type = "email"; email.name = "email"; email.required = true; email.maxLength = 254; email.autocomplete = "email";
    emailLabel.append(email);
    const passLabel = document.createElement("label"); passLabel.textContent = t.password;
    const password = document.createElement("input"); password.type = "password"; password.name = "password"; password.required = true; password.minLength = 12; password.maxLength = 128; password.autocomplete = mode === "login" ? "current-password" : "new-password";
    passLabel.append(password);
    const submit = document.createElement("button"); submit.type = "submit"; submit.className = "cs-account-submit"; submit.textContent = mode === "login" ? t.submitIn : t.submitUp;
    form.append(emailLabel, passLabel, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (mode === "register" && password.value.length < 12) { setStatus(t.minPass, true); return; }
      submit.disabled = true; submit.textContent = t.loading; setStatus("");
      try {
        await request(mode === "login" ? "/api/auth/login" : "/api/auth/register", {
          method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({email:email.value,password:password.value})
        });
        await refreshAccount(); setStatus("");
      } catch (error) { setStatus(error.message || t.error, true); submit.disabled = false; submit.textContent = mode === "login" ? t.submitIn : t.submitUp; }
    });
    const switcher = button(mode === "login" ? t.switchUp : t.switchIn, "cs-account-switch", () => {
      mode = mode === "login" ? "register" : "login"; setStatus(""); render();
    });
    const note = document.createElement("p"); note.className = "cs-account-note"; note.textContent = t.publicNote;
    body.append(form);
    if (googleReady) body.append(button(t.google, "cs-account-google", () => { window.location.href = url("/api/auth/google/start"); }));
    else { const googleNote = document.createElement("p"); googleNote.className = "cs-account-note"; googleNote.textContent = t.googleSetup; body.append(googleNote); }
    body.append(switcher, note);
  }
  const observer = new MutationObserver(() => { const wasOpen = !modal.hidden; render(); if (wasOpen) modal.hidden = false; });
  observer.observe(document.documentElement, {attributes:true,attributeFilter:["lang","dir"]});
  render();
})();