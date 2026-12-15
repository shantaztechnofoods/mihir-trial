// src/shared/ui/focusCard.js — keyboard focus after a sheet's Confirm (2026-12-15, owner 23:37:
// a world-class Machine Tracker).
// UI behaviour only: no data, no handlers, no permissions.
//
// Machine Tracker lets go of focus at the Confirm tap (releaseSheetFocus, fast tap), so after
// Accept / Finish & Transfer a keyboard or screen-reader user landed on <body> and lost their
// place. focusMachineCard(id) puts focus back on that machine's card once the board has drawn
// it: the card's first enabled button (or the card itself). It never steals focus: it acts only
// while focus is still on <body> (nobody has moved it), retries for a few frames while the
// board renders one frame behind, and never scrolls the page (preventScroll).

const FOCUSABLE = 'button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';

export function cardFor(id, doc = typeof document !== "undefined" ? document : null) {
  if (!doc || id == null) return null;
  const key = String(id).replace(/["\\]/g, "\\$&");
  const all = doc.querySelectorAll(`[data-mt-mid="${key}"]`);
  for (const el of all) if (!el.closest(".modal-backdrop, [aria-modal='true']")) return el;
  return null;
}

export function focusTargetIn(card) {
  if (!card) return null;
  const first = card.querySelector(FOCUSABLE);
  if (first) return first;
  if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1");
  return card;
}

export function focusMachineCard(id, { frames = 12, doc = typeof document !== "undefined" ? document : null } = {}) {
  if (!doc) return;
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
  let left = frames;
  const free = () => { const a = doc.activeElement; return !a || a === doc.body || a === doc.documentElement; };
  const step = () => {
    try {
      if (!free()) return;   // someone (the user, a dialog's own restore) already placed focus
      if (doc.querySelector("[role='dialog'][aria-modal='true']")) return;   // a new sheet opened: it owns focus
      const el = focusTargetIn(cardFor(id, doc));
      if (el) { try { el.focus({ preventScroll: true }); } catch { el.focus(); } return; }
      if (left-- > 0) raf(step);
    } catch { /* focus housekeeping must never break an action */ }
  };
  raf(step);
}
