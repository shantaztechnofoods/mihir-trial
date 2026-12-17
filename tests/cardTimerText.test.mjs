// 2026-12-17 11:15 IST (owner: "TO JITNI GALTI DIKH RAHI HE VO SAB THIK KAR DO JLDI OR KABHI BHI ESI GALTI DOBARA NA HO
// VESA KAM KARO THIK HE NA"): the Active Builds card late chip read "2 days 23 h / 1 day · Late by 1 day 23 h".
// It now reads "Took 2 days 23 h · Target 1 day · 1 day 23 h late". Same numbers, same rule — words only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardTimerText } from "../src/modules/machine-tracker/cardTimerText.js";
import { formatDuration } from "../src/utils/handoverLogic.js";

test("late chip: plain English with Took / Target / late, never ' / ' or 'Late by'", () => {
  const s = cardTimerText({ actual: "2 days 23 h", target: "1 day", over: "1 day 23 h", late: true });
  assert.equal(s, "Took 2 days 23 h · Target 1 day · 1 day 23 h late");
  assert.ok(!s.includes(" / ") && !/Late by/.test(s));
});

test("late chip on a closed day keeps the paused note at the end", () => {
  assert.equal(cardTimerText({ actual: "3h", target: "2h", over: "1h", late: true, paused: true }), "Took 3h · Target 2h · 1h late · paused");
});

test("not late: unchanged '<actual> / <target>' (and '· paused' on a closed day)", () => {
  assert.equal(cardTimerText({ actual: "5h", target: "2 days" }), "5h / 2 days");
  assert.equal(cardTimerText({ actual: "5h", target: "2 days", paused: true }), "5h / 2 days · paused");
});

test("same formatDuration numbers as before (Rule 31 format)", () => {
  assert.equal(cardTimerText({ actual: formatDuration(4260), target: formatDuration(1440), over: formatDuration(2820), late: true }),
    `Took ${formatDuration(4260)} · Target ${formatDuration(1440)} · ${formatDuration(2820)} late`);
});

test("the Active Builds card uses cardTimerText for its timer chip", () => {
  const mp = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(mp, /^import \{ cardTimerText \} from "\.\/cardTimerText\.js";$/m);
  assert.match(mp, /\{cardTimerText\(\{ actual: formatDuration\(t\.actualMinutes\), target: formatDuration\(target\), over: formatDuration\(t\.overrunMinutes\), late: !!t\.isOverrun, paused: !!closedToday \}\)\}/);
  assert.doesNotMatch(mp, /` · Late by \$\{formatDuration\(t\.overrunMinutes\)\}`/);
});
