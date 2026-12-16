// One toast lane for the whole app (2026-12-16, Machine Tracker polish 2, review item 5). UI only.
//
// The app has three toast hosts: sonner (AppToaster), the App's own .toast-container and the
// Machine Tracker's own toast. They sat in three places (top-centre over the page title,
// top-right over the header buttons, bottom-right), and two could show at once in two corners.
// Now they share ONE lane: top-right on a laptop, full width on a phone, always just BELOW the
// page header, so a toast never covers the title, the journey line or the header buttons.
//
// This keeps two CSS variables on <html> up to date (read by toastLane.css and AppToaster):
//   --toast-lane-top    the header's bottom edge + 8 px (16 px when the page has no header)
//   --toast-lane-stack  the height of the sonner toasts that are showing + 8 px (0 when none), so an
//                       App / tracker toast stacks under a sonner one instead of on top of it
// While a sheet / dialog is open the lane goes back to the top edge (toastLane.css, by :has, so it
// is instant): below the page header would be the middle of the sheet — on a phone the toast sat on
// the Accept signature box.
// It re-measures on scroll / resize / any tap or key (rAF-throttled) and when a sonner toast
// is added or removed. Read-only on the page: it never moves or hides anything else.

const GAP = 8;

// Pure: the lane top for a header bottom edge (px) and the viewport height.
export function laneTop(headerBottom, viewportH) {
  const b = Number(headerBottom);
  if (!Number.isFinite(b) || b <= 0) return 16;
  const cap = Math.max(16, Math.round((Number(viewportH) || 0) * 0.4));   // a very tall header never pushes toasts off screen
  return Math.min(Math.round(b), cap) + GAP;
}

// Pure: how far below the lane top the next host starts — the visible sonner toasts' stack + 8 px.
export function laneStack(rects) {
  const list = (rects || []).filter((r) => r && Number.isFinite(r.top) && Number.isFinite(r.bottom) && r.bottom > r.top);
  if (!list.length) return 0;
  return Math.round(Math.max(...list.map((r) => r.bottom)) - Math.min(...list.map((r) => r.top))) + GAP;
}

function headerBottom() {
  for (const h of document.querySelectorAll(".page-header")) {
    const r = h.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0) return r.bottom;
  }
  return 0;
}

export function installToastLane() {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  const root = document.documentElement;
  let raf = 0; let mo = null;
  const sync = () => {
    raf = 0;
    const top = laneTop(headerBottom(), window.innerHeight);
    const rects = [...document.querySelectorAll("[data-sonner-toast]:not([data-removed='true'])")]
      .map((t) => t.getBoundingClientRect());
    root.style.setProperty("--toast-lane-top", `${top}px`);
    root.style.setProperty("--toast-lane-stack", `${laneStack(rects)}px`);
    if (!mo) {   // watch the sonner region once it exists
      const box = document.querySelector("section[aria-label^='Notifications']");
      if (box && typeof MutationObserver !== "undefined") { mo = new MutationObserver(queue); mo.observe(box, { childList: true, subtree: true }); }
    }
  };
  const queue = () => { if (!raf) raf = window.requestAnimationFrame(sync); };
  const opts = { passive: true, capture: true };
  window.addEventListener("scroll", queue, opts);
  window.addEventListener("resize", queue);
  window.addEventListener("pointerdown", queue, opts);
  window.addEventListener("keydown", queue, opts);
  queue();
  return () => {
    window.removeEventListener("scroll", queue, opts);
    window.removeEventListener("resize", queue);
    window.removeEventListener("pointerdown", queue, opts);
    window.removeEventListener("keydown", queue, opts);
    if (raf) window.cancelAnimationFrame(raf);
    if (mo) mo.disconnect();
  };
}
