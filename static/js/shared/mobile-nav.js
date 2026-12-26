/* Accessible responsive navigation drawer; one state class controls every viewport. */
(() => {
  const sidebar = byId("primary-sidebar");
  const toggle = byId("mobile-nav-toggle");
  const backdrop = byId("sidebar-backdrop");
  if (!sidebar || !toggle || !backdrop) return;
  toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg>';

  const isArabic = () => document.documentElement.lang === "ar" || document.documentElement.dir === "rtl";
  const setToggleState = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", isArabic()
      ? (open ? "إغلاق القائمة" : "فتح القائمة")
      : (open ? "Close navigation" : "Open navigation"));
  };
  const close = (restoreFocus = false) => {
    sidebar.classList.remove("mobile-open");
    document.body.classList.remove("nav-drawer-open", "sidebar-open");
    backdrop.hidden = true;
    setToggleState(false);
    if (restoreFocus) toggle.focus();
  };
  const open = () => {
    sidebar.classList.add("mobile-open");
    document.body.classList.add("nav-drawer-open");
    backdrop.hidden = false;
    setToggleState(true);
    sidebar.querySelector(".nav-link")?.focus({ preventScroll: true });
  };

  toggle.addEventListener("click", () => {
    const currentlyOpen = toggle.getAttribute("aria-expanded") === "true"
      || sidebar.classList.contains("mobile-open");
    if (currentlyOpen) close();
    else open();
  });
  backdrop.addEventListener("click", () => close(true));
  sidebar.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", () => close());
  });
  // Sidebar controls that switch an in-page panel/tab should also dismiss the
  // drawer on compact screens; real page links retain their normal navigation.
  sidebar.addEventListener("click", (event) => {
    const control = event.target.closest('button, [role="tab"], [data-sidebar-action]');
    if (!control || control.closest("a[href]")) return;
    if (window.matchMedia("(max-width: 1100px)").matches) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebar.classList.contains("mobile-open")) close(true);
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 1100) close();
  });
  setToggleState(false);
})();
