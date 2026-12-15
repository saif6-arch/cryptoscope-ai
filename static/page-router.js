"use strict";
(async function multipageRouter(){
  const routes={
    "/":{key:"dashboard",title:"Dashboard",selectors:["#overview","#pair-search","#six-asset-watchlist","#price","#strategy-intelligence","#trade-plan"]},
    "/dashboard":{key:"dashboard",title:"Dashboard",selectors:["#overview","#pair-search","#six-asset-watchlist","#price","#strategy-intelligence","#trade-plan"]},
    "/analysis":{key:"analysis",title:"Technical Analysis",selectors:["#pair-search","#analysis","#trade-plan"]},
    "/market-scanner":{key:"market-scanner",title:"Market Scanner",selectors:["#pair-search","#scanner-section"]},
    "/signals":{key:"signals",title:"Signals / Confluence",selectors:["#pair-search","#unified-intelligence","#market-confluence-panel"]},
    "/derivatives":{key:"derivatives",title:"Derivatives",selectors:["#pair-search","#derivatives"]},
    "/order-book":{key:"order-book",title:"Order Book",selectors:["#pair-search","#derivatives"]},
    "/alerts":{key:"alerts",title:"Smart Alerts",selectors:["#pair-search","#alerts"]},
    "/portfolio":{key:"portfolio",title:"Portfolio",selectors:["#pair-search","#portfolio"]},
    "/market-breadth":{key:"market-breadth",title:"Market Breadth",selectors:["#pair-search","#market-intelligence"]},
    "/global-market":{key:"global-market",title:"Global Crypto Market",selectors:["#pair-search","#global-market"]},
    "/opportunities":{key:"opportunities",title:"Live Opportunities",selectors:["#pair-search","#live-opportunities"]},
    "/strategy-lab":{key:"strategy-lab",title:"Strategy Lab",selectors:["#pair-search","#strategy-lab"]},
    "/workspace":{key:"workspace",title:"Professional Workspace",selectors:["#pair-search","#professional-workspace","#unified-intelligence","#market-intelligence","#scanner-section","#derivatives"]}
  };
  const route=routes[location.pathname]||routes["/dashboard"];
  const main=document.querySelector(".main-content");
  if(!main)return;
  document.body.dataset.page=route.key;
  const heading=main.querySelector(".topbar h1"); if(heading)heading.textContent=route.title;
  const sourceResponse=await fetch("/static/index.html?multipage-source=1",{cache:"no-store"});
  if(!sourceResponse.ok)throw new Error("Unable to load page content");
  const sourceDoc=new DOMParser().parseFromString(await sourceResponse.text(),"text/html");
  const sourceMain=sourceDoc.querySelector(".main-content");
  const topbar=main.querySelector(".topbar");
  const footer=main.querySelector(".disclaimer");
  [...main.children].forEach(node=>{if(node!==topbar&&node!==footer)node.remove();});
  const content=document.createElement("div");content.className="page-content";content.dataset.pageContent=route.key;
  const added=new Set();
  for(const selector of route.selectors){
    const node=sourceMain.querySelector(selector);
    if(!node)continue;
    const block=node.matches("section,article")?node:node.closest("section")||node.closest("article")||node;
    if([...added].some(parent=>parent.contains(block))||added.has(block))continue;
    for(const existing of [...added])if(block.contains(existing))added.delete(existing);
    added.add(block);
  }
  added.forEach(node=>content.appendChild(node.cloneNode(true)));
  if(content.childElementCount===0){content.textContent="This page is not available yet.";main.insertBefore(content,footer);}
  else main.insertBefore(content,footer);
  const aside=document.getElementById("primary-sidebar");
  if(aside){
    const sourceAside=sourceDoc.querySelector("#primary-sidebar");
    aside.innerHTML=sourceAside?sourceAside.innerHTML:"";
    const links=[["Dashboard","/dashboard"],["Market Overview","/dashboard"],["Asset Intelligence","/analysis"],["Global Crypto Market","/global-market"],["Smart Scanner","/market-scanner"],["Live Opportunities","/opportunities"],["Market Breadth","/market-breadth"],["Derivatives","/derivatives"],["Smart Alerts","/alerts"],["Portfolio","/portfolio"],["Strategy Lab","/strategy-lab"],["Professional Workspace","/workspace"]];
    aside.querySelectorAll("a").forEach(a=>{
      const label=a.textContent.trim();
      const match=links.find(([name])=>label.toLowerCase().includes(name.toLowerCase()));
      if(match){a.href=match[1];a.classList.toggle("active",match[1]===location.pathname||(match[1]==="/dashboard"&&route.key==="dashboard"));if(a.classList.contains("active"))a.setAttribute("aria-current","page");}
    });
  }
  const toggle=document.getElementById("mobile-nav-toggle"),backdrop=document.getElementById("sidebar-backdrop");
  const close=()=>{document.body.classList.remove("sidebar-open");toggle?.setAttribute("aria-expanded","false");if(backdrop)backdrop.hidden=true;};
  toggle?.addEventListener("click",()=>{const open=!document.body.classList.contains("sidebar-open");document.body.classList.toggle("sidebar-open",open);toggle.setAttribute("aria-expanded",String(open));if(backdrop)backdrop.hidden=!open;});
  backdrop?.addEventListener("click",close);document.addEventListener("keydown",e=>{if(e.key==="Escape")close();});
  const script=document.createElement("script");script.src="/static/app.js?v=20261216-multipage1";
  script.onload=()=>document.dispatchEvent(new Event("DOMContentLoaded"));
  document.body.appendChild(script);
})().catch(error=>{console.error("CryptoScope page routing failed:",error);});
