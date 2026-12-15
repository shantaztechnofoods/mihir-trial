// Machine Tracker motion pack, item 5 (2026-12-15). VISUAL ONLY — see mtMotionPack.js.
// After a summary tile tap (or a search) the admin card list fades in instead of
// a hard cut, through the shared useRowMotion. Called once in MachinePage, next
// to useMtMotion. Loads the motion pack CSS (mtMotionPack.css) with the page.
import { useLayoutEffect, useRef } from "react";
import { useRowMotion } from "../../shared/motion/useRowMotion.js";
import { quietListMotion } from "./mtMotionPack.js";
import "./mtMotionPack.css";

// ── Item 5: tile tap → list fade ──────────────────────────────────────────
export function viewKeyOf(root) {
  const h = root && root.querySelector ? root.querySelector("[data-view-header] h2") : null;
  return h ? String(h.textContent || "") : "";
}
function listOf(root) {
  const c = root && root.querySelector ? root.querySelector(".mt-list-card") : null;
  return c ? c.parentElement : null;
}
// The removed-row copies useRowMotion makes are plain clones: strip every
// data-* / id / role / aria-* so no test, query or card-move pass ever sees them.
function neuterGhosts(list) {
  if (!list) return false;
  const ghosts = list.querySelectorAll(":scope > .wu-row-ghost:not([data-mt-neutered])");
  if (!ghosts.length) return false;
  const strip = (el) => {
    for (const a of Array.from(el.attributes)) {
      if (a.name.startsWith("data-") || a.name === "id" || a.name === "role" || (a.name.startsWith("aria-") && a.name !== "aria-hidden")) el.removeAttribute(a.name);
    }
  };
  ghosts.forEach((g) => { strip(g); g.querySelectorAll("*").forEach(strip); g.setAttribute("data-mt-neutered", ""); });
  return true;
}

export function useMtListMotion(rootRef) {
  const ref = useRef(null);
  if (!ref.current) ref.current = { get current() { return listOf(rootRef.current); } };
  // render-time read of the committed header (see the note at the top)
  const key = viewKeyOf(rootRef.current);
  useRowMotion(ref.current, key);
  useLayoutEffect(() => {
    const list = listOf(rootRef.current);
    if (!list) return;
    const ghosted = neuterGhosts(list);
    if (ghosted || list.querySelector(":scope > .wu-row-in")) quietListMotion(400);
  });
}
