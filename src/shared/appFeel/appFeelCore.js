// App-like feel — pure helpers (no DOM, no CSS), unit-tested in tests/appFeel.test.mjs.
// The runtime that uses them is appFeel.js (see its header).
export const PAGE_KEY = "erpPage";
export const SHEET_KEY = "erpSheet";
// Sheets, dialogs, the phone menu backdrop and the discard box. All of them already
// close on Escape (window keydown handlers, App.jsx Esc chain, ConfirmDialog).
export const OVERLAY_SELECTOR = '.modal-backdrop, [role="dialog"][aria-modal="true"], [role="alertdialog"], .nav-backdrop, [data-discard-confirm]';

// ── Pure helpers (tests/appFeel.test.mjs) ────────────────────────────────────
// What a Back/Forward (popstate) should do on the app level.
//   none — the entry belongs to the page on screen (a popup entry was used up,
//          or the page did not change): leave it to MT / BackGuard / our sheet.
//   stay — an overlay is open: keep the page, close the overlay.
//   skip — the entry is a page this login cannot open: step over it.
//   go   — show that page.
export function popAction({ statePage, current, overlayOpen, canOpen }) {
  if (!statePage || statePage === current) return { type: "none" };
  if (overlayOpen) return { type: "stay" };
  if (typeof canOpen === "function" && !canOpen(statePage)) return { type: "skip" };
  return { type: "go", page: statePage };
}
// Tag a history state with the page it belongs to (never overwrites a tag).
export function tagState(state, page) {
  if (!page) return state;
  if (state == null) return { [PAGE_KEY]: page };
  if (typeof state !== "object" || Array.isArray(state)) return state;
  return PAGE_KEY in state ? state : { ...state, [PAGE_KEY]: page };
}
// Child-index path from root to el (scroll memory); null when el is not inside root.
export function pathFrom(root, el) {
  const path = [];
  for (let n = el; n && n !== root; n = n.parentElement) {
    const p = n.parentElement; if (!p) return null;
    path.unshift(Array.prototype.indexOf.call(p.children, n));
  }
  return path;
}
export function resolvePath(root, path) {
  let n = root;
  for (const i of path || []) { n = n && n.children ? n.children[i] : null; if (!n) return null; }
  return n;
}
// Only restore when the page has grown tall enough (no half-way jump).
export function canRestore(el, top) {
  return !!el && top > 0 && el.scrollHeight - el.clientHeight >= top - 2;
}

// The button a press belongs to (sidebar items and tabs are buttons too); never a
// disabled one. Rows / cards with role=button are not scaled (see appFeel.css).
export const PRESS_SELECTOR = "button";
export function pressTarget(node) {
  const el = node && node.closest ? node.closest(PRESS_SELECTOR) : null;
  if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return null;
  return el;
}

