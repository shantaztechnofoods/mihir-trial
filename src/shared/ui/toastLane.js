// One toast lane for the whole app (2026-12-16, Machine Tracker polish 2, review item 5). UI only.
//
// The app has three toast hosts: sonner (AppToaster), the App's own .toast-container and the
// Machine Tracker's own toast. They sat in three places (top-centre over the page title,
// top-right over the header buttons, bottom-right), and two could show at once in two corners.
// Now they share ONE lane: top-right on a laptop, full width on a phone, always just BELOW the
// page header, so a toast never covers the title, the journey line or the header buttons.
//
// This keeps two CSS variables up to date (on the lane hosts — see laneStyle below; was <html>) (read by toastLane.css and AppToaster):
//   --toast-lane-top   the header's bottom edge + 8 px (16 px when the page has no header)
//   --toast-lane-next  below the sonner toasts that are showing (so an App / tracker toast
//                      stacks under a sonner one instead of on top of it)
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

// Pure: where the next host starts, below the visible sonner toasts.
export function laneNext(top, toastBottoms) {
  const list = (toastBottoms || []).filter(Number.isFinite);
  return list.length ? Math.max(top, Math.round(Math.max(...list)) + GAP) : top;
}

// Fix 2026-12-16 (Trial e2e pending-part-or-comment): with a dialog / sheet open, a toast measured
// "below the page header" landed on the dialog's own fields — on a phone it covered the top of the
// Accept signature box, so the drawn signature never registered and Confirm Acceptance stayed off.
// While a dialog is open the lane goes to the top edge (over the dimmed page, not the form).
export function laneTopWithDialog(headerBottomPx, viewportH, dialogIsOpen) {
  return dialogIsOpen ? 16 : laneTop(headerBottomPx, viewportH);
}

// 2026-12-17 (owner 14:04, MT layout batch 3, review finding): with a dialog open the lane used to go to
// the top edge (16 px). On a phone the dialogs are top-aligned (index.css: .modal-backdrop align-items
// flex-start, padding .75rem) and the toasts are full width, so a toast covered the dialog's title, its
// close ✕ and the first field. Now the lane looks for a free band: the top edge when the dialog starts
// lower, else just below / above the dialog's own key controls, else the bottom edge. It never sits on a
// MUST-avoid rect (title, close, signature pad, primary button — #690: never on the Accept signature box)
// and prefers a band that also avoids every other control. Pure: rects in, top out.
//   vh        viewport height
//   toastH    the height of the toast stack (or a default)
//   toastX    [left, right] of the toast lane
//   must      rects ({ top, bottom, left, right }) a toast may never cover
//   soft      rects a toast avoids when it can
export function dialogLaneTop({ vh, toastH = 64, toastX = [0, Infinity], must = [], soft = [] }) {
  const H = Math.max(40, Number(toastH) || 64);
  const V = Number(vh) || 0;
  const [xl, xr] = toastX;
  const inX = (r) => r.right > xl && r.left < xr;
  const hits = (top, list) => list.some((r) => inX(r) && r.bottom > top && r.top < top + H);
  const tops = [16];
  for (const r of [...must, ...soft]) { tops.push(Math.round(r.bottom) + GAP, Math.round(r.top) - H - GAP); }
  tops.push(V - H - 16);
  const fits = tops.filter((t) => Number.isFinite(t) && t >= 8 && t + H <= V - 8).sort((a, b) => a - b);
  const pick = fits.find((t) => !hits(t, must) && !hits(t, soft)) ?? fits.find((t) => !hits(t, must));
  return pick == null ? 16 : pick;
}

const vis = (r) => r.width > 0 && r.height > 0;
function openDialogs() {
  const out = [];
  for (const d of document.querySelectorAll("[aria-modal='true'], .modal-backdrop")) {
    if (vis(d.getBoundingClientRect())) out.push(d);
  }
  return out;
}
function dialogOpen() { return openDialogs().length > 0; }

// The rects of the open dialogs' key controls, inside the viewport.
const MUST_SEL = "h1, h2, h3, h4, [role='heading'], canvas, [data-accept-signature], [data-accept-confirm], button[type='submit'], button[aria-label*='lose' i], button[aria-label*='ismiss' i]";
const SOFT_SEL = "button, input, select, textarea, label";
function dialogRects(dialogs, vh) {
  const must = []; const soft = [];
  const inView = (r) => vis(r) && r.bottom > 0 && r.top < vh;
  for (const d of dialogs) {
    for (const el of d.querySelectorAll(MUST_SEL)) { const r = el.getBoundingClientRect(); if (inView(r)) must.push(r); }
    for (const lb of [d, ...d.querySelectorAll("[aria-labelledby]")]) {   // the dialog's own title (aria-labelledby)
      for (const id of String(lb.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)) {
        const t = document.getElementById(id); const r = t && t.getBoundingClientRect(); if (r && inView(r)) must.push(r);
      }
    }
    for (const b of d.querySelectorAll("button")) {   // a close "✕", or the last (primary) action of the dialog
      const t = (b.textContent || "").trim();
      if (/^[✕×xX]$|^✕ /.test(t)) { const r = b.getBoundingClientRect(); if (inView(r)) must.push(r); }
    }
    const btns = [...d.querySelectorAll("button")].filter((b) => inView(b.getBoundingClientRect()));
    if (btns.length) must.push(btns[btns.length - 1].getBoundingClientRect());
    for (const el of d.querySelectorAll(SOFT_SEL)) { const r = el.getBoundingClientRect(); if (inView(r)) soft.push(r); }
  }
  return { must, soft };
}

function toastStack(vw) {
  // 2026-12-17 (feat/self-healing-errors): the self-heal notes (utils/selfHeal.js, data-erp-heal-note) share this lane too.
  const rs = [...document.querySelectorAll("[data-sonner-toast]:not([data-removed='true']), .toast-container > *, [data-mt-toast-live] > div, [data-erp-heal-note]")]
    .map((t) => t.getBoundingClientRect()).filter(vis);
  const H = rs.length ? Math.round(Math.max(...rs.map((r) => r.bottom)) - Math.min(...rs.map((r) => r.top))) : 64;
  const phone = vw < 768;
  return { H: Math.min(H, 220), X: phone ? [12, vw - 12] : [vw - 24 - 356, vw - 24] };
}

function headerBottom() {
  for (const h of document.querySelectorAll(".page-header")) {
    const r = h.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0) return r.bottom;
  }
  return 0;
}

// 2026-12-23 (MT audit M10, phone taps over 200 ms): the two variables used to be written on <html>.
// Custom properties inherit, so every write restyled the WHOLE page (~880 elements, ~100 ms at 4x CPU) —
// and opening any sheet / dialog moves the lane, so every Accept / Mark jobs / Called / Trial
// Certificate tap paid it. They now live on ONE CSS rule that matches only the hosts that read them
// (toastLane.css, AppToaster's sonner offset, the arrival banner, the self-heal notes): a write restyles
// those few elements. Same values, same moments, same hosts.
export const LANE_HOSTS = ".toast-container, [data-mt-toast-live], .arrival-banner, [data-sonner-toaster], [data-erp-heal-note]";
export function laneStyle(doc = document) {
  try {
    let el = doc.querySelector("style[data-toast-lane]");
    if (!el) { el = doc.createElement("style"); el.setAttribute("data-toast-lane", ""); el.textContent = `:is(${LANE_HOSTS}) {}`; doc.head.appendChild(el); }
    const rule = el.sheet && el.sheet.cssRules && el.sheet.cssRules[0];
    return rule && rule.style ? rule.style : null;
  } catch { return null; }
}

export function installToastLane() {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  const root = document.documentElement;
  const lane = laneStyle(document) || root.style;   // no stylesheet access (very old browser): <html>, as before
  let raf = 0; let tmo = 0; let mo = null; let ro = null; let seenHeader = null; let lastTop = null; let lastNext = null;
  // 2026-12-17 (MT layout batch 3, item 3): the first toast of a page (e.g. "2 machines need attention" on a
  // phone) was placed before the page header existed, so it sat over the title until the first tap. Now the
  // lane re-measures when a header, a dialog or a toast is added or removed (no user event needed) and when
  // the header changes size (its subtitle wraps once the fonts load).
  const watchHeader = () => {
    const h = [...document.querySelectorAll(".page-header")].find((x) => vis(x.getBoundingClientRect())) || null;
    if (h === seenHeader) return;
    seenHeader = h;
    if (ro) ro.disconnect();
    if (h && typeof ResizeObserver !== "undefined") { ro = new ResizeObserver(queue); ro.observe(h); }
  };
  const WATCH = ".page-header, .modal-backdrop, [aria-modal='true'], [data-sonner-toast], .toast-container, [data-mt-toast-live], .arrival-banner, [data-erp-heal-note]";
  const touches = (n) => n.nodeType === 1 && (n.matches(WATCH) || !!n.querySelector(WATCH));
  const bodyMo = typeof MutationObserver !== "undefined"
    ? new MutationObserver((recs) => { for (const r of recs) { for (const n of r.addedNodes) if (touches(n)) return queue(); for (const n of r.removedNodes) if (touches(n)) return queue(); } })
    : null;
  const sync = () => {
    raf = 0; tmo = 0;
    const vh = window.innerHeight;
    const dialogs = openDialogs();
    let top = laneTopWithDialog(headerBottom(), vh, dialogs.length > 0);
    if (dialogs.length) { const st = toastStack(window.innerWidth); top = dialogLaneTop({ vh, toastH: st.H, toastX: st.X, ...dialogRects(dialogs, vh) }); }
    watchHeader();
    const bottoms = [...document.querySelectorAll("[data-sonner-toast]:not([data-removed='true'])")]
      .map((t) => t.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.bottom);
    // perf/lag-fix-1221: write the two variables only when a value changed. A write to <html>'s
    // style restyles the whole page (custom properties inherit), and this runs on every tap,
    // key and scroll frame — almost always with the same numbers.
    const nextTop = `${top}px`, nextNext = `${laneNext(top, bottoms)}px`;
    if (nextTop !== lastTop) { lastTop = nextTop; lane.setProperty("--toast-lane-top", nextTop); }
    if (nextNext !== lastNext) { lastNext = nextNext; lane.setProperty("--toast-lane-next", nextNext); }
    if (!mo) {   // watch the sonner region once it exists
      const box = document.querySelector("section[aria-label^='Notifications']");
      if (box && typeof MutationObserver !== "undefined") { mo = new MutationObserver(queue); mo.observe(box, { childList: true, subtree: true }); }
    }
  };
  // perf/lag-fix-1221: measure right AFTER the next paint (rAF → setTimeout 0), not inside it. In the
  // frame the page has just changed (a typed letter, a tap), so the reads below forced Chrome to lay
  // the page out early (≈50 ms a key on a phone at 4x CPU, then again when React's deferred render
  // landed); after the paint the layout is clean and the same reads are cheap. One frame later, same values.
  const queue = () => { if (raf || tmo) return; raf = window.requestAnimationFrame(() => { raf = 0; tmo = setTimeout(sync, 0); }); };
  const opts = { passive: true, capture: true };
  window.addEventListener("scroll", queue, opts);
  window.addEventListener("resize", queue);
  window.addEventListener("pointerdown", queue, opts);
  window.addEventListener("keydown", queue, opts);
  window.addEventListener("click", queue, opts);   // a dialog opens on click (after pointerdown's measure)
  if (bodyMo && document.body) bodyMo.observe(document.body, { childList: true, subtree: true });
  try { if (document.fonts && document.fonts.ready) document.fonts.ready.then(queue).catch(() => {}); } catch { /* ignore */ }
  queue();
  return () => {
    window.removeEventListener("scroll", queue, opts);
    window.removeEventListener("resize", queue);
    window.removeEventListener("pointerdown", queue, opts);
    window.removeEventListener("keydown", queue, opts);
    window.removeEventListener("click", queue, opts);
    if (raf) window.cancelAnimationFrame(raf);
    if (tmo) clearTimeout(tmo);
    if (mo) mo.disconnect();
    if (bodyMo) bodyMo.disconnect();
    if (ro) ro.disconnect();
  };
}
