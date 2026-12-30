/* Semantic numeric tones: shared by every multipage view and dynamic refresh. */
(() => {
  if (window.__CRYPTOSCOPE_NUMERIC_TONES__) return;
  window.__CRYPTOSCOPE_NUMERIC_TONES__ = true;

  const numericText = /^[\s+\-−$€£¥%₿(),.\d:]+(?:\s*(?:USDT|USD|BTC|ETH|pp|%))?\s*$/i;
  const downWords = /drawdown|max(?:imum)?\s*dd|أقصى\s*تراجع|التراجع|تراجع|خسار|خاسر|هبوط|انخفاض|سلبي|negative|loss|losing|declin|downside|bearish|stop.?loss|funding.*negative/i;
  const upWords = /net return|return|profit|ربح|رابح|صافي العائد|العائد|مكسب|صعود|ارتفاع|إيجابي|positive|winning|avg win|average win|win streak|win rate|p&l|pnl|outperform|تفوق|bullish|advancing|gain/i;
  const neutralWords = /price|السعر|سعر|capital|رأس المال|equity|قيمة المحفظة|period|فترة|شمعة|candles|count|عدد|quantity|كمية|entry|الدخول|support|الدعم|resistance|المقاومة|target|الهدف|benchmark|reference|مرجع|allocation|توزيع|volume|حجم|score|التوافق|sharpe|factor|معدل الفوز/i;

  function labelFor(node) {
    const value = node.textContent.trim().replaceAll(",", "");
    if (/^[−-]/.test(value)) return "down";
    if (/^\+/.test(value)) return "up";
    if (node.dataset.tone) return node.dataset.tone;
    const explicit = node.closest("[data-tone]");
    if (explicit) return explicit.dataset.tone;
    const cell = node.closest("td");
    if (cell) {
      const table = cell.closest("table");
      const index = [...cell.parentElement.children].indexOf(cell);
      const head = table?.querySelector("thead tr:last-child")?.children[index]?.textContent || "";
      if (downWords.test(head)) return "down";
      if (upWords.test(head)) return "up";
      if (neutralWords.test(head)) return "neutral";
    }
    const metric = node.closest(".metric-card,.backtest-kpi,.backtest-primary-kpis,.backtest-secondary-kpis");
    const metricLabel = metric?.querySelector(".eyebrow")?.textContent || "";
    if (downWords.test(metricLabel)) return "down";
    if (upWords.test(metricLabel)) return "up";
    if (neutralWords.test(metricLabel)) return "neutral";
    const row = node.closest(".data-list > div");
    const rowLabel = row?.querySelector("dt")?.textContent || "";
    if (downWords.test(rowLabel)) return "down";
    if (upWords.test(rowLabel)) return "up";
    if (neutralWords.test(rowLabel)) return "neutral";
    const context = [node.getAttribute("aria-label"), node.getAttribute("title"),
      node.parentElement?.getAttribute("aria-label"), node.parentElement?.className,
      node.parentElement?.textContent?.slice(0, 100)].filter(Boolean).join(" ");
    if (downWords.test(context)) return "down";
    if (upWords.test(context)) return "up";
    return "neutral";
  }

  function apply(node) {
    if (!(node instanceof Element) || node.closest(".topbar,.sidebar,.brand,.nav-link,button,input,select,textarea,svg,canvas")) return;
    const value = node.textContent?.trim();
    if (!value || !numericText.test(value) || !/\d/.test(value)) return;
    const tone = labelFor(node);
    node.classList.remove("tone-up", "tone-down", "tone-neutral");
    node.classList.add("tone-" + (tone === "up" || tone === "down" ? tone : "neutral"));
    node.dataset.numericTone = tone === "up" || tone === "down" ? tone : "neutral";
  }

  function scan(root) {
    if (!(root instanceof Element || root instanceof Document)) return;
    if (root instanceof Element) apply(root);
    root.querySelectorAll("h1,h2,h3,h4,strong,b,span,small,em,td,dd,output,label,p,div").forEach(apply);
  }

  const start = () => {
    scan(document);
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "characterData") scan(record.target.parentElement);
        else record.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE) scan(node);
          else if (node.nodeType === Node.TEXT_NODE) scan(node.parentElement);
        });
      }
    });
    observer.observe(document.body, {subtree:true,childList:true,characterData:true});
    document.addEventListener("cryptoscope:modules-ready", () => scan(document));
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once:true});
  else start();
})();
