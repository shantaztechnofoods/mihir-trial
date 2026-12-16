// Dashboard "Production line today" card slide (2026-12-16) — pure FLIP helpers in
// src/modules/dashboard/lineSlide.js: which machine moved (by id), the +1 / −1 chips,
// the FLIP offset, and the reduced-motion / wu-lite switch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  stageMapOf, diffMoves, countDeltas, deltaText, flipDelta, slideAllowed, SLIDE_MS, DELTA_MS,
} from "../src/modules/dashboard/lineSlide.js";

const line = (onLine, rackList = [], readyList = []) => ({ onLine, rackList, readyList });

test("stageMapOf maps every listed machine id to its stage (Rack, on the line, Ready)", () => {
  const m = stageMapOf(line([{ id: 2, stage: "Assembly" }, { id: "3", stage: "Trial" }], [{ id: 1 }], [{ id: 4 }]));
  assert.deepEqual([...m], [["1", "Rack"], ["2", "Assembly"], ["3", "Trial"], ["4", "Ready"]]);
  assert.equal(stageMapOf(null).size, 0);
});

test("diffMoves finds a machine that moved stage, by id — not new or gone ones", () => {
  const a = stageMapOf(line([{ id: "m1", stage: "Mechanical" }, { id: "m2", stage: "Assembly" }], [{ id: "m9" }]));
  const b = stageMapOf(line([{ id: "m1", stage: "Electrical" }, { id: "m2", stage: "Assembly" }, { id: "m5", stage: "Trial" }]));
  assert.deepEqual(diffMoves(a, b), [{ id: "m1", from: "Mechanical", to: "Electrical" }]);
  // Rack → line and line → Ready are moves too.
  const c = stageMapOf(line([{ id: "m9", stage: "Assembly" }], [], [{ id: "m1" }]));
  assert.deepEqual(diffMoves(a, c), [{ id: "m9", from: "Rack", to: "Assembly" }, { id: "m1", from: "Mechanical", to: "Ready" }]);
  // First render (no previous map) and an unchanged line: nothing moves.
  assert.deepEqual(diffMoves(null, b), []);
  assert.deepEqual(diffMoves(b, stageMapOf(line([{ id: "m1", stage: "Electrical" }, { id: "m2", stage: "Assembly" }, { id: "m5", stage: "Trial" }]))), []);
});

test("countDeltas gives −1 to the old column and +1 to the new one; netted stages drop out", () => {
  assert.deepEqual(countDeltas([{ id: "a", from: "Mechanical", to: "Electrical" }]), { Mechanical: -1, Electrical: 1 });
  assert.deepEqual(countDeltas([{ id: "a", from: "Assembly", to: "Mechanical" }, { id: "b", from: "Mechanical", to: "Electrical" }]), { Assembly: -1, Electrical: 1 });
  assert.deepEqual(countDeltas([]), {});
  assert.equal(deltaText(1), "+1");
  assert.equal(deltaText(-2), "−2");
});

test("flipDelta inverts the new box back to the old one; no box or no change → null", () => {
  assert.deepEqual(flipDelta({ x: 10, y: 200 }, { x: 180, y: 120 }), { dx: -170, dy: 80 });
  assert.equal(flipDelta(undefined, { x: 1, y: 1 }), null);
  assert.equal(flipDelta({ x: 5, y: 5 }, { x: 5.2, y: 4.9 }), null);
});

test("slideAllowed: off under prefers-reduced-motion, html.wu-lite, or no window", () => {
  const win = (lite, reduce) => ({ document: { documentElement: { classList: { contains: (c) => lite && c === "wu-lite" } } }, matchMedia: () => ({ matches: reduce }) });
  assert.equal(slideAllowed(win(false, false)), true);
  assert.equal(slideAllowed(win(true, false)), false);
  assert.equal(slideAllowed(win(false, true)), false);
  assert.equal(slideAllowed(null), false);
  assert.equal(SLIDE_MS, 420);
  assert.equal(DELTA_MS, 1200);
});

test("panel wires the slide: cards carry data-m-id, chip is aria-hidden, CSS hides it for reduced motion and wu-lite", () => {
  const src = readFileSync(new URL("../src/modules/dashboard/ProductionLinePanel.jsx", import.meta.url), "utf8");
  assert.match(src, /<li data-m-id=\{it\.id\}>/);
  assert.match(src, /className="dash-line-delta".*aria-hidden="true"/);
  assert.match(src, /el\.animate\(\[\{ transform: /);
  const css = readFileSync(new URL("../src/modules/dashboard/dashboard.css", import.meta.url), "utf8");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.dash-line-delta \{ display: none; \} \}/);
  assert.match(css, /html\.wu-lite \.dash-line-delta \{ display: none; \}/);
});
