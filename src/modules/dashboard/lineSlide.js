// src/modules/dashboard/lineSlide.js — "Production line today" card slide (2026-12-16).
// Display only: when a machine's card moves from one stage column to the next (realtime or a
// local action, i.e. new props), the card slides from its old place to the new one (FLIP) and
// the two column counts show a short "+1" / "−1". Pure helpers here (unit-tested in
// tests/dashboardLineSlide.test.mjs); the panel only measures and animates transform/opacity.
// Reduced motion and html.wu-lite: no slide, no chip — the counts just change.

export const SLIDE_MS = 420;
export const SLIDE_EASE = "cubic-bezier(.2,.8,.2,1)";   // motion token: enter / ease-out
export const DELTA_MS = 1200;

// id → stage key for every machine the line already lists (Rack, on the line, Ready today).
export function stageMapOf(line) {
  const map = new Map();
  if (!line) return map;
  for (const it of line.rackList || []) if (it && it.id != null) map.set(String(it.id), "Rack");
  for (const it of line.onLine || []) if (it && it.id != null && it.stage) map.set(String(it.id), it.stage);
  for (const it of line.readyList || []) if (it && it.id != null) map.set(String(it.id), "Ready");
  return map;
}

// Machines present in both maps whose stage changed: [{ id, from, to }]. New / gone machines
// are not moves (nothing to slide from or to).
export function diffMoves(prev, next) {
  const moves = [];
  if (!prev || !next) return moves;
  for (const [id, to] of next) {
    const from = prev.get(id);
    if (from != null && from !== to) moves.push({ id, from, to });
  }
  return moves;
}

// { stageKey: +n / −n } for the count chips; stages that net to 0 are left out.
export function countDeltas(moves) {
  const d = {};
  for (const m of moves || []) { d[m.from] = (d[m.from] || 0) - 1; d[m.to] = (d[m.to] || 0) + 1; }
  for (const k of Object.keys(d)) if (d[k] === 0) delete d[k];
  return d;
}

export const deltaText = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

// FLIP "invert": how far the new box must be shifted back to sit where the old one was.
// null when there is no old box or it did not move.
export function flipDelta(oldBox, newBox) {
  if (!oldBox || !newBox) return null;
  const dx = Math.round(oldBox.x - newBox.x), dy = Math.round(oldBox.y - newBox.y);
  return dx === 0 && dy === 0 ? null : { dx, dy };
}

// Motion allowed only without prefers-reduced-motion and without the low-power html.wu-lite.
export function slideAllowed(win = typeof window !== "undefined" ? window : null) {
  if (!win || !win.document) return false;
  const el = win.document.documentElement;
  if (el && el.classList && el.classList.contains("wu-lite")) return false;
  try { if (win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches) return false; } catch { /* old browser */ }
  return true;
}

// Card boxes relative to the strip (so a page scroll between two updates does not count as a move).
export function measureCards(root) {
  const boxes = new Map();
  if (!root || !root.querySelectorAll) return boxes;
  const base = root.getBoundingClientRect();
  root.querySelectorAll("[data-m-id]").forEach((el) => {
    const r = el.getBoundingClientRect();
    boxes.set(el.getAttribute("data-m-id"), { x: r.left - base.left, y: r.top - base.top });
  });
  return boxes;
}
