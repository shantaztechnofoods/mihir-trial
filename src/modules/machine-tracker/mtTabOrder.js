// Machine Tracker polish 2 (2026-12-16, owner 2026-12-15 23:37: a world-class
// Machine Tracker). KEYBOARD ONLY — no button moves, none is hidden, no handler changes.
//
// The card action row (.mt-card-actions) shows its buttons in groups with CSS `order`
// (mtPolish.css: main 10 → work 20 → records 30 → Delete 40), so on screen "Finish & Transfer"
// comes first and Delete last. The DOM order is different (Report Issue, ON HOLD, Delete,
// Finish …), and Tab follows the DOM: the first Tab landed on "Report Issue" and Delete came
// third (WCAG 2.4.3 Focus Order). This hook makes Tab / Shift+Tab inside a card's action row
// follow the VISUAL order instead:
//   * Tab into the row (from before it) lands on the first button you SEE; Shift+Tab into it
//     (from after it) lands on the last one you see;
//   * Tab / Shift+Tab inside the row move to the next / previous button in visual order;
//   * past either end, the browser's own Tab continues from the row's DOM edge, so focus
//     leaves the row exactly where it would have before.
// Mouse / touch focus is never redirected (only a Tab key press arms the redirect).
// MachinePage imports mtPolish2.css on the same line (laptop type floor, phone header, dark tick boxes, build tag).
import { useEffect } from "react";

export const ROW_SELECTOR = ".mt-card-actions";
const FOCUSABLE = 'button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"])';

function canFocus(el) {
  if (!el || el.disabled || el.getAttribute("tabindex") === "-1") return false;
  if (el.closest("[inert], [aria-hidden='true']")) return false;
  return el.getClientRects().length > 0;
}

// Pure: sort the row's children by their CSS order, ties in DOM order (what flexbox paints).
export function visualOrder(children) {
  return children.map((el, i) => ({ el, i, o: Number(el.order) || 0 }))
    .sort((a, b) => a.o - b.o || a.i - b.i).map((x) => x.el);
}

// The row's focusable controls, in the order they are painted.
export function visualFocusables(row) {
  const kids = [...row.children].map((el) => ({ el, order: getComputedStyle(el).order }));
  const out = [];
  for (const k of visualOrder(kids)) {
    const el = k.el;
    if (el.matches(FOCUSABLE)) { if (canFocus(el)) out.push(el); continue; }
    for (const f of el.querySelectorAll(FOCUSABLE)) if (canFocus(f)) out.push(f);
  }
  return out;
}

// Pure: where Tab goes from index `idx` of `n` visual items. -1 = leave the row.
export function nextIndex(idx, n, back) {
  const j = back ? idx - 1 : idx + 1;
  return j >= 0 && j < n ? j : -1;
}

export function installCardTabOrder(root) {
  if (!root || typeof document === "undefined") return () => {};
  let lastTab = null;   // { back, t } — set by a Tab key press, cleared by any pointer press
  const isTab = (e) => e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey;
  const onAnyKey = (e) => { lastTab = isTab(e) ? { back: e.shiftKey, t: Date.now() } : null; };
  const onKey = (e) => {
    if (!isTab(e)) return;
    const t = e.target; const row = t && t.closest ? t.closest(ROW_SELECTOR) : null;
    if (!row || !root.contains(row)) return;
    const list = visualFocusables(row); const idx = list.indexOf(t);
    if (idx < 0) return;
    const j = nextIndex(idx, list.length, e.shiftKey);
    if (j >= 0) { e.preventDefault(); list[j].focus(); return; }
    // Leaving the row: start the browser's own Tab from the row's DOM edge.
    const dom = [...row.querySelectorAll(FOCUSABLE)].filter(canFocus);
    const edge = e.shiftKey ? dom[0] : dom[dom.length - 1];
    if (edge && edge !== t) edge.focus();
  };
  const onPointer = () => { lastTab = null; };
  const onFocusIn = (e) => {
    const t = e.target; const row = t && t.closest ? t.closest(ROW_SELECTOR) : null;
    if (!row || !root.contains(row)) return;
    if (!lastTab || Date.now() - lastTab.t > 500) return;
    const from = e.relatedTarget;
    if (from && row.contains(from)) return;   // moving inside the row: onKey already chose
    const list = visualFocusables(row); if (!list.length) return;
    const want = lastTab.back ? list[list.length - 1] : list[0];
    if (want !== t) want.focus();
  };
  root.addEventListener("keydown", onKey, true);
  root.addEventListener("focusin", onFocusIn);
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("keydown", onAnyKey, true);
  return () => {
    document.removeEventListener("keydown", onAnyKey, true);
    root.removeEventListener("keydown", onKey, true);
    root.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("pointerdown", onPointer, true);
  };
}

export function useMtTabOrder(rootRef) {
  useEffect(() => installCardTabOrder(rootRef && rootRef.current), [rootRef]);
}
