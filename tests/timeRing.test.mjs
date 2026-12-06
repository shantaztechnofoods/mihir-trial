// Time ring (Machine Tracker card, 2026-12-06): percent-to-colour helper and
// the one adapter that reads the department timer. Pure, UI only.
import test from "node:test";
import assert from "node:assert/strict";
import { ringTone, ringPercent, ringState, ringTimerInput } from "../src/modules/machine-tracker/timeRing.js";

test("ringTone: green < 60, orange 60-90, red >= 90", () => {
  assert.equal(ringTone(0), "ok");
  assert.equal(ringTone(59.9), "ok");
  assert.equal(ringTone(60), "wait");
  assert.equal(ringTone(89.9), "wait");
  assert.equal(ringTone(90), "bad");
  assert.equal(ringTone(100), "bad");
});

test("ringTone: late = red pulse, hold = grey (hold wins)", () => {
  assert.equal(ringTone(40, { late: true }), "late");
  assert.equal(ringTone(100, { late: true, held: true }), "hold");
  assert.equal(ringTone(20, { held: true }), "hold");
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
  assert.deepEqual(ringTimerInput({ target: 600, t: { actualMinutes: 540, isOverrun: false } }, false),
    { usedMinutes: 540, target: 600, late: false, held: false });
});

test("ringState: full ring + English label when late; percent label otherwise", () => {
  const late = ringState({ usedMinutes: 720, target: 600, late: true, held: false });
  assert.equal(late.tone, "late");
  assert.equal(late.percent, 100);
  assert.match(late.label, /late by 2h/);
  const ok = ringState({ usedMinutes: 120, target: 1200, late: false, held: false });
  assert.equal(ok.tone, "ok");
  assert.match(ok.label, /10% of the department target time used, 18h left/);
  assert.equal(ringState(null), null);
});
