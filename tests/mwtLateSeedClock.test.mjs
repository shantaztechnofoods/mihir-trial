// 2026-12-23 — CI red on Trial main 3a4a1ca (run 50847963239, e2e shard 11/12): mt-my-work-today
// "[mech] late (1) = the cards that say Late by (1)" expected 2. Row and cards AGREED (no scope bug
// from PR #724); the seed was date-fragile: machine 5 = "30 h in Mechanical, 24 h target", and the
// timers pause on the Tuesday weekly off, so run on a Wednesday it was not late. The suite now pins
// the browser clock to FIXED_WORKING_NOW before seeding. These checks fail on the old suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeOverrun, normalizeCalendar } from "../src/utils/handoverLogic.js";
import { FIXED_WORKING_NOW } from "./e2e/lib/clock.mjs";

const cal = normalizeCalendar(null); // default: Tuesday weekly off, no holidays (the suite seeds no calendar)
const H = 3600e3;
const machine5Late = (nowMs) => computeOverrun(new Date(nowMs - 30 * H).toISOString(), 1440, nowMs, cal).isOverrun;
const machine1Late = (nowMs) => computeOverrun(new Date(nowMs - 240 * H).toISOString(), 1440, nowMs, cal).isOverrun;

test("root cause: the seed's 30 h machine is NOT late on Wed 23 Dec (Tuesday paused), but is on Mon 21 Dec", () => {
  assert.equal(machine5Late(Date.parse("2026-12-23T09:57:00+05:30")), false);
  assert.equal(machine5Late(Date.parse("2026-12-21T12:00:00+05:30")), true);
});

test("on the pinned clock both seeded late machines (1 and 5) are late → late (2)", () => {
  assert.equal(machine5Late(FIXED_WORKING_NOW.getTime()), true);
  assert.equal(machine1Late(FIXED_WORKING_NOW.getTime()), true);
});

test("mt-my-work-today launches every section on the pinned clock (no bare real-clock launch)", () => {
  const src = readFileSync(new URL("./e2e/mt-my-work-today.mjs", import.meta.url), "utf8");
  assert.match(src, /import \{ FIXED_WORKING_NOW \} from "\.\/lib\/clock\.mjs"/);
  assert.match(src, /const launch = \(seedFn, viewport\) => launchAt\(seedFn, viewport, FIXED_WORKING_NOW\);/);
  assert.doesNotMatch(src, /import \{[^}]*\blaunch\b[^}]*\} from "\.\/lib\/helpers\.mjs"/);
  const helpers = readFileSync(new URL("./e2e/lib/helpers.mjs", import.meta.url), "utf8");
  const body = helpers.slice(helpers.indexOf("export async function launchAt"));
  assert.ok(body.indexOf("clock.install") > 0 && body.indexOf("clock.install") < body.indexOf("p.evaluate(seedFn"), "clock pinned before the seed runs");
});
