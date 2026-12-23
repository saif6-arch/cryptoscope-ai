

const ALERTS_STORAGE_KEY = "cryptoscope-smart-alerts";

function loadAlerts() {
  try {
    const saved = JSON.parse(localStorage.getItem(ALERTS_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

let smartAlerts = loadAlerts();

window.addEventListener("cryptoscope:account-data-loaded", (event) => {
  if (event.detail?.namespace !== "alerts" || !Array.isArray(event.detail.payload)) return;
  const localSnapshot = Array.isArray(event.detail.localPayload) ? event.detail.localPayload : loadAlerts();
  const localById = new Map(localSnapshot.map(alert => [String(alert.id), alert]));
  const remoteIds = new Set();
  const merged = event.detail.payload.map(remote => {
    const id = String(remote.id); remoteIds.add(id);
    const local = localById.get(id);
    return local ? { ...remote, ...local } : remote;
  });
  localById.forEach((local, id) => { if (!remoteIds.has(id)) merged.push(local); });
  smartAlerts = merged.slice(0, 20);
  saveAlerts(); renderAlerts(); monitorSmartAlerts();
});

function saveAlerts() {
  localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(smartAlerts));
  window.CryptoScopeAccountData?.save?.("alerts", smartAlerts);
}

function alertText(type) {
  const labels = {
    score: ["Technical score reaches", "وصول التقييم الفني إلى"],
    bullish: ["Bullish signal", "إشارة صعودية"],
    bearish: ["Bearish signal", "إشارة هبوطية"],
    price_above: ["Price rises above", "ارتفاع السعر فوق"],
    price_below: ["Price falls below", "هبوط السعر تحت"]
  };
  return labels[type]?.[currentLanguage === "ar" ? 1 : 0] || type;
}

function renderAlerts() {
  const list = byId("alerts-list");
  const status = byId("alerts-status");
  if (!list || !status) return;

  list.replaceChildren();

  status.replaceChildren();
  const count = document.createElement("bdi"); count.dir = "ltr"; count.className = "whitespace-nowrap"; count.textContent = String(smartAlerts.length);
  status.append(count, document.createTextNode(currentLanguage === "ar" ? " تنبيه محفوظ" : ` saved alert${smartAlerts.length === 1 ? "" : "s"}`));

  if (!smartAlerts.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = currentLanguage === "ar"
      ? "لا توجد تنبيهات حتى الآن."
      : "Your alerts will appear here.";
    list.append(empty);
    return;
  }

  smartAlerts.forEach((alert) => {
    const row = document.createElement("div");
    row.className = "alert-item";

    const details = document.createElement("div");
    details.className = "alert-details";

    const title = document.createElement("strong");
    title.textContent = `${alert.symbol} · ${alertText(alert.type)}`;

    const meta = document.createElement("span");
    const value = alert.value == null ? "" : ` · ${format(alert.value)}`;
    meta.textContent = `${alert.exchange.toUpperCase()} · ${alert.interval} · ${alert.market}${value}`;

    const state = document.createElement("span");
    state.className = "alert-state";
    state.textContent = alert.active
      ? (currentLanguage === "ar" ? "نشط" : "Active")
      : (currentLanguage === "ar" ? "متوقف" : "Paused");

    details.append(title, meta, state);

    const actions = document.createElement("div");
    actions.className = "alert-actions";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "secondary-button";
    toggle.dataset.alertAction = "toggle";
    toggle.dataset.alertId = alert.id;
    toggle.textContent = alert.active
      ? (currentLanguage === "ar" ? "إيقاف" : "Pause")
      : (currentLanguage === "ar" ? "تفعيل" : "Activate");

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary-button";
    remove.dataset.alertAction = "remove";
    remove.dataset.alertId = alert.id;
    remove.textContent = currentLanguage === "ar" ? "حذف" : "Delete";

    actions.append(toggle, remove);
    row.append(details, actions);
    list.append(row);
  });
}

function createSmartAlert() {
  if (smartAlerts.length >= 20) {
    setStatus(currentLanguage === "ar"
      ? "وصلت للحد الأقصى: 20 تنبيهًا محفوظًا."
      : "You have reached the 20-alert limit.", true);
    return;
  }

  const type = byId("alert-type").value;
  const value = Number(byId("alert-value").value);
  const needsValue = ["score", "price_above", "price_below"].includes(type);

  if (needsValue && (!Number.isFinite(value) || value <= 0 || (type === "score" && value > 100))) {
    setStatus(currentLanguage === "ar"
      ? "أدخل قيمة صحيحة للتنبيه."
      : "Enter a valid alert value.", true);
    return;
  }

  const symbol = byId("symbol").value.trim().toUpperCase();
  if (!symbol) {
    setStatus(currentLanguage === "ar" ? "أدخل زوج التداول أولًا." : "Enter a trading pair first.", true);
    return;
  }

  smartAlerts.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    symbol,
    interval: byId("interval").value,
    market: byId("market").value,
    exchange: byId("exchange").value,
    type,
    value: needsValue ? value : null,
    active: true,
    triggered: false
  });

  saveAlerts();
  renderAlerts();
  monitorSmartAlerts();
  setStatus(currentLanguage === "ar" ? "تم إنشاء التنبيه وحفظه." : "Alert created and saved.");
}

function handleAlertAction(event) {
  const button = event.target.closest("button[data-alert-action]");
  if (!button) return;

  const alert = smartAlerts.find((item) => item.id === button.dataset.alertId);
  if (!alert) return;

  if (button.dataset.alertAction === "toggle") {
    alert.active = !alert.active;
    if (alert.active) alert.triggered = false;
  } else if (button.dataset.alertAction === "remove") {
    smartAlerts = smartAlerts.filter((item) => item.id !== alert.id);
  }

  saveAlerts();
  renderAlerts();
}

function notifySmartAlert(alert) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(`CryptoScope AI · ${alert.symbol}`, {
      body: alertText(alert.type) + (alert.value == null ? "" : ` · ${format(alert.value)}`),
      tag: `cryptoscope-alert-${alert.id}`
    });
  } catch (error) {
    console.warn("Browser notification could not be displayed:", error);
  }
}

function checkSmartAlerts(data) {
  let changed = false;
  smartAlerts.forEach((alert) => {
    if (!alert.active ||
        alert.symbol !== data.symbol ||
        alert.interval !== data.interval ||
        alert.market !== data.market ||
        alert.exchange !== (data.exchange || "binance")) return;

    const rawPrice = data.indicators?.price;
    const price = Number(rawPrice);
    const rawScore = data.score;
    const score = Number(rawScore);
    let matched = false;
    let conditionKnown = false;

    // Missing or malformed provider fields are unknown, never a signal or a re-arm.
    if (alert.type === "score" && rawScore != null && Number.isFinite(score)) {
      conditionKnown = true;
      matched = score >= alert.value;
    }
    if (alert.type === "bullish" || alert.type === "bearish") {
      conditionKnown = ["Bullish", "Bearish", "Neutral"].includes(data.bias);
      matched = alert.type === "bullish" ? data.bias === "Bullish" : data.bias === "Bearish";
    }
    if ((alert.type === "price_above" || alert.type === "price_below") &&
        rawPrice != null && Number.isFinite(price) && price > 0) {
      conditionKnown = true;
      matched = alert.type === "price_above" ? price > alert.value : price < alert.value;
    }

    if (matched && !alert.triggered) {
      alert.triggered = true;
      changed = true;
      notifySmartAlert(alert);
      setStatus(currentLanguage === "ar"
        ? `تحقق تنبيه ${alert.symbol}: ${alertText(alert.type)}`
        : `Alert triggered for ${alert.symbol}: ${alertText(alert.type)}`);
    } else if (conditionKnown && !matched && alert.triggered) {
      alert.triggered = false;
      changed = true;
    }
  });

  if (changed) saveAlerts();
  renderAlerts();
}

function updateAlertValueField() {
  const type = byId("alert-type").value;
  const needsValue = ["score", "price_above", "price_below"].includes(type);
  byId("alert-value-field").hidden = !needsValue;

  const labels = {
    score: ["MINIMUM SCORE", "الحد الأدنى للتقييم"],
    price_above: ["PRICE ABOVE", "السعر أعلى من"],
    price_below: ["PRICE BELOW", "السعر أقل من"]
  };

  byId("alert-value-label").textContent =
    labels[type]?.[currentLanguage === "ar" ? 1 : 0] || "VALUE";
}

let alertMonitorRunning = false;

async function monitorSmartAlerts() {
  if (alertMonitorRunning || (!API_BASE && window.location.hostname === "saif6-arch.github.io")) return;

  const activeAlerts = smartAlerts.filter((alert) => alert.active);
  if (!activeAlerts.length) return;

  alertMonitorRunning = true;

  try {
    const contexts = new Map();

    activeAlerts.forEach((alert) => {
      const key = [alert.symbol, alert.interval, alert.market, alert.exchange].join("|");
      contexts.set(key, {
        symbol: alert.symbol,
        interval: alert.interval,
        market: alert.market,
        exchange: alert.exchange
      });
    });

    for (const context of contexts.values()) {
      try {
        const query = new URLSearchParams(context);
        const data = await fetchJson(apiUrl(`/api/analyze?${query}`));
        checkSmartAlerts(data);
      } catch (error) {
        console.error(`Smart Alert check failed for ${context.symbol}:`, error);
      }
    }
  } catch (error) {
    console.error("Smart Alerts monitoring failed:", error);
  } finally {
    alertMonitorRunning = false;
  }
}

async function enableAlertNotifications() {
  const button = byId("enable-alert-notifications");
  if (typeof Notification === "undefined") {
    setStatus(currentLanguage === "ar"
      ? "هذا المتصفح لا يدعم إشعارات المتصفح."
      : "This browser does not support browser notifications.", true);
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      if (button) button.textContent = currentLanguage === "ar" ? "الإشعارات مفعّلة" : "Notifications enabled";
      setStatus(currentLanguage === "ar"
        ? "تم تفعيل إشعارات المتصفح لهذا الجهاز."
        : "Browser notifications are enabled on this device.");
    } else {
      setStatus(currentLanguage === "ar"
        ? "لم يتم السماح بالإشعارات. يمكنك تفعيلها من إعدادات المتصفح."
        : "Notifications were not allowed. You can enable them in browser settings.", true);
    }
  } catch (_) {
    setStatus(currentLanguage === "ar"
      ? "تعذر طلب إذن الإشعارات."
      : "Could not request notification permission.", true);
  }
}

function startAlertMonitoring() {
  renderAlerts();
  byId("enable-alert-notifications")?.addEventListener("click", enableAlertNotifications);
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    const button = byId("enable-alert-notifications");
    if (button) button.textContent = currentLanguage === "ar" ? "الإشعارات مفعّلة" : "Notifications enabled";
  }
  monitorSmartAlerts();
  window.setInterval(() => {
    if (document.visibilityState === "visible") monitorSmartAlerts();
  }, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") monitorSmartAlerts();
  });
}

startAlertMonitoring();


