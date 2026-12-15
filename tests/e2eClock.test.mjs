// 2026-12-16 — tests/e2e/lib/clock.mjs: the clock-safe seed helpers used by ready-popup,
// dept-heads and mt-pending-hold-keyboard (they failed every run after 00:00 IST).
import { test } from "node:test";
import assert from "node:assert/strict";
import { todayAgoMs, FIXED_WORKING_NOW } from "./e2e/lib/clock.mjs";

const at = (h, m) => new Date(2026, 11, 16, h, m, 0).getTime(); // local time, any TZ
const sameLocalDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

test("todayAgoMs: in the afternoon it is plain 'minutes ago'", () => {
  assert.equal(todayAgoMs(60, at(14, 0)), at(13, 0));
  assert.equal(todayAgoMs(50, at(14, 0)), at(13, 10));
});

test("todayAgoMs: just after midnight it stays inside today (the nightly failure)", () => {
  for (const now of [at(0, 0), at(0, 1), at(0, 30), at(0, 59)]) {
    const t = todayAgoMs(60, now);
    assert.ok(sameLocalDay(t, now), `${new Date(now)} → ${new Date(t)}`);
    assert.ok(t <= now);
    assert.equal(t, at(0, 0));
  }
  // order of two clamped events is kept (sent before accepted)
  assert.ok(todayAgoMs(60, at(0, 30)) <= todayAgoMs(50, at(0, 30)));
  assert.equal(todayAgoMs(50, at(0, 55)), at(0, 5));
});

test("todayAgoMs: never in the future, even for negative minutes", () => {
  assert.equal(todayAgoMs(-5, at(10, 0)), at(10, 0));
  assert.equal(todayAgoMs(0, at(10, 0)), at(10, 0));
});

test("todayAgoMs source runs on its own (seeds inline it as text)", () => {
  const fn = new Function(`return (${todayAgoMs.toString()})`)();
  assert.equal(fn(60, at(0, 30)), at(0, 0));
  assert.equal(fn(60, at(14, 0)), at(13, 0));
});

test("FIXED_WORKING_NOW is a Thursday 16:00 IST, and 10 h before is the same IST day", () => {
  const ist = (ms) => new Date(ms + 5.5 * 3600e3);
  const d = ist(FIXED_WORKING_NOW.getTime());
  assert.equal(d.getUTCDay(), 4); // Thursday — Tuesday is the default weekly off
  assert.equal(d.getUTCHours(), 16);
  assert.equal(ist(FIXED_WORKING_NOW.getTime() - 10 * 3600e3).getUTCDate(), d.getUTCDate());
});
