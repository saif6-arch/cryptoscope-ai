/* Shared sidebar parity: keep the navigation identical across every application page. */
(() => {
 if (window.__CRYPTOSCOPE_SIDEBAR_PARITY_LOADED__) return;
 window.__CRYPTOSCOPE_SIDEBAR_PARITY_LOADED__ = true;
 const sidebar=document.getElementById("primary-sidebar"),toggle=document.getElementById("mobile-nav-toggle"),backdrop=document.getElementById("sidebar-backdrop");
 if(!sidebar)return;
 const groups=[
  {en:"WORKSPACE",ar:"مساحة العمل",items:[
   ["/dashboard","Market Overview","نظرة عامة على السوق","◫"],
   ["/start","Start Here","ابدأ من هنا","➜"],
   ["/analysis","Asset Intelligence","تحليل الأصول","⌁"],
   ["/global-market","Global Crypto Market","سوق العملات العالمي","◎"],
   ["/scanner","Smart Scanner","ماسح الأسواق الذكي","⌕"],
   ["/opportunities","Live Opportunities","فرص التداول المباشرة","↗"],
   ["/market-breadth","Market Breadth","اتساع السوق","◉"]
  ]},
  {en:"ADVANCED INTELLIGENCE",ar:"الذكاء المتقدم",items:[
   ["/signals","Signals & Confluence","الإشارات وتوافق الأدلة","✧"],
   ["/derivatives","Derivatives","المشتقات","◈"],
   ["/alerts","Smart Alerts","التنبيهات الذكية","♧"],
   ["/portfolio","Portfolio","المحفظة","▤"],
   ["/strategy-lab","Strategy Lab","مختبر الاستراتيجيات","⌁"],
   ["/workspace","Professional Workspace","مساحة المحترفين","✦"]
  ]},
  {en:"MARKET INTELLIGENCE",ar:"استخبارات السوق",items:[
   ["/major-coins","Major Coins","العملات الرئيسية","₿"],
   ["/altcoin-intelligence","Altcoin Intelligence","ذكاء العملات البديلة","◈"],
   ["/news-narratives","News & Narratives","الأخبار والروايات","▤"],
   ["/ai-research","Intelligent Analyst","المحلل الذكي","⌕"],
   ["/daily-brief","Daily Market Brief","موجز السوق اليومي","▤"]
  ]},
  {en:"TRADING TOOLS",ar:"أدوات التداول",items:[
   ["/risk-calculator","Risk Calculator","حاسبة المخاطر","⌗"],
   ["/paper-trading","Paper Trading","التداول الورقي","▣"]
  ]},
  {en:"PERSONAL TOOLS",ar:"الأدوات الشخصية",items:[
   ["/watchlists","Watchlists","قوائم المراقبة","☆"],
   ["/settings","Settings","الإعدادات","⚙"]
  ]},
 ];
 const ar=()=>document.documentElement.lang==="ar"||document.documentElement.dir==="rtl";
 const extra=document.createElement("div");extra.className="sidebar-extra-nav";
 const style=document.createElement("style");style.textContent=".sidebar-version{visibility:hidden}.sidebar-extra-nav .sidebar-label{margin:14px 10px 8px;color:#9AA1AD;font-size:9px;font-weight:850;letter-spacing:1px}.sidebar-extra-nav{box-sizing:border-box;width:100%;max-width:100%;min-width:0;flex:1 1 100%}.sidebar-extra-nav .main-nav{box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr);gap:3px;width:100%;max-width:100%;min-width:0;margin:0 0 8px}.sidebar-extra-nav .nav-link{box-sizing:border-box;display:flex;align-items:center;gap:10px;min-width:0;max-width:100%;overflow-wrap:anywhere;min-height:42px;padding:0 10px;border:1px solid transparent;border-radius:9px;color:var(--text,#E6E8ED);font-size:10.5px;font-weight:650;text-decoration:none}.sidebar-extra-nav .nav-link>span{display:grid;place-items:center;width:20px;flex:0 0 20px;color:#D6A84B;font-size:15px}.sidebar-extra-nav .nav-link.active{background:#D6A84B20;border-color:#D6A84B30;color:var(--strong,#fff);box-shadow:inset 3px 0 #D6A84B}[dir=rtl] .sidebar-extra-nav .nav-link.active{box-shadow:inset -3px 0 #D6A84B}@media(max-width:1100px){.sidebar-extra-nav{padding-bottom:18px}.sidebar-extra-nav .nav-link{min-height:44px}}:root[data-theme=light] .sidebar-extra-nav .nav-link{color:#172033}:root[data-theme=light] .sidebar-extra-nav .nav-link.active{color:#68480A}";
 style.textContent += ".local-copilot-context-meta{display:flex;flex-wrap:wrap;align-items:center;gap:5px 9px;min-width:0;line-height:1.6}.local-copilot-context-meta>span,.local-copilot-context-meta>bdi{min-width:0;max-width:100%;overflow-wrap:anywhere}.local-copilot-context-meta>bdi{direction:ltr;unicode-bidi:isolate}.market-tools-muted bdi,.market-tools-status bdi{direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}#tool-metadata{display:flex;flex-wrap:wrap;align-items:center;gap:5px 9px;min-width:0;line-height:1.65}#tool-metadata .meta-label{white-space:nowrap}#tool-metadata .meta-value{min-width:0;max-width:100%;overflow-wrap:anywhere}.local-copilot-actions{display:flex;flex-wrap:wrap;gap:8px;min-width:0}.local-copilot-actions button{flex:1 1 150px;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}.local-copilot-form{min-width:0}.local-copilot-form>*{min-width:0;max-width:100%}@media(max-width:680px){.topbar{display:grid!important;grid-template-columns:auto minmax(0,1fr)!important;align-items:center!important;gap:8px!important;min-width:0}.topbar>.mobile-nav-toggle{grid-column:1;grid-row:1;min-width:40px}.topbar>.topbar-heading{grid-column:2;grid-row:1;min-width:0;width:100%}.topbar>.topbar-right{grid-column:1/-1;grid-row:2;display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;justify-content:stretch;gap:7px!important;width:100%;min-width:0;max-width:100%}.topbar-right>*{min-width:0!important;max-width:100%!important;min-height:36px;justify-content:center;text-align:center;white-space:normal!important;overflow-wrap:anywhere}.topbar-right .market-status{display:flex;align-items:center;justify-content:center;min-width:0}.topbar-right .user-mode{display:flex;align-items:center;justify-content:center}.local-copilot-context-cards{grid-template-columns:minmax(0,1fr)}.local-copilot-actions button{flex:1 1 calc(50% - 8px)}#tool-metadata{gap:4px 7px}.market-tools-form{grid-template-columns:minmax(0,1fr)!important}.market-tools-form button{width:100%}}";

/* Reference topbar: keep navigation actions on the same line as the page title. */
style.textContent += "@media(max-width:680px){.topbar{display:grid!important;grid-template-columns:auto minmax(0,1fr) auto!important;grid-template-rows:1fr!important;align-items:center!important;gap:6px!important;min-width:0!important}.topbar>.mobile-nav-toggle{grid-column:1!important;grid-row:1!important;min-width:34px!important;min-height:34px!important}.topbar>.topbar-heading{grid-column:2!important;grid-row:1!important;min-width:0!important;width:auto!important}.topbar>.topbar-right{grid-column:3!important;grid-row:1!important;display:flex!important;flex-wrap:nowrap!important;align-items:center!important;justify-content:flex-start!important;gap:4px!important;width:auto!important;min-width:0!important;max-width:none!important}.topbar-right>*{min-width:0!important;max-width:none!important;min-height:28px!important;padding:4px 6px!important;font-size:8px!important;white-space:nowrap!important}.topbar-right .market-status{display:flex!important;gap:4px!important}.topbar-right .market-status .status-dot{width:6px!important;height:6px!important;flex-basis:6px!important}}";
 document.head.append(style);
 const render=()=>{
  const rtl=ar();const version=sidebar.querySelector(".sidebar-version");if(version){version.textContent=rtl?"تحليل السوق":"MARKET INTELLIGENCE";version.style.visibility="visible";}extra.replaceChildren();
  groups.forEach(group=>{
   const label=document.createElement("div");label.className="sidebar-label";label.textContent=rtl?group.ar:group.en;
   const nav=document.createElement("nav");nav.className="main-nav";nav.setAttribute("aria-label",rtl?group.ar:group.en);
   group.items.forEach(([href,en,arabic,glyph])=>{
    const a=document.createElement("a");a.className="nav-link";a.href=href;
    const icon=document.createElement("span");icon.setAttribute("aria-hidden","true");icon.textContent=glyph;
    a.append(icon,document.createTextNode(rtl?arabic:en));nav.append(a);
   });
   extra.append(label,nav);
  });
  const current=location.pathname.replace(/\/$/,"")||"/dashboard";
  extra.querySelectorAll(".nav-link").forEach(a=>{
   const path=new URL(a.href,location.href).pathname.replace(/\/$/,"");
   const active=path===current;a.classList.toggle("active",active);
   if(active)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
  });
 };
 // Remove legacy/static navigation blocks before inserting the single canonical two-group menu.
 const brand=sidebar.querySelector(":scope > .brand"),bottom=sidebar.querySelector(":scope > .sidebar-bottom");
 // Rebuild the sidebar from its canonical navigation, removing legacy groups even when wrapped.
 Array.from(sidebar.children).forEach(node=>{if(node!==brand&&node!==bottom)node.remove();});
 render();
 if(bottom)sidebar.insertBefore(extra,bottom);else sidebar.append(extra);
 document.addEventListener("cryptoscope:language-changed",render);
 const managedByApp=!!document.querySelector('script[src*="/static/app.js"],script[src*="/static/assets/app."]');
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