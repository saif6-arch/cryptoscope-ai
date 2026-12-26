/* Versioned sidebar parity bundle. No market metrics are synthesized here. */
(() => {
 const sidebar=document.getElementById("primary-sidebar"),toggle=document.getElementById("mobile-nav-toggle"),backdrop=document.getElementById("sidebar-backdrop");
 if(!sidebar)return;
 const groups=[
  {en:"GETTING STARTED",ar:"ابدأ واكتشف",items:[["/start","Start here","ابدأ من هنا","⌂"],["/categories","Categories","الفئات","▦"],["/today","Today","اليوم","◷"]]},
  {en:"AI ANALYST",ar:"محلل الذكاء الاصطناعي",items:[["/ai-research","AI research","أبحاث الذكاء الاصطناعي","✧"],["/ai-chat","AI chat","دردشة الذكاء الاصطناعي","◌"],["/ai-consensus","AI consensus","إجماع الذكاء الاصطناعي","◎"],["/opportunities","Trade opportunities","فرص التجارة","↗"]]},
  {en:"TRADING DESK",ar:"مكتب التداول",items:[["/derivatives","Order flow","تدفق الطلب","≋"],["/risk-calculator","Risk calculator","حاسبة المخاطر","⌗"],["/paper-trading","Paper trading","التداول الورقي","▤"]]},
  {en:"MARKETS",ar:"الأسواق",items:[["/global-market","Major coins","العملات الرئيسية","◈"],["/altcoin-intelligence","Altcoin intelligence","ذكاء العملات البديلة","◇"],["/memecoin-scanner","Memecoin scanner","ماسح ميمكوين","⌕"],["/whale-intelligence","Whale intelligence","ذكاء الحيتان","◉"],["/news-narratives","News & narratives","الأخبار والروايات","▤"]]},
  {en:"ACCOUNT",ar:"الحساب",items:[["/watchlists","Watchlists","قوائم المراقبة","☆"],["/portfolio","Wallet","المحفظة","▣"],["/settings","Settings","الإعدادات","⚙"]]}
 ];
 const ar=()=>document.documentElement.lang==="ar"||document.documentElement.dir==="rtl";
 const extra=document.createElement("div");extra.className="sidebar-extra-nav";
 const style=document.createElement("style");style.textContent=".sidebar-extra-nav .sidebar-label{margin:14px 10px 8px;color:#9AA1AD;font-size:9px;font-weight:850;letter-spacing:1px}.sidebar-extra-nav .main-nav{display:grid;gap:3px;margin:0 0 8px}.sidebar-extra-nav .nav-link{display:flex;align-items:center;gap:10px;min-height:42px;padding:0 10px;border:1px solid transparent;border-radius:9px;color:var(--text,#E6E8ED);font-size:10.5px;font-weight:650;text-decoration:none}.sidebar-extra-nav .nav-link>span{display:grid;place-items:center;width:20px;flex:0 0 20px;color:#D6A84B;font-size:15px}.sidebar-extra-nav .nav-link.active{background:#D6A84B20;border-color:#D6A84B30;color:var(--strong,#fff);box-shadow:inset 3px 0 #D6A84B}[dir=rtl] .sidebar-extra-nav .nav-link.active{box-shadow:inset -3px 0 #D6A84B}@media(max-width:1100px){.sidebar-extra-nav{padding-bottom:18px}.sidebar-extra-nav .nav-link{min-height:44px}}:root[data-theme=light] .sidebar-extra-nav .nav-link{color:#172033}:root[data-theme=light] .sidebar-extra-nav .nav-link.active{color:#68480A}";
 document.head.append(style);
 const render=()=>{
  const rtl=ar();extra.replaceChildren();
  groups.forEach(group=>{const label=document.createElement("div");label.className="sidebar-label";label.textContent=rtl?group.ar:group.en;const nav=document.createElement("nav");nav.className="main-nav";nav.setAttribute("aria-label",rtl?group.ar:group.en);
   group.items.forEach(([href,en,arabic,glyph])=>{const a=document.createElement("a");a.className="nav-link";a.href=href;const icon=document.createElement("span");icon.setAttribute("aria-hidden","true");icon.textContent=glyph;a.append(icon,document.createTextNode(rtl?arabic:en));nav.append(a);});extra.append(label,nav);});
  const current=location.pathname.replace(/\/$/,"")||"/dashboard";
  sidebar.querySelectorAll(".nav-link").forEach(a=>{const path=new URL(a.href,location.href).pathname.replace(/\/$/,"");const active=path===current;a.classList.toggle("active",active);if(active)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");});
 };
 render();const bottom=sidebar.querySelector(".sidebar-bottom");if(bottom)sidebar.insertBefore(extra,bottom);else sidebar.append(extra);
 document.addEventListener("cryptoscope:language-changed",render);
 // Existing application pages already have mobile-nav.js; avoid double-binding its toggle.
 const managedByApp=!!document.querySelector('script[src*="/static/app.js"]');
 if(!managedByApp){
  const close=(restore=false)=>{sidebar.classList.remove("mobile-open");document.body.classList.remove("nav-drawer-open","sidebar-open");if(backdrop)backdrop.hidden=true;if(toggle){toggle.setAttribute("aria-expanded","false");if(restore)toggle.focus();}};
  const open=()=>{sidebar.classList.add("mobile-open");document.body.classList.add("nav-drawer-open");if(backdrop)backdrop.hidden=false;if(toggle){toggle.setAttribute("aria-expanded","true");sidebar.querySelector(".nav-link")?.focus({preventScroll:true});}};
  if(toggle){toggle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg>';toggle.addEventListener("click",()=>toggle.getAttribute("aria-expanded")==="true"?close():open());}
  if(backdrop)backdrop.addEventListener("click",()=>close(true));
  sidebar.addEventListener("click",e=>{if(e.target.closest("a[href]")&&matchMedia("(max-width:1100px)").matches)close();});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&sidebar.classList.contains("mobile-open"))close(true);});
  window.addEventListener("resize",()=>{if(innerWidth>1100)close();});
 }
})();
