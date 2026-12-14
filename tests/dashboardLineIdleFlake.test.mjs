// fix/dashboard-line-idle-flake (2026-12-14): pins the e2e idle-frame checks in
// tests/e2e/dashboard-line.mjs. They flaked on CI because one-shot redraws (the
// Production Line panel's minute clock re-render, late tag relayouts) landed inside
// the measuring window. The checks must stay clear of the minute tick and must still
// fail a real render loop (a second quiet window is required after any frame).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const e2e = readFileSync(new URL("./e2e/dashboard-line.mjs", import.meta.url), "utf8");
const panel = readFileSync(new URL("../src/modules/dashboard/ProductionLinePanel.jsx", import.meta.url), "utf8");

test("the panel clock still ticks on the minute boundary (what the e2e window avoids)", () => {
  assert.match(panel, /60000 - \(Date\.now\(\) % 60000\)/);
});

test("idle measurement keeps clear of the minute tick and settles first", () => {
  const helper = e2e.slice(e2e.indexOf("const idleDelta"), e2e.indexOf("const openDashboard"));
  assert.match(helper, /60000 - \(Date\.now\(\) % 60000\)/);
  assert.match(helper, /await frameSettle\(p\)/);
});

test("a render loop still fails: any frame in window 1 needs a zero second window", () => {
  assert.match(e2e, /pass: d1 === 0 \|\| \(d1 <= 2 && d2 === 0\)/);
});

test("desktop and phone idle checks both go through idleCheck", () => {
  assert.match(e2e, /const idle3d = await idleCheck\(p, 1500\);\s*\n\s*ok\("3d: idle scene draws no frames \(no render loop when nothing moves\)", idle3d\.pass/);
  assert.match(e2e, /const idlePh = await idleCheck\(p, 1200\);\s*\n\s*ok\(`phone 3d \$\{w\}: idle draws 0 frames`, idlePh\.pass/);
  assert.doesNotMatch(e2e, /idle scene draws no frames[^\n]*=== f0/);
});
