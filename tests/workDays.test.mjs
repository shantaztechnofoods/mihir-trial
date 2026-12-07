// Working-day overrides + admin off-day reminders (owner decision 6 Dec 2026).
// Timers count the full 24 h of every WORKING day; Tuesday and holidays are
// skipped unless an admin marked that date a working day. Run in a non-IST
// zone on purpose: the calendar must not depend on the device's clock zone.
process.env.TZ = "America/New_York";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const L = await import("../src/utils/handoverLogic.js");
const W = await import("../src/utils/workDays.js");
const { readDepartmentHeads } = await import("../src/utils/departmentHeads.js");
const { normalizeCalendar, isClosedDay, dayStatus, workingMinutesBetween, addWorkingMinutes, computeOverrun,
        isHoldOverdue, machineDeptTimer, readDeptWorkflowSettings, setWorkCalendar, computeElapsedMinutes, formatDuration } = L;

const ist = (s) => Date.parse(s + "+05:30");
// Week of 7 Dec 2026: Mon 7, Tue 8 (weekly off), Wed 9, Thu 10, Fri 11.
const base = { weekly_off_days: [2], holidays: [{ date: "2026-12-10", name: "Factory day" }] };
const cal = normalizeCalendar(base);
const calTueWorked = normalizeCalendar({ ...base, working_days: ["2026-12-08"] });
const calHolWorked = normalizeCalendar({ ...base, working_days: ["2026-12-10"] });

test("override wins over the weekly Tuesday rule and over the holiday list", () => {
  assert.equal(isClosedDay(ist("2026-12-08T10:00:00"), cal), true);
  assert.equal(isClosedDay(ist("2026-12-08T10:00:00"), calTueWorked), false);
  assert.equal(dayStatus(ist("2026-12-08T10:00:00"), calTueWorked), "working");
  assert.equal(isClosedDay(ist("2026-12-10T10:00:00"), cal), true);
  assert.equal(isClosedDay(ist("2026-12-10T10:00:00"), calHolWorked), false);
  assert.equal(dayStatus(ist("2026-12-07T10:00:00"), cal), "");          // Monday open
  assert.equal(dayStatus(ist("2026-12-10T10:00:00"), cal), "holiday");
});

test("IST day edges hold in a US time zone: Tue 00:00 IST is closed, Mon 23:59 IST is open", () => {
  assert.equal(isClosedDay(ist("2026-12-08T00:00:00"), cal), true);
  assert.equal(isClosedDay(ist("2026-12-07T23:59:00"), cal), false);
  assert.equal(isClosedDay(ist("2026-12-08T23:59:00"), cal), true);
  assert.equal(isClosedDay(ist("2026-12-09T00:00:00"), cal), false);
});

test("working minutes across midnight and Tuesday: full 24 h of working days only", () => {
  // Mon 22:00 → Wed 02:00 = 28 h wall clock; Tuesday skipped → 2 h + 2 h = 4 h
  assert.equal(workingMinutesBetween(ist("2026-12-07T22:00:00"), ist("2026-12-09T02:00:00"), cal), 4 * 60);
  // Same span with Tuesday marked worked → all 28 h count
  assert.equal(workingMinutesBetween(ist("2026-12-07T22:00:00"), ist("2026-12-09T02:00:00"), calTueWorked), 28 * 60);
  // Across a plain midnight (Wed → Thu holiday → Fri): Wed 20:00 → Fri 04:00 = 4 h + 4 h
  assert.equal(workingMinutesBetween(ist("2026-12-09T20:00:00"), ist("2026-12-11T04:00:00"), cal), 8 * 60);
  assert.equal(workingMinutesBetween(ist("2026-12-09T20:00:00"), ist("2026-12-11T04:00:00"), calHolWorked), 32 * 60);
});

test("deadlines skip off days and stop skipping a day marked working", () => {
  const start = ist("2026-12-07T12:00:00");                 // Mon noon, 1 working day
  assert.equal(addWorkingMinutes(start, 24 * 60, cal), ist("2026-12-09T12:00:00"));          // Tue skipped
  assert.equal(addWorkingMinutes(start, 24 * 60, calTueWorked), ist("2026-12-08T12:00:00")); // Tue counts
  // Mon noon + 2 days: Tue off, Wed 24 h, Thu holiday → Fri 12:00
  assert.equal(addWorkingMinutes(start, 2 * 24 * 60, cal), ist("2026-12-11T12:00:00"));
  const r = computeOverrun(new Date(start).toISOString(), 24 * 60, ist("2026-12-08T18:00:00"), calTueWorked);
  assert.equal(r.isOverrun, true);
  assert.equal(r.overrunMinutes, 6 * 60);
});

test("acceptance window and department timer follow the override", () => {
  const sent = new Date(ist("2026-12-07T23:00:00")).toISOString();   // Mon 23:00, 2 h window
  assert.equal(isHoldOverdue(sent, 120, ist("2026-12-08T15:00:00"), cal), false);
  assert.equal(isHoldOverdue(sent, 120, ist("2026-12-08T15:00:00"), calTueWorked), true);
  const m = { departmentEnteredAt: new Date(ist("2026-12-07T09:00:00")).toISOString(), currentDepartment: "Assembly" };
  const off = machineDeptTimer(m, 24 * 60, ist("2026-12-09T09:00:00"), cal);
  const on  = machineDeptTimer(m, 24 * 60, ist("2026-12-09T09:00:00"), calTueWorked);
  assert.equal(off.actualMinutes, 24 * 60);
  assert.equal(on.actualMinutes, 48 * 60);
});

test("settings: working days ride in departmentHeads.workCalendar; heads stay readable", () => {
  const settings = { department_workflow: base, departmentHeads: { Assembly: { userId: null, name: "Ram" } } };
  const heads = W.setWorkingDay(settings, "2026-12-08", true);
  assert.equal(heads.Assembly.name, "Ram");
  assert.deepEqual(heads.workCalendar.working_days, ["2026-12-08"]);
  const s2 = { ...settings, departmentHeads: heads };
  assert.deepEqual(readDeptWorkflowSettings(s2).working_days, ["2026-12-08"]);
  assert.deepEqual(Object.keys(readDepartmentHeads(s2)), ["Assembly"]);       // not a department
  // Global calendar follows settings (what App's useEffect does).
  setWorkCalendar(readDeptWorkflowSettings(s2));
  assert.equal(computeElapsedMinutes(new Date(ist("2026-12-07T22:00:00")).toISOString(), ist("2026-12-09T02:00:00")), 28 * 60);
  setWorkCalendar(null);
  // Switching off removes it; the heads save keeps the list.
  assert.deepEqual(W.setWorkingDay(s2, "2026-12-08", false).workCalendar.working_days, []);
  assert.deepEqual(W.keepWorkCalendar({ Trial: { userId: null, name: "Sonu" } }, s2).workCalendar.working_days, ["2026-12-08"]);
  assert.throws(() => W.setWorkingDay(s2, "bad", true));
  assert.deepEqual(normalizeCalendar({ working_days: ["2026-12-08", "2026-12-08", "x"] }).working_days, ["2026-12-08"]);
});

test("Settings list: upcoming off days with their Working day state", () => {
  const rows = W.upcomingOffDays(ist("2026-12-06T10:00:00"), calTueWorked, 14);
  assert.deepEqual(rows.map((r) => [r.date, r.reason, r.working]), [
    ["2026-12-08", "weekly", true], ["2026-12-10", "holiday", false], ["2026-12-15", "weekly", false],
  ]);
  assert.equal(rows[0].label, "Tue 8 Dec");
  assert.equal(rows[1].name, "Factory day");
});

test("bell: 2 days before, 1 day before and on the day; gone once marked working", () => {
  const at = (d) => W.workDayReminders(ist(`${d}T10:00:00`), cal).filter((r) => r.kind === "upcoming").map((r) => [r.date, r.daysAway]);
  assert.deepEqual(at("2026-12-06"), [["2026-12-08", 2]]);
  assert.deepEqual(at("2026-12-07"), [["2026-12-08", 1]]);
  assert.deepEqual(at("2026-12-08"), [["2026-12-08", 0], ["2026-12-10", 2]]);
  assert.deepEqual(at("2026-12-05"), []);
  assert.deepEqual(W.workDayReminders(ist("2026-12-06T10:00:00"), calTueWorked), []);
  const t = W.reminderText({ kind: "upcoming", date: "2026-12-08", label: "Tue 8 Dec", daysAway: 2, reason: "weekly", name: "" });
  assert.equal(t.title, "Tue 8 Dec is a weekly off day — tap to make it a working day");
  assert.match(t.desc, /^In 2 days · weekly off/);
});

test("bell: after an off day with machine work, ask 'Was it a working day?'", () => {
  const worked = W.activityDates([{ sentAt: new Date(ist("2026-12-08T11:00:00")).toISOString() }, { acceptedAt: "garbage" }]);
  assert.ok(worked.has("2026-12-08"));
  const past = W.workDayReminders(ist("2026-12-09T10:00:00"), cal, worked).filter((r) => r.kind === "past");
  assert.deepEqual(past.map((r) => r.date), ["2026-12-08"]);
  assert.equal(W.reminderText(past[0]).title, "Was Tue 8 Dec a working day?");
  assert.deepEqual(W.workDayReminders(ist("2026-12-09T10:00:00"), cal, new Set()).filter((r) => r.kind === "past"), []);
  assert.deepEqual(W.workDayReminders(ist("2026-12-09T10:00:00"), calTueWorked, worked).filter((r) => r.kind === "past"), []);
  assert.equal(W.reminderId(past[0]), "workday-past-2026-12-08");
});

test("only Super Admin and Admin with configDept may change working days", () => {
  const yes = () => true, no = () => false;
  assert.equal(W.canEditWorkDays({ role: "super_admin" }, yes), true);
  assert.equal(W.canEditWorkDays({ role: "Admin" }, yes), true);
  assert.equal(W.canEditWorkDays({ role: "Admin" }, no), false);
  for (const role of ["Production", "Production Head", "dept_staff", "Store Manager", "no_access"]) assert.equal(W.canEditWorkDays({ role }, yes), false, role);
  assert.equal(W.canEditWorkDays(null, yes), false);
});

test("dismissed reminders persist per user and survive a broken storage", () => {
  const mem = {}; const st = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  W.writeWorkDayDismissed("u1", ["workday-upcoming-2026-12-08"], st);
  assert.ok(W.readWorkDayDismissed("u1", st).has("workday-upcoming-2026-12-08"));
  assert.equal(W.readWorkDayDismissed("u2", st).size, 0);
  const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(W.readWorkDayDismissed("u1", bad).size, 0);
  assert.doesNotThrow(() => W.writeWorkDayDismissed("u1", ["x"], bad));
});

test("time in a department: days and hours from 1 day up, short form below", () => {
  assert.equal(formatDuration(2 * 1440 + 5 * 60 + 12), "2 days 5 h");
  assert.equal(formatDuration(1440), "1 day");
  assert.equal(formatDuration(320), "5h 20m");          // under a day: existing short form
  assert.equal(formatDuration(100), "1h 40m");
});

test("fast: 300 machine timers over a 90-day span with overrides stay well under a frame budget", () => {
  const c = normalizeCalendar({ ...base, working_days: ["2026-12-08", "2026-12-15"] });
  const s = ist("2026-09-01T09:00:00"), e = ist("2026-12-01T09:00:00");
  const batch = () => { const t0 = performance.now(); for (let i = 0; i < 300; i++) workingMinutesBetween(s + i * 60000, e, c); return performance.now() - t0; };
  // Warm up once (JIT), then take the best of 5 full batches against the same 250 ms limit:
  // a busy CI box slows single runs, but a real slowdown in the code slows every run.
  batch();
  const runs = Array.from({ length: 5 }, batch);
  const best = Math.min(...runs);
  assert.ok(best < 250, `best of 5 took ${best.toFixed(1)} ms (runs: ${runs.map((r) => r.toFixed(1)).join(", ")})`);
});

test("app wiring: bell reminder, confirm sheet, audit, Settings toggle (source checks)", () => {
  const app = fs.readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /const handleSetWorkingDay = async \(date, on, source = "settings"\)/);
  assert.match(app, /saveSettingsKeys\(next, \[\{ key: "departmentHeads", value: heads \}\]\)/);
  assert.match(app, /type: "work_day_override_set"/);
  assert.match(app, /canEditWorkDays\(currentUser, authCanDo\)/);
  assert.match(app, /<WorkDaySheet reminder=\{workDaySheet\}/);
  const settings = fs.readFileSync(new URL("../src/modules/settings/SettingsPage.jsx", import.meta.url), "utf8");
  assert.match(settings, /role="switch" aria-checked=\{r\.working\}/);
  assert.match(settings, /keepWorkCalendar\(heads, initialSettings\)/);
  const panel = fs.readFileSync(new URL("../src/app/layout/NotificationPanel.jsx", import.meta.url), "utf8");
  assert.match(panel, /typeof n\.onOpen === "function"/);
  const sheet = fs.readFileSync(new URL("../src/app/layout/WorkDaySheet.jsx", import.meta.url), "utf8");
  assert.match(sheet, /Make working day/); assert.match(sheet, /Keep holiday/);
});
