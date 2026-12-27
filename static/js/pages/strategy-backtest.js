let latestBacktestResult = null;
let savedBacktestRuns = [];
let equityChartInstance = null;
let drawdownChartInstance = null;
let backtestResizeObserver = null;
let latestBacktestChartData = null;

function backtestDate(value) {
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "—";
}
function backtestNumber(value, digits=2) {
  const n=Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits,useGrouping:true}).format(n) : "—";
}
function backtestMetricCard(label,value,fullValue) {
  const card=document.createElement("article"); card.className="panel metric-card backtest-kpi";
  const caption=document.createElement("p"); caption.className="eyebrow"; caption.textContent=label;
  const strong=document.createElement("h3"); strong.textContent=value; strong.dir="ltr"; strong.style.unicodeBidi="isolate";
  if(fullValue!==undefined && fullValue!==null) strong.title=String(fullValue);
  card.append(caption,strong); return card;
}
function renderBacktestResult(data) {
  latestBacktestResult=data;
  const ar=currentLanguage==="ar";
  const primary=byId("backtest-primary-metrics"), secondary=byId("backtest-secondary-metrics");
  primary.replaceChildren(); secondary.replaceChildren();
  const pf=data.profit_factor==="infinite"?(ar?"∞ لا نهائي":"∞ Infinite"):data.profit_factor==null?"—":backtestNumber(data.profit_factor,2);
  const ret=Number(data.net_return_percent);
  [
    [ar?"العائد الصافي":"NET RETURN",backtestNumber(ret)+"%",data.net_return_percent],
    [ar?"معامل الربحية":"PROFIT FACTOR",pf,data.profit_factor],
    [ar?"أقصى تراجع":"MAX DRAWDOWN",backtestNumber(data.max_drawdown_percent)+"%",data.max_drawdown_percent],
    [ar?"معدل الفوز":"WIN RATE",data.win_rate_percent==null?"—":backtestNumber(data.win_rate_percent)+"%",data.win_rate_percent]
  ].forEach(v=>primary.append(backtestMetricCard(...v)));
  [
    [ar?"متوسط الصفقة الرابحة":"AVG WIN",data.average_win==null?"—":backtestNumber(data.average_win)+" USDT",data.average_win],
    [ar?"متوسط الصفقة الخاسرة":"AVG LOSS",data.average_loss==null?"—":backtestNumber(data.average_loss)+" USDT",data.average_loss],
    [ar?"متوسط مدة الصفقة":"AVG HOLD",data.average_holding_hours==null?"—":backtestNumber(data.average_holding_hours,1)+" h",data.average_holding_hours],
    [ar?"Sharpe تقريبي":"APPROX. SHARPE",data.sharpe_ratio_approx==null?"—":backtestNumber(data.sharpe_ratio_approx,2),data.sharpe_ratio_approx],
    [ar?"أطول سلسلة مكاسب":"MAX WIN STREAK",String(data.max_consecutive_wins??0),data.max_consecutive_wins],
    [ar?"أطول سلسلة خسائر":"MAX LOSS STREAK",String(data.max_consecutive_losses??0),data.max_consecutive_losses],
    [ar?"قيمة المحفظة النهائية":"FINAL EQUITY",backtestNumber(data.final_equity)+" USDT",data.final_equity],
    [ar?"عائد الاحتفاظ":"BUY & HOLD RETURN",backtestNumber(data.buy_and_hold_return_percent??0)+"%",data.buy_and_hold_return_percent],
    [ar?"التفوق على الاحتفاظ":"VS BUY & HOLD",(Number(data.benchmark_outperformance_percent)>=0?"+":"")+backtestNumber(data.benchmark_outperformance_percent)+" pp",data.benchmark_outperformance_percent]
  ].forEach(v=>secondary.append(backtestMetricCard(...v)));
  const tbody=byId("backtest-trades"); tbody.replaceChildren();
  (data.trades||[]).slice().reverse().forEach(trade=>{
    const row=document.createElement("tr");
    const vals=[backtestDate(trade.entry_time),backtestDate(trade.exit_time),trade.entry_price,trade.exit_price,trade.net_pnl];
    vals.forEach((v,i)=>{
      const cell=document.createElement("td");
      if(i>=2){cell.dir="ltr";cell.style.unicodeBidi="isolate";cell.title=String(v);cell.textContent=i===4?((Number(v)>0?"+":"")+backtestNumber(v)+" USDT"):backtestNumber(v,Number(v)<1?6:2);}
      else { cell.textContent=v; cell.dir="ltr"; cell.style.unicodeBidi="isolate"; }
      row.append(cell);
    });
    const reason=document.createElement("td"); reason.textContent=ar?({stop_loss:"وقف الخسارة",take_profit:"جني الأرباح",end_of_test:"نهاية الاختبار",signal_reversal:"انعكاس الإشارة"}[trade.exit_reason]||trade.exit_reason):trade.exit_reason.replaceAll("_"," "); row.append(reason);
    tbody.append(row);
  });
  byId("backtest-trades-wrap").hidden=!(data.trades||[]).length;
  byId("backtest-export").disabled=!(data.trades||[]).length;
  byId("backtest-save-compare").disabled=false;
  byId("backtest-status").textContent=ar ? `اكتمل الاختبار على ${data.candle_count} شمعة مكتملة · ${data.exchange} · ${data.symbol} · ${data.interval} · ${data.market==="futures"?"عقود":"فوري"}.` : `Completed on ${data.candle_count} completed candles · ${data.exchange} · ${data.symbol} · ${data.interval} · ${data.market}.`;
  const sourceBadge=byId("backtest-source-badge"),requested=data.requested_exchange||data.exchange,actual=data.exchange||requested,fallback=actual!==requested;
  sourceBadge.hidden=false;const reason=data.source_fallback||"okx_unavailable";const reasonText=reason==="okx_unavailable"?(ar?"تعذر مصدر OKX مؤقتًا":"OKX feed temporarily unavailable"):(ar?"تعذر التحقق من المصدر البديل":"The alternate source could not be verified");sourceBadge.textContent=fallback ? (ar?`مصدر البيانات: ${actual} — تحويل تلقائي إلى البديل: ${reasonText}`:`Data source: ${actual} — automatic fallback: ${reasonText}`) : (ar?`مصدر البيانات: ${actual} — اختيار المستخدم`:`Data source: ${actual} — user selected`);
  latestBacktestChartData=data;
  requestAnimationFrame(()=>renderBacktestCharts(data));
}
function chartPoints(values,key) {
  const seen=new Set();
  return (values||[]).map(p=>{const raw=Number(p.time);return {time:Math.floor(raw>1e12?raw/1000:raw),value:Number(p[key])};}).filter(p=>Number.isFinite(p.time)&&p.time>0&&Number.isFinite(p.value)&&!seen.has(p.time)&&seen.add(p.time)).sort((a,b)=>a.time-b.time);
}
function drawBacktestCanvas(container,series,percent) {
  if(!container)return;
  const canvas=document.createElement("canvas"),width=Math.max(320,Math.round(container.getBoundingClientRect().width||container.clientWidth||600)),height=percent?120:240,dpr=Math.max(1,window.devicePixelRatio||1);
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);canvas.style.width="100%";canvas.style.height="100%";container.replaceChildren(canvas);
  const ctx=canvas.getContext("2d");if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
  const all=series.flatMap(item=>item.points.map(point=>point.value));if(!all.length)return;
  let min=Math.min(0,...all),max=Math.max(...all);if(min===max){min-=1;max+=1;}
  const count=Math.max(1,...series.map(item=>item.points.length)),x=i=>42+i/(Math.max(1,count-1))*(width-54),y=v=>height-24-(v-min)/(max-min)*(height-42);
  ctx.font="11px sans-serif";ctx.fillStyle="#9AA1AD";ctx.strokeStyle="#333B48";ctx.lineWidth=1;
  for(let i=0;i<4;i++){const value=max-(max-min)*i/3,yy=y(value);ctx.beginPath();ctx.moveTo(38,yy);ctx.lineTo(width-8,yy);ctx.stroke();ctx.fillText(percent?value.toFixed(1)+"%":value.toFixed(0),4,yy-3);}
  const styles=["#D6A84B","#60A5FA","#E45B67"];
  series.forEach((item,j)=>{if(!item.points.length)return;ctx.strokeStyle=styles[j%styles.length];ctx.lineWidth=2;ctx.beginPath();item.points.forEach((point,i)=>i?ctx.lineTo(x(i),y(point.value)):ctx.moveTo(x(i),y(point.value)));ctx.stroke();});
  let lx=44;series.forEach((item,j)=>{ctx.fillStyle=styles[j%styles.length];ctx.fillRect(lx,8,14,3);ctx.fillStyle="#B9C0CB";ctx.fillText(item.label,lx+19,13);lx+=Math.max(90,ctx.measureText(item.label).width+34);});
}
function renderBacktestCharts(data) {
  const eq=byId("backtest-equity-chart"),dd=byId("backtest-drawdown-chart");
  const equity=chartPoints(data.equity_curve,"equity"),benchmark=chartPoints(data.equity_curve,"buy_and_hold_equity"),drawdown=chartPoints(data.drawdown_curve?.length?data.drawdown_curve:data.equity_curve,"drawdown_percent");
  if(equityChartInstance){equityChartInstance.remove();equityChartInstance=null;}if(drawdownChartInstance){drawdownChartInstance.remove();drawdownChartInstance=null;}if(!eq||!dd)return;
  if(window.LightweightCharts&&typeof window.LightweightCharts.createChart==="function"&&equity.length&&benchmark.length&&drawdown.length){
    try{
      const opts={layout:{background:{color:"#111319"},textColor:"#B9C0CB"},grid:{vertLines:{color:"#252A33"},horzLines:{color:"#252A33"}},rightPriceScale:{borderColor:"#343B46"},timeScale:{borderColor:"#343B46",timeVisible:true},crosshair:{mode:1}};
      equityChartInstance=window.LightweightCharts.createChart(eq,{...opts,width:Math.max(320,eq.clientWidth||600),height:240});
      const portfolio=equityChartInstance.addLineSeries({color:"#D6A84B",lineWidth:2,title:currentLanguage==="ar"?"المحفظة":"Portfolio"});
      const hold=equityChartInstance.addLineSeries({color:"#60A5FA",lineWidth:2,lineStyle:2,title:currentLanguage==="ar"?"الاحتفاظ":"Buy & Hold"});portfolio.setData(equity);hold.setData(benchmark);equityChartInstance.timeScale().fitContent();
      drawdownChartInstance=window.LightweightCharts.createChart(dd,{...opts,width:Math.max(320,dd.clientWidth||600),height:120,rightPriceScale:{borderColor:"#343B46",invertScale:true},timeScale:{borderColor:"#343B46",visible:false}});
      drawdownChartInstance.addAreaSeries({lineColor:"#E45B67",topColor:"rgba(228,91,103,.28)",bottomColor:"rgba(228,91,103,.02)",lineWidth:2}).setData(drawdown);drawdownChartInstance.timeScale().fitContent();
      let syncing=false;equityChartInstance.timeScale().subscribeVisibleLogicalRangeChange(range=>{if(!range||syncing)return;syncing=true;drawdownChartInstance.timeScale().setVisibleLogicalRange(range);syncing=false;});
      drawdownChartInstance.timeScale().subscribeVisibleLogicalRangeChange(range=>{if(!range||syncing)return;syncing=true;equityChartInstance.timeScale().setVisibleLogicalRange(range);syncing=false;});
      if(backtestResizeObserver)backtestResizeObserver.disconnect();backtestResizeObserver=new ResizeObserver(()=>{if(equityChartInstance)equityChartInstance.applyOptions({width:Math.max(320,eq.clientWidth||600)});if(drawdownChartInstance)drawdownChartInstance.applyOptions({width:Math.max(320,dd.clientWidth||600)});});backtestResizeObserver.observe(eq);backtestResizeObserver.observe(dd);return;
    }catch(error){console.error("Strategy Lab chart initialization failed; using canvas fallback.",error);if(equityChartInstance)equityChartInstance.remove();if(drawdownChartInstance)drawdownChartInstance.remove();equityChartInstance=drawdownChartInstance=null;}
  }
  drawBacktestCanvas(eq,[{points:equity,label:currentLanguage==="ar"?"المحفظة":"Portfolio"},{points:benchmark,label:currentLanguage==="ar"?"الاحتفاظ":"Buy & Hold"}],false);
  drawBacktestCanvas(dd,[{points:drawdown,label:currentLanguage==="ar"?"التراجع":"Drawdown"}],true);
}
async function runHistoricalBacktest() {
  const button=byId("backtest-run"),status=byId("backtest-status"),ar=currentLanguage==="ar";
  const capital=Number(byId("backtest-capital").value),fast=Number(byId("backtest-fast").value),slow=Number(byId("backtest-slow").value);
  const stop=Number(byId("backtest-stop").value),target=Number(byId("backtest-target").value),fee=Number(byId("backtest-fee").value),slippage=Number(byId("backtest-slippage").value);
  const direction=byId("backtest-direction").value,market=byId("backtest-market").value;
  if(!Number.isFinite(capital)||capital<=0||fast<2||slow<=fast||stop<0||target<0||fee<0||fee>5||slippage<0||slippage>5){
    status.textContent=ar?"راجع رأس المال والفترات ونسب المخاطر والتكاليف.":"Check capital, periods, risk levels and cost settings.";return;
  }
  const query=new URLSearchParams({symbol:byId("backtest-symbol").value.trim().toUpperCase(),interval:byId("backtest-interval").value,limit:byId("backtest-limit").value,initial_capital:String(capital),fast_period:String(fast),slow_period:String(slow),exchange:byId("backtest-exchange").value,strategy:byId("backtest-strategy").value,direction,market,stop_loss_percent:String(stop),take_profit_percent:String(target),fee_rate:String(fee/100),slippage_rate:String(slippage/100)});
  button.disabled=true;button.textContent=ar?"جارٍ الاختبار…":"Running test…";status.textContent=ar?"جارٍ جلب الشموع المكتملة وحساب النتائج…":"Loading completed candles and calculating results…";
  try{const data=await fetchJson(apiUrl("/api/backtest?"+query));renderBacktestResult(data);}
  catch(error){status.textContent=error.message||(ar?"تعذر تنفيذ الاختبار.":"Backtest could not be completed.");}
  finally{button.disabled=false;button.textContent=ar?"تشغيل الاختبار التاريخي":"Run historical test";}
}
function exportBacktestCSV() {
  if(!latestBacktestResult)return;
  const rows=[["entry_time","exit_time","side","entry_price","exit_price","net_pnl","return_percent","duration_hours","exit_reason"]];
  (latestBacktestResult.trades||[]).forEach(t=>rows.push([t.entry_time,t.exit_time,t.side,t.entry_price,t.exit_price,t.net_pnl,t.return_percent,t.duration_hours,t.exit_reason]));
  const csv=rows.map(row=>row.map(v=>'"'+String(v??"").replaceAll('"','""')+'"').join(",")).join("\r\n");
  const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=`cryptoscope-${latestBacktestResult.symbol}-backtest.csv`;a.click();URL.revokeObjectURL(url);
}
function renderBacktestComparison() {
  if(!savedBacktestRuns.length)return;
  const panel=byId("backtest-compare-panel"),root=byId("backtest-compare-content");if(!panel||!root)return;
  panel.hidden=false;root.replaceChildren();
  const table=document.createElement("table"),head=document.createElement("tr"),ar=currentLanguage==="ar";
  (ar?["التجربة","الاستراتيجية","العائد الصافي","معامل الربحية","أقصى تراجع","معدل الفوز"]:["Run","Strategy","Net Return","Profit Factor","Max DD","Win Rate"]).forEach(v=>{const th=document.createElement("th");th.textContent=v;head.append(th);});
  const thead=document.createElement("thead");thead.append(head);table.append(thead);const body=document.createElement("tbody");
  savedBacktestRuns.forEach((r,i)=>{const tr=document.createElement("tr");[String(i+1),r.strategy,backtestNumber(r.net_return_percent)+"%",r.profit_factor==="infinite"?"∞":backtestNumber(r.profit_factor),backtestNumber(r.max_drawdown_percent)+"%",r.win_rate_percent==null?"—":backtestNumber(r.win_rate_percent)+"%"].forEach(v=>{const td=document.createElement("td");td.textContent=v;td.dir="ltr";td.style.unicodeBidi="isolate";tr.append(td);});body.append(tr);});
  table.append(body);root.append(table);
}
function saveBacktestComparison() {
  if(!latestBacktestResult)return;
  savedBacktestRuns.push(JSON.parse(JSON.stringify(latestBacktestResult)));savedBacktestRuns=savedBacktestRuns.slice(-2);
  renderBacktestComparison();
}
function applyBacktestLanguage(lang) {
  const ar=lang==="ar",set=(id,value)=>{const n=byId(id);if(n)n.textContent=value;};
  set("backtest-export",ar?"تصدير CSV":"Export CSV");set("backtest-save-compare",ar?"حفظ للمقارنة":"Save for comparison");
  set("backtest-title",ar?"مختبر الاستراتيجيات · الاختبار التاريخي":"Strategy Lab · Historical Backtest");
  set("backtest-caption",ar?"شموع تاريخية مكتملة · لا توجد أوامر حقيقية":"Completed public historical candles · No live orders");
  set("backtest-description",ar?"اختبر نماذج EMA وRSI وMACD على شموع مكتملة. تُحسب الإشارات عند إغلاق الشمعة ويكون التنفيذ عند افتتاح التالية؛ الرسوم والانزلاق مشمولان.":"Test EMA, RSI and MACD models on completed candles. Signals are evaluated at candle close and filled at the next open; fees and slippage are included.");
  set("backtest-capital-label",ar?"رأس المال الأولي (USDT)":"INITIAL CAPITAL (USDT)");
  set("backtest-fast-label",ar?"فترة EMA السريعة":"FAST EMA");set("backtest-slow-label",ar?"فترة EMA البطيئة":"SLOW EMA");
  set("backtest-limit-label",ar?"عدد الشموع التاريخية":"HISTORICAL CANDLES");set("backtest-run",ar?"تشغيل الاختبار التاريخي":"Run historical test");
  set("backtest-symbol-label",ar?"زوج التداول":"TRADING PAIR");set("backtest-interval-label",ar?"الإطار الزمني":"TIMEFRAME");set("backtest-market-label",ar?"نوع السوق":"MARKET TYPE");set("backtest-exchange-label",ar?"منصة التداول":"EXCHANGE");
  set("backtest-strategy-label",ar?"نوع الاستراتيجية":"STRATEGY MODEL");
  const strategyOptions=byId("backtest-strategy");if(strategyOptions)Array.from(strategyOptions.options).forEach(o=>o.textContent=ar?({ema_crossover:"تقاطع EMA",rsi_reversal:"تشبع RSI",macd_ema200:"MACD + EMA200"}[o.value]||o.value):({ema_crossover:"EMA Crossover",rsi_reversal:"RSI Overbought / Oversold",macd_ema200:"MACD + EMA200"}[o.value]||o.value));
  const directionOptions=byId("backtest-direction");if(directionOptions)Array.from(directionOptions.options).forEach(o=>o.textContent=ar?({long:"شراء فقط (Long)",both:"شراء وبيع (Long & Short)"}[o.value]||o.value):({long:"Long only",both:"Long & Short"}[o.value]||o.value));set("backtest-stop-label",ar?"وقف الخسارة % (0 = إيقاف)":"STOP LOSS % (0 = OFF)");
  set("backtest-target-label",ar?"جني الأرباح % (0 = إيقاف)":"TAKE PROFIT % (0 = OFF)");set("backtest-fee-label",ar?"الرسوم % لكل جانب":"FEE % PER SIDE");
  set("backtest-slippage-label",ar?"الانزلاق % لكل جانب":"SLIPPAGE % PER SIDE");set("backtest-direction-label",ar?"اتجاه المركز":"POSITION DIRECTION");
  set("backtest-equity-title",ar?"منحنى المحفظة مقارنة بالاحتفاظ":"Portfolio Equity vs Buy & Hold");set("backtest-drawdown-title",ar?"نسبة التراجع":"Drawdown %");
  set("backtest-compare-title",ar?"مقارنة آخر تجربتين محفوظتين":"Last two saved runs");
  set("backtest-entry-head",ar?"وقت الدخول":"ENTRY TIME");set("backtest-exit-head",ar?"وقت الخروج":"EXIT TIME");
  set("backtest-entry-price-head",ar?"سعر الدخول":"ENTRY PRICE");set("backtest-exit-price-head",ar?"سعر الخروج":"EXIT PRICE");
  set("backtest-pnl-head",ar?"صافي الربح/الخسارة":"NET P&L");set("backtest-reason-head",ar?"سبب الخروج":"EXIT REASON");
  set("backtest-disclaimer",ar?"النتائج التاريخية ليست توقعات. بيانات العقود هنا لا تحاكي التمويل أو الهامش أو التصفية؛ المحاكي لا يرسل أوامر.":"Historical results are not forecasts. Futures funding, margin and liquidation are not modeled; this simulator never places orders.");
  renderBacktestComparison();
}
document.addEventListener("cryptoscope:modules-ready",event=>{
  if(event.detail?.page!=="strategy-lab"&&event.detail?.page!=="workspace")return;
  applyBacktestLanguage(currentLanguage);
  byId("backtest-run")?.addEventListener("click",runHistoricalBacktest);
  byId("backtest-export")?.addEventListener("click",exportBacktestCSV);
  byId("backtest-save-compare")?.addEventListener("click",saveBacktestComparison);
  const backtestMarketSelect=byId("backtest-market"),backtestDirectionSelect=byId("backtest-direction");
  if(backtestMarketSelect&&backtestDirectionSelect){
    const syncBacktestDirection=()=>{const futures=backtestMarketSelect.value==="futures";const shortOption=backtestDirectionSelect.querySelector('option[value="both"]');if(shortOption)shortOption.disabled=!futures;if(!futures)backtestDirectionSelect.value="long";};
    backtestMarketSelect.addEventListener("change",syncBacktestDirection);
    syncBacktestDirection();
  }
  byId("backtest-strategy")?.addEventListener("change",()=>{const isEma=byId("backtest-strategy").value==="ema_crossover";byId("backtest-fast").disabled=!isEma;byId("backtest-slow").disabled=!isEma;});
  document.addEventListener("cryptoscope:language-changed",e=>applyBacktestLanguage(e.detail?.language||currentLanguage));
});
