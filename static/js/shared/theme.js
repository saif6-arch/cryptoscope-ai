/* Persistent system / light / dark theme selection. */
(() => {
  const key="cryptoscope-theme",root=document.documentElement,media=window.matchMedia("(prefers-color-scheme: dark)");
  const valid=new Set(["auto","light","dark"]);let preference="auto";
  try{const saved=localStorage.getItem(key);if(valid.has(saved))preference=saved;}catch(_){}
  const resolve=value=>value==="auto"?(media.matches?"dark":"light"):value;
  const apply=(value,persist=true)=>{preference=valid.has(value)?value:"auto";if(persist){try{localStorage.setItem(key,preference);}catch(_){}}
    const theme=resolve(preference);root.setAttribute("data-theme",theme);root.setAttribute("data-theme-preference",preference);
    const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==="dark"?"#08090C":"#F4F6FA";
    const select=document.getElementById("theme-mode");if(select)select.value=preference;
    document.dispatchEvent(new CustomEvent("cryptoscope:theme-change",{detail:{theme,preference}}));};
  const host=document.querySelector(".topbar-right")||document.querySelector(".strategy-lab-main > header");
  if(host&&!document.getElementById("theme-mode")){const select=document.createElement("select");select.id="theme-mode";select.className="theme-mode-select";select.setAttribute("aria-label","Color theme");
    select.innerHTML='<option value="auto">Auto / System</option><option value="light">Light</option><option value="dark">Dark</option>';
    const labels=()=>{const ar=root.lang==="ar";select.setAttribute("aria-label",ar?"مظهر الواجهة":"Color theme");select.options[0].textContent=ar?"تلقائي":"Auto / System";select.options[1].textContent=ar?"نهاري":"Light";select.options[2].textContent=ar?"ليلي":"Dark";};
    labels();select.addEventListener("change",()=>apply(select.value));host.insertBefore(select,host.firstChild);
    new MutationObserver(labels).observe(root,{attributes:true,attributeFilter:["lang"]});}
  window.CryptoScopeTheme={apply,getPreference:()=>preference};
  apply(preference,false);
  const onSystemChange=()=>{if(preference==="auto")apply("auto",false);};
  if(media.addEventListener)media.addEventListener("change", onSystemChange);else if(media.addListener)media.addListener(onSystemChange);
})();
