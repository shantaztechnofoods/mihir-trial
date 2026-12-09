// tests/lateByWording.test.mjs — regression-hunt 06, items B3 + B4 (2026-12-07).
// B3: the Dashboard Delayed list and the Production Line say "Late by <dur>",
//     the same words and the same formatter (formatDuration) as the Machine
//     Tracker admin card (PR #482). Never "DELAYED 3h" or bare "Late 3h".
// B4: the off-day bell text says "weekly off" for the weekly Tuesday and
//     "holiday" only for a real (admin-added) holiday.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatDuration } from "../src/utils/handoverLogic.js";
import { stageStatusLines } from "../src/modules/dashboard/productionLine.js";
import { reminderText, workDayReminders } from "../src/utils/workDays.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("B3: Dashboard Delayed list chip says 'Late by <dur>', never 'DELAYED'", () => {
  const dash = src("src/modules/dashboard/DashboardPage.jsx");
  assert.doesNotMatch(dash, /DELAYED \{formatDuration/);
  assert.match(dash, /Late by \{formatDuration\(t\.overrunMinutes\)\}/);
});

test("B3: Production Line late words say 'Late by <dur>' (same formatter)", () => {
  const line = src("src/modules/dashboard/productionLine.js");
  const panel = src("src/modules/dashboard/ProductionLinePanel.jsx");
  assert.match(line, /`Late by \$\{formatDuration\(t\.overrunMinutes\)\}`/);
  // 2026-12-09 (owner 11:46 IST): the Needs attention list (its own `Late by ${formatDuration(a.overMinutes)}`) is removed.
  // The panel's late words now come only from productionLine.js (`it.text` on the machine cards, the stage words above).
  assert.doesNotMatch(panel, /data-needs-attention/);
  assert.match(panel, /state === "late" \|\| state === "hold" \? it\.text/);
  for (const s of [line, panel]) assert.doesNotMatch(s, /`Late \$\{/);
  const one = stageStatusLines({ hold: 0, late: 1, worstLateMinutes: 180, near: 0, ok: 0 });
  assert.deepEqual(one.map((l) => l.text), [`Late by ${formatDuration(180)}`]);
  assert.equal(one[0].text, "Late by 3h");
  const many = stageStatusLines({ hold: 0, late: 2, worstLateMinutes: 1500, near: 0, ok: 0 });
  assert.equal(many[0].text, "2 late · up to 1 day 1 h");
});

// Week of 7 Dec 2026: Tue 8 Dec is the weekly off.
const NOW = Date.parse("2026-12-06T06:30:00Z"); // Sun 6 Dec, noon IST

test("B4: a weekly Tuesday off says 'weekly off', not 'holiday'", () => {
  const rows = workDayReminders(NOW, { holidays: [], working_days: [] });
  const tue = rows.find((r) => r.date === "2026-12-08");
  assert.ok(tue, "Tuesday reminder present");
  const t = reminderText(tue);
  assert.equal(t.title, "Tue 8 Dec is a weekly off day — tap to make it a working day");
  assert.doesNotMatch(t.title, /holiday/);
});

test("B4: a real holiday still says 'holiday'", () => {
  const rows = workDayReminders(NOW, { holidays: [{ date: "2026-12-07", name: "Festival" }], working_days: [] });
  const t = reminderText(rows.find((r) => r.date === "2026-12-07"));
  assert.equal(t.title, "Mon 7 Dec is a holiday — tap to make it a working day");
  assert.match(t.desc, /Festival/);
});

test("B4: WorkDaySheet words follow the reason (weekly off vs holiday)", () => {
  const sheet = src("src/app/layout/WorkDaySheet.jsx");
  assert.match(sheet, /offDayWord/);
  assert.doesNotMatch(sheet, /`\$\{reminder\.label\} is a holiday`/);
  assert.match(sheet, /Keep holiday/); assert.match(sheet, /Keep weekly off/);
});
