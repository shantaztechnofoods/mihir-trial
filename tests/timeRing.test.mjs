// Time ring (Machine Tracker card, 2026-12-06): colour helper (same levels as the chip) and
// the one adapter that reads the department timer. Pure, UI only.
import test from "node:test";
import assert from "node:assert/strict";
import { ringTone, ringPercent, ringState, ringTimerInput } from "../src/modules/machine-tracker/timeRing.js";

test("ringTone follows the chip's deptTimerOf level exactly: normal → green, 80 → amber, late → red", () => {
  assert.equal(ringTone(0), "ok");
  assert.equal(ringTone(80), "wait");
  assert.equal(ringTone(100), "late");
  assert.equal(ringTone(0, { late: true }), "late");
});

test("ringTone: hold is grey and wins over late", () => {
  assert.equal(ringTone(100, { late: true, held: true }), "hold");
  assert.equal(ringTone(80, { held: true }), "hold");
});

test("ring tone matches the chip class for every timer state (no two colours)", () => {
  // chip: t.isOverrun ? "is-bad" : level === 80 ? "is-wait" : "is-ok" (MachinePage, unchanged)
  const chip = (t, level) => (t.isOverrun ? "is-bad" : level === 80 ? "is-wait" : "is-ok");
  const map = { "is-ok": "ok", "is-wait": "wait", "is-bad": "late" };
  for (const [used, isOverrun, level] of [[100, false, 0], [550, false, 0], [590, false, 0], [600 * 0.8, false, 80], [599, false, 80], [700, true, 100]]) {
    const timer = { target: 600, t: { actualMinutes: used, isOverrun }, level };
    assert.equal(ringState(ringTimerInput(timer, false)).tone, map[chip(timer.t, level)], `used ${used}`);
  }
});

test("ringPercent clamps to 0..100 and survives a zero target", () => {
  assert.equal(ringPercent(30, 60), 50);
  assert.equal(ringPercent(120, 60), 100);
  assert.equal(ringPercent(-5, 60), 0);
  assert.equal(ringPercent(10, 0), 0);
});

test("ringTimerInput reads deptTimerOf's { target, t } shape; no timer → no ring", () => {
  assert.equal(ringTimerInput({ target: 0, t: { actualMinutes: 5 } }), null);
  assert.equal(ringTimerInput({ target: 60, t: null }), null);
  assert.equal(ringTimerInput(undefined), null);
  assert.deepEqual(ringTimerInput({ target: 600, t: { actualMinutes: 540, isOverrun: false }, level: 0 }, false),
    { usedMinutes: 540, target: 600, late: false, level: 0, held: false });
});

test("ringState: full ring + English label when late; percent label otherwise", () => {
  const late = ringState({ usedMinutes: 720, target: 600, late: true, level: 100, held: false });
  assert.equal(late.tone, "late");
  assert.equal(late.percent, 100);
  assert.match(late.label, /late by 2h/);
  const ok = ringState({ usedMinutes: 120, target: 1200, late: false, level: 0, held: false });
  assert.equal(ok.tone, "ok");
  assert.match(ok.label, /10% of the department target time used, 18h left/);
  assert.equal(ringState(null), null);
});
