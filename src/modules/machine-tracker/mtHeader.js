// src/modules/machine-tracker/mtHeader.js — phone compact header (owner item 4,
// 2026-12-15 23:20). DISPLAY ONLY: no store, no write, no permission, no stage
// rule, no handler. Tested by tests/mtCompactHeader.test.mjs and
// tests/e2e/mt-compact-header.mjs.
//
// On a phone (<= 430 px) the Machine Tracker top bar (title, route subtitle,
// Reports / bell / Settings row) took ~a quarter of the screen. While the worker
// scrolls DOWN the list with a finger (or wheel / keys) the bar shrinks to a slim
// "Machine Tracker" strip with a ⋯ button; any scroll UP, the top of the page,
// a tap on ⋯ or keyboard focus on a header button brings the full bar back.
// Every button stays in the DOM and is one tap away (⋯ re-opens the full bar).
//
// Installed by useMtMotion (mtMotion.js) on the Machine Tracker scroll box, like
// the keyboard lift; its CSS (mtHeader.css) is @imported by mtMotion.css. So
// MachinePage.jsx (at its 5800-line cap) is not touched. The ⋯ is a plain DOM
// button the installer appends to the page's own header (React never renders
// it; the shared Topbar is untouched) and removes on cleanup.
//
// The collapse is transform + opacity only (mtHeader.css), so nothing below the
// header moves; prefers-reduced-motion switches the slide off (instant change).
//
// A programmatic scroll (scrollIntoView, a tile's jump to the list, a test
// script) never collapses the bar — only a real scroll gesture does — so a
// button that code or a test scrolls to is never hidden behind the slim bar.

export const MT_HD_PHONE_QUERY = "(max-width: 430px)";
export const MT_HD_TOP_ZONE = 72;     // px from the top: the full bar always shows here
export const MT_HD_STEP = 4;          // px per scroll event that counts as a direction
export const MT_HD_GESTURE_MS = 800;  // a scroll this soon after a finger drag / wheel / key is the user's

// Pure: the next collapsed state after one scroll event.
//   collapsed  current state        y   scrollTop now      dy  change since the last event
//   phone      the phone media query matches              gesture  a user scroll gesture just happened
export function nextHeaderCollapsed({ collapsed, y, dy, phone, gesture }) {
  if (!phone) return false;
  if (!(y > MT_HD_TOP_ZONE)) return false;
  if (dy <= -MT_HD_STEP) return false;
  if (dy >= MT_HD_STEP && gesture) return true;
  return !!collapsed;
}

// Pure state of one header: the last user scroll gesture and the collapsed flag.
// expand() (the ⋯ tap, focus, laptop width) also forgets the last finger scroll,
// so the glide that is still running after ⋯ cannot collapse the bar again
// (Guardian on PR #660: bar re-collapsed after ⋯ at scroll 795) — only a NEW
// finger scroll down collapses it.
export function createHeaderController(now = () => Date.now()) {
  let collapsed = false, lastY = 0, gestureAt = -Infinity;
  return {
    get collapsed() { return collapsed; },
    start(y) { lastY = y; collapsed = false; },
    gesture() { gestureAt = now(); },
    scroll(y, phone) {
      const dy = y - lastY;
      lastY = y;
      collapsed = nextHeaderCollapsed({ collapsed, y, dy, phone, gesture: now() - gestureAt < MT_HD_GESTURE_MS });
      return collapsed;
    },
    expand() { gestureAt = -Infinity; collapsed = false; return collapsed; },
  };
}

const SCROLL_KEYS = new Set(["PageDown", "ArrowDown", " ", "Spacebar", "End"]);

// Measure the shift the collapse needs, from the header's own (untransformed) layout:
//   --mt-hd-d  height of the actions row + the gap above it (it slides away)
//   --mt-hd-s  half the subtitle's height (the title drops by it to sit centred)
//   --mt-hd-t / --mt-hd-r / --mt-hd-h  where the ⋯ button sits (the theme switch's place)
export function measureHeader(head) {
  if (!head) return;
  const actions = head.querySelector(":scope > .page-header-actions");
  let rowTop = Infinity, rowBottom = 0;
  for (const el of head.children) {
    if (el === actions || el.classList.contains("mt-hd-more")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.position === "absolute" || cs.position === "fixed") continue;
    rowTop = Math.min(rowTop, el.offsetTop);
    rowBottom = Math.max(rowBottom, el.offsetTop + el.offsetHeight);
  }
  if (!Number.isFinite(rowTop)) rowTop = 0;
  const d = actions && actions.offsetHeight ? Math.max(0, actions.offsetTop + actions.offsetHeight - rowBottom) : 0;
  const sub = head.querySelector(":scope > .flex-1 > h1 + p");
  const s = sub ? Math.round((sub.offsetHeight + (parseFloat(getComputedStyle(sub).marginTop) || 0)) / 2) : 0;
  const pr = parseFloat(getComputedStyle(head).paddingRight) || 16;
  const h = Math.max(36, Math.min(48, rowBottom - rowTop || 44));
  head.style.setProperty("--mt-hd-d", `${Math.round(d)}px`);
  head.style.setProperty("--mt-hd-s", `${s}px`);
  head.style.setProperty("--mt-hd-t", `${Math.round(rowTop + ((rowBottom - rowTop) - h) / 2)}px`);
  head.style.setProperty("--mt-hd-r", `${Math.round(pr)}px`);
  head.style.setProperty("--mt-hd-h", `${Math.round(h)}px`);
}

export const MT_HD_MORE_LABEL = "Show all top buttons";
// lucide "more-horizontal", drawn once (the ⋯ is not a React element)
const MORE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>';

// Append the ⋯ button to the header once (again if the header was re-created).
export function ensureMoreButton(head, onOpen) {
  if (!head) return null;
  let btn = head.querySelector(":scope > [data-mt-hd-more]");
  if (btn) return btn;
  btn = head.ownerDocument.createElement("button");
  btn.type = "button";
  btn.className = "mt-hd-more";
  btn.setAttribute("data-mt-hd-more", "");
  btn.setAttribute("aria-label", MT_HD_MORE_LABEL);
  btn.title = MT_HD_MORE_LABEL;
  btn.innerHTML = MORE_SVG;
  btn.addEventListener("click", (e) => {
    onOpen();
    // keyboard activation: move focus to the first top button that came back
    if (e.detail === 0) {
      const first = head.querySelector(":scope > .page-header-actions button");
      if (first) setTimeout(() => first.focus(), 0);
    }
  });
  head.appendChild(btn);
  return btn;
}

// installCompactHeader(root): root = the Machine Tracker scroll box (.mt-premium),
// whose direct child is the sticky .page-header. Returns the cleanup.
export function installCompactHeader(root) {
  if (!root || typeof window === "undefined") return undefined;
  let mq = null;
  try { mq = window.matchMedia ? window.matchMedia(MT_HD_PHONE_QUERY) : null; } catch { mq = null; }
  const phone = () => !!(mq && mq.matches);
  const head = () => root.querySelector(":scope > .page-header");
  const ctl = createHeaderController();
  ctl.start(root.scrollTop);
  let shown = null;   // the state last written to the header
  const apply = (next) => {
    const h = head();
    if (!h) return;
    ensureMoreButton(h, expand);
    if (next === shown && h.hasAttribute("data-mt-hd")) return;
    if (next) measureHeader(h);
    shown = next;
    h.setAttribute("data-mt-hd", next ? "collapsed" : "open");
  };
  function expand() { apply(ctl.expand()); }
  const onGesture = () => ctl.gesture();
  const onKey = (e) => { if (SCROLL_KEYS.has(e.key)) ctl.gesture(); };
  const onScroll = () => apply(ctl.scroll(root.scrollTop, phone()));
  // a keyboard user who tabs into a header button gets the full bar. Not for the ⋯ itself: a tap
  // focuses it before its click, and opening on focus hid the ⋯ under the finger, so the click
  // landed on whatever was under it (found 2026-12-16). The ⋯ opens the bar from its own click.
  const onFocusIn = (e) => {
    const h = head();
    if (!ctl.collapsed || !h || !h.contains(e.target)) return;
    if (e.target && e.target.closest && e.target.closest("[data-mt-hd-more]")) return;
    expand();
  };
  const onMq = () => { if (!phone()) expand(); };
  apply(false);
  root.addEventListener("scroll", onScroll, { passive: true });
  root.addEventListener("touchmove", onGesture, { passive: true });
  root.addEventListener("wheel", onGesture, { passive: true });
  root.addEventListener("keydown", onKey);
  root.addEventListener("focusin", onFocusIn);
  if (mq && mq.addEventListener) mq.addEventListener("change", onMq);
  return () => {
    root.removeEventListener("scroll", onScroll);
    root.removeEventListener("touchmove", onGesture);
    root.removeEventListener("wheel", onGesture);
    root.removeEventListener("keydown", onKey);
    root.removeEventListener("focusin", onFocusIn);
    if (mq && mq.removeEventListener) mq.removeEventListener("change", onMq);
    const h = head();
    const btn = h && h.querySelector(":scope > [data-mt-hd-more]");
    if (btn) btn.remove();
    if (h) h.removeAttribute("data-mt-hd");
  };
}
