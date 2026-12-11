// SHANTAZ ERP — Machine Tracker: the typing box comes up above the phone keyboard.
// 2026-12-11 (owner, K2: "कीबोर्ड फिल अपने आप ऊपर आ जाए, लॉक मॉड्यूल वो कर दो").
//
// On a 360–430px phone the soft keyboard covered the Report Issue boxes (and
// other Machine Tracker form boxes): the worker typed blind. When a box inside
// the tracker gets focus on a phone, this
//   1. measures the keyboard (window height − visual viewport) and gives it to
//      CSS as --mt-kb on the tracker root (data-kb-open), so a bottom sheet
//      sits ABOVE the keyboard (iOS, where the page is not resized), and
//   2. scrolls the box's own scrolling panel (or the page) just enough that
//      the box, plus a small margin, is inside the visible part of the screen.
// Desktop / tablet (wider than 767px) is never touched. Layout and scrolling
// only: no data, no handler, no permission changes.

export const KB_PHONE_MAX = 767.98;
export const KB_MARGIN = 16;

// Height hidden by the keyboard: what the visual viewport lost at the bottom.
export function keyboardInset({ innerHeight = 0, vvHeight = 0, vvOffsetTop = 0 } = {}) {
  const h = Number(innerHeight) || 0, v = Number(vvHeight) || 0, o = Number(vvOffsetTop) || 0;
  if (!h || !v) return 0;
  const inset = Math.round(h - (v + o));
  return inset > 80 ? inset : 0;   // under 80px = browser bars, not a keyboard
}

// How far to scroll (px, + = content moves up) so [top, bottom] fits inside
// [visibleTop, visibleBottom] with a margin. 0 = already visible.
export function liftDelta({ top, bottom, visibleTop, visibleBottom, margin = KB_MARGIN } = {}) {
  if (![top, bottom, visibleTop, visibleBottom].every(Number.isFinite)) return 0;
  const lo = visibleTop + margin, hi = visibleBottom - margin;
  if (hi <= lo) return 0;
  if (bottom > hi) return Math.min(bottom - hi, top - lo);   // never past the box's own top
  if (top < lo) return top - lo;
  return 0;
}

const TYPEABLE = /^(INPUT|TEXTAREA|SELECT)$/;
const NOT_TYPEABLE_INPUT = /^(checkbox|radio|button|submit|reset|file|range|color|image|hidden)$/i;
export function isTypeable(el) {
  if (!el || !el.tagName || !TYPEABLE.test(el.tagName)) return el ? el.isContentEditable === true : false;
  return !(el.tagName === "INPUT" && NOT_TYPEABLE_INPUT.test(el.type || ""));
}

function scrollParent(el) {
  for (let p = el && el.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

// Bottom edge of a sticky action row pinned over the panel (it covers boxes too).
function stickyFooterTop(el) {
  const panel = el.closest && el.closest(".modal-backdrop > div");
  if (!panel) return Infinity;
  const last = panel.lastElementChild;
  if (!last || last.contains(el)) return Infinity;
  if (getComputedStyle(last).position !== "sticky") return Infinity;
  return last.getBoundingClientRect().top;
}

// Install on the tracker root; returns the uninstall function.
export function installKeyboardLift(root, win = typeof window !== "undefined" ? window : null) {
  if (!root || !win || !win.document) return () => {};
  const vv = win.visualViewport || null;
  const isPhone = () => { try { return win.matchMedia(`(max-width: ${KB_PHONE_MAX}px)`).matches; } catch { return false; } };
  let focused = null;
  const timers = new Set();
  const later = (fn, ms) => { const t = win.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  const setInset = () => {
    const inset = vv ? keyboardInset({ innerHeight: win.innerHeight, vvHeight: vv.height, vvOffsetTop: vv.offsetTop }) : 0;
    if (inset && focused) { root.style.setProperty("--mt-kb", `${inset}px`); root.setAttribute("data-kb-open", ""); }
    else { root.style.removeProperty("--mt-kb"); root.removeAttribute("data-kb-open"); }
  };

  const lift = () => {
    const el = focused;
    if (!el || !el.isConnected || !isPhone()) return;
    setInset();
    const visTop = vv ? vv.offsetTop : 0;
    const visBottom = Math.min(vv ? vv.offsetTop + vv.height : win.innerHeight, stickyFooterTop(el));
    const r = el.getBoundingClientRect();
    // A tall box (textarea) only needs its first lines visible.
    const bottom = Math.min(r.bottom, r.top + 96);
    const d = liftDelta({ top: r.top, bottom, visibleTop: visTop, visibleBottom: visBottom });
    if (!d) return;
    const sp = scrollParent(el);
    if (sp) sp.scrollTop += d;
    else if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "center" });
  };

  const onFocusIn = (e) => {
    const el = e.target;
    if (!isPhone() || !isTypeable(el) || !root.contains(el)) return;
    focused = el;
    // Once now, then after the keyboard has slid in (Android ~250ms, iOS ~350ms).
    later(lift, 60); later(lift, 320); later(lift, 650);
  };
  const onFocusOut = (e) => {
    if (e.target !== focused) return;
    focused = null;
    later(setInset, 120);
  };
  const onViewport = () => { if (focused) lift(); else setInset(); };

  root.addEventListener("focusin", onFocusIn);
  root.addEventListener("focusout", onFocusOut);
  if (vv) vv.addEventListener("resize", onViewport);
  win.addEventListener("resize", onViewport);
  return () => {
    root.removeEventListener("focusin", onFocusIn);
    root.removeEventListener("focusout", onFocusOut);
    if (vv) vv.removeEventListener("resize", onViewport);
    win.removeEventListener("resize", onViewport);
    timers.forEach((t) => win.clearTimeout(t)); timers.clear();
    root.style.removeProperty("--mt-kb"); root.removeAttribute("data-kb-open");
  };
}
