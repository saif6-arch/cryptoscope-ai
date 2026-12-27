/* Zero-cost conversational analyst over verified first-party snapshots; no LLM calls. */
(()=>{"use strict";
const KEY="cryptoscope-local-copilot-context-v1",CHAT="cryptoscope-local-copilot-chat-v1";
const digits=v=>String(v??"").replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
const num=v=>{const m=digits(v).replace(/,/g,"").match(/[+-]?\d+(?:\.\d+)?/);return m&&Number.isFinite(+m[0])?+m[0]:null};
const arr=v=>Array.isArray(v)?v:[],base=s=>String(s||"").toUpperCase().replace(/[^A-Z0-9]/g,"").replace(/USDT$|USDC$|BUSD$|USD$/,"");
const read=s=>{try{const x=JSON.parse(s.getItem(KEY)||"{}");return x&&typeof x==="object"&&!Array.isArray(x)?x:{}}catch{return{}}};
const snapshots=()=>{const a=read(localStorage),b=read(sessionStorage),m={...a};Object.entries(b).forEach(([k,v])=>{if(!m[k]||+(v?.capturedAt||0)>=+(m[k]?.capturedAt||0))m[k]=v});return m};
const save=x=>{try{localStorage.setItem(KEY,JSON.stringify(x))}catch{}try{sessionStorage.setItem(KEY,JSON.stringify(x))}catch{}};
const chat=()=>{try{return JSON.parse(sessionStorage.getItem(CHAT)||"[]").slice(-80)}catch{return[]}};
const persistChat=x=>{try{sessionStorage.setItem(CHAT,JSON.stringify(x.slice(-80)))}catch{}};
const visible=e=>{if(!e||e.hidden)return false;try{const s=getComputedStyle(e);return s.display!=="none"&&s.visibility!=="hidden"}catch{return true}};
const text=e=>String(e?.innerText||e?.textContent||"").trim().replace(/\s+/g," ");
const readVisible=()=>{const page=document.querySelector("[data-page]")?.dataset.page||location.pathname.split("/").pop(),st=document.getElementById("tool-status");
 const rows=[...document.querySelectorAll("#tool-content .market-tools-table tbody tr")].filter(visible).map(r=>{const c=[...r.querySelectorAll("td")].map(text);return{symbol:c[0]||"",price:num(c[1]),change24h:num(c[2]),volume:num(c[3]),asOf:c[4]||""}}).filter(x=>x.symbol);
 const news=[...document.querySelectorAll("#tool-content .market-tools-list article")].filter(visible).map(a=>{const l=a.querySelector("a[href]");return{title:text(a.querySelector("h3,h4,strong,a"))||text(a),summary:text(a),url:l?.href||""}}).slice(0,40);
 return{page,capturedAt:Date.now(),freshness:st?.dataset.freshness||"unknown",stale:st?.dataset.stale==="true",source:st?.dataset.source||"",asOf:st?.dataset.asOf||"",timeframe:st?.dataset.timeframe||"",rows,news};};
const hydrateSnapshots=async()=>{const s=snapshots(),eps=[["major-coins","/api/market-tools/universe?kind=major&exchange=binance&market=spot"],["altcoin-intelligence","/api/market-tools/universe?kind=altcoin&exchange=binance&market=spot"],["news-narratives","/api/news?limit=30&lang="+(document.documentElement.lang==="ar"?"ar":"en")]];
 const results=await Promise.allSettled(eps.map(async([page,url])=>{const r=await fetch(url,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}});if(!r.ok)throw Error("HTTP "+r.status);const d=await r.json(),items=arr(d.items);
 const rows=page==="news-narratives"?[]:items.map(x=>({symbol:String(x.symbol||"").toUpperCase(),name:x.name||x.baseAsset||"",price:num(x.price),change24h:num(x.change24h),volume:num(x.volume),asOf:x.as_of||x.asOf||""})).filter(x=>x.symbol);
 const news=page==="news-narratives"?items.map(x=>({title:String(x.title||""),summary:String(x.summary||""),url:x.url||x.link||"",publishedAt:x.published_at||x.publishedAt||""})).filter(x=>x.title):[];
 if(!rows.length&&!news.length)throw Error("No verified rows returned");
 s[page]={capturedAt:Date.now(),freshness:d.stale?"stale":d.partial?"partial":"fresh",stale:!!d.stale,source:(d.sources||[]).join(", ")||d.source||(page==="news-narratives"?"publisher feeds":"Binance public spot"),asOf:d.as_of||d.asOf||"",timeframe:d.timeframe||"24h",rows,news};return{page,count:rows.length||news.length}}));
 save(s);return{snapshots:s,results:results.map((x,i)=>x.status==="fulfilled"?x.value:{page:eps[i][0],error:String(x.reason?.message||x.reason)})};};
const captureVisibleContext=()=>{const c=readVisible(),s=snapshots();if(c.rows.length||c.news.length)s[c.page]=c;save(s);return c};
const readPageContext=()=>{const current=readVisible(),s=snapshots();if(["major-coins","altcoin-intelligence","news-narratives"].includes(current.page)&&(current.rows.length||current.news.length))s[current.page]=current;save(s);
 const rows=[...new Map(["major-coins","altcoin-intelligence"].flatMap(p=>arr(s[p]?.rows)).filter(x=>x.symbol).map(x=>[x.symbol,x])).values()];
 return{current,snapshots:s,marketRows:rows,news:arr(s["news-narratives"]?.news),capturedAt:Date.now()};};
const aliases=[["BTC","bitcoin btc بيتكوين البيتكوين بتكوين"],["ETH","ethereum ether eth ايثريوم إيثريوم"],["BNB","bnb binance coin بينانس"],["SOL","solana sol سولانا"],["XRP","xrp ripple ريبل"],["ADA","cardano ada كاردانو"],["DOGE","dogecoin doge دوج دوجكوين"],["TRX","tron trx ترون"],["TON","toncoin ton تون"],["AVAX","avalanche avax افالانش"],["LINK","chainlink link تشين لينك"],["DOT","polkadot dot بولكادوت"],["LTC","litecoin ltc لايتكوين"],["SHIB","shiba inu shib شيبا"],["SUI","sui سوي"],["XLM","stellar xlm"],["NEAR","near protocol near"],["APT","aptos apt"],["UNI","uniswap uni"]];
const findMention=(q,rows,prior)=>{const u=digits(q).toUpperCase(),tokens=u.match(/\b[A-Z0-9]{2,12}\b/g)||[];for(const t of tokens){const b=base(t);if(rows.some(r=>base(r.symbol)===b))return b}
 for(const [b,names] of aliases)if(names.split(" ").some(n=>q.toLowerCase().includes(n.toLowerCase()))&&rows.some(r=>base(r.symbol)===b))return b;
 return prior&&rows.some(r=>base(r.symbol)===prior)?prior:null;};
const intent=q=>{const s=digits(q).toLowerCase();
 if(/قارن|مقارن|الفرق بين|compare|\bvs\b|versus/.test(s))return"compare";
 if(/معايا|معي|رأس المال|راس المال|دخول|وقف|ستوب|هدف|صفقة|trade check|position size|stop.?loss/.test(s))return"trade";
 if(/خبر|اخبار|أخبار|news|headline|sentiment/.test(s))return"news";
 if(/أفضل العملات|افضل العملات|الرابحين|الخاسرين|أكبر خاسر|اكبر خاسر|top gain|top loser|best coin|worst coin|scan|السيول|liquidity|اتجاه السوق|market trend|breadth/.test(s))return"scan";
 if(/ملخص السوق|السوق اليوم|market summary|market overview|summari[sz]e/.test(s))return"market";
 if(/حداث|تحديث|مصدر|آخر تحديث|freshness|data age|last update/.test(s))return"freshness";
 if(/مخاطر|المخاطرة|risk/.test(s))return"risk";
 if(/سعر|بكام|كم سعر|price|quote|how much/.test(s))return"ticker";return"help";};
const after=(q,keys)=>{const s=digits(q).replace(/,/g,"");for(const k of keys){const m=s.match(new RegExp("(?:^|\\s|[,;])(?:"+k+")\\s*(?:=|:|هو|هي)?\\s*([0-9]+(?:\\.[0-9]+)?)","i"));if(m)return +m[1]}return null};
const fmt=n=>Number(n).toLocaleString("en-US",{maximumFractionDigits:6}),metric=(label,value,tone="neutral")=>({label,value:value==null?"—":String(value),tone});
const latest=ctx=>Object.values(ctx.snapshots||{}).sort((a,b)=>(Date.parse(b.asOf)||b.capturedAt||0)-(Date.parse(a.asOf)||a.capturedAt||0))[0]||{};
const row=(b,ctx)=>ctx.marketRows.find(x=>base(x.symbol)===b);
const card=(title,summary,metrics=[],followups=[],extra={})=>({title,summary,metrics,followups,source:extra.source||"Saved platform snapshot",timestamp:extra.timestamp||"",tone:extra.tone||"neutral",links:extra.links||[],disclaimer:extra.disclaimer||""});
const ticker=(b,ctx,ar)=>{const x=row(b,ctx);if(!x)return card(ar?"العملة غير موجودة":"Ticker not found",ar?"لا توجد بيانات محفوظة لهذا الرمز؛ حدّث لقطة السوق بدل تخمين السعر.":"No saved row for this ticker. Refresh the snapshot; no price is guessed.",[],[ar?"حدّث لقطة السوق":"Refresh snapshot"]);
 const c=x.change24h;return card(x.symbol,ar?"بيانات محفوظة وليست سعرًا لحظيًا مضمونًا.":"Cached snapshot, not a guaranteed live quote.",[metric(ar?"السعر":"Price",x.price==null?"غير متاح":fmt(x.price)),metric(ar?"تغير 24 ساعة":"24h change",c==null?"غير متاح":(c>0?"+":"")+fmt(c)+"%",c>0?"positive":c<0?"negative":"neutral"),metric(ar?"حجم التداول":"Volume",x.volume==null?"غير متاح":fmt(x.volume))],[ar?"حلل المخاطرة":"Check risk",ar?"قارن مع ETH":"Compare with ETH",ar?"أخبار العملة":"Coin news"],{source:latest(ctx).source||"Exchange snapshot",timestamp:x.asOf||latest(ctx).asOf||"",tone:c>0?"positive":c<0?"negative":"neutral"});};
const compare=(a,b,ctx,ar)=>{const x=row(a,ctx),y=row(b,ctx);if(!x||!y)return card(ar?"المقارنة غير مكتملة":"Comparison unavailable",ar?"يجب أن تتوفر العملتان في اللقطة المحفوظة.":"Both tickers must exist in the saved snapshot.");
 const delta=(a,b)=>a!=null&&b!=null?fmt(a-b):"غير متاح";
 return card(ar?"مقارنة "+x.symbol+" و"+y.symbol:"Compare "+x.symbol+" vs "+y.symbol,ar?"مقارنة من اللقطة نفسها.":"Side-by-side values from the same saved snapshot.",[
 metric(x.symbol+" · "+(ar?"السعر":"Price"),fmt(x.price)),metric(y.symbol+" · "+(ar?"السعر":"Price"),fmt(y.price)),metric(ar?"فرق السعر":"Price delta",delta(x.price,y.price)),
 metric(x.symbol+" · 24h",x.change24h==null?"—":fmt(x.change24h)+"%",x.change24h>0?"positive":x.change24h<0?"negative":"neutral"),metric(y.symbol+" · 24h",y.change24h==null?"—":fmt(y.change24h)+"%",y.change24h>0?"positive":y.change24h<0?"negative":"neutral"),
 metric(ar?"فرق الزخم النسبي":"Relative momentum delta",delta(x.change24h,y.change24h)+"%"),metric(ar?"فرق الحجم":"Volume delta",delta(x.volume,y.volume))],[ar?"حلل "+x.symbol:"Analyze "+x.symbol,ar?"حلل "+y.symbol:"Analyze "+y.symbol],{timestamp:latest(ctx).asOf||""});};
const scan=(q,ctx,ar)=>{const rows=ctx.marketRows.filter(x=>x.change24h!=null);if(!rows.length)return card(ar?"بيانات غير كافية":"Insufficient data",ar?"لا توجد تغيرات قابلة للتحقق في اللقطة.":"No verifiable 24h changes in snapshot.");
 const loser=/خاسر|الخاسرين|loser|worst|هبوط/.test(q.toLowerCase()),liq=/سيول|liquid|volume/.test(q.toLowerCase()),xs=[...rows].sort((a,b)=>liq?(b.volume||0)-(a.volume||0):loser?a.change24h-b.change24h:b.change24h-a.change24h).slice(0,6);
 return card(liq?(ar?"أعلى العملات حجمًا":"Highest volume"):loser?(ar?"أكبر الخاسرين":"Top decliners"):(ar?"أفضل العملات أداءً":"Top performers"),ar?"ترتيب اللقطة المتاحة وليس توصية تداول.":"Snapshot ranking, not a trading recommendation.",xs.map((x,i)=>metric((i+1)+". "+x.symbol,liq?fmt(x.volume||0):(x.change24h>0?"+":"")+fmt(x.change24h)+"%",liq?"neutral":x.change24h>0?"positive":x.change24h<0?"negative":"neutral")),[ar?"قارن BTC وETH":"Compare BTC and ETH",ar?"أخبار السوق":"Market news"],{timestamp:latest(ctx).asOf||""});};
const newsCard=(b,ctx,ar)=>{const keys=b?[b,...(aliases.find(x=>x[0]===b)?.[1].split(" ")||[])]:[],xs=ctx.news.map(n=>{const t=(n.title+" "+n.summary).toLowerCase();return{...n,score:keys.reduce((v,k)=>v+(t.includes(k.toLowerCase())?2:0),0)+(!b&&/crypto|market|سوق|بيتكوين/.test(t)?1:0)}}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,6);
 return card(ar?(b?"أخبار "+b:"ملخص الأخبار"):(b?b+" news":"News brief"),xs.length?(ar?"عناوين مرتبطة من موجز المنصة.":"Keyword-matched headlines from platform feeds."):(ar?"لا توجد عناوين مرتبطة في اللقطة الحالية.":"No matching headlines in the current snapshot."),xs.map(x=>metric(x.title,x.summary||x.publishedAt)),xs.length?[ar?"قارن الأداء":"Compare performance"]:[ar?"حدّث الأخبار":"Refresh news"],{source:latest(ctx).source||"Publisher feeds",timestamp:latest(ctx).asOf||"",links:xs.map(x=>({title:x.title,url:x.url}))});};
const trade=(q,ar)=>{const capital=after(q,["capital","balance","رأس\\s*المال","راس\\s*المال","معايا","معي"]),entry=after(q,["entry(?:\\s*price)?","دخول","سعر\\s*الدخول"]),stop=after(q,["stop(?:\\s*loss|\\s*price)?","وقف(?:\\s*الخسارة)?","ستوب"]),target=after(q,["target","take\\s*profit","هدف","جني\\s*الأرباح"]),pct=after(q,["risk(?:\\s*%|\\s*percent)?","مخاطرة(?:\\s*%)?","نسبة\\s*المخاطرة"]);
 if(!(capital>0&&entry>0&&stop>0&&entry!==stop))return card(ar?"بيانات الصفقة ناقصة":"Trade inputs missing",ar?"اكتب: معايا 500 دولار دخول 90000 وقف 88000 هدف 94000.":"Example: capital 500 entry 90000 stop 88000 target 94000.",[],[ar?"حلل BTC":"Analyze BTC"]);
 const p=pct>0&&pct<=100?pct:1,risk=capital*p/100,dist=Math.abs(entry-stop),size=risk/dist,notional=size*entry,long=entry>stop,valid=target>0&&(long?target>entry:target<entry),rr=valid?Math.abs(target-entry)/dist:null;
 return card(ar?"فحص مخاطرة الصفقة":"Trade risk check",ar?"حساب رياضي باستخدام مخاطرة افتراضية "+fmt(p)+"% من رأس المال.":"Mathematical sizing using a "+fmt(p)+"% default capital-risk budget.",[
 metric(ar?"حجم المركز":"Position size",fmt(size)+" units"),metric(ar?"القيمة الاسمية":"Notional",fmt(notional)+" USD"),metric(ar?"المخاطرة بالدولار":"Risk amount",fmt(risk)+" USD","negative"),metric(ar?"المخاطرة من رأس المال":"Capital risk",fmt(p)+"%"),metric(ar?"المسافة إلى الوقف":"Stop distance",fmt(dist)),metric(ar?"العائد إلى المخاطرة":"Reward / risk",rr==null?(target?"هدف غير صالح":"لم يُذكر هدف"):fmt(rr)+"R",rr!=null&&rr>=2?"positive":"neutral")
 ],[ar?"راجع مستويات الصفقة":"Review trade levels"],{source:ar?"حساب من مدخلاتك":"User-input calculation",disclaimer:ar?"لا يشمل الرسوم والانزلاق والتمويل والرافعة.":"Excludes fees, slippage, funding and leverage."});};
const analyze=(q,ctx,memory={})=>{const ar=document.documentElement.lang==="ar"||document.documentElement.dir==="rtl",kind=intent(q),b=findMention(q,ctx.marketRows,memory.ticker),tokens=(digits(q).toUpperCase().match(/\b[A-Z0-9]{2,12}\b/g)||[]).map(base).filter(x=>row(x,ctx));let out;
 if(kind==="compare"){const a=tokens[0]||b,c=tokens[1];out=a&&c?compare(a,c,ctx,ar):card(ar?"حدد رمزين":"Name two tickers",ar?"مثال: قارن BTC بـ ETH.":"Example: compare BTC vs ETH.",[],[ar?"قارن BTC بـ ETH":"Compare BTC vs ETH"]);}
 else if(kind==="trade")out=trade(q,ar);
 else if(kind==="scan"||kind==="market")out=scan(q,ctx,ar);
 else if(kind==="news")out=newsCard(b,ctx,ar);
 else if(kind==="freshness"){const x=latest(ctx);out=Object.keys(x).length?card(ar?"حداثة البيانات":"Data freshness",ar?"حالة أحدث لقطة محفوظة.":"Latest saved snapshot status.",[metric(ar?"المصدر":"Source",x.source||"—"),metric(ar?"وقت المصدر":"Source time",x.asOf||"—"),metric(ar?"الحالة":"Status",x.stale||x.freshness!=="fresh"?(ar?"جزئية/قديمة":"Partial/stale"):(ar?"محدثة":"Fresh"),x.stale?"negative":"neutral")]):card(ar?"لا توجد لقطة":"No snapshot",ar?"جلب لقطة السوق أولًا.":"Fetch a market snapshot first.");}
 else if(kind==="risk")out=b?ticker(b,ctx,ar):card(ar?"حدد العملة":"Choose an asset",ar?"اذكر رمز العملة لربط السؤال بالسياق السابق.":"Mention a ticker to bind this follow-up to the previous context.");
 else if(b)out=ticker(b,ctx,ar);
 else out=card(ar?"المحلل المحلي جاهز":"Local analyst ready",ar?"اسأل عن أي رمز متاح، قارن عملتين، اطلب أفضل العملات أو الخاسرين أو السيولة، حلل الأخبار، أو أرسل بيانات صفقة.":"Ask about any available ticker, compare two coins, scan leaders/losers/liquidity, correlate news, or send trade inputs.",[],[ar?"حلل BTC":"Analyze BTC",ar?"أفضل العملات":"Top performers",ar?"قارن BTC بـ ETH":"Compare BTC vs ETH",ar?"ملخص الأخبار":"News brief"]);
 return{...out,context:{ticker:b||memory.ticker||null,intent:kind},disclaimer:out.disclaimer||(ar?"تحليل محلي قائم على قواعد وبيانات محفوظة؛ ليس توصية أو ضمانًا.":"Local rule-based analysis of cached platform data; not advice or a guarantee.")};};
const resetChat=()=>{try{sessionStorage.removeItem(CHAT)}catch{}};
window.CryptoScopeLocalCopilot={readPageContext,captureVisibleContext,hydrateSnapshots,inferIntent:intent,analyze,readChat,persistChat,resetChat};
})();