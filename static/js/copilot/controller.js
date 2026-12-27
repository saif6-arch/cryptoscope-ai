/* Interactive Smart Market Analyst workspace — first-party market and publisher data only. */
(()=>{"use strict";
const $=id=>document.getElementById(id),host=$("tool-content"),page=document.getElementById("market-tools")?.dataset.page||document.querySelector("[data-page]")?.dataset.page;
if(!host||!["ai-research","market-tools"].includes(page))return;
const ar=()=>document.documentElement.lang==="ar"||document.documentElement.dir==="rtl";
const words=()=>ar()?{
 title:"المحلل الذكي",desc:"مساحة تفاعلية لفحص السوق والعملات ومقارنة الأصول وتقييم مخاطر الصفقة.",
 tabs:["نظرة السوق","فاحص العملة","مقارنة الأصول","مقيّم الصفقة"],refresh:"تحديث السوق",
 gain:"أعلى الرابحين",lose:"أعلى الخاسرين",breadth:"اتساع السوق",momentum:"متوسط الزخم",
 coin:"العملة",price:"السعر",change:"تغير 24 ساعة",volume:"حجم 24 ساعة",range:"موضع النطاق اليومي",news:"عناوين مرتبطة",
 first:"الأصل الأول",second:"الأصل الثاني",compare:"المقارنة",relative:"الزخم النسبي",
 capital:"رأس المال",entry:"سعر الدخول",stop:"وقف الخسارة",target:"الهدف (اختياري)",riskInput:"المخاطرة المستهدفة %",calc:"احسب الصفقة",
 size:"حجم المركز",risk:"قيمة المخاطرة",riskPct:"المخاطرة من رأس المال",rr:"العائد إلى المخاطرة",
 rating:"تقييم المخاطر",low:"منخفضة",moderate:"متوسطة",elevated:"مرتفعة",high:"مرتفعة جدًا",
 disclaimer:"لأغراض معلوماتية فقط وليست توصية استثمارية.",loading:"جارٍ تحديث بيانات السوق…",
 ready:"بيانات السوق المعروضة وفق آخر تحديث متاح.",unavailable:"بيانات هذا الأصل غير متاحة حاليًا.",
 noNews:"لا توجد عناوين مرتبطة بهذا الأصل ضمن الأخبار المتاحة.",select:"اختر عملة",search:"ابحث عن رمز العملة",
 noRange:"نطاق اليوم غير متاح من المصدر.",invalid:"تحقق من أن رأس المال والدخول والوقف قيم موجبة، وأن الوقف أسفل الدخول.",
 hint:"تحقق من إدخال سعر الدخول ووقف الخسارة بقيم موجبة لحساب حجم المركز.",
 noTarget:"أدخل هدفًا أعلى من سعر الدخول لحساب نسبة العائد إلى المخاطرة.",
}:{
 title:"Intelligent Analyst",desc:"An interactive workspace to inspect markets, analyze coins, compare assets and evaluate trade risk.",
 tabs:["Market Pulse","Coin Analyzer","Compare Assets","Trade Evaluator"],refresh:"Refresh market",
 gain:"Top Gainers",lose:"Top Losers",breadth:"Market Breadth",momentum:"Average Momentum",
 coin:"Asset",price:"Price",change:"24h Change",volume:"24h Volume",range:"Day Range Position",news:"Related Headlines",
 first:"First asset",second:"Second asset",compare:"Comparison",relative:"Relative Momentum",
 capital:"Capital",entry:"Entry price",stop:"Stop-loss",target:"Target (optional)",riskInput:"Risk budget %",calc:"Evaluate trade",
 size:"Position size",risk:"Risk amount",riskPct:"Capital at risk",rr:"Reward / Risk",
 rating:"Risk rating",low:"Low",moderate:"Moderate",elevated:"Elevated",high:"High",
 disclaimer:"For informational purposes only; not investment advice.",loading:"Refreshing market data…",
 ready:"Market data is shown with its latest available update.",unavailable:"Data for this asset is currently unavailable.",
 noNews:"No related headlines are available for this asset.",select:"Select an asset",search:"Search ticker",
 noRange:"The source has not supplied a verified day range.",invalid:"Enter positive capital, entry and stop values, with the stop below entry.",
 hint:"Enter positive entry and stop prices to calculate position size.",
 noTarget:"Enter a target above entry to calculate reward-to-risk.",
};
const node=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined&&txt!==null)e.textContent=String(txt);if(cls)e.className=cls;return e;};
const bdi=v=>{const e=node("bdi",v);e.dir="ltr";e.style.unicodeBidi="isolate";e.style.fontVariantNumeric="tabular-nums";return e;};
const fmt=(v,max=4)=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:max});
const pct=v=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?"—":(Number(v)>0?"+":"")+fmt(v,2)+"%";
const esc=(v)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let pairs=[],headlines=[],meta={partial:false},active=0;
const api=async url=>{const r=await fetch(url,{cache:"no-store",credentials:"same-origin",headers:{Accept:"application/json"}});if(!r.ok)throw Error("HTTP "+r.status);return r.json();};
const setStatus=(message,state="fresh")=>{const s=$("tool-status");if(!s)return;s.textContent=message;s.dataset.freshness=state;s.dataset.stale=String(state==="partial"||state==="error");};

const metric=(label,value,tone="neutral")=>{const box=node("article",null,"analyst-metric");box.append(node("small",label));const strong=node("strong");if(value instanceof Node)strong.append(value);else strong.textContent=String(value??"—");strong.dataset.tone=tone;box.append(strong);return box;};
const card=(title,body)=>{const e=node("section",null,"analyst-card");e.append(node("h3",title));if(body)e.append(body);return e;};
const pairName=p=>p.symbol||"—";
const find=s=>pairs.find(p=>p.symbol===s);
const changeTone=n=>n>0?"positive":n<0?"negative":"neutral";
const setHeader=()=>{const t=words();$("tool-title").textContent=t.title;$("tool-heading").textContent=t.title;$("tool-description").textContent=t.desc;const crumb=document.querySelector(".topbar .eyebrow");if(crumb)crumb.textContent=ar()?"استخبارات السوق / المحلل الذكي":"MARKET INTELLIGENCE / INTELLIGENT ANALYST";};
const load=async()=>{
 setStatus(words().loading,"loading");
 const results=await Promise.allSettled([
  api("/api/market-tools/universe?kind=major&exchange=binance&market=spot"),
  api("/api/market-tools/universe?kind=altcoin&exchange=binance&market=spot"),
  api("/api/news?limit=30&lang="+(ar()?"ar":"en"))
 ]);
 const all=[];
 results.slice(0,2).forEach(r=>{if(r.status==="fulfilled"){const d=r.value;meta.partial=meta.partial||!!d.partial;all.push(...(d.items||[]));}});
 pairs=[...new Map(all.filter(x=>x.symbol&&x.price!==null&&x.price!==undefined&&x.price!==""&&Number.isFinite(Number(x.price))&&Number(x.price)>0&&x.change24h!==null&&x.change24h!==undefined&&x.change24h!==""&&Number.isFinite(Number(x.change24h))).map(x=>[String(x.symbol).toUpperCase(),{...x,symbol:String(x.symbol).toUpperCase(),price:Number(x.price),change24h:Number(x.change24h),volume:x.volume===null||x.volume===undefined||x.volume===""||!Number.isFinite(Number(x.volume))?null:Number(x.volume)}])).values()].sort((a,b)=>(b.volume??-1)-(a.volume??-1));
 if(results[2].status==="fulfilled")headlines=results[2].value.items||[];
 if(!pairs.length){setStatus(ar()?"تعذر الحصول على أسعار موثقة من المصدر. حاول التحديث لاحقًا.":"No verified market prices are available right now. Try refreshing later.","error");render();return;}
 setStatus(meta.partial?(ar()?"بيانات السوق متاحة بتغطية جزئية.":"Market data is available with partial coverage."):words().ready,meta.partial?"partial":"fresh");
 const m=$("tool-metadata");if(m){m.replaceChildren();m.hidden=true;}
 render();
};
const movers=(arr)=>{const list=node("div",null,"analyst-movers");arr.slice(0,5).forEach(p=>{const row=node("div",null,"analyst-mover");row.append(bdi(pairName(p)),bdi(pct(p.change24h)));row.lastChild.dataset.tone=changeTone(p.change24h);list.append(row);});return list;};
const renderPulse=panel=>{
 const t=words(),valid=pairs.filter(p=>Number.isFinite(p.change24h)),up=valid.filter(p=>p.change24h>0).length,down=valid.filter(p=>p.change24h<0).length,flat=valid.length-up-down,avg=valid.length?valid.reduce((s,p)=>s+p.change24h,0)/valid.length:null;
 const section=node("section",null,"analyst-pulse");
 const intro=node("div",null,"analyst-pulse-intro");
 const copy=node("div");copy.append(node("p",ar()?"صورة السوق الحية":"LIVE MARKET INTELLIGENCE","analyst-kicker"),node("h2",ar()?"قراءة السوق في لحظة واحدة":"The market, in one clear view"),node("p",ar()?"ملخص مبني على أسعار وأحجام التداول التي أمكن التحقق منها من مصادر المنصة العامة.":"A concise read built only from verifiable prices and reported venue volumes."));intro.append(copy);
 const coverage=node("div",null,"analyst-coverage");coverage.append(node("span",ar()?"الأصول المغطاة":"VERIFIED ASSETS"),node("strong",String(valid.length)),node("small",ar()?"زوج متاح للتحليل":"pairs available for analysis"));intro.append(coverage);section.append(intro);
 if(!valid.length){section.append(card(t.title,node("p",ar()?"لا توجد أسعار سوق موثوقة متاحة حاليًا. ستظل أدوات تقييم الصفقة متاحة، ويمكنك إعادة تحميل البيانات لاحقًا.":"No verified market prices are available right now. Trade evaluation remains available; refresh market data when sources recover.","analyst-empty-state")));panel.append(section);return;}
 const kpis=node("div",null,"analyst-kpi-grid");
 const kpi=(label,value,sub,tone="neutral")=>{const e=node("article",null,"analyst-kpi");e.append(node("span",label));const strong=node("strong",null);strong.textContent=String(value);strong.dataset.tone=tone;e.append(strong,node("small",sub));return e;};
 kpis.append(kpi(ar()?"أصول صاعدة":"ADVANCING",up,ar()?"ارتفاع خلال 24 ساعة":"positive 24h change","positive"),kpi(ar()?"أصول هابطة":"DECLINING",down,ar()?"انخفاض خلال 24 ساعة":"negative 24h change","negative"),kpi(ar()?"متوسط التغير":"AVERAGE MOVE",avg===null?"—":pct(avg),ar()?"متوسط تغير الأزواج المغطاة":"average across covered pairs",changeTone(avg||0)),kpi(ar()?"أصول مستقرة":"UNCHANGED",flat,ar()?"دون تغير صافٍ":"no net 24h move"));
 section.append(kpis);
 const breadth=node("article",null,"analyst-breadth-card");
 const breadthHead=node("div",null,"analyst-section-head");breadthHead.append(node("div",ar()?"اتساع السوق":"MARKET BREADTH"),node("small",ar()?"اتجاه الحركة عبر الأزواج المغطاة":"Direction across covered pairs"));breadth.append(breadthHead);
 const total=Math.max(1,valid.length),bar=node("div",null,"analyst-breadth-bar");[[up,"up"],[flat,"flat"],[down,"down"]].forEach(([n,kind])=>{const seg=node("span");seg.className="is-"+kind;seg.style.width=(n/total*100)+"%";bar.append(seg);});breadth.append(bar);
 const legend=node("div",null,"analyst-breadth-legend");[[ar()?"صاعد":"Advancing",up,"up"],[ar()?"مستقر":"Unchanged",flat,"flat"],[ar()?"هابط":"Declining",down,"down"]].forEach(([label,n,kind])=>{const item=node("span",null,"is-"+kind);item.append(node("i"),document.createTextNode(label+" "),node("b",String(n)));legend.append(item);});breadth.append(legend);section.append(breadth);
 const moversGrid=node("div",null,"analyst-movers-grid");
 const moverCard=(title,arr,kind)=>{const box=node("article",null,"analyst-mover-card");const head=node("div",null,"analyst-section-head");head.append(node("h3",title),node("small",ar()?"تغير 24 ساعة":"24H CHANGE"));box.append(head);const list=node("div",null,"analyst-mover-list");arr.slice(0,6).forEach((p,i)=>{const row=node("div",null,"analyst-mover-row");const rank=node("span",String(i+1).padStart(2,"0"),"analyst-rank");const name=node("strong",pairName(p));const val=node("b",pct(p.change24h));val.dataset.tone=kind;row.append(rank,name,val);list.append(row);});if(!arr.length)list.append(node("p",ar()?"لا توجد بيانات كافية":"No verified rows available","analyst-empty-state"));box.append(list);return box;};
 moversGrid.append(moverCard(t.gain,valid.slice().sort((a,b)=>b.change24h-a.change24h),"positive"),moverCard(t.lose,valid.slice().sort((a,b)=>a.change24h-b.change24h),"negative"));section.append(moversGrid);
 const note=node("div",null,"analyst-data-note");note.append(node("span",ar()?"منهجية القراءة":"DATA QUALITY"),node("p",ar()?"المؤشرات وصفية وليست احتمالات ربح. التغطية تقتصر على الأزواج التي أعادت أسعارًا وتغيرًا صالحين؛ وقد تكون اللقطة جزئية عند تعطل بعض المصادر.":"These are descriptive market measures, not probabilities of profit. Coverage includes only pairs with valid prices and 24h changes; the snapshot may be partial when a feed is unavailable."));section.append(note);
 panel.append(section);
};
const assetDetails=(p)=>{
 const t=words(),wrap=node("div",null,"analyst-detail");
 const change=metric(t.change,bdi(pct(p.change24h)),changeTone(p.change24h));
 const volume=metric(t.volume,bdi(fmt(p.volume,0)));
 const high=Number(p.highPrice??p.high24h??p.high??p.dayHigh),low=Number(p.lowPrice??p.low24h??p.low??p.dayLow);
 const range=Number.isFinite(high)&&Number.isFinite(low)&&high>low?Math.max(0,Math.min(100,(p.price-low)/(high-low)*100)):null;
 const price=metric(t.price,bdi(fmt(p.price)));
 const rangeBox=metric(t.range,range===null?t.noRange:bdi(fmt(range,1)+"%"));
 wrap.append(price,change,volume,rangeBox);
 if(range!==null){const bar=node("div",null,"analyst-range");const fill=node("span");fill.style.width=range+"%";bar.append(fill);wrap.append(bar);}
 const related=headlines.filter(n=>{const blob=(String(n.title||"")+" "+String(n.summary||"")).toUpperCase();return blob.includes(p.symbol)||blob.includes(p.symbol.replace(/USDT$|USDC$/,""));}).slice(0,5);
 const news=node("div",null,"analyst-news");if(!related.length)news.append(node("p",t.noNews));related.forEach(n=>{if(!/^https:\/\//i.test(n.url||n.link||""))return;const translated=ar()&&n.translationStatus==="translated"&&n.titleAr;const a=node("a",translated?n.titleAr:n.title);a.dir=translated?"rtl":"ltr";a.href=n.url||n.link;a.target="_blank";a.rel="noopener noreferrer";news.append(a);});
 wrap.append(card(t.news,news));return wrap;
};
const makeSelect=(id,label,selected)=>{const wrap=node("label",label,"analyst-field"),sel=node("select");sel.id=id;pairs.forEach(p=>{const o=node("option",p.symbol+" · "+(p.name||p.baseAsset||""));o.value=p.symbol;sel.append(o);});if(selected&&find(selected))sel.value=selected;wrap.append(sel);return {wrap,select:sel};};
const renderCoin=panel=>{
 const t=words();if(!pairs.length){panel.append(card(t.coin,node("p",t.unavailable,"analyst-empty-state")));return;}const tools=node("div",null,"analyst-controls"),search=node("input");search.type="search";search.placeholder=t.search;search.setAttribute("aria-label",t.search);
 const label=node("label",t.coin,"analyst-field"),sel=node("select");sel.id="analyst-coin";pairs.forEach(p=>{const o=node("option",p.symbol+" · "+(p.name||p.baseAsset||""));o.value=p.symbol;sel.append(o);});label.append(sel);tools.append(search,label);
 const details=node("div",null,"analyst-coin-details");const update=()=>{const q=search.value.trim().toUpperCase();[...sel.options].forEach(o=>{o.hidden=!!q&&!o.value.includes(q)&&!o.text.toUpperCase().includes(q);});const p=find(sel.value);details.replaceChildren();if(p)details.append(assetDetails(p));};
 sel.addEventListener("change",update);search.addEventListener("input",update);panel.append(tools,details);update();
};
const renderCompare=panel=>{
 const t=words();if(!pairs.length){panel.append(card(t.compare,node("p",t.unavailable,"analyst-empty-state")));return;}const controls=node("div",null,"analyst-controls"),a=makeSelect("analyst-a",t.first,pairs[0]?.symbol),b=makeSelect("analyst-b",t.second,pairs[1]?.symbol||pairs[0]?.symbol);
 const selectA=a.select,selectB=b.select;
 if(!selectA||!selectB)throw new Error("Compare Assets controls could not be initialized");
 controls.append(a.wrap,b.wrap);const result=node("div",null,"analyst-compare");
 const update=()=>{result.replaceChildren();const x=find(selectA.value),y=find(selectB.value);if(!x||!y)return;
 const marketAverage=pairs.reduce((sum,p)=>sum+p.change24h,0)/pairs.length;const grid=node("div",null,"analyst-grid");[x,y].forEach(p=>{const relative=p.change24h-marketAverage;const col=card(p.symbol);col.append(metric(t.price,bdi(fmt(p.price))),metric(t.change,bdi(pct(p.change24h)),changeTone(p.change24h)),metric(t.volume,bdi(fmt(p.volume,0))),metric(t.relative,bdi(pct(relative)),changeTone(relative)));grid.append(col);});result.append(grid);
 const diff=x.change24h-y.change24h;result.append(metric(t.relative,bdi((diff>0?"+":"")+fmt(diff,2)+" pp"),changeTone(diff)));
 };
 selectA.addEventListener("change",update);selectB.addEventListener("change",update);panel.append(controls,result);update();
};
const renderTrade=panel=>{
 const t=words(),form=node("form",null,"analyst-trade-form"),fields=[];
 [["capital","number",1000,t.capital],["entry","number","",t.entry],["stop","number","",t.stop],["target","number","",t.target],["riskPct","number",1,t.riskInput]].forEach(([id,type,value,label])=>{const l=node("label",label,"analyst-field"),i=node("input");i.id="trade-"+id;i.type=type;i.min="0";i.step="any";i.value=value;i.required=id!=="target";l.append(i);fields.push(i);form.append(l);});
 const button=node("button",t.calc);button.type="submit";form.append(button);const output=node("div",null,"analyst-results");const calculate=(showError=false)=>{output.replaceChildren();const valueAt=index=>fields[index]?.value??"";const capital=Number(valueAt(0)),entry=Number(valueAt(1)),stop=Number(valueAt(2)),target=Number(valueAt(3)),riskPctInput=Number(valueAt(4));
 if(!(capital>0&&entry>0&&stop>0&&stop<entry&&riskPctInput>0&&riskPctInput<=10)){if(showError)output.append(node("p",t.invalid,"analyst-error"));else if(!(entry>0)||!(stop>0))output.append(node("p",t.hint,"analyst-hint"));return;}
 const riskAmount=capital*riskPctInput/100,perUnit=entry-stop,quantity=riskAmount/perUnit,notional=quantity*entry,riskPercent=riskAmount/capital*100;
 const rating=riskPercent<=1?t.low:riskPercent<=2?t.moderate:riskPercent<=3?t.elevated:t.high;
 const grid=node("div",null,"analyst-grid");grid.append(metric(t.size,bdi(fmt(quantity,8)+(ar()?" وحدة":" units"))),metric(t.risk,bdi("$"+riskAmount.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}))),metric(t.riskPct,bdi(fmt(riskPercent,2)+"%")),metric(ar()?"القيمة الاسمية":"Position notional",bdi("$"+notional.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}))));
 if(target>entry)grid.append(metric(t.rr,bdi(fmt((target-entry)/perUnit,2)+"R"),"positive"));else if(target>0)grid.append(metric(t.rr,t.noTarget,"negative"));else grid.append(metric(t.rr,"—"));
 const badge=node("span",rating,"analyst-risk-badge");badge.dataset.rating=riskPercent<=1?"low":riskPercent<=2?"moderate":riskPercent<=3?"elevated":"high";output.append(metric(t.rating,badge),grid,node("small",ar()?"حجم المركز محسوب وفق نسبة المخاطرة المحددة، قبل الرسوم والانزلاق.":"Position size uses the selected risk budget, before fees and slippage."));
 };form.addEventListener("submit",e=>{e.preventDefault();calculate(true);});fields.forEach(input=>input.addEventListener("input",()=>calculate(false)));panel.append(form,output);calculate(false);
};
const render=()=>{
 setHeader();const t=words();host.replaceChildren();const shell=node("section",null,"analyst-workspace");shell.dir=ar()?"rtl":"ltr";
 const tabs=node("div",null,"analyst-tabs");tabs.setAttribute("role","tablist");const names=t.tabs;
 const panes=[node("section",null,"analyst-pane"),node("section",null,"analyst-pane"),node("section",null,"analyst-pane"),node("section",null,"analyst-pane")];
 names.forEach((name,i)=>{const b=node("button",name);b.type="button";b.setAttribute("role","tab");b.setAttribute("aria-selected",String(i===active));b.addEventListener("click",()=>{active=i;render();});tabs.append(b);});
 const refresh=node("button",t.refresh,"analyst-refresh");refresh.type="button";refresh.addEventListener("click",()=>load());
 shell.append(tabs,refresh);
 const renderPane=(name,fn,pane)=>{try{fn(pane);}catch(error){throw new Error(name+" render failed: "+(error?.message||String(error)));}};renderPane("Market Pulse",renderPulse,panes[0]);renderPane("Coin Analyzer",renderCoin,panes[1]);renderPane("Compare Assets",renderCompare,panes[2]);renderPane("Trade Evaluator",renderTrade,panes[3]);
 panes.forEach((p,i)=>{p.hidden=i!==active;p.setAttribute("role","tabpanel");shell.append(p);});
 shell.append(node("small",t.disclaimer,"analyst-disclaimer"));host.append(shell);
};
document.addEventListener("cryptoscope:language-changed",()=>render());
setHeader();load().catch(()=>{setStatus(ar()?"تعذر تحميل بيانات السوق حاليًا. يمكنك استخدام مقيّم الصفقة وإعادة المحاولة لاحقًا.":"Market data could not be loaded. Trade evaluation remains available; retry when the feed recovers.","error");render();});
})();