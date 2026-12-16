// Machine Tracker motion pack, item 5 (2026-12-15). VISUAL ONLY — see mtMotionPack.js.
// After a summary tile tap (or a search) the admin card list fades in instead of
// a hard cut. Called once in MachinePage, next to useMtMotion. Loads the motion
// pack CSS (mtMotionPack.css) with the page.
//
// Same look and classes as the shared useRowMotion (motion3-lists.css: new rows
// .wu-row-in = fade + rise 4 px 200 ms, removed rows a .wu-row-ghost copy that
// fades 140 ms), but decided AFTER the commit: a tile tap can render the new
// rows in the same commit as the new header (DeferredBoard's urgent list) or one
// commit later (the deferred stamp), so a key read during render misses it.
//   * the view key is the committed list header's title;
//   * when it changes, the rows that are new in that commit — or, if the rows
//     have not changed yet, in the next commit within 1 s — fade in;
//   * data refreshes, sorting, "show more" and the first render never animate.
// Removed-row copies lose every data-* / id / role / aria-* (no test, query or
// card-move pass ever sees them), are inert + aria-hidden + pointer-events:none
// and are gone after ≤ 400 ms. Reduced motion: nothing.
import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "../../shared/motion/viewTransition.js";
import { quietListMotion } from "./mtMotionPack.js";
import "../../shared/motion/motion3-lists.css";
import "./mtMotionPack.css";

const ARM_MS = 1000;
const phone = () => { try { return window.matchMedia("(max-width: 767.98px)").matches; } catch { return false; } };
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function viewKeyOf(root) {
  const h = root && root.querySelector ? root.querySelector("[data-view-header] h2") : null;
  return h ? String(h.textContent || "") : "";
}
function listOf(root) {
  const c = root && root.querySelector ? root.querySelector(".mt-list-card") : null;
  return c ? c.parentElement : null;
}
function rowsOf(list) {
  const out = [];
  if (list) for (const c of list.children) if (!c.classList.contains("wu-row-ghost")) out.push(c);
  return out;
}
// Positions of the first rows, read after a paint (layout is clean then).
function measure(s, list) {
  const geo = new Map();
  const rows = s.prev || [];
  for (let i = 0; i < Math.min(rows.length, 24); i++) {
    const r = rows[i];
    if (!r.isConnected || r.offsetParent !== list) continue;
    geo.set(r, { top: r.offsetTop, left: r.offsetLeft, width: r.offsetWidth, height: r.offsetHeight });
  }
  s.geo = geo;
}
const strip = (el) => {
  for (const a of Array.from(el.attributes)) {
    if (a.name.startsWith("data-") || a.name === "id" || a.name === "role" || (a.name.startsWith("aria-") && a.name !== "aria-hidden")) el.removeAttribute(a.name);
  }
};
function ghostOut(list, node, g) {
  const copy = node.cloneNode(true);
  strip(copy); copy.querySelectorAll("*").forEach(strip);
  copy.classList.remove("mt-list-card", "wu-row-in");   // never counted as a card (tests, listOf, content-visibility)
  copy.classList.add("wu-row-ghost");
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  Object.assign(copy.style, { top: `${g.top}px`, left: `${g.left}px`, width: `${g.width}px`, height: `${g.height}px` });
  list.appendChild(copy);
  const done = () => copy.remove();
  copy.addEventListener("animationend", done, { once: true });
  setTimeout(done, 400);   // safety: never leave a copy behind
}

// Play the change from `before` rows to `rows`; true when something moved.
function play(s, list, before, rows) {
  const small = phone();
  const was = new Set(before);
  const nowSet = new Set(rows);
  let n = 0, m = 0;
  for (const c of rows) {
    if (n >= (small ? 10 : 20)) break;
    if (was.has(c)) continue;
    c.classList.add("wu-row-in");
    c.addEventListener("animationend", () => c.classList.remove("wu-row-in"), { once: true });
    n++;
  }
  for (const c of before) {
    if (m >= (small ? 6 : 12)) break;
    if (nowSet.has(c)) continue;
    const g = s.geo.get(c);
    if (!g) continue;
    ghostOut(list, c, g);
    m++;
  }
  return n + m > 0;
}

export function useMtListMotion(rootRef) {
  const st = useRef({ key: null, prev: null, geo: new Map(), armed: 0, raf: 0 });
  useLayoutEffect(() => {
    const s = st.current;
    const root = rootRef.current;
    const list = listOf(root);
    const key = viewKeyOf(root);
    if (!list) { s.prev = null; s.key = key; s.armed = 0; return; }
    if (!list.classList.contains("wu-rows-host")) list.classList.add("wu-rows-host");
    const rows = rowsOf(list);
    const prev = s.prev;
    const sameRows = !!prev && prev.length === rows.length && prev.every((r, i) => r === rows[i]);
    if (prev && !prefersReducedMotion()) {
      if (s.key !== null && key !== s.key) {
        if (sameRows) s.armed = now() + ARM_MS;               // rows come one commit later
        else if (play(s, list, prev, rows)) quietListMotion(400);
      } else if (s.armed && !sameRows) {
        if (now() < s.armed && play(s, list, prev, rows)) quietListMotion(400);
        s.armed = 0;
      }
    }
    s.key = key;
    s.prev = rows;
    if (typeof requestAnimationFrame === "function") {
      cancelAnimationFrame(s.raf);
      s.raf = requestAnimationFrame(() => setTimeout(() => { if (listOf(rootRef.current) === list) measure(s, list); }, 0));
    }
  });
  useLayoutEffect(() => () => cancelAnimationFrame(st.current.raf), []);
}
