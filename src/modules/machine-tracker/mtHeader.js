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
// The collapse is transform + opacity only (mtHeader.css), so nothing below the
// header moves; prefers-reduced-motion switches the slide off (instant change).
//
// A programmatic scroll (scrollIntoView, a tile's jump to the list, a test
// script) never collapses the bar — only a real scroll gesture does — so a
// button that code or a test scrolls to is never hidden behind the slim bar.
import { useEffect, useRef } from "react";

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

// useMtCompactHeader(rootRef): rootRef = the Machine Tracker scroll box (.mt-premium),
// whose direct child is the sticky .page-header. Returns { expand } for the ⋯ button.
export function useMtCompactHeader(rootRef) {
  const api = useRef({ expand: () => {} });
  useEffect(() => {
    const root = rootRef.current;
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
      if (next === shown && h.hasAttribute("data-mt-hd")) return;
      if (next) measureHeader(h);
      shown = next;
      h.setAttribute("data-mt-hd", next ? "collapsed" : "open");
    };
    const expand = () => apply(ctl.expand());
    api.current.expand = expand;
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
      api.current.expand = () => {};
    };
  }, [rootRef]);
  return api.current;
}
