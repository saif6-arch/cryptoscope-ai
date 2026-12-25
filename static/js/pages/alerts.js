"use strict";

const ALERTS_STORAGE_KEY = "cryptoscope-smart-alerts";
const ALERT_EVENTS_KEY = "cryptoscope-alert-events-v1";
const ALERT_OPPORTUNITY_SEEN_KEY = "cryptoscope-alert-opportunities-seen-v1";
const ALERT_OPPORTUNITY_BASELINE_KEY = "cryptoscope-alert-opportunities-baseline-v1";
const ALERT_MAX_AGE_MS = 90_000;
const ALERT_POLL_MS = 60_000;
const ALERT_EVENT_LIMIT = 100;
const ALERT_OPPORTUNITY_LIMIT = 300;

function readStored(key, fallback) {
  try { const value = JSON.parse(localStorage.getItem(key) || "null"); return value == null ? fallback : value; }
  catch { return fallback; }
}
function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch (error) { console.warn("Could not persist smart alerts:", error); return false; }
}
const ALERTS_SCHEMA_VERSION_KEY = "cryptoscope-smart-alerts-schema-version";
const ALERTS_SCHEMA_VERSION = 2;
function normalizeStoredAlert(alert) {
  if (!alert || typeof alert !== "object" || !alert.id) return null;
  return { ...alert, symbol: normalizeAlertSymbol(alert.symbol || "BTCUSDT") };
}
function loadAlerts() {
  const value = readStored(ALERTS_STORAGE_KEY, []);
  const source = Array.isArray(value) ? value : Array.isArray(value?.alerts) ? value.alerts : [];
  const normalized = source.map(normalizeStoredAlert).filter(Boolean).slice(0, 20);
  try { localStorage.setItem(ALERTS_SCHEMA_VERSION_KEY, String(ALERTS_SCHEMA_VERSION)); } catch {}
  return normalized;
}
let smartAlerts = loadAlerts();
let alertEvents = readStored(ALERT_EVENTS_KEY, []);
if (!Array.isArray(alertEvents)) alertEvents = [];
let seenOpportunityIds = readStored(ALERT_OPPORTUNITY_SEEN_KEY, []);
if (!Array.isArray(seenOpportunityIds)) seenOpportunityIds = [];
let alertMonitorRunning = false;
let opportunityBaselineReady = readStored(ALERT_OPPORTUNITY_BASELINE_KEY, false) === true;
let alertTimerStarted = false;

window.addEventListener("cryptoscope:account-data-loaded", event => {
  if (event.detail?.namespace !== "alerts" || !Array.isArray(event.detail.payload)) return;
  // Never let an empty account-sync payload erase alerts already persisted on this device.
  const storedSnapshot = loadAlerts();
  const eventSnapshot = Array.isArray(event.detail.localPayload) ? event.detail.localPayload : [];
  const localById = new Map([...storedSnapshot, ...eventSnapshot].map(alert => [String(alert.id), alert]));
  const merged = event.detail.payload.map(remote => ({ ...(localById.get(String(remote.id)) || {}), ...remote }));
  const remoteIds = new Set(merged.map(alert => String(alert.id)));
  localById.forEach((local, id) => { if (!remoteIds.has(id)) merged.push(local); });
  smartAlerts = merged.slice(0, 20);
  saveAlerts(); renderAlerts(); monitorSmartAlerts();
});

function alertsStorageMatches() {
  try { const raw = localStorage.getItem(ALERTS_STORAGE_KEY); const stored = raw == null ? [] : JSON.parse(raw); return Array.isArray(stored) && JSON.stringify(stored) === JSON.stringify(smartAlerts); }
  catch { return false; }
}
function renderAlertsStorageDiagnostic() {
  const status = byId("alerts-status"); if (!status) return;
  let node = byId("alerts-storage-diagnostic");
  if (!node) { node = document.createElement("p"); node.id = "alerts-storage-diagnostic"; node.className = "alerts-storage-diagnostic muted"; node.setAttribute("role", "status"); node.setAttribute("aria-live", "polite"); status.after(node); }
  const verified = alertsStorageMatches(); node.dataset.state = verified ? "verified" : "error";
  node.textContent = verified ? (currentLanguage === "ar" ? `LOCAL STORAGE v${ALERTS_SCHEMA_VERSION} · تم التحقق من قراءة ${smartAlerts.length} تنبيه محليًا؛ ستُحمّل عند إعادة فتح الصفحة.` : `LOCAL STORAGE v${ALERTS_SCHEMA_VERSION} · verified ${smartAlerts.length} locally stored alert(s); loaded on page reopen.`) : (currentLanguage === "ar" ? "LOCAL STORAGE · تعذر التحقق من الحفظ المحلي." : "LOCAL STORAGE · persistence verification failed.");
}
function saveAlerts() {
  smartAlerts = smartAlerts.map(normalizeStoredAlert).filter(Boolean).slice(0, 20);
  const persisted = writeStored(ALERTS_STORAGE_KEY, smartAlerts);
  try { localStorage.setItem(ALERTS_SCHEMA_VERSION_KEY, String(ALERTS_SCHEMA_VERSION)); } catch {}
  const verified = persisted && alertsStorageMatches();
  if (verified) window.CryptoScopeAccountData?.save?.("alerts", smartAlerts);
  return verified;
}
function saveAlertEvents() { return writeStored(ALERT_EVENTS_KEY, alertEvents.slice(0, ALERT_EVENT_LIMIT)); }
function normalizeAlertSymbol(value) {
  const symbol = String(value || "—").trim().toUpperCase().replace(/\s+/g, "");
  const repeated = symbol.match(/^([A-Z0-9]{3,20})\1$/);
  return repeated ? repeated[1] : symbol;
}
function formatAlertTimestamp(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).format(date);
}
function alertValueNode(value) {
  const node = document.createElement("bdi");
  node.dir = "ltr"; node.style.unicodeBidi = "isolate";
  node.textContent = String(value ?? "—");
  return node;
}
function alertSymbolNode(symbol) {
  const node = alertValueNode(normalizeAlertSymbol(symbol));
  node.className = "alert-symbol-ltr";
  return node;
}
function alertReasonNode(reason) {
  const node = document.createElement("bdi");
  node.dir = "auto"; node.style.unicodeBidi = "isolate";
  node.textContent = String(reason || "—");
  return node;
}
function translateAlertReason(reason) {
  if (currentLanguage !== "ar") return reason;
  let match;
  if ((match = /^New verified opportunity · (.+?) · entry (.+)$/.exec(reason))) {
    const strategy = ({scalping:"مضاربة سريعة",intraday:"تداول يومي",swing:"تداول متوسط المدى"})[match[1].toLowerCase()] || match[1];
    return `فرصة تداول جديدة موثقة · الاستراتيجية: ${strategy} · سعر الدخول: ${match[2]}`;
  }
  if ((match = /^Verified directional confluence ([\d.]+)% \(threshold ([\d.]+)%\)$/.exec(reason))) return `توافق اتجاهي موثق ${match[1]}٪ (الحد المحدد ${match[2]}٪)`;
  if ((match = /^Technical score ([\d.]+) \/ 100 \(threshold ([\d.]+)\)$/.exec(reason))) return `التقييم الفني ${match[1]} من 100 (الحد المحدد ${match[2]})`;
  if (reason === "Bullish technical signal") return "إشارة فنية صعودية";
  if (reason === "Bearish technical signal") return "إشارة فنية هبوطية";
  if ((match = /^Verified live price (above|below) (.+)$/.exec(reason))) return `السعر المباشر الموثق ${match[1] === "above" ? "أعلى من" : "أقل من"} ${match[2]}`;
  return reason;
}
function alertText(type) {
  const labels = {
    score: ["Technical score reaches", "وصول التقييم الفني إلى"],
    bullish: ["Bullish signal", "إشارة صعودية"],
    bearish: ["Bearish signal", "إشارة هبوطية"],
    price_above: ["Price rises above", "ارتفاع السعر فوق"],
    price_below: ["Price falls below", "هبوط السعر تحت"],
    confluence_threshold: ["Market / pair confluence reaches", "وصول توافق السوق أو الزوج إلى"],
    new_opportunity: ["New verified trading opportunity", "ظهور فرصة تداول جديدة"]
  };
  return labels[type]?.[currentLanguage === "ar" ? 1 : 0] || type;
}
function currentAlertContext() {
  return {
    symbol: normalizeAlertSymbol(byId("alert-symbol")?.value || "BTCUSDT"),
    interval: byId("alert-interval")?.value || "1h",
    market: byId("alert-market")?.value || "spot",
    exchange: byId("alert-exchange")?.value || "okx"
  };
}
function currentAlertScope() { return byId("alert-scope")?.value || "liquid_radar"; }
function readAlertInteger(id) {
  const raw = String(byId(id)?.value ?? "").replace(/[，,\s]/g, "");
  return raw === "" ? NaN : Number(raw);
}
function formatAlertIntegerInput(input) {
  if (!input) return;
  const value = readAlertInteger(input.id);
  if (Number.isFinite(value)) input.value = Math.trunc(value).toLocaleString("en-US");
}
function bindAlertNumberFormatting() {
  ["alert-min-volume", "alert-min-score", "alert-min-alignment"].forEach(id => {
    const input = byId(id);
    if (!input) return;
    input.dir = "ltr";
    input.inputMode = "numeric";
    input.addEventListener("blur", () => formatAlertIntegerInput(input));
    input.addEventListener("focus", () => { input.value = input.value.replace(/[，,\s]/g, ""); });
    formatAlertIntegerInput(input);
  });
}
function updateAlertScope() {
  const single = currentAlertScope() === "single";
  const field = byId("alert-symbol-field");
  if (field) field.hidden = !single;
  const radar = currentLanguage === "ar" ? "الرادار الذكي (أزواج عالية السيولة)" : "Smart radar (high-liquidity pairs)";
  const pair = currentLanguage === "ar" ? "زوج محدد" : "Single pair";
  const select = byId("alert-scope");
  if (select) {
    const options = select.options;
    if (options[0]) options[0].textContent = radar;
    if (options[1]) options[1].textContent = pair;
  }
}
function renderAlerts() {
  const list = byId("alerts-list"), status = byId("alerts-status");
  if (!list || !status) return;
  list.replaceChildren();
  const count = document.createElement("bdi");
  count.className = "whitespace-nowrap";
  count.textContent = String(smartAlerts.length);
  status.replaceChildren(count, document.createTextNode(currentLanguage === "ar"
    ? ` تنبيه محفوظ · ${alertEvents.length} تحقق فعلي`
    : ` saved alerts · ${alertEvents.length} verified triggers`));
  renderAlertsStorageDiagnostic();
  if (!smartAlerts.length) {
    const empty = document.createElement("p"); empty.className = "muted";
    empty.textContent = currentLanguage === "ar" ? "لا توجد تنبيهات محفوظة." : "No saved alerts yet.";
    list.append(empty); return;
  }
  smartAlerts.forEach(alert => {
    const row = document.createElement("div"); row.className = "alert-item";
    const details = document.createElement("div"); details.className = "alert-details";
    const title = document.createElement("strong"); title.append(alertSymbolNode(alert.mode === "liquid_radar" ? (currentLanguage === "ar" ? "جميع الأزواج عالية السيولة" : "All high-liquidity pairs") : alert.symbol), document.createTextNode(` · ${alertText(alert.type)}`));
    const meta = document.createElement("span");
    [String(alert.exchange || "").toUpperCase(), alert.interval,
      alert.value == null ? "" : format(alert.value)].filter(Boolean).forEach((value, index) => {
        if (index) meta.append(document.createTextNode(" · "));
        meta.append(alertValueNode(value));
      });
    const scopeBadge = document.createElement("span"); scopeBadge.className = "alert-state";
    if (alert.mode === "liquid_radar") {
      scopeBadge.append(document.createTextNode(currentLanguage === "ar" ? "الرادار الذكي · " : "Smart radar · "),
        alertValueNode(Number(alert.minVolume || 1000000).toLocaleString("en-US") + " USDT"));
    } else {
      // The symbol is already shown in the alert title; repeating it here concatenates BTCUSDTBTCUSDT.
      scopeBadge.textContent = currentLanguage === "ar" ? "الزوج المحدد" : "Pair scope";
    }
    const marketState = document.createElement("span"); marketState.className = "alert-state";
    marketState.textContent = currentLanguage === "ar"
      ? `${alert.market === "futures" ? "العقود الآجلة" : "السوق الفوري"} · ${alert.active ? "نشط" : "متوقف"}`
      : `${alert.market === "futures" ? "Futures" : "Spot"} · ${alert.active ? "Active" : "Paused"}`;
    details.append(scopeBadge, document.createTextNode(" · "), title,
      document.createTextNode(" · "), meta, document.createTextNode(" · "), marketState);
    const actions = document.createElement("div"); actions.className = "alert-actions";
    const toggle = document.createElement("button"); toggle.type = "button"; toggle.className = "secondary-button";
    toggle.dataset.alertAction = "toggle"; toggle.dataset.alertId = alert.id;
    toggle.textContent = alert.active ? (currentLanguage === "ar" ? "إيقاف" : "Pause") : (currentLanguage === "ar" ? "تفعيل" : "Activate");
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "secondary-button";
    remove.dataset.alertAction = "remove"; remove.dataset.alertId = alert.id;
    remove.textContent = currentLanguage === "ar" ? "حذف" : "Delete";
    actions.append(toggle, remove); row.append(details, actions); list.append(row);
  });
}
function renderAlertEvents() {
  const list = byId("alerts-events-list"), status = byId("alerts-events-status");
  if (!list) return;
  list.replaceChildren();
  if (status) status.textContent = currentLanguage === "ar"
    ? `${alertEvents.length} فرصة أو شرط تحقق موثق`
    : `${alertEvents.length} verified trigger event(s)`;
  if (!alertEvents.length) {
    const empty = document.createElement("p"); empty.className = "muted";
    empty.textContent = currentLanguage === "ar" ? "لم يتحقق أي تنبيه بعد." : "No alert has been triggered yet.";
    list.append(empty); return;
  }
  alertEvents.slice(0, ALERT_EVENT_LIMIT).forEach(item => {
    const row = document.createElement("article"); row.className = "alert-item alert-event-item";
    const details = document.createElement("div"); details.className = "alert-details";
    const title = document.createElement("strong");
    title.append(alertSymbolNode(item.symbol), document.createTextNode(" · "), alertReasonNode(translateAlertReason(item.reason)));
    const meta = document.createElement("span");
    const time = item.detectedAt, price = Number(item.price);
    const sourceTime = item.sourceAsOf || item.detectedAt;
    const ar = currentLanguage === "ar";
    const appendField = (label, value) => {
      if (meta.childNodes.length) meta.append(document.createTextNode(" · "));
      meta.append(document.createTextNode(label), alertValueNode(value));
    };
    appendField(ar ? "السعر وقت الرصد: " : "Price at detection: ", Number.isFinite(price) ? format(price) : "—");
    appendField(ar ? "المصدر: " : "Source: ", item.source || "—");
    appendField(ar ? "وقت بيانات المصدر: " : "Source time: ", formatAlertTimestamp(sourceTime));
    appendField(ar ? "وقت الرصد: " : "Detected: ", formatAlertTimestamp(time));
    const scopeBadge = document.createElement("span"); scopeBadge.className = "alert-state";
    if (item.mode === "liquid_radar" && Number.isFinite(Number(item.radarMinVolume))) {
      scopeBadge.textContent = currentLanguage === "ar"
        ? `الرادار الذكي · ${Number(item.radarMinVolume).toLocaleString("en-US")} USDT`
        : `Smart radar · ${Number(item.radarMinVolume).toLocaleString("en-US")} USDT`;
    } else {
      scopeBadge.textContent = currentLanguage === "ar" ? "زوج محدد" : "Single pair";
    }
    const marketState = document.createElement("span"); marketState.className = "alert-state";
    marketState.textContent = currentLanguage === "ar"
      ? `${item.market === "futures" ? "العقود الآجلة" : "السوق الفوري"} · نشط`
      : `${item.market === "futures" ? "Futures" : "Spot"} · Active`;
    const sourceState = document.createElement("span"); sourceState.className = "muted";
    sourceState.append(document.createTextNode(currentLanguage === "ar" ? "مصدر البيانات: " : "Data source: "),
      alertValueNode(item.source || "—"), document.createTextNode(" · "),
      alertValueNode(String(item.sourceStatus || "direct").toUpperCase()), document.createTextNode(" · "),
      alertValueNode(String(item.exchange || "").toUpperCase()));
    details.append(title, meta, scopeBadge, marketState, sourceState);
    const action = document.createElement("div"); action.className = "alert-actions";
    const open = document.createElement("a"); open.className = "secondary-button";
    open.href = item.analysisUrl; open.textContent = currentLanguage === "ar" ? "فتح التحليل" : "Open analysis";
    action.append(open); row.append(details, action); list.append(row);
  });
}
function updateNotificationStatus() {
  const status = byId("alerts-notification-status"), button = byId("enable-alert-notifications");
  if (!status) return;
  const supported = typeof Notification !== "undefined";
  const permission = supported ? Notification.permission : "unsupported";
  const labels = currentLanguage === "ar"
    ? {granted:"مفعّلة",denied:"مرفوضة من إعدادات المتصفح",default:"غير مفعّلة",unsupported:"المتصفح لا يدعم الإشعارات"}
    : {granted:"Enabled",denied:"Blocked in browser settings",default:"Not enabled",unsupported:"Not supported by this browser"};
  status.textContent = `${currentLanguage === "ar" ? "حالة إشعارات المتصفح: " : "Browser notification status: "}${labels[permission] || labels.default}`;
  if (button) {
    button.disabled = !supported || permission === "granted";
    button.textContent = permission === "granted"
      ? (currentLanguage === "ar" ? "الإشعارات مفعّلة" : "Notifications enabled")
      : (currentLanguage === "ar" ? "تفعيل إشعارات المتصفح" : "Enable browser notifications");
  }
}
function createSmartAlert() {
  if (smartAlerts.length >= 20) { setStatus(currentLanguage === "ar" ? "الحد الأقصى 20 تنبيهًا." : "You have reached the 20-alert limit.", true); return; }
  const type = byId("alert-type").value, context = currentAlertContext();
  const scope = currentAlertScope();
  if (scope === "liquid_radar" && type !== "new_opportunity") {
    setStatus(currentLanguage === "ar" ? "الرادار الذكي مخصص للفرص الجديدة؛ اختر «زوج محدد» لأنواع التنبيه الأخرى." : "Smart radar monitors new opportunities; choose Single pair for other alert types.", true);
    return;
  }
  const needsValue = ["score", "price_above", "price_below", "confluence_threshold"].includes(type);
  const value = Number(byId("alert-value").value);
  const minVolume = readAlertInteger("alert-min-volume");
  const minScore = readAlertInteger("alert-min-score");
  const minAlignment = readAlertInteger("alert-min-alignment");
  if (scope === "single" && !context.symbol) { setStatus(currentLanguage === "ar" ? "اختر زوج التداول أولًا." : "Choose a trading pair first.", true); return; }
  if (scope === "liquid_radar" && (!Number.isFinite(minVolume) || minVolume < 100000 || !Number.isFinite(minScore) || minScore < 0 || minScore > 100 || !Number.isFinite(minAlignment) || minAlignment < 0 || minAlignment > 100)) {
    setStatus(currentLanguage === "ar" ? "تحقق من حدود السيولة والدرجة والتوافق." : "Check liquidity, score and alignment thresholds.", true); return;
  }
  if (needsValue && (!Number.isFinite(value) || value <= 0 || value > 100 && ["score", "confluence_threshold"].includes(type))) {
    setStatus(currentLanguage === "ar" ? "أدخل حدًا صالحًا." : "Enter a valid threshold.", true); return;
  }
  smartAlerts.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2,8)}`, ...context, mode: scope, minVolume: scope === "liquid_radar" ? minVolume : null,
    minScore: scope === "liquid_radar" ? minScore : null, minAlignment: scope === "liquid_radar" ? minAlignment : null,
    radarOffset: 0, type, value: needsValue ? value : null, active: true, triggered: false, createdAt: new Date().toISOString() });
  if (!saveAlerts()) {
    smartAlerts.pop();
    setStatus(currentLanguage === "ar" ? "تعذر حفظ التنبيه في هذا المتصفح؛ لم يُضف إلى العداد." : "Could not save this alert in browser storage; it was not added to the count.", true);
    return;
  }
  renderAlerts(); monitorSmartAlerts();
  setStatus(currentLanguage === "ar" ? "تم حفظ التنبيه محليًا. يستمر الفحص أثناء فتح الصفحة وظهورها." : "Alert saved locally. Checks continue while this page is open and visible.");
}
function handleAlertAction(event) {
  const button = event.target.closest("button[data-alert-action]"); if (!button) return;
  const alert = smartAlerts.find(item => item.id === button.dataset.alertId); if (!alert) return;
  if (button.dataset.alertAction === "toggle") { alert.active = !alert.active; alert.triggered = false; }
  else if (button.dataset.alertAction === "remove") smartAlerts = smartAlerts.filter(item => item.id !== alert.id);
  saveAlerts(); renderAlerts();
}
function notifySmartAlert(item) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try { new Notification(`CryptoScope AI · \u2066${item.symbol}\u2069`, { body: currentLanguage === "ar" ? `${translateAlertReason(item.reason)} · السعر: ${format(item.price)} · المصدر: ${item.source}` : `${item.reason} · ${format(item.price)} · ${item.source}`, tag: `cryptoscope-event-${item.id}` }); }
  catch (error) { console.warn("Browser notification failed:", error); }
}
function addVerifiedEvent(alert, ticker, reason, extra = {}) {
  const price = Number(ticker?.price), asOf = Number(ticker?.asOf);
  const now = Date.now();
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(asOf) || Math.abs(now - asOf * 1000) > ALERT_MAX_AGE_MS) return false;
  const event = {
    id: `${alert.id}-${now}-${Math.random().toString(36).slice(2,7)}`,
    alertId: alert.id, symbol: normalizeAlertSymbol(alert.symbol), reason, price,
    source: String(ticker.source || ticker.exchange || "Verified exchange ticker") + (ticker.source_fallback ? ` (fallback from ${ticker.requested_exchange || alert.exchange})` : ""),
    sourceStatus: ticker.source_fallback ? "fallback" : "direct",
    exchange: String(ticker.exchange || alert.exchange), market: String(ticker.market || alert.market),
    detectedAt: new Date(now).toISOString(), sourceAsOf: new Date(asOf * 1000).toISOString(),
    analysisUrl: `/analysis?symbol=${encodeURIComponent(normalizeAlertSymbol(alert.symbol))}&exchange=${encodeURIComponent(ticker.exchange || alert.exchange)}&market=${encodeURIComponent(ticker.market || alert.market)}&interval=${encodeURIComponent(alert.interval)}`,
    ...extra
  };
  const previous = alertEvents;
  alertEvents = [event, ...alertEvents].slice(0, ALERT_EVENT_LIMIT);
  if (!saveAlertEvents()) { alertEvents = previous; return false; }
  renderAlertEvents(); notifySmartAlert(event); return true;
}
async function fetchVerifiedTicker(context) {
  const query = new URLSearchParams({ symbol: context.symbol, market: context.market, exchange: context.exchange });
  const ticker = await fetchJson(apiUrl(`/api/ticker?${query}`), { forceNetwork: true });
  const asOf = Number(ticker?.asOf), price = Number(ticker?.price);
  if (!Number.isFinite(asOf) || !Number.isFinite(price) || price <= 0 || Math.abs(Date.now() - asOf * 1000) > ALERT_MAX_AGE_MS) {
    throw new Error("Ticker is missing or stale; alert suppressed.");
  }
  return ticker;
}
async function checkThresholdAlert(alert) {
  const context = { symbol: alert.symbol, interval: alert.interval, market: alert.market, exchange: alert.exchange };
  const ticker = await fetchVerifiedTicker(context);
  let matched = false, reason = "", evidence = {};
  if (alert.type === "confluence_threshold") {
    const query = new URLSearchParams(context);
    const snapshot = await fetchJson(apiUrl(`/api/evidence-intelligence?${query}`), { forceNetwork: true });
    const snapshotAt = Number(snapshot?.as_of);
    if (!Number.isFinite(snapshotAt) || Math.abs(Date.now() - snapshotAt) > ALERT_MAX_AGE_MS ||
        snapshot?.source_status?.technical !== "available") {
      throw new Error("Fresh multi-source confluence evidence is unavailable.");
    }
    const rawAlignment = snapshot?.unified?.directional_alignment_percent;
    const alignment = Number(rawAlignment);
    if (rawAlignment == null || !Number.isFinite(alignment) || alignment < 0 || alignment > 100) {
      throw new Error("Directional confluence requires at least two verified directional modules.");
    }
    matched = alignment >= Number(alert.value);
    reason = `Verified directional confluence ${alignment}% (threshold ${Number(alert.value)}%)`;
    evidence = { confluence: alignment, dataQuality: snapshot.unified.data_quality };
  } else {
    const query = new URLSearchParams({ ...context, include_strategy: "false" });
    const analysis = await fetchJson(apiUrl(`/api/analyze?${query}`), { forceNetwork: true });
    if (alert.type === "score") {
      const score = Number(analysis?.score);
      if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error("Technical score unavailable or invalid.");
      matched = score >= Number(alert.value);
      reason = `Technical score ${score.toFixed(1)} / 100 (threshold ${Number(alert.value)})`;
      evidence.score = score;
    } else if (alert.type === "bullish" || alert.type === "bearish") {
      if (!["Bullish", "Bearish", "Neutral"].includes(analysis.bias)) throw new Error("Signal direction unavailable.");
      matched = analysis.bias === (alert.type === "bullish" ? "Bullish" : "Bearish");
      reason = `${analysis.bias} technical signal`;
      evidence.bias = analysis.bias;
    } else if (alert.type === "price_above" || alert.type === "price_below") {
      matched = alert.type === "price_above" ? ticker.price > alert.value : ticker.price < alert.value;
      reason = `Verified live price ${alert.type === "price_above" ? "above" : "below"} ${format(alert.value)}`;
    }
  }
  if (matched && !alert.triggered) {
    if (addVerifiedEvent(alert, ticker, reason, evidence)) alert.triggered = true;
  } else if (!matched) alert.triggered = false;
}
const ALERT_RADAR_SEEN_KEY = "cryptoscope-alert-radar-seen-v1";
let seenRadarOpportunityIds = readStored(ALERT_RADAR_SEEN_KEY, []);
if (!Array.isArray(seenRadarOpportunityIds)) seenRadarOpportunityIds = [];
async function checkLiquidityRadarAlert(alert) {
  const scanStarted = performance.now();
  const baselineScan = !alert.radarBaselineReady;
  const limit = 50;
  const offset = Math.max(0, Number(alert.radarOffset) || 0);
  const query = new URLSearchParams({
    market: alert.market, exchange: alert.exchange, interval: alert.interval,
    limit: String(limit), offset: String(offset), min_volume: String(alert.minVolume || 1000000)
  });
  const payload = await fetchJson(apiUrl(`/api/opportunity-radar?${query}`), { forceNetwork: true });
  const tickerAsOf = Number(payload?.ticker_as_of);
  const now = Date.now();
  if (!Number.isFinite(tickerAsOf) || Math.abs(now - tickerAsOf * 1000) > ALERT_MAX_AGE_MS ||
      !Array.isArray(payload.items) || payload.exchange !== alert.exchange ||
      payload.ticker_source !== "live_exchange_response" || payload.ticker_cache_used !== false ||
      payload.source_fallback) {
    throw new Error("Radar response is stale, cached, fallback-sourced, mismatched or older than 90 seconds; no alert was emitted.");
  }
  const aboveLiquidity = payload.items.filter(item =>
    Number.isFinite(Number(item.quote_volume_24h)) && Number(item.quote_volume_24h) >= Number(alert.minVolume));
  const candidates = aboveLiquidity.filter(item => item?.opportunity_status === "candidate" &&
    Number.isFinite(Number(item.strategy_score)) && Number(item.strategy_score) >= Number(alert.minScore) &&
    Number.isFinite(Number(item.directional_alignment_percent)) && Number(item.directional_alignment_percent) >= Number(alert.minAlignment) &&
    Number.isFinite(Number(item.price)) && Number(item.price) > 0);
  if (!alert.radarBaselineReady) {
    const ids = candidates.map(item => `${payload.exchange}:${alert.market}:${alert.interval}:${item.symbol}:${item.strategy}:${item.signal_candle_close_time}`);
    seenRadarOpportunityIds = [...new Set([...seenRadarOpportunityIds, ...ids])].slice(-ALERT_OPPORTUNITY_LIMIT);
    writeStored(ALERT_RADAR_SEEN_KEY, seenRadarOpportunityIds);
  } else {
    for (const item of candidates) {
      const id = `${payload.exchange}:${alert.market}:${alert.interval}:${item.symbol}:${item.strategy}:${item.signal_candle_close_time}`;
      if (seenRadarOpportunityIds.includes(id)) continue;
      const ticker = { price: Number(item.price), asOf: tickerAsOf, source: `${String(payload.exchange).toUpperCase()} live all-tickers 24h batch`,
        exchange: payload.exchange, market: alert.market };
      const reason = `Verified radar opportunity · score ${Number(item.strategy_score).toFixed(1)}/100 · alignment ${Number(item.directional_alignment_percent).toFixed(1)}% · 24h quote volume ${Number(item.quote_volume_24h).toFixed(0)} USDT`;
      const recorded = addVerifiedEvent({ ...alert, symbol: item.symbol }, ticker, reason, {
        mode: "liquid_radar", radarMinVolume: Number(alert.minVolume), cacheUsed: false,
        opportunityScore: Number(item.strategy_score), confluence: Number(item.directional_alignment_percent),
        quoteVolume24h: Number(item.quote_volume_24h), opportunityId: id
      });
      if (recorded) {
        seenRadarOpportunityIds.push(id);
        seenRadarOpportunityIds = [...new Set(seenRadarOpportunityIds)].slice(-ALERT_OPPORTUNITY_LIMIT);
        writeStored(ALERT_RADAR_SEEN_KEY, seenRadarOpportunityIds);
      }
    }
  }
  alert.radarOffset = Number(payload.next_offset) || 0;
  if (payload.has_more !== true) {
    alert.radarOffset = 0;
    if (!alert.radarBaselineReady) alert.radarBaselineReady = true;
  }
  saveAlerts();
  const status = byId("alerts-live-status");
  const summary = byId("alerts-live-summary");
  const latency = Math.round(performance.now() - scanStarted);
  const checkedAbove = aboveLiquidity.length;
  const totalEligible = Number.isFinite(Number(payload.total_eligible)) ? Number(payload.total_eligible) : checkedAbove;
  const liveResponseAt = new Date(tickerAsOf * 1000).toISOString();
  const rejectionCounts = {
    not_candidate: aboveLiquidity.filter(item => item?.opportunity_status !== "candidate").length,
    score: aboveLiquidity.filter(item => item?.opportunity_status === "candidate" && Number(item.strategy_score) < Number(alert.minScore)).length,
    alignment: aboveLiquidity.filter(item => item?.opportunity_status === "candidate" && Number(item.strategy_score) >= Number(alert.minScore) && Number(item.directional_alignment_percent) < Number(alert.minAlignment)).length,
    price: aboveLiquidity.filter(item => item?.opportunity_status === "candidate" && Number(item.strategy_score) >= Number(alert.minScore) && Number(item.directional_alignment_percent) >= Number(alert.minAlignment) && !(Number(item.price) > 0)).length
  };
  const reason = baselineScan
    ? (currentLanguage === "ar" ? `فحص تأسيسي: تم تسجيل ${candidates.length} مرشحًا كخط أساس؛ لن تُطلق تنبيهات عن فرص سابقة.` : `Baseline scan: ${candidates.length} candidates recorded as baseline; no historical alerts are emitted.`)
    : candidates.length
      ? (currentLanguage === "ar" ? `فرص مطابقة: ${candidates.length} في هذه الدفعة؛ يُسجل الجديد فقط بعد تحقق الشروط وعدم التكرار.` : `${candidates.length} matching candidates in this batch; only new, verified opportunities are recorded.`)
      : (currentLanguage === "ar"
        ? `صفر تنبيهات: غير مرشح ${rejectionCounts.not_candidate} · الدرجة ${rejectionCounts.score} · التوافق ${rejectionCounts.alignment} · السعر ${rejectionCounts.price} · ${baselineScan ? "فحص تأسيسي" : "لا توجد فرصة جديدة"}.`
        : `0 alerts: not-candidate ${rejectionCounts.not_candidate} · score ${rejectionCounts.score} · alignment ${rejectionCounts.alignment} · price ${rejectionCounts.price} · ${baselineScan ? "baseline scan" : "no new candidate"}.`);
  if (status) status.textContent = currentLanguage === "ar"
    ? "اكتمل الفحص؛ تم التحقق من استجابة منصة مباشرة."
    : "Check complete; a direct exchange response was verified.";
  if (summary) {
    const ar = currentLanguage === "ar";
    summary.replaceChildren();
    const appendField = (label, value) => {
      if (summary.childNodes.length) summary.append(document.createTextNode(" · "));
      summary.append(document.createTextNode(label), alertValueNode(value));
    };
    appendField(ar ? "البورصة: " : "Exchange: ", payload.exchange.toUpperCase());
    appendField(ar ? "الأزواج فوق حد السيولة: " : "Pairs above liquidity threshold: ", checkedAbove);
    appendField(ar ? "آخر استجابة حية: " : "Last live response: ", formatAlertTimestamp(liveResponseAt));
    appendField(ar ? "زمن الطلب: " : "Request latency: ", latency + " ms");
    summary.append(document.createTextNode(" · "), alertReasonNode(reason), document.createTextNode(ar ? " · كاش: لا" : " · Cache: no"));
  }
}
async function checkNewOpportunityAlert(alert) {
  const payload = await fetchJson(apiUrl("/api/opportunities/live"), { forceNetwork: true });
  const snapshotAt = Number(payload?.as_of) * 1000;
  if (!Number.isFinite(snapshotAt) || Math.abs(Date.now() - snapshotAt) > ALERT_MAX_AGE_MS || !Array.isArray(payload.items)) {
    throw new Error("Live opportunity feed is unavailable or stale.");
  }
  const matching = payload.items.filter(item => item?.symbol === alert.symbol);
  const ids = matching.map(item => String(item.signal_key || item.id || `${item.symbol}:${item.created_at}:${item.strategy}`));
  if (!opportunityBaselineReady) {
    seenOpportunityIds = [...new Set([...seenOpportunityIds, ...ids])].slice(-ALERT_OPPORTUNITY_LIMIT);
    writeStored(ALERT_OPPORTUNITY_SEEN_KEY, seenOpportunityIds);
    opportunityBaselineReady = true;
    return;
  }
  for (const item of matching) {
    const id = String(item.signal_key || item.id || `${item.symbol}:${item.created_at}:${item.strategy}`);
    if (seenOpportunityIds.includes(id)) continue;
    const created = Date.parse(item.created_at || "");
    if (!Number.isFinite(created) || Date.now() - created > ALERT_MAX_AGE_MS || created > Date.now() + 5000) continue;
    const context = { symbol: item.symbol, market: item.market || alert.market, exchange: item.source_exchange || item.exchange || alert.exchange };
    const ticker = await fetchVerifiedTicker(context);
    const entry = Number(item.entry_price);
    if (!Number.isFinite(entry) || entry <= 0) continue;
    const recorded = addVerifiedEvent(alert, ticker, `New verified opportunity · ${item.strategy || "strategy"} · entry ${format(entry)}`, { opportunityId: id, strategy: item.strategy || null, entryPrice: entry });
    if (recorded) seenOpportunityIds.push(id);
  }
  seenOpportunityIds = [...new Set(seenOpportunityIds)].slice(-ALERT_OPPORTUNITY_LIMIT);
  writeStored(ALERT_OPPORTUNITY_SEEN_KEY, seenOpportunityIds);
}
async function monitorSmartAlerts() {
  if (alertMonitorRunning || document.visibilityState !== "visible") return;
  const active = smartAlerts.filter(alert => alert.active);
  const status = byId("alerts-live-status");
  if (!active.length) {
    if (status) status.textContent = currentLanguage === "ar" ? "لا توجد تنبيهات نشطة؛ أضف تنبيهًا لبدء الفحص." : "No active alerts; add one to start checks.";
    return;
  }
  alertMonitorRunning = true;
  if (status) status.textContent = currentLanguage === "ar" ? "جارٍ التحقق من المصادر المباشرة…" : "Checking verified live sources…";
  try {
    for (const alert of active) {
      try {
        if (alert.mode === "liquid_radar" && alert.type === "new_opportunity") await checkLiquidityRadarAlert(alert);
        else if (alert.type === "new_opportunity") await checkNewOpportunityAlert(alert);
        else await checkThresholdAlert(alert);
      } catch (error) {
        console.warn(`Smart alert suppressed for ${alert.symbol}:`, error);
        const message = currentLanguage === "ar"
          ? `تعذر التحقق الحي: ${String(error?.message || "مصدر مباشر غير متاح")} · لم يُطلق تنبيه.`
          : `Live verification failed: ${String(error?.message || "live source unavailable")} · no alert fired.`;
        if (status) status.textContent = currentLanguage === "ar" ? "تعذر إكمال الفحص الحي." : "Live check could not be completed.";
        const summary = byId("alerts-live-summary");
        if (summary) summary.textContent = message;
      }
    }
    saveAlerts();
    if (status && !active.length) status.textContent = currentLanguage === "ar" ? "لا توجد تنبيهات نشطة." : "No active alerts.";
    else if (status && (status.textContent.includes("Checking") || status.textContent.startsWith("جارٍ التحقق"))) status.textContent = currentLanguage === "ar"
      ? "اكتمل الفحص؛ لم يتحقق شرط جديد موثق." : "Check complete; no new verified condition.";
  } finally {
    alertMonitorRunning = false;
  }
}
async function enableAlertNotifications() {
  if (typeof Notification === "undefined") { updateNotificationStatus(); setStatus(currentLanguage === "ar" ? "المتصفح لا يدعم الإشعارات." : "This browser does not support notifications.", true); return; }
  const status = byId("alerts-notification-status");
  if (status) status.textContent = currentLanguage === "ar" ? "جارٍ طلب إذن الإشعارات…" : "Requesting notification permission…";
  try {
    const permission = await Notification.requestPermission();
    updateNotificationStatus();
    setStatus(permission === "granted"
      ? (currentLanguage === "ar" ? "تم تفعيل الإشعارات الفورية." : "Instant browser notifications enabled.")
      : permission === "denied"
        ? (currentLanguage === "ar" ? "رفض المتصفح الإذن؛ غيّر ذلك من إعدادات الموقع." : "Permission was denied; change it in site settings.")
        : (currentLanguage === "ar" ? "لم يتم منح الإذن؛ يمكنك المحاولة مجددًا." : "Permission was not granted; you can try again."), permission !== "granted");
  } catch {
    updateNotificationStatus();
    setStatus(currentLanguage === "ar" ? "تعذر طلب إذن الإشعارات." : "Could not request notification permission.", true);
  }
}
function updateAlertValueField() {
  const type = byId("alert-type")?.value;
  const needsValue = ["score", "price_above", "price_below", "confluence_threshold"].includes(type);
  const field = byId("alert-value-field");
  if (field) field.hidden = !needsValue;
  const valueInput = byId("alert-value");
  if (valueInput) valueInput.max = ["score", "confluence_threshold"].includes(type) ? "100" : "";
  const label = byId("alert-value-label");
  if (label) label.textContent = type === "confluence_threshold"
    ? (currentLanguage === "ar" ? "حد التوافق من 100" : "CONFLUENCE THRESHOLD / 100")
    : type === "score" ? (currentLanguage === "ar" ? "الحد الأدنى للتقييم" : "MINIMUM SCORE")
    : type === "price_above" ? (currentLanguage === "ar" ? "السعر أعلى من" : "PRICE ABOVE")
    : type === "price_below" ? (currentLanguage === "ar" ? "السعر أقل من" : "PRICE BELOW") : (currentLanguage === "ar" ? "القيمة" : "VALUE");
}
function startAlertMonitoring() {
  // Restore local state synchronously before any account sync or network request.
  smartAlerts = loadAlerts();
  alertEvents = readStored(ALERT_EVENTS_KEY, []);
  if (!Array.isArray(alertEvents)) alertEvents = [];
  renderAlerts(); renderAlertEvents(); updateNotificationStatus(); updateAlertValueField();
  byId("add-alert")?.addEventListener("click", createSmartAlert);
  byId("alerts-list")?.addEventListener("click", handleAlertAction);
  byId("alert-type")?.addEventListener("change", updateAlertValueField);
  byId("alert-scope")?.addEventListener("change", updateAlertScope);
  document.addEventListener("cryptoscope:language-changed", updateAlertScope);
  updateAlertScope();
  bindAlertNumberFormatting();
  byId("enable-alert-notifications")?.addEventListener("click", enableAlertNotifications);
  byId("clear-alert-events")?.addEventListener("click", () => { alertEvents = []; saveAlertEvents(); renderAlertEvents(); });
  byId("clear-alerts")?.addEventListener("click", () => { if (!confirm(currentLanguage === "ar" ? "حذف جميع التنبيهات المحفوظة؟" : "Delete all saved alerts?")) return; smartAlerts = []; saveAlerts(); renderAlerts(); });
  monitorSmartAlerts();
  if (!alertTimerStarted) {
    alertTimerStarted = true;
    window.setInterval(() => { if (document.visibilityState === "visible") monitorSmartAlerts(); }, ALERT_POLL_MS);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") monitorSmartAlerts(); });
  }
  window.addEventListener("storage", event => {
    if (event.key === ALERTS_STORAGE_KEY) { smartAlerts = loadAlerts(); renderAlerts(); }
    if (event.key === ALERT_EVENTS_KEY) { alertEvents = readStored(ALERT_EVENTS_KEY, []); renderAlertEvents(); }
  });
  window.addEventListener("focus", updateNotificationStatus);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") updateNotificationStatus(); });
  if (navigator.permissions?.query) navigator.permissions.query({ name: "notifications" }).then(permission => {
    permission.addEventListener?.("change", updateNotificationStatus);
  }).catch(() => {});
}
startAlertMonitoring();
