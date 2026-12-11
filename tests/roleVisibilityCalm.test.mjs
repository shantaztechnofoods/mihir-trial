// Guards the timing of tests/e2e/role-visibility.mjs (CI flake 2026-12-11, run 48733877911,
// "e2e shard 4/7"): at 390 px the Production bell sat inside the nav drawer while the drawer was
// still sliding in, and was recorded as "clipped / collapsed / off screen (-171,111 44x44)".
// The drawer's slide is `.app-sidebar { transition: ... !important }` (src/world-ui.css), which
// beats the suite's `*` motion reset. The suite must (1) switch that transition off by name and
// (2) wait for running finite animations before it measures anything.
// This guards only the TEST's timing; the snapshot and the visibility rules are untouched.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const suite = fs.readFileSync(new URL("./e2e/role-visibility.mjs", import.meta.url), "utf8");
const worldUi = fs.readFileSync(new URL("../src/world-ui.css", import.meta.url), "utf8");

test("role-visibility: calm() switches off the nav drawer's own !important transition", () => {
  const calm = suite.match(/const calm = \(\) => p\.addStyleTag\(\{ content: "([^"]+)" \}\)/);
  assert.ok(calm, "calm() style tag not found");
  assert.match(calm[1], /html body \.app-sidebar,html body \.app-sidebar\.is-open\{transition:none!important\}/);
});

test("role-visibility: the drawer transition calm() must beat is still an !important class rule", () => {
  // if world-ui.css drops the !important, the `*` reset is enough again; this keeps the reason visible
  assert.match(worldUi, /\.app-sidebar\s*\{\s*transition:[^}]*!important/);
});

test("role-visibility: rvCheck waits for running finite animations before it measures", () => {
  const start = suite.indexOf("const rvCheck = async");
  const loop = suite.indexOf("for (let k = 0; k < specs.length; k++)", start);
  assert.ok(start > 0 && loop > start, "rvCheck not found");
  const head = suite.slice(start, loop);
  assert.match(head, /document\.getAnimations/);
  assert.match(head, /Number\.isFinite\(.*endTime\)/, "must skip endless loops (spinners)");
  assert.match(head, /\.finished/);
  assert.match(head, /Promise\.race\(/, "the wait must be capped");
});
