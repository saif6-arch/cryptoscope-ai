function backtestDate(value) {
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toLocaleString("en-US") : "—";
}

function renderBacktestResult(data) {
  const root = byId("backtest-metrics");
  root.replaceChildren();
  const ar = currentLanguage === "ar";
  const metrics = [
    [ar ? "العائد الصافي" : "NET RETURN", `${Number(data.net_return_percent).toFixed(2)}%`],
    [ar ? "قيمة النهاية" : "FINAL EQUITY", `${format(data.final_equity)}`],
    [ar ? "أقصى تراجع" : "MAX DRAWDOWN", `${Number(data.max_drawdown_percent).toFixed(2)}%`],
    [ar ? "نسبة الصفقات الرابحة" : "WIN RATE", data.win_rate_percent == null ? "—" : `${Number(data.win_rate_percent).toFixed(1)}%`],
    [ar ? "عدد الصفقات" : "TRADE COUNT", String(data.trade_count)],
    [ar ? "الاحتفاظ بالعملة" : "BUY & HOLD", `${Number(data.buy_and_hold_return_percent).toFixed(2)}%`],
    [ar ? "متوسط العائد لكل صفقة" : "EXPECTANCY / TRADE", data.expectancy_per_trade == null ? "—" : `${format(data.expectancy_per_trade)} USDT`],
    [ar ? "معامل الربحية" : "PROFIT FACTOR", data.profit_factor == null ? "—" : String(data.profit_factor)],
    [ar ? "متوسط مدة الصفقة" : "AVG HOLDING TIME", data.average_holding_hours == null ? "—" : `${Number(data.average_holding_hours).toFixed(1)} h`],
    [ar ? "نسبة وقت التعرض للسوق" : "MARKET EXPOSURE", data.market_exposure_percent == null ? "—" : `${Number(data.market_exposure_percent).toFixed(1)}%`],
    [ar ? "التفوق على الاحتفاظ" : "VS BUY & HOLD", `${Number(data.benchmark_outperformance_percent) >= 0 ? "+" : ""}${Number(data.benchmark_outperformance_percent).toFixed(2)} pp`],
    [ar ? "أقصى سلسلة خسائر" : "MAX LOSING STREAK", String(data.max_consecutive_losses)]
  ];
  metrics.forEach(([label, value]) => {
    const card = document.createElement("article");
    card.className = "panel metric-card";
    const caption = document.createElement("p");
    caption.className = "eyebrow";
    caption.textContent = label;
    const strong = document.createElement("h3");
    strong.textContent = value;
    strong.dir = "ltr";
    strong.style.unicodeBidi = "isolate";
    card.append(caption, strong);
    root.append(card);
  });
  const tbody = byId("backtest-trades");
  tbody.replaceChildren();
  (data.trades || []).slice().reverse().forEach(trade => {
    const row = document.createElement("tr");
    const values = [
      backtestDate(trade.entry_time), backtestDate(trade.exit_time),
      format(trade.entry_price), format(trade.exit_price),
      `${Number(trade.net_pnl) >= 0 ? "+" : ""}${format(trade.net_pnl)} USDT`,
      trade.exit_reason === "end_of_test" ? (ar ? "نهاية الاختبار" : "End of test") : (ar ? "تقاطع عكسي" : "Opposite EMA cross")
    ];
    values.forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      if (/[0-9%+\-/]/.test(value)) { cell.dir = "ltr"; cell.style.unicodeBidi = "isolate"; }
      row.append(cell);
    });
    tbody.append(row);
  });
  byId("backtest-trades-wrap").hidden = !data.trades?.length;
  const status = ar
    ? `اكتمل الاختبار على ${data.candle_count} شمعة مكتملة من ${data.exchange || "المصدر المحدد"} Spot · ${data.symbol} · ${data.interval}. جميع النتائج تاريخية وليست توقعًا.`
    : `Completed on ${data.candle_count} completed ${data.exchange || "selected"} Spot candles · ${data.symbol} · ${data.interval}. Historical results only; not a forecast.`;
  byId("backtest-status").textContent = status;
}

async function runHistoricalBacktest() {
  const button = byId("backtest-run");
  const status = byId("backtest-status");
  const ar = currentLanguage === "ar";
  if (byId("market").value !== "spot") {
    status.textContent = ar ? "اختبار الاستراتيجية الحالي يدعم سوق Spot فقط. اختر السوق الفوري." : "The current strategy backtest supports Spot only. Select Spot.";
    return;
  }
  const capital = Number(byId("backtest-capital").value);
  const fast = Number(byId("backtest-fast").value);
  const slow = Number(byId("backtest-slow").value);
  if (!Number.isFinite(capital) || capital <= 0 || fast < 2 || slow <= fast || slow > 500) {
    status.textContent = ar ? "راجع رأس المال وفترات EMA؛ يجب أن تكون السريعة أقل من البطيئة." : "Check capital and EMA periods; the fast period must be lower than the slow period.";
    return;
  }
  const query = new URLSearchParams({
    symbol: byId("symbol").value,
    interval: byId("interval").value,
    limit: byId("backtest-limit").value,
    initial_capital: String(capital),
    fast_period: String(fast),
    slow_period: String(slow),
    exchange: byId("exchange").value
  });
  button.disabled = true;
  button.textContent = ar ? "جارٍ الاختبار…" : "Running test…";
  status.textContent = ar ? "جارٍ جلب الشموع التاريخية المكتملة وحساب النتائج…" : "Loading completed historical candles and calculating results…";
  try {
    const data = await fetchJson(apiUrl(`/api/backtest?${query}`));
    renderBacktestResult(data);
  } catch (error) {
    status.textContent = error.message || (ar ? "تعذر تنفيذ الاختبار." : "Backtest could not be completed.");
  } finally {
    button.disabled = false;
    button.textContent = ar ? "تشغيل الاختبار التاريخي" : "Run historical test";
  }
}

function applyBacktestLanguage(lang) {
  const ar = lang === "ar";
  const set = (id, value) => { const node = byId(id); if (node) node.textContent = value; };
  set("backtest-title", ar ? "مختبر الاستراتيجيات · اختبار السوق الفوري" : "Strategy Lab · Spot Backtest");
  set("backtest-caption", ar ? "شموع تاريخية عامة من المنصة المحددة · لا توجد أوامر حقيقية" : "Selected exchange public historical candles · No live orders");
  set("backtest-description", ar ? "اختبر تقاطع EMA على شموع Spot المكتملة من المنصة المحددة. تُحسب الإشارة عند إغلاق الشمعة ويكون التنفيذ عند افتتاح الشمعة التالية، مع احتساب الرسوم والانزلاق السعري." : "Test a transparent EMA crossover against completed Spot candles from the selected exchange. Signals are evaluated at candle close and filled at the next candle open, with fees and slippage included.");
  set("backtest-capital-label", ar ? "رأس المال الأولي (USDT)" : "INITIAL CAPITAL (USDT)");
  set("backtest-fast-label", ar ? "متوسط EMA السريع" : "FAST EMA");
  set("backtest-slow-label", ar ? "متوسط EMA البطيء" : "SLOW EMA");
  set("backtest-limit-label", ar ? "عدد الشموع التاريخية" : "HISTORICAL CANDLES");
  set("backtest-run", ar ? "تشغيل الاختبار التاريخي" : "Run historical test");
  set("backtest-entry-head", ar ? "وقت الدخول" : "ENTRY TIME");
  set("backtest-exit-head", ar ? "وقت الخروج" : "EXIT TIME");
  set("backtest-entry-price-head", ar ? "سعر الدخول" : "ENTRY PRICE");
  set("backtest-exit-price-head", ar ? "سعر الخروج" : "EXIT PRICE");
  set("backtest-pnl-head", ar ? "صافي الربح/الخسارة" : "NET P&L");
  set("backtest-reason-head", ar ? "سبب الخروج" : "EXIT REASON");
  set("backtest-disclaimer", ar ? "النتائج التاريخية ليست توقعات. المحاكي يعمل على Spot فقط، بمركز شراء واحد دون رافعة، ولا يضمن الأداء المستقبلي." : "Historical results are not forecasts. This simulator is long-only Spot, uses one position at a time, and does not guarantee future performance.");
}

