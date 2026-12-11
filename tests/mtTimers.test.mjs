// 2026-12-06 — Machine Tracker timer fixes: rack-release clock start, time on
// hold excluded from the department timer, deadline popup (all machines, no
// on-hold, no duplicate with the strip), My work "late" without on-hold, and
// IST-fixed working calendar.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const L = await import("../src/utils/handoverLogic.js");
const U = await import("../src/modules/machine-tracker/mtUx.js");
const D = await import("../src/stores/localDate.js");
const { handoverClockStart, isHoldOverdue, heldMinutes, holdIntervals, holdPausedMinutes, machineDeptTimer,
        computeOverrun, normalizeCalendar, isClosedDay, workingMinutesBetween, localDateKey } = L;

const ist = (s) => Date.parse(s + "+05:30");
const iso = (ms) => new Date(ms).toISOString();
const noOff = normalizeCalendar({ weekly_off_days: [] });   // no closed days: plain arithmetic
const H = 60 * 60 * 1000;

// ── 1. Acceptance clock start ─────────────────────────────────────────────
test("handoverClockStart: releasedAt wins, sentAt otherwise, null while waiting on the rack", () => {
  assert.equal(handoverClockStart(null), null);
  assert.equal(handoverClockStart({ sentAt: "S" }), "S");
  assert.equal(handoverClockStart({ sentAt: "S", releasedAt: "R", releaseRequired: true }), "R");
  assert.equal(handoverClockStart({ sentAt: "S", releaseRequired: true, releasedAt: null }), null);
  assert.equal(handoverClockStart({ sentAt: "S", releaseRequired: false, releasedAt: null }), "S");
});

test("a rack machine is not late the moment it is released", () => {
  const now = ist("2026-11-02T12:00:00"); // Monday
  const h = { status: "pending", releaseRequired: true, sentAt: iso(now - 30 * H), releasedAt: iso(now - 60_000), acceptTimeoutMinutes: 120 };
  assert.equal(isHoldOverdue(h.sentAt, 120, now, noOff), true, "old behaviour (from sentAt) was late");
  assert.equal(isHoldOverdue(handoverClockStart(h), 120, now, noOff), false);
  assert.equal(isHoldOverdue(h, 120, now, noOff), false, "object form uses the clock start");
  assert.equal(heldMinutes(h, 120, now, noOff), 0);
  // three hours after the release it IS late, by 60 min
  const later = now + 3 * H;
  assert.equal(isHoldOverdue(h, 120, later, noOff), true);
  assert.equal(heldMinutes(h, 120, later, noOff), 61);
  // still on the rack: no clock at all
  assert.equal(isHoldOverdue({ ...h, releasedAt: null }, 120, later, noOff), false);
});

test("every acceptance-window call site uses handoverClockStart (no raw sentAt)", () => {
  const files = ["src/modules/machine-tracker/MachinePage.jsx", "src/modules/machine-tracker/handlers.js", "src/app/App.jsx",
    "src/modules/dashboard/productionLine.js", "src/modules/dashboard/DashboardPage.jsx", "src/modules/reports/ReportCenterPage.jsx", "src/modules/reports/reportFormat.js"];
  for (const f of files) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /(isHoldOverdue|heldMinutes)\((h|handover)\.sentAt,/, f);
  }
});

// ── 2. Hold time excluded ─────────────────────────────────────────────────
test("holdIntervals: history hold/release pairs + live holdAt, clipped and merged", () => {
  const t0 = ist("2026-11-02T08:00:00");
  const m = {
    holdActive: true, holdAt: iso(t0 + 6 * H),
    history: [
      { note: "Put ON HOLD by A: x", at: iso(t0 - 2 * H), kind: "hold" },          // before entry → clipped
      { note: "Released from ON HOLD by A", at: iso(t0 + 1 * H), kind: "hold_released" },
      { note: "Put ON HOLD by A: y", at: iso(t0 + 2 * H) },                        // kind from note text
      { note: "Released from ON HOLD by A", at: iso(t0 + 3 * H) },
      { note: "Put ON HOLD by A: z", date: "2 Nov 2026" },                          // no time → skipped
      { note: "Put ON HOLD by B: now", at: iso(t0 + 6 * H), kind: "hold" },
    ],
  };
  assert.deepEqual(holdIntervals(m, t0, t0 + 8 * H), [[t0, t0 + H], [t0 + 2 * H, t0 + 3 * H], [t0 + 6 * H, t0 + 8 * H]]);
  assert.equal(holdPausedMinutes(m, t0, t0 + 8 * H, noOff), 4 * 60);
  assert.deepEqual(holdIntervals(null, t0, t0 + H), []);
  assert.deepEqual(holdIntervals({ holdActive: false, history: [{ kind: "hold", at: iso(t0) }] }, t0, t0 + H), [], "dangling hold without release is ignored");
});

test("machineDeptTimer: time on hold does not count toward the timer, the late status or the overrun", () => {
  const t0 = ist("2026-11-02T08:00:00");
  const base = { departmentEnteredAt: iso(t0), history: [
    { kind: "hold", at: iso(t0 + 2 * H) }, { kind: "hold_released", at: iso(t0 + 7 * H) }] };
  const now = t0 + 10 * H;
  assert.equal(computeOverrun(base.departmentEnteredAt, 8 * 60, now, noOff).isOverrun, true, "old: 10h > 8h");
  const r = machineDeptTimer(base, 8 * 60, now, noOff);
  assert.equal(r.actualMinutes, 5 * 60);
  assert.equal(r.pausedMinutes, 5 * 60);
  assert.equal(r.isOverrun, false);
  assert.equal(r.overrunMinutes, 0);
  assert.equal(r.deadlineMs, t0 + 13 * H, "deadline moves out by the paused time");
  // no hold → identical to computeOverrun
  const plain = { departmentEnteredAt: iso(t0) };
  const a = machineDeptTimer(plain, 8 * 60, now, noOff), b = computeOverrun(plain.departmentEnteredAt, 8 * 60, now, noOff);
  assert.deepEqual({ ...a, pausedMinutes: undefined }, { ...b, pausedMinutes: undefined });
  assert.equal(a.pausedMinutes, 0);
  assert.equal(machineDeptTimer({}, 60, now, noOff).actualMinutes, 0);
});

test("a hold set before go-live (no time on its line) keeps its paused time after release via holdFrom", () => {
  const t0 = ist("2026-11-02T08:00:00");
  const onHold = { departmentEnteredAt: iso(t0), holdActive: true, holdAt: iso(t0 + 2 * H),
    history: [{ note: "Put ON HOLD by A: old", date: "2 Nov 2026" }] };
  assert.equal(machineDeptTimer(onHold, 8 * 60, t0 + 9 * H, noOff).actualMinutes, 120, "frozen while on hold");
  const released = { departmentEnteredAt: iso(t0), holdActive: false, holdAt: null,
    history: [...onHold.history, { note: "Released from ON HOLD by A", at: iso(t0 + 9 * H), kind: "hold_released", holdFrom: iso(t0 + 2 * H) }] };
  const r = machineDeptTimer(released, 8 * 60, t0 + 9 * H, noOff);
  assert.equal(r.actualMinutes, 120, "no jump after release");
  assert.equal(r.isOverrun, false);
  assert.equal(machineDeptTimer(released, 8 * 60, t0 + 10 * H, noOff).actualMinutes, 180, "runs again after release");
  // a timed hold line wins; holdFrom on the release is then not double-counted
  const both = { departmentEnteredAt: iso(t0), history: [{ kind: "hold", at: iso(t0 + 2 * H) },
    { kind: "hold_released", at: iso(t0 + 9 * H), holdFrom: iso(t0 + 2 * H) }] };
  assert.equal(holdPausedMinutes(both, t0, t0 + 10 * H, noOff), 7 * 60);
  const h = readFileSync(new URL("../src/modules/machine-tracker/handlers.js", import.meta.url), "utf8");
  assert.match(h, /\.\.\.\(!hold && m\.holdAt \? \{ holdFrom: m\.holdAt \} : \{\}\)/);
});

test("Reports: accepted rack hand-overs are timed from the release, not from sentAt", () => {
  const src = readFileSync(new URL("../src/modules/reports/ReportCenterPage.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /Date\.parse\(h\.sentAt\)/);
  // 2026-12-06 (review #4) — the three places now use acceptTiming(h), which
  // starts at handoverClockStart(h) (release on a rack hop) and counts working
  // minutes; tests/reviewAcceptPath.test.mjs checks its rack-hop behaviour.
  assert.equal((src.match(/acceptTiming\(h[,)]/g) || []).length, 3);
  assert.doesNotMatch(src, /Date\.parse\(handoverClockStart\(h\) \|\| h\.sentAt\)/);
});

test("machineDeptTimer: on hold right now → frozen at holdAt", () => {
  const t0 = ist("2026-11-02T08:00:00");
  const m = { departmentEnteredAt: iso(t0), holdActive: true, holdAt: iso(t0 + 3 * H) };
  for (const later of [t0 + 3 * H, t0 + 5 * H, t0 + 20 * H]) {
    assert.equal(machineDeptTimer(m, 8 * 60, later, noOff).actualMinutes, 180);
  }
  assert.equal(machineDeptTimer(m, 2 * 60, t0 + 20 * H, noOff).overrunMinutes, 60, "overrun frozen too");
});

test("hold handler stamps `at` and `kind` on the history entry; timers use machineDeptTimer", () => {
  const h = readFileSync(new URL("../src/modules/machine-tracker/handlers.js", import.meta.url), "utf8");
  assert.match(h, /note, at: now, kind: hold \? "hold" : "hold_released",/);
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /m\.departmentEnteredAt \? machineDeptTimer\(m, target, nowTick\) : null/);       // deptTimerOf
  assert.match(page, /machineDeptTimer\(machine, expectedMin, nowTick\)/);                              // Finish & Transfer modal
  assert.match(page, /machineDeptTimer\(\n\s*machine, expectedDurationMinutes, nowTick/);               // Finish & Transfer submit
  const line = readFileSync(new URL("../src/modules/dashboard/productionLine.js", import.meta.url), "utf8");
  assert.match(line, /const t = machineDeptTimer\(m, target, now\);/);
  // Dashboard Delayed rule moved to dashboardStats.js (PR #417); same check, new file.
  const dash = readFileSync(new URL("../src/modules/dashboard/dashboardStats.js", import.meta.url), "utf8");
  assert.match(dash, /return machineDeptTimer\(m, target, now\)\.isOverrun;/);
  // 2026-12-11 (owner, J3) — accept overdue now leaves out the machine's ON HOLD time.
  assert.match(dash, /isAcceptOverdue\(h, machines\.find\(\(m\) => String\(m\.id\) === String\(h\.machineId\)\) \|\| null, now\)/);
});

// ── 3. Deadline popup ─────────────────────────────────────────────────────
const row = (id, level, extra = {}) => ({ m: { id, departmentEnteredAt: "E", bomKey: `B${id}`, ...extra }, dept: "Assembly", level, t: { overrunMinutes: 5 }, leftMinutes: 10 });
test("deadlineAlertPlan: all machines, late first, skips on-hold and already-fired", () => {
  const rows = [row(1, 80), row(2, 100), row(3, 100, { holdActive: true }), row(4, 80)];
  const p = U.deadlineAlertPlan(rows, [U.deadlineAlertKey(rows[3])], []);
  assert.deepEqual(p.markFired, ["1|Assembly|E|80", "2|Assembly|E|100"]);
  assert.equal(p.alert.count, 2);
  assert.equal(p.alert.lateCount, 1);
  assert.equal(p.alert.first.m.id, 2);
  assert.equal(U.deadlineAlertText(p.alert), "⏰ 2 machines need attention — 1 late, 1 near the time limit");
  assert.equal(U.deadlineAlertText({ count: 3, lateCount: 0 }), "⏳ 3 machines need attention — 3 near the time limit");
});
test("deadlineAlertPlan: a near-limit machine the strip is showing gets no popup, but is marked alerted", () => {
  const rows = [row(1, 80), row(2, 80)];
  const p = U.deadlineAlertPlan(rows, new Set(), [U.nearLimitKey(rows[0].m, "Assembly"), U.nearLimitKey(rows[1].m, "Assembly")]);
  assert.equal(p.alert, null);
  assert.equal(p.markFired.length, 2);
  const q = U.deadlineAlertPlan(rows, new Set(), [U.nearLimitKey(rows[0].m, "Assembly")]);
  assert.equal(q.alert.count, 1);
  assert.equal(q.alert.first.m.id, 2);
  assert.deepEqual(U.deadlineAlertPlan([], [], []), { markFired: [], alert: null });
});
test("deadlineAlertPlan: the step to LATE alarms even while the strip shows the machine", () => {
  const near = row(1, 80), late = row(1, 100);
  const strip = [U.nearLimitKey(near.m, "Assembly")];
  const first = U.deadlineAlertPlan([near], [], strip);
  assert.equal(first.alert, null, "near-limit: the strip is enough");
  const next = U.deadlineAlertPlan([late], first.markFired, strip);
  assert.equal(next.alert.count, 1);
  assert.equal(next.alert.lateCount, 1);
  assert.deepEqual(next.markFired, ["1|Assembly|E|100"]);
  assert.equal(U.deadlineAlertPlan([late], [...first.markFired, ...next.markFired], strip).alert, null, "only once");
});
test("MachinePage deadlineWatch skips on-hold machines and uses the plan", () => {
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /\.filter\(\(x\) => x\.level > 0 && !x\.m\.holdActive\)/);
  assert.match(page, /deadlineAlertPlan\(deadlineWatch, fired, \(nearRows \|\| \[\]\)\.map\(\(r\) => r\.key\)\)/);
});

// ── 4. My work today ──────────────────────────────────────────────────────
test("myWorkSummary: a machine on hold is not counted as late", () => {
  const s = U.myWorkSummary([{ late: true }, { late: true, held: true }, { toAccept: true, held: true }]);
  assert.deepEqual(s, { total: 3, late: 1, toAccept: 1 });
});

// ── 5. IST-fixed calendar ─────────────────────────────────────────────────
test("IST helpers do not depend on the device time zone", () => {
  // 2026-11-02T20:00Z = Tue 03 Nov 01:30 IST
  const ms = Date.parse("2026-11-02T20:00:00Z");
  assert.equal(D.istIsoDate(ms), "2026-11-03");
  assert.equal(D.istWeekday(ms), 2);
  assert.equal(D.istNextMidnight(ms), Date.parse("2026-11-03T18:30:00Z"));
  assert.equal(D.istNextMidnight(Date.parse("2026-11-03T18:30:00Z")), Date.parse("2026-11-04T18:30:00Z"), "strictly after");
  assert.equal(localDateKey(ms), "2026-11-03");
  const cal = normalizeCalendar(null);
  assert.equal(isClosedDay(ms, cal), true);
  // the whole IST Tuesday is closed: Mon 18:00 IST → Wed 10:00 IST = 16 working hours
  assert.equal(workingMinutesBetween(ist("2026-11-02T18:00:00"), ist("2026-11-04T10:00:00"), cal), 16 * 60);
});
test("handoverLogic has no browser-zone calendar calls left", () => {
  const src = readFileSync(new URL("../src/utils/handoverLogic.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\.getDay\(\)|\.getDate\(\)|new Date\(d\.getFullYear\(\)/);
});
