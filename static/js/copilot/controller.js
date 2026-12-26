/* Local Copilot UI; no network calls, external models, or provider dependencies. */
(() => {
  "use strict";
  const engine = window.CryptoScopeLocalCopilot;
  if (!engine) return;
  const page = document.querySelector("[data-page]")?.dataset.page || "";
  const capturePages = new Set(["major-coins", "altcoin-intelligence", "news-narratives", "risk-calculator"]);
  const id = value => document.getElementById(value);
  const arabic = () => document.documentElement.lang === "ar" || document.documentElement.dir === "rtl";
  const labels = () => arabic() ? {
    title: "المساعد المحلي", subtitle: "مساعد مجاني قائم على قواعد وبيانات ظهرت بالفعل داخل المنصة.",
    summary: "ملخص السوق", risk: "فحص صفقتي", freshness: "فحص حداثة البيانات",
    placeholder: "اسأل عن السوق أو اكتب بيانات الصفقة للفحص…", send: "إرسال",
    empty: "اختر مهمة أو اكتب سؤالك لعرض النتيجة هنا."
  } : {
    title: "Local Copilot", subtitle: "Free rule-based assistant using data already rendered in the platform.",
    summary: "Market summary", risk: "Check my trade", freshness: "Check data freshness",
    placeholder: "Ask about the market or enter trade details…", send: "Run",
    empty: "Choose a task or enter a question to see the result here."
  };
  const make = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const renderFormatted = (host, value) => {
    host.replaceChildren();
    const pattern = /(\b\d{4}-\d{2}-\d{2}(?:[T ][0-9:.+-]+Z?)?|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?:[, T]+\d{1,2}:\d{2}(?::\d{2})?)?|\b[A-Z0-9]{2,18}USDT\b|[+-]?\d[\d,]*(?:\.\d+)?%?)/g;
    const text = String(value || "");
    let cursor = 0, match;
    while ((match = pattern.exec(text))) {
      if (match.index > cursor) host.append(document.createTextNode(text.slice(cursor, match.index)));
      const isolated = make("bdi", match[0]);
      isolated.setAttribute("dir", "ltr");
      host.append(isolated);
      cursor = match.index + match[0].length;
    }
    if (cursor < text.length) host.append(document.createTextNode(text.slice(cursor)));
  };
  const renderPanel = () => {
    const host = id("tool-content");
    if (!host || page !== "ai-research") return;
    host.replaceChildren();
    const copy = labels();
    const panel = make("section", undefined, "local-copilot");
    panel.id = "local-copilot";
    panel.dir = arabic() ? "rtl" : "ltr";
    const heading = make("h3", copy.title);
    const description = make("p", copy.subtitle, "local-copilot-subtitle");
    const actions = make("div", undefined, "local-copilot-actions");
    const output = make("div", copy.empty, "local-copilot-output");
    output.id = "local-copilot-output";
    output.setAttribute("role", "status");
    output.setAttribute("aria-live", "polite");
    output.dir = "auto";
    const actionDefs = [
      ["market_summary", copy.summary],
      ["risk_check", copy.risk],
      ["freshness_check", copy.freshness]
    ];
    actionDefs.forEach(([intent, label]) => {
      const button = make("button", label);
      button.type = "button";
      button.dataset.intent = intent;
      button.addEventListener("click", () => execute(intent, ""));
      actions.append(button);
    });
    const form = make("form", undefined, "local-copilot-form");
    const input = make("input");
    input.type = "text";
    input.name = "query";
    input.autocomplete = "off";
    input.placeholder = copy.placeholder;
    input.setAttribute("aria-label", copy.placeholder);
    const submit = make("button", copy.send);
    submit.type = "submit";
    form.append(input, submit);
    form.addEventListener("submit", event => {
      event.preventDefault();
      const query = input.value.trim();
      if (!query) return;
      execute(engine.inferIntent(query), query);
    });
    panel.append(heading, description, actions, form, output);
    host.append(panel);
  };
  const execute = (intent, query) => {
    const output = id("local-copilot-output");
    if (!output) return;
    const result = engine.runRule(intent, engine.readPageContext(), query);
    renderFormatted(output, result.text);
    output.dataset.intent = result.intent;
    output.dataset.tone = result.tone;
  };
  const capture = () => {
    if (capturePages.has(page)) engine.captureVisibleContext();
  };
  const startCapture = () => {
    if (!capturePages.has(page)) return;
    const target = id("tool-content");
    if (!target) return;
    let pending = false;
    const schedule = () => {
      if (pending) return;
      pending = true;
      window.setTimeout(() => { pending = false; capture(); }, 80);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(target, { childList: true, subtree: true, characterData: true });
    target.addEventListener("input", schedule);
    target.addEventListener("change", schedule);
    schedule();
  };
  const init = () => {
    startCapture();
    if (page === "ai-research") renderPanel();
    document.addEventListener("cryptoscope:language-changed", () => {
      if (page === "ai-research") renderPanel();
      else capture();
    });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();