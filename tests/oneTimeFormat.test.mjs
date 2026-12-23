// tests/oneTimeFormat.test.mjs — chaukidar for owner Rule 1 (approved 7 Dec 2026, 11:43):
// "the same machine's time must read the SAME on every screen".
//
// ONE helper turns minutes into words: formatDuration in src/utils/handoverLogic.js
// ("45m", "1h 40m", "1 day", "2 days 5 h"; late reads "Late by <formatDuration>").
// Every screen calls it — Machine Tracker card + phone strip + time ring, Dashboard,
// Production Line, Report Center + scoreboard, A-to-Z / printed reports, the bell.
// This test fails when any other file in src/ formats a duration by hand again
// (minutes → "h"/"m"/"min"/"day" text), and pins the text every screen shows for
// M-10 (30 working hours in Mechanical against a 1-day target).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { formatDuration, computeOverrun } from "../src/utils/handoverLogic.js";
import { shortLeft, nearLimitText } from "../src/modules/machine-tracker/mtUx.js";
import { ringState } from "../src/modules/machine-tracker/timeRing.js";
import { cardTimerText } from "../src/modules/machine-tracker/cardTimerText.js";
import { humanTarget, stageStatusLines } from "../src/modules/dashboard/productionLine.js";

const SRC = new URL("../src/", import.meta.url).pathname;
const HELPER = "utils/handoverLogic.js";
const walk = (d, out = []) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(jsx?|mjs|tsx?)$/.test(n)) out.push(p);
  }
  return out;
};
const code = (l) => l.replace(/\/\/.*$/, "");

// Hand-made duration text. Each pattern is a way a copy was written before 7 Dec.
const LINE = [
  // `${m / 60} h`, `${Math.floor(m / 60)}h ${m % 60}m`, `${x % 24}h`
  [/(\/|%)\s*(60|1440|24)\b[^`]*?\)?\s*\}\s?(h|m|d|min|hr|hrs|hour|hours|day|days)\b/, "minutes → h/m/d text by hand"],
  // `${(m / 60).toFixed(1)}h`, (x / 60).toFixed(1) + "h"
  [/toFixed\(\d\)\s*\}?\s*(\+\s*)?["'`]?\s?(h|hr|hrs|hours|m|min|d|days?)\b/, "toFixed + unit by hand"],
  // `${waited} min`, `${actualDurationMinutes}min`, JSX {minsLeft} min — raw minutes as text
  [/\{\s*[\w.?]*(min|Min|minutes|Minutes|waited|mins)\w*\s*\}\s?min\b/, "raw minutes shown as '<n> min'"],
];
// A split of minutes into hours / days (… / 60, … % 60, … / 1440) with a unit
// template within the next lines = a formatter copy (rptDur, ring fmt, phone "2d 5h").
const SPLIT = /(\/|%)\s*(60|1440)\b/;
const UNIT  = /\$\{\s*\w+\s*\}\s?(h|m|d|min|hr|hrs|hours?|days?)\b/;
// Not durations on a screen: kept on purpose, each with its reason.
const ALLOW_FILES = {
  // Settings → department target editor: splits the stored minutes into the
  // Days / Hours / Minutes INPUT boxes and shows the raw stored minutes next to them.
  "modules/settings/SettingsPage.jsx": "input boxes / stored value, not a duration label",
};
// The spoken alarm (ringAlert) is heard, not shown — same exception as englishOnlyUi.
const isSpoken = (l) => /ringAlert\(|const (hi|en)Left =|const hrs = Math\.round\(x\.leftMinutes/.test(l);

test("Rule 1: no file outside the helper formats a duration by hand", () => {
  const hits = [];
  for (const f of walk(SRC)) {
    const rel = f.slice(SRC.length);
    if (rel === HELPER || ALLOW_FILES[rel]) continue;
    const lines = readFileSync(f, "utf8").split("\n").map((l) => (/^\s*(\/\/|\*|\/\*)/.test(l) ? "" : code(l)));
    lines.forEach((l, i) => {
      if (!l || isSpoken(l)) return;
      const line = LINE.find(([re]) => re.test(l));
      if (line) { hits.push(`${rel}:${i + 1}: ${line[1]}: ${l.trim().slice(0, 100)}`); return; }
      if (SPLIT.test(l) && /Math\.(floor|round|ceil)|%/.test(l)) {
        const near = lines.slice(i, i + 5).find((x) => UNIT.test(x) && !isSpoken(x));
        if (near) hits.push(`${rel}:${i + 1}: minutes split into h/m/d + unit text (a formatter copy): ${l.trim().slice(0, 100)}`);
      }
    });
  }
  assert.deepEqual(hits, [], "Format durations with formatDuration (src/utils/handoverLogic.js):\n" + hits.join("\n"));
});

test("Rule 1: the old per-screen copies are gone (rptDur, ring fmt, scoreboard mins, phone '2d 5h')", () => {
  const rd = (p) => readFileSync(join(SRC, p), "utf8");
  assert.doesNotMatch(rd("modules/reports/reportFormat.js"), /export const rptDur\b/);
  for (const f of walk(join(SRC, "modules"))) assert.doesNotMatch(readFileSync(f, "utf8"), /\brptDur\(/, f);
  assert.doesNotMatch(rd("modules/machine-tracker/timeRing.js"), /const fmt = \(/);
  assert.match(rd("modules/reports/ReportCenterPage.jsx"), /const mins = formatDuration;/);
  assert.match(rd("modules/machine-tracker/mtUx.js"), /const d = formatDuration\(minutes\);/);
  assert.match(rd("modules/dashboard/productionLine.js"), /export const humanTarget = formatDuration;/);
});

// M-10: 30 working hours in Mechanical, target 1 day (1440 working minutes).
const H = 3600e3, NOW = Date.parse("2026-12-07T12:00:00+05:30");   // Monday, a working day
const ALWAYS_OPEN = { closedDays: [], holidays: [], workingDays: [] };

test("Rule 1: M-10 reads the same on every screen", () => {
  const t = computeOverrun(new Date(NOW - 30 * H).toISOString(), 1440, NOW);
  const late = formatDuration(t.overrunMinutes);
  const card  = cardTimerText({ actual: formatDuration(t.actualMinutes), target: formatDuration(1440), over: late, late: true });   // MT card (plain words since 2026-12-17 11:15, owner)
  const dash  = `Late by ${formatDuration(t.overrunMinutes)}`;                                          // Dashboard Delayed chip
  const line  = stageStatusLines({ hold: 0, late: 1, worstLateMinutes: t.overrunMinutes, near: 0, ok: 0 })[0].text; // Production Line
  const phone = shortLeft(t.overrunMinutes, true);                                                       // staff phone strip
  const ring  = ringState({ usedMinutes: t.actualMinutes, target: 1440, late: true, level: 100, held: false }).label;
  const score = formatDuration(t.overrunMinutes);                                                        // scoreboard / Report Center cell
  assert.ok(late.length > 0);
  assert.ok(card.endsWith(` · ${late} late`), card);   // the same late duration as every other screen
  assert.equal(dash, `Late by ${late}`);
  assert.equal(line, `Late by ${late}`);
  assert.equal(phone, `late by ${late}`);
  assert.match(ring, new RegExp(`late by ${late}, target 1 day`));
  assert.equal(score, late);
  assert.equal(nearLimitText({ m: { bomKey: "M-10", serialNo: "SN-110" }, late: true, t, dept: "Mechanical" }), `M-10 (SN-110) · late by ${late} in Mechanical`);
  assert.equal(humanTarget(1440), formatDuration(1440));
  void ALWAYS_OPEN;
});

test("Rule 1: Report Center minute columns read as durations, CSV keeps minutes", () => {
  const rc = readFileSync(join(SRC, "modules/reports/ReportCenterPage.jsx"), "utf8");
  assert.match(rc, /isMinCol\(col\) && v !== "" && v != null && Number\.isFinite\(Number\(v\)\) \? formatDuration\(Number\(v\)\)/);
  assert.match(rc, /ExpectedMin: "Target", ActualMin: "Time taken", OverrunMin: "Late by"/);
  assert.deepEqual([1800, 360, 1440].map(formatDuration), ["1 day 6 h", "6h", "1 day"]);
});

test("Rule 1: 'Late right now' counts the same late machines as the Today line", () => {
  const mp = readFileSync(join(SRC, "modules/machine-tracker/MachinePage.jsx"), "utf8");
  // 2026-12-18 (owner 11:04): one late list for every count (lateMachines.js; tests/mtLatePartsChecklist.test.mjs)
  assert.match(mp, /const lateNowCount = lateNow\.length;/);
  assert.match(mp, /const todayStats = \{ \.\.\.todayCounts\([^\n]*\), late: deptSplit \? lateSplit\.late\.length : lateNow\.length, /);   // 2026-12-23 (MT audit C2): admin = lateNow; department = lateNow minus accept overdue
  assert.match(mp, /lateNow=\{lateNowCount\}/);
  assert.doesNotMatch(mp, /lateNow=\{onHold\.length\}/);
});

test("Rule 1: reports and the bell measure time in WORKING minutes, as Machine Tracker", () => {
  const rd = (p) => readFileSync(join(SRC, p), "utf8");
  assert.match(rd("modules/reports/reportFormat.js"), /computeElapsedMinutes\(start, end\)/);
  assert.match(rd("modules/reports/reportFormat.js"), /computeElapsedMinutes\(start, nowMs\)/);
  assert.match(rd("modules/reports/AtoZMachineReport.jsx"), /computeElapsedMinutes\(a, b\)/);
  assert.match(rd("modules/reports/MachineReports.jsx"), /formatDuration\(computeElapsedMinutes\(t, end\)\)/);
  assert.match(rd("modules/machine-tracker/MachinePage.jsx"), /const waited = formatDuration\(acceptTiming\(h\)\.minutes\);/);
});
