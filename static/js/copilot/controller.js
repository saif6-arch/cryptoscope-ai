/* Local Copilot UI: persistent, zero-cost context with direct first-party API fallback. */
(() => {
  "use strict";
  const engine = window.CryptoScopeLocalCopilot;
  if (!engine) return;
  const page = document.querySelector("[data-page]")?.dataset.page || "";
  const capturePages = new Set(["major-coins", "altcoin-intelligence", "news-narratives", "risk-calculator"]);
  const id = value => document.getElementById(value);
  const arabic = () => document.documentElement.lang === "ar" || document.documentElement.dir === "rtl";
  const labels = () => arabic() ? {
    title:"المساعد المحلي", subtitle:"مساعد مجاني يستخدم لقطات السوق المحفوظة ومصادر المنصة الداخلية فقط.",
    summary:"ملخص السوق", risk:"فحص صفقتي", freshness:"فحص حداثة البيانات", fetch:"جلب لقطة السوق الآن",
    placeholder:"اسأل عن سعر BTC أو السوق أو اكتب بيانات الصفقة…", send:"إرسال",
    empty:"جاهز. يمكنك تحليل اللقطة المحفوظة أو جلب بيانات السوق الآن."
  } : {
    title:"Local Copilot", subtitle:"Free assistant using saved market snapshots and first-party platform endpoints only.",
    summary:"Market summary", risk:"Check my trade", freshness:"Check data freshness", fetch:"Fetch market snapshot now",
    placeholder:"Ask BTC price, market context, or enter trade details…", send:"Run",
    empty:"Ready. Review saved context or fetch a fresh market snapshot."
  };
  const make=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
  const renderFormatted=(host,value)=>{
    host.replaceChildren();
    const pattern=/(\b\d{4}-\d{2}-\d{2}(?:[T ][0-9:.+-]+Z?)?|\b[A-Z0-9]{2,18}USDT\b|[+-]?\d[\d,]*(?:\.\d+)?%?)/g;
    const text=String(value||"");let cursor=0,match;
    while((match=pattern.exec(text))){if(match.index>cursor)host.append(document.createTextNode(text.slice(cursor,match.index)));const bdi=make("bdi",match[0]);bdi.setAttribute("dir", "ltr");host.append(bdi);cursor=match.index+match[0].length;}
    if(cursor<text.length)host.append(document.createTextNode(text.slice(cursor)));
  };
  const parseSnapshotTime=value=>{
    if(value===null||value===undefined||value==="")return null;
    let ms;
    if(typeof value==="number"||(typeof value==="string"&&/^-?\d+(?:\.\d+)?$/.test(value.trim()))){
      const numeric=Number(value);if(!Number.isFinite(numeric))return null;ms=Math.abs(numeric)<1e12?numeric*1000:numeric;
    }else{ms=Date.parse(String(value));}
    const now=Date.now();
    if(!Number.isFinite(ms)||ms<946684800000||ms>now+60_000)return null;
    return Math.min(ms,now);
  };
  const formatSnapshotTime=ms=>{
    if(ms===null)return arabic()?"وقت غير متاح":"Time unavailable";
    const age=Math.max(0,Date.now()-ms);
    const units=[["year",31_536_000_000],["month",2_592_000_000],["day",86_400_000],["hour",3_600_000],["minute",60_000],["second",1_000]];
    const [unit,size]=units.find(([,size])=>age>=size)||units[units.length-1];
    const amount=Math.floor(age/size);
    const relative=new Intl.RelativeTimeFormat(arabic()?"ar":"en",{numeric:"auto"}).format(-amount,unit);
    const local=new Date(ms).toLocaleString(arabic()?"ar-EG":"en-GB",{dateStyle:"medium",timeStyle:"short"});
    return relative+" · "+local;
  };
  const snapshotCards=(panel,context)=>{
    const cards=make("div",undefined,"local-copilot-context-cards");
    const allRows=context.marketRows||[],news=context.news||[];
    const summary=make("article",undefined,"local-copilot-context-card");
    summary.append(make("strong",arabic()?"لقطة السوق المحفوظة":"Saved market snapshot"));
    summary.append(make("span",arabic()?allRows.length+" زوجًا · "+news.length+" عنوانًا":allRows.length+" pairs · "+news.length+" headlines"));
    const latest=Object.values(context.snapshots||{}).sort((a,b)=>(b.capturedAt||0)-(a.capturedAt||0))[0];
    const meta=make("small",undefined,"local-copilot-context-meta");
    if(latest){
      const sourceLabel=make("span",arabic()?"المصدر: ":"Source: ");
      const sourceValue=make("bdi",(latest.source||"unavailable").trim());
      sourceValue.setAttribute("dir","ltr");
      meta.append(sourceLabel,sourceValue);
      const parsedSourceTime=parseSnapshotTime(latest.asOf);
      const parsedCaptureTime=parseSnapshotTime(latest.capturedAt);
      const sourceTime=parsedSourceTime!==null?parsedSourceTime:parsedCaptureTime;
      const timeLabel=make("span",parsedSourceTime!==null?(arabic()?" · تحديث المصدر: ":" · Source updated: "):(arabic()?" · وقت الحفظ: ":" · Saved: "));
      const timeValue=make("bdi",formatSnapshotTime(sourceTime));
      timeValue.setAttribute("dir","ltr");
      timeValue.style.unicodeBidi="isolate";
      meta.append(timeLabel,timeValue);
    }else meta.textContent=arabic()?"المصدر: لا توجد لقطة بعد":"Source: no snapshot yet";
    summary.append(meta);cards.append(summary);
    const risk=make("article",undefined,"local-copilot-context-card local-copilot-quick-risk");
    risk.append(make("strong",arabic()?"حاسبة مخاطرة سريعة":"Quick risk inputs"));
    const grid=make("div",undefined,"local-copilot-risk-grid");
    [["capital","رأس المال","Capital"],["entry","سعر الدخول","Entry"],["stop","وقف الخسارة","Stop"]].forEach(([name,ar,en])=>{
      const label=make("label",arabic()?ar:en);const input=make("input");input.type="number";input.step="any";input.min="0";input.name=name;input.placeholder=arabic()?ar:en;input.setAttribute("aria-label",label.textContent);label.append(input);grid.append(label);
    });
    const calculate=make("button",arabic()?"احسب المخاطرة":"Calculate risk");calculate.type="button";
    const result=make("p",arabic()?"أدخل رأس المال والدخول والوقف لحساب المخاطرة النظرية.":"Enter capital, entry and stop to calculate theoretical risk.");
    calculate.addEventListener("click",()=>{
      const values=Object.fromEntries([...grid.querySelectorAll("input")].map(input=>[input.name,Number(input.value)]));
      if(!(values.capital>0&&values.entry>0&&values.stop>0&&values.entry!==values.stop)){result.textContent=arabic()?"أدخل قيمًا صحيحة، ويجب أن يختلف الدخول عن الوقف.":"Enter valid values; entry and stop must differ.";return;}
      const risk=Math.abs(values.entry-values.stop),pct=risk/values.entry*100,amount=values.capital*pct/100;
      result.textContent=arabic()?"المخاطرة السعرية: "+pct.toFixed(2)+"% · قيمة المخاطرة التقريبية على كامل رأس المال: "+amount.toFixed(2):"Price risk: "+pct.toFixed(2)+"% · Approx. capital risk: "+amount.toFixed(2);
    });
    risk.append(grid,calculate,result);cards.append(risk);panel.append(cards);
  };
  const renderPanel=()=>{
    const host=id("tool-content");if(!host||page!=="ai-research")return;
    const pageTitle=arabic()?"المحلل الذكي":"Intelligent Analyst";
    const titleNode=id("tool-title"),headingNode=id("tool-heading"),breadcrumb=document.querySelector(".topbar .eyebrow");
    if(titleNode)titleNode.textContent=pageTitle;
    if(headingNode)headingNode.textContent=pageTitle;
    if(breadcrumb)breadcrumb.textContent=arabic()?"استخبارات السوق / المحلل الذكي":"MARKET INTELLIGENCE / INTELLIGENT ANALYST";
    host.replaceChildren();const copy=labels(),panel=make("section",undefined,"local-copilot");panel.id="local-copilot";panel.dir=arabic()?"rtl":"ltr";
    panel.append(make("h3",copy.title),make("p",copy.subtitle,"local-copilot-subtitle"));
    const actions=make("div",undefined,"local-copilot-actions");
    const output=make("div",copy.empty,"local-copilot-output");output.id="local-copilot-output";output.setAttribute("role","status");output.setAttribute("aria-live","polite");output.dir="auto";
    const run=(intent,query="")=>{const result=engine.runRule(intent, engine.readPageContext(), query);renderFormatted(output,result.text);output.dataset.intent=result.intent;output.dataset.tone=result.tone;};
    [["market_summary",copy.summary],["risk_check",copy.risk],["freshness_check",copy.freshness]].forEach(([intent,label])=>{const button=make("button",label);button.type="button";button.dataset.intent=intent;button.addEventListener("click",()=>run(intent));actions.append(button);});
    const fetchButton=make("button",copy.fetch,"local-copilot-fetch");fetchButton.type="button";fetchButton.addEventListener("click",async()=>{
      fetchButton.disabled=true;fetchButton.textContent=arabic()?"جارٍ جلب اللقطة…":"Fetching snapshot…";
      try{const result=await engine.hydrateSnapshots();const count=result.results.reduce((sum,item)=>sum+(item.count||0),0);renderPanel();const target=id("local-copilot-output");renderFormatted(target,count? (arabic()?"تم حفظ "+count+" عنصرًا من مصادر المنصة.":"Saved "+count+" items from platform sources."):(arabic()?"تعذر جلب بيانات موثقة حاليًا. التفاصيل: ":"No verified market data could be fetched. Details: ")+result.results.filter(x=>x.error).map(x=>x.page+": "+x.error).join(" · "));target.dataset.intent="snapshot_fetch";}catch(error){renderFormatted(output,(arabic()?"فشل جلب اللقطة: ":"Snapshot fetch failed: ")+error.message);}finally{fetchButton.disabled=false;}
    });actions.append(fetchButton);
    const form=make("form",undefined,"local-copilot-form"),input=make("input");input.type="text";input.name="query";input.autocomplete="off";input.placeholder=copy.placeholder;input.setAttribute("aria-label",copy.placeholder);
    const submit=make("button",copy.send);submit.type="submit";form.append(input,submit);form.addEventListener("submit",event=>{event.preventDefault();const query=input.value.trim();if(query)run(engine.inferIntent(query),query);});
    panel.append(actions,form,output);snapshotCards(panel,engine.readPageContext());host.append(panel);
    panel.querySelector(".local-copilot-fetch")?.setAttribute("data-testid","copilot-fetch-snapshot");
  };
  const capture=()=>{if(capturePages.has(page))engine.captureVisibleContext();};
  const init=()=>{
    if(capturePages.has(page)){const target=id("tool-content");if(target){let pending=false;const schedule=()=>{if(pending)return;pending=true;window.setTimeout(()=>{pending=false;capture();},80);};new MutationObserver(schedule).observe(target,{childList:true,subtree:true,characterData:true});target.addEventListener("input",schedule);target.addEventListener("change",schedule);schedule();}}
    if(page==="ai-research"){renderPanel();const context=engine.readPageContext();const output=id("local-copilot-output");if(output){const rows=context.marketRows.length;const news=context.news.length;output.textContent=rows||news?(arabic()?"تم تحميل السياق المحفوظ: "+rows+" زوجًا و"+news+" عنوانًا.":"Loaded saved context: "+rows+" pairs and "+news+" headlines."):(arabic()?"لا توجد لقطة محفوظة بعد. استخدم «جلب لقطة السوق الآن» للحصول على بيانات موثقة دون مغادرة الصفحة.":"No saved snapshot yet. Use “Fetch market snapshot now” to load verified data without leaving this page.");}}
    document.addEventListener("cryptoscope:language-changed",()=>{if(page==="ai-research")renderPanel();else capture();});
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();