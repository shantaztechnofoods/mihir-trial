// 2026-12-18 (owner 11:04, "Machine Tracker on the phone will be fast") — the
// board stamp of MachinePage's DeferredBoard. Speed and plumbing only: no rule,
// no button, no data shape changes.
//
// Before: MachinePage passed useDeferredValue({}) — a NEW stamp on EVERY render —
// so opening or closing any sheet (Finish, Accept, Hold, Pending…) first drew
// the sheet and then redrew the whole board (about 1,170 components with 24
// cards) in a background render: 0.5–1.4 s of busy phone after every tap.
//
// Now the stamp changes only when something the board can show has changed:
//   • the page's props (a new props object = the app re-rendered: new data),
//   • any useState of MachinePage EXCEPT the listed sheet-only states (the
//     open sheet / dialog objects and their busy flags — the board never reads
//     them; tests/mtPhoneSpeed.test.mjs fails if a board starts reading one),
//   • the `extra` values (custom hooks and derived lists the page passes).
// Safe direction: a state nobody listed counts as board state (a new useState
// added later redraws the board as before). Every useState of MachinePage is
// collected by the tracked `useState` below (same React hook, same order), so
// the comparison needs no hand-kept list of board inputs.

import { useRef, useState as useReactState } from "react";

let collecting = null;

// Same as React's useState; while MachinePage renders it also remembers the
// [value, setter] pair so useBoardStamp can compare it with the last render.
export function useState(init) {
  const pair = useReactState(init);
  if (collecting) collecting.push(pair);
  return pair;
}

// Called first thing in MachinePage's body, before its first useState.
export function beginBoardTrack() { collecting = []; }

const sameVals = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

// Pure core (unit-tested): the board inputs of this render, given the tracked
// [value, setter] pairs, the setters that are sheet-only, and the extra values.
export function boardInputs(pairs, sheetSetters, extra = []) {
  const skip = new Set(sheetSetters || []);
  const vals = [...extra];
  for (const p of pairs || []) if (!skip.has(p[1])) vals.push(p[0]);
  return vals;
}

// Returns the same stamp object while the board inputs are unchanged, a new one
// as soon as any of them changes. Called after the last useState of the page.
export function useBoardStamp(sheetSetters, extra) {
  const pairs = collecting || [];
  collecting = null;
  const vals = boardInputs(pairs, sheetSetters, extra);
  const ref = useRef(null);
  if (!ref.current || !sameVals(ref.current.vals, vals)) ref.current = { vals, stamp: {} };
  return ref.current.stamp;
}
