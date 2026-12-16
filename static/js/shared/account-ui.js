/* Optional Free account UI. Public market pages remain accessible without sign-in. */
(() => {
  "use strict";
  if (document.getElementById("cs-account-trigger")) return;
  const apiBase = (window.CRYPTOSCOPE_API_BASE || "").replace(/\/+$/, "");
  const url = (path) => apiBase + path;
  const ar = () => document.documentElement.lang === "ar" || document.documentElement.dir === "rtl";
  const copy = () => ar() ? {
    account:"الحساب", signIn:"تسجيل الدخول", create:"إنشاء حساب مجاني", email:"البريد الإلكتروني",
    password:"كلمة المرور", submitIn:"دخول", submitUp:"إنشاء الحساب", google:"المتابعة باستخدام Google",
    googleOff:"تسجيل Google غير مُعدّ حاليًا", free:"الخطة المجانية", logout:"تسجيل الخروج",
    close:"إغلاق", switchIn:"لديك حساب؟ سجّل الدخول", switchUp:"ليس لديك حساب؟ أنشئ حسابًا",
    minPass:"كلمة المرور يجب ألا تقل عن 12 حرفًا.", loading:"جارٍ التنفيذ…",
    publicNote:"كل أدوات السوق والتحليل الحالية متاحة مجانًا، ولا يلزم تسجيل الدخول لمشاهدتها.",
    welcome:"أنت مسجّل الدخول", error:"تعذّر إكمال الطلب. حاول مرة أخرى.",
    googleSetup:"تسجيل Google غير متاح حتى يكتمل إعداد بيانات OAuth في الاستضافة."
  } : {
    account:"Account", signIn:"Sign in", create:"Create free account", email:"Email address",
    password:"Password", submitIn:"Sign in", submitUp:"Create account", google:"Continue with Google",
    googleOff:"Google sign-in is not configured", free:"Free plan", logout:"Sign out",
    close:"Close", switchIn:"Already have an account? Sign in", switchUp:"New here? Create an account",
    minPass:"Password must be at least 12 characters.", loading:"Working…",
    publicNote:"All current market and analysis tools remain free and public. Sign-in is optional.",
    welcome:"You are signed in", error:"The request could not be completed. Please try again.",
    googleSetup:"Google sign-in is unavailable until OAuth credentials are configured in hosting."
  };
  const style = document.createElement("style");
  style.id = "cs-account-styles";
  style.textContent = [
    "#cs-account-trigger{min-height:36px;padding:0 13px;border:1px solid #6A5125;border-radius:9px;background:#211A0D;color:#F0D18C;font-size:10px;font-weight:800}",
    "#cs-account-modal{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:18px;background:#000b}",
    "#cs-account-modal[hidden]{display:none!important}",
    ".cs-account-card{width:min(100%,430px);padding:24px;border:1px solid #6A5125;border-radius:16px;background:#111319;color:#E6E8ED;box-shadow:0 24px 80px #000b}",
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
    "@media(max-width:600px){.cs-account-card{padding:19px}}"
  ].join("");
  document.head.append(style);

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.id = "cs-account-trigger";
  trigger.textContent = copy().account;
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
  trigger.addEventListener("click", async () => { await refreshAccount(); show(); });

  let mode = "login";
  let currentUser = null;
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
    if (!response.ok) throw new Error(data && data.detail ? data.detail : copy().error);
    return data;
  }
  const ACCOUNT_DATA_KEYS = {
    alerts: "cryptoscope-smart-alerts",
    portfolio: "cryptoscope-virtual-portfolio-v1"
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
      if (remote.payload === null) {
        let local = null;
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw !== null) local = JSON.parse(raw);
        } catch (_) {}
        if (local !== null) await saveAccountData(namespace, local);
        continue;
      }
      const serialized = JSON.stringify(remote.payload);
      lastSavedAccountData.set(namespace, serialized);
      localStorage.setItem(storageKey, serialized);
      window.dispatchEvent(new CustomEvent("cryptoscope:account-data-loaded", {
        detail: {namespace, payload: remote.payload}
      }));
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
    await loadGoogleStatus();
    render();
    if (currentUser) {
      try { await syncAccountData(); }
      catch (error) { setStatus(error.message || copy().error, true); }
    }
  }
  function render() {
    const t = copy();
    trigger.textContent = currentUser ? t.account + " · " + (currentUser.email || "") : t.account;
    body.replaceChildren();
    if (currentUser) {
      title.textContent = t.account;
      const panel = document.createElement("div"); panel.className = "cs-account-user";
      const greeting = document.createElement("strong"); greeting.textContent = currentUser.email || "";
      const plan = document.createElement("span"); plan.className = "cs-account-free"; plan.textContent = t.free;
      const note = document.createElement("p"); note.className = "cs-account-note"; note.textContent = t.welcome;
      const logout = button(t.logout, "cs-account-submit", async () => {
        logout.disabled = true;
        try { await request("/api/auth/logout", {method:"POST"}); currentUser = null; lastSavedAccountData.clear(); render(); setStatus(""); }
        catch (error) { setStatus(error.message, true); logout.disabled = false; }
      });
      panel.append(greeting, plan, note, logout); body.append(panel); return;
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