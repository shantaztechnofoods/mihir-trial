// Unit tests for src/utils/handoverLogic.js — pure functions, no React.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEPARTMENT_SEQUENCE, DEFAULT_DEPT_DURATIONS, DEFAULT_ACCEPT_TIMEOUT_MINUTES,
  readDeptWorkflowSettings, writeDeptWorkflowSettings,
  nextDepartment, computeElapsedMinutes, computeOverrun, isHoldOverdue, heldMinutes,
  formatDuration, canAcceptHandover, canFinishTransfer, canStartAssembly, canConfigureDept, workerIdsOf,
} from "../src/utils/handoverLogic.js";

// ─── nextDepartment ────────────────────────────────────────────────────────

test("nextDepartment follows the fixed stage sequence", () => {
  assert.equal(nextDepartment("Assembly"), "Mechanical");
  assert.equal(nextDepartment("Mechanical"), "Electrical");
  assert.equal(nextDepartment("Electrical"), "Trial");
  assert.equal(nextDepartment("Trial"), "Ready");
});

test("nextDepartment returns null at terminal states", () => {
  // Ready is terminal; BOM Issued transitions via Start Production, not handover.
  assert.equal(nextDepartment("Ready"), null);
  assert.equal(nextDepartment("BOM Issued"), null);
  assert.equal(nextDepartment("UNKNOWN"), null);
});

test("DEPARTMENT_SEQUENCE is frozen and matches MACHINE_STAGES", () => {
  assert.throws(() => { DEPARTMENT_SEQUENCE[0] = "X"; });
  assert.deepEqual(DEPARTMENT_SEQUENCE, ["BOM Issued", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"]);
});

// ─── Defaults ──────────────────────────────────────────────────────────────

test("DEFAULT_ACCEPT_TIMEOUT_MINUTES is 120 (= 2 hours)", () => {
  assert.equal(DEFAULT_ACCEPT_TIMEOUT_MINUTES, 120);
});

test("DEFAULT_DEPT_DURATIONS covers Assembly / Mechanical / Electrical / Trial", () => {
  assert.ok(DEFAULT_DEPT_DURATIONS.Assembly.minutes > 0);
  assert.ok(DEFAULT_DEPT_DURATIONS.Mechanical.minutes > 0);
  assert.ok(DEFAULT_DEPT_DURATIONS.Electrical.minutes > 0);
  assert.ok(DEFAULT_DEPT_DURATIONS.Trial.minutes > 0);
  // Documented defaults per design doc §12.1
  assert.equal(DEFAULT_DEPT_DURATIONS.Assembly.minutes,   2 * 24 * 60);
  assert.equal(DEFAULT_DEPT_DURATIONS.Mechanical.minutes, 2 * 24 * 60);
  assert.equal(DEFAULT_DEPT_DURATIONS.Electrical.minutes, 1 * 24 * 60);
  assert.equal(DEFAULT_DEPT_DURATIONS.Trial.minutes,      8 * 60);
});

// ─── readDeptWorkflowSettings ──────────────────────────────────────────────

test("readDeptWorkflowSettings falls back to defaults when key is absent", () => {
  const r = readDeptWorkflowSettings({});
  assert.equal(r.accept_timeout_minutes, 120);
  assert.deepEqual(r.dept_durations, DEFAULT_DEPT_DURATIONS);
});

test("readDeptWorkflowSettings: require_password_at_accept defaults to false (easier-ops UX)", () => {
  const r = readDeptWorkflowSettings({});
  assert.equal(r.require_password_at_accept, false);
});

test("readDeptWorkflowSettings: require_password_at_accept reflects explicit true", () => {
  const r = readDeptWorkflowSettings({ department_workflow: { require_password_at_accept: true } });
  assert.equal(r.require_password_at_accept, true);
});

test("readDeptWorkflowSettings: non-boolean require_password_at_accept falls back to default", () => {
  const r = readDeptWorkflowSettings({ department_workflow: { require_password_at_accept: "yes" } });
  // Only explicit boolean counts; strings / numbers / null → default (false)
  assert.equal(r.require_password_at_accept, false);
});

test("readDeptWorkflowSettings merges partial overrides on top of defaults", () => {
  const r = readDeptWorkflowSettings({
    department_workflow: {
      dept_durations: { Trial: { minutes: 60 } },
      accept_timeout_minutes: 30,
    },
  });
  assert.equal(r.accept_timeout_minutes, 30);
  assert.equal(r.dept_durations.Trial.minutes, 60);
  // Other departments keep their defaults
  assert.equal(r.dept_durations.Assembly.minutes, DEFAULT_DEPT_DURATIONS.Assembly.minutes);
});

test("readDeptWorkflowSettings rejects negative / non-finite timeout and falls back", () => {
  const r = readDeptWorkflowSettings({ department_workflow: { accept_timeout_minutes: -5 } });
  // We clamp bad values to the default (negative isn't valid)
  assert.equal(r.accept_timeout_minutes, 120);
  const r2 = readDeptWorkflowSettings({ department_workflow: { accept_timeout_minutes: "oops" } });
  assert.equal(r2.accept_timeout_minutes, 120);
});

// ─── writeDeptWorkflowSettings ─────────────────────────────────────────────

test("writeDeptWorkflowSettings normalizes integers and clamps negatives to 0", () => {
  const out = writeDeptWorkflowSettings({}, {
    dept_durations: { Assembly: { minutes: 45.7 }, Mechanical: { minutes: -10 }, Electrical: { minutes: "600" } },
    accept_timeout_minutes: 90.9,
  });
  assert.equal(out.department_workflow.dept_durations.Assembly.minutes, 45);
  assert.equal(out.department_workflow.dept_durations.Mechanical.minutes, 0);
  assert.equal(out.department_workflow.dept_durations.Electrical.minutes, 600);
  assert.equal(out.department_workflow.accept_timeout_minutes, 90);
});

test("writeDeptWorkflowSettings preserves other settings fields untouched", () => {
  const prev = { companyName: "SHANTAZ", po: { template: "a4" }, random: "value" };
  const out = writeDeptWorkflowSettings(prev, { dept_durations: {}, accept_timeout_minutes: 120 });
  assert.equal(out.companyName, "SHANTAZ");
  assert.deepEqual(out.po, { template: "a4" });
  assert.equal(out.random, "value");
  assert.ok(out.department_workflow);
});

// ─── computeElapsedMinutes ─────────────────────────────────────────────────

test("computeElapsedMinutes handles missing / malformed input", () => {
  assert.equal(computeElapsedMinutes(null), 0);
  assert.equal(computeElapsedMinutes(undefined), 0);
  assert.equal(computeElapsedMinutes("not a date"), 0);
  assert.equal(computeElapsedMinutes(""), 0);
});

test("computeElapsedMinutes returns minute-difference between enteredAt and now", () => {
  const now = Date.parse("2026-10-16T12:00:00Z");
  const enteredAt = new Date(now - 2 * 60 * 60 * 1000).toISOString();  // 2 hours ago
  assert.equal(computeElapsedMinutes(enteredAt, now), 120);
});

test("computeElapsedMinutes treats future enteredAt as 0 (not negative)", () => {
  const now = Date.parse("2026-10-16T12:00:00Z");
  const future = new Date(now + 60 * 60 * 1000).toISOString();
  assert.equal(computeElapsedMinutes(future, now), 0);
});

// ─── computeOverrun ────────────────────────────────────────────────────────

test("computeOverrun reports no overrun under the limit", () => {
  const now = Date.parse("2026-10-16T12:00:00Z");
  const enteredAt = new Date(now - 60 * 60 * 1000).toISOString(); // 1h ago
  const r = computeOverrun(enteredAt, 120, now); // expected 2h
  assert.equal(r.actualMinutes, 60);
  assert.equal(r.expectedMinutes, 120);
  assert.equal(r.overrunMinutes, 0);
  assert.equal(r.isOverrun, false);
});

test("computeOverrun flags overrun past the limit", () => {
  const now = Date.parse("2026-10-16T12:00:00Z");
  const enteredAt = new Date(now - 3 * 60 * 60 * 1000).toISOString(); // 3h ago
  const r = computeOverrun(enteredAt, 120, now); // expected 2h
  assert.equal(r.actualMinutes, 180);
  assert.equal(r.overrunMinutes, 60);
  assert.equal(r.isOverrun, true);
});

// ─── isHoldOverdue + heldMinutes ───────────────────────────────────────────

test("isHoldOverdue is false before the timeout expires", () => {
  const now = Date.parse("2026-10-16T12:00:00Z");
  const sent = new Date(now - 60 * 60 * 1000).toISOString(); // 1h ago
  assert.equal(isHoldOverdue(sent, 120, now), false);     // 2h timeout
});

test("isHoldOverdue is true past the timeout", () => {
  const now = Date.parse("2026-10-16T12:00:00Z");
  const sent = new Date(now - 3 * 60 * 60 * 1000).toISOString(); // 3h ago
  assert.equal(isHoldOverdue(sent, 120, now), true);
});

test("isHoldOverdue returns false for malformed timestamps", () => {
  assert.equal(isHoldOverdue(null, 120), false);
  assert.equal(isHoldOverdue("not-a-date", 120), false);
});

test("heldMinutes returns 0 when not overdue, (now-sent-timeout) when overdue", () => {
  const now = Date.parse("2026-10-16T12:00:00Z");
  assert.equal(heldMinutes(new Date(now - 60 * 60 * 1000).toISOString(), 120, now), 0);
  // 3h since sent, timeout 2h → 60min overdue
  assert.equal(heldMinutes(new Date(now - 3 * 60 * 60 * 1000).toISOString(), 120, now), 60);
});

// ─── formatDuration ────────────────────────────────────────────────────────

// 2026-12-06 (owner) — under a day: the existing short form; a day or more: days AND hours.
test("formatDuration handles minutes under 60", () => {
  assert.equal(formatDuration(0), "0m");
  assert.equal(formatDuration(45), "45m");
  assert.equal(formatDuration(59), "59m");
});

test("formatDuration handles hours", () => {
  assert.equal(formatDuration(60), "1h");
  assert.equal(formatDuration(90), "1h 30m");
  assert.equal(formatDuration(23 * 60), "23h");
});

test("formatDuration handles days: days and hours, minutes dropped", () => {
  assert.equal(formatDuration(24 * 60), "1 day");
  assert.equal(formatDuration(2 * 24 * 60), "2 days");
  assert.equal(formatDuration(2 * 24 * 60 + 5 * 60), "2 days 5 h");
  assert.equal(formatDuration(2 * 24 * 60 + 5 * 60 + 30), "2 days 5 h");
});

test("formatDuration clamps negatives to 0m", () => {
  assert.equal(formatDuration(-100), "0m");
  assert.equal(formatDuration(NaN), "0m");
  assert.equal(formatDuration(undefined), "0m");
});

// ─── Permission helpers ────────────────────────────────────────────────────

test("canAcceptHandover delegates to canDo('machines','accept')", () => {
  const can = (m, a) => m === "machines" && a === "accept";
  assert.equal(canAcceptHandover(can), true);
  assert.equal(canAcceptHandover((m, a) => m === "machines" && a === "updateStage"), false);
});

test("canFinishTransfer / canConfigureDept guard against missing canDo", () => {
  assert.equal(canFinishTransfer(null), false);
  assert.equal(canFinishTransfer(() => true), true);
  assert.equal(canConfigureDept(null), false);
  assert.equal(canConfigureDept((m, a) => m === "machines" && a === "configDept"), true);
});

// ─── workerIdsOf ───────────────────────────────────────────────────────────
// Regression guard for the 2026-10-29 "Workers · 1" bug: the A-to-Z report and
// the Machine Tracker card both read handover_events.worked_by, a uuid[] that
// by definition cannot hold the "emp:" factory workers, so every man without an
// ERP login vanished from the machine's record.

test("workerIdsOf prefers the snapshot, which is the only complete list", () => {
  const handover = {
    workedBy: ["uuid-head"],                       // uuid[] column: logins only
    workedBySnapshot: [
      { id: "uuid-head", type: "auth", username: "mechanical" },
      { id: "emp:a1", type: "emp", name: "Mahesh Solanki" },
      { id: "emp:b2", type: "emp", name: "Dinesh Chauhan" },
    ],
  };
  assert.deepEqual(workerIdsOf(handover), ["uuid-head", "emp:a1", "emp:b2"]);
});

test("workerIdsOf falls back to the column for pre-snapshot handovers", () => {
  assert.deepEqual(workerIdsOf({ workedBy: ["uuid-a", "uuid-b"] }), ["uuid-a", "uuid-b"]);
  assert.deepEqual(workerIdsOf({ workedBy: ["uuid-a"], workedBySnapshot: [] }), ["uuid-a"]);
});

test("workerIdsOf survives missing, malformed and empty input", () => {
  assert.deepEqual(workerIdsOf(null), []);
  assert.deepEqual(workerIdsOf(undefined), []);
  assert.deepEqual(workerIdsOf({}), []);
  assert.deepEqual(workerIdsOf({ workedBy: null, workedBySnapshot: null }), []);
  assert.deepEqual(workerIdsOf({ workedBy: ["a", null, "b"] }), ["a", "b"]);
  // A snapshot of bare id strings (not objects) is tolerated rather than
  // yielding a list of undefineds that render as blank worker names.
  assert.deepEqual(workerIdsOf({ workedBySnapshot: ["emp:x", "emp:y"] }), ["emp:x", "emp:y"]);
});

test("workerIdsOf keeps the main employee in the list, not separate from it", () => {
  // The UI stars the main employee inside this list, so dropping them here
  // would silently un-name the one person who signed.
  const h = {
    mainEmployeeId: "uuid-head",
    workedBySnapshot: [
      { id: "emp:a1", type: "emp", name: "Ramesh Patel" },
      { id: "uuid-head", type: "auth", username: "assembly" },
    ],
  };
  assert.ok(workerIdsOf(h).includes("uuid-head"));
  assert.equal(workerIdsOf(h).length, 2);
});

test("canStartAssembly (2026-11-04): admin, or an Assembly floor login only", async () => {
  const { DEFAULT_ROLES } = await import("../src/auth/authStore.js");
  const roleCanDo = (key) => (mod, act) => !!DEFAULT_ROLES[key]?.actions?.[mod]?.[act];
  assert.equal(canStartAssembly(null, ["Assembly"]), false);
  assert.equal(canStartAssembly(roleCanDo("Admin"), []), true);
  assert.equal(canStartAssembly(roleCanDo("dept_staff"), ["Assembly"]), true);   // Sonu
  assert.equal(canStartAssembly(roleCanDo("Production"), ["Assembly"]), true);
  for (const d of ["Mechanical", "Electrical", "Trial"]) assert.equal(canStartAssembly(roleCanDo("dept_staff"), [d]), false);
  assert.equal(canStartAssembly(roleCanDo("dept_staff"), []), false);
  assert.equal(canStartAssembly(roleCanDo("dept_staff"), undefined), false);
  // 2027-01-01 (owner 18:39 "प्रोडक्शन हेड के पास सारी अथॉरिटी रहनी चाहिए मशीन ट्रैकर की", migration 124): the Production Head now has
  // Finish & Transfer and may start a build; a head WITHOUT Finish & Transfer still cannot (owner rule 19).
  assert.equal(canStartAssembly(roleCanDo("Production Head"), ["Assembly"]), true);
  assert.equal(canStartAssembly(roleCanDo("Production Head"), []), true);
  assert.equal(canStartAssembly((m, a) => m === "machines" && a === "release", []), false, "release without Finish & Transfer");
  const mechWithRelease = (m, a) => m === "machines" && ["release", "finishTransfer"].includes(a);
  assert.equal(canStartAssembly(mechWithRelease, ["Mechanical"]), false, "a Mechanical login given release is not an Assembly starter");
  assert.equal(canStartAssembly(roleCanDo("Purchase Manager"), ["Assembly"]), false);
  // the grant is NOT updateStage: dept roles keep updateStage off
  assert.equal(DEFAULT_ROLES.dept_staff.actions.machines.updateStage, false);
});

// ─── 2026-11-05 — safe two-step saves (Finish & Transfer, Accept) ─────────
import { saveWithRetry, pendingHandoverForMachine, findStuckAccepts } from "../src/utils/handoverLogic.js";

const noSleep = async () => {};

test("saveWithRetry returns on the first success without retrying", async () => {
  let calls = 0;
  const r = await saveWithRetry(async () => { calls++; return { success: true }; }, { sleep: noSleep });
  assert.equal(r.success, true); assert.equal(r.attempts, 1); assert.equal(calls, 1);
});

test("saveWithRetry retries failures and throws, then succeeds", async () => {
  const seen = []; const waits = [];
  const r = await saveWithRetry(async (i) => {
    seen.push(i);
    if (i === 0) throw new Error("network down");
    if (i === 1) return { success: false, error: "timeout" };
    return { success: true };
  }, { sleep: async (ms) => { waits.push(ms); } });
  assert.equal(r.success, true); assert.equal(r.attempts, 3);
  assert.deepEqual(seen, [0, 1, 2]); assert.deepEqual(waits, [400, 1200]);
});

test("saveWithRetry gives up after the attempts and reports the last error", async () => {
  let calls = 0;
  const r = await saveWithRetry(async () => { calls++; return { success: false, error: `fail ${calls}` }; }, { sleep: noSleep });
  assert.equal(r.success, false); assert.equal(calls, 3); assert.equal(r.error, "fail 3");
});

test("saveWithRetry stops at a stale answer (retrying cannot help)", async () => {
  let calls = 0;
  const r = await saveWithRetry(async () => { calls++; return { success: false, stale: true, error: "stale" }; }, { sleep: noSleep });
  assert.equal(r.success, false); assert.equal(calls, 1);
});

test("saveWithRetry treats a missing result as a failure", async () => {
  const r = await saveWithRetry(async () => undefined, { attempts: 2, sleep: noSleep });
  assert.equal(r.success, false); assert.equal(r.attempts, 2);
});

test("pendingHandoverForMachine finds a pending hand-over by machine id only", () => {
  const hs = [
    { id: 1, machineId: 7, status: "cancelled" },
    { id: 2, machineId: 7, status: "accepted" },
    { id: 3, machineId: "7", status: "pending" },
    { id: 4, machineId: 8, status: "pending" },
  ];
  assert.equal(pendingHandoverForMachine(hs, 7).id, 3);
  assert.equal(pendingHandoverForMachine(hs, 9), null);
  assert.equal(pendingHandoverForMachine(hs.slice(0, 2), 7), null);
  assert.equal(pendingHandoverForMachine(null, 7), null);
});

test("findStuckAccepts: accepted hand-over still linked from its machine, old enough", () => {
  const now = Date.parse("2026-11-05T10:00:00Z");
  const machines = [
    { id: 1, pendingHandoverId: 11 },          // stuck
    { id: 2, pendingHandoverId: 12 },          // pending — normal
    { id: 3, pendingHandoverId: null },        // moved — normal
    { id: 4, pendingHandoverId: 14 },          // accepted 10s ago — maybe realtime lag
    { id: 5, pendingHandoverId: 15 },          // link points at another machine's row
  ];
  const handovers = [
    { id: 11, machineId: 1, status: "accepted", acceptedAt: "2026-11-05T09:50:00Z" },
    { id: 12, machineId: 2, status: "pending" },
    { id: 13, machineId: 3, status: "accepted", acceptedAt: "2026-11-05T09:00:00Z" },
    { id: 14, machineId: 4, status: "accepted", acceptedAt: "2026-11-05T09:59:50Z" },
    { id: 15, machineId: 99, status: "accepted", acceptedAt: "2026-11-05T09:00:00Z" },
  ];
  const out = findStuckAccepts(machines, handovers, now);
  assert.deepEqual(out.map((s) => s.machine.id), [1]);
  assert.equal(out[0].handover.id, 11);
  // With no minimum age the recent one counts too.
  assert.deepEqual(findStuckAccepts(machines, handovers, now, 0).map((s) => s.machine.id), [1, 4]);
  assert.deepEqual(findStuckAccepts(null, null, now), []);
});
