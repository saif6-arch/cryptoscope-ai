/* Accessible mobile navigation drawer; anchor targets and page logic remain intact. */
(() => {
 const sidebar=byId("primary-sidebar"),toggle=byId("mobile-nav-toggle"),backdrop=byId("sidebar-backdrop");
 if(!sidebar||!toggle||!backdrop)return;
 const close=()=>{sidebar.classList.remove("mobile-open");document.body.classList.remove("nav-drawer-open");toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-label",currentLanguage==="ar"?"فتح القائمة":"Open navigation");backdrop.hidden=true;};
 const open=()=>{sidebar.classList.add("mobile-open");document.body.classList.add("nav-drawer-open");toggle.setAttribute("aria-expanded","true");toggle.setAttribute("aria-label",currentLanguage==="ar"?"إغلاق القائمة":"Close navigation");backdrop.hidden=false;};
 toggle.addEventListener("click",()=>sidebar.classList.contains("mobile-open")?close():open());
 backdrop.addEventListener("click",close);
 sidebar.querySelectorAll(".nav-link").forEach(link=>link.addEventListener("click",close));
 document.addEventListener("keydown",event=>{if(event.key==="Escape")close();});
 window.addEventListener("resize",()=>{if(window.innerWidth>900)close();});
})();
