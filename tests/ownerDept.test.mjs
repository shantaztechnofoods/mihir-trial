// tests/ownerDept.test.mjs — owner rule 53 (owner 2026-12-31 10:13): "एक डिपार्टमेंट अगर ट्रांसफर कर दिया है तो जिसने
// ट्रांसफर कर दिया उसकी जिम्मेदारी खत्म हो गई है". Once a department Finishes & Transfers a machine, it belongs to the
// RECEIVING department for every count and list: incoming / waiting to accept, and a late accept (rule 33: ON HOLD)
// is the RECEIVER's hold, never the sender's. Pull-back returns it to the sender; accept makes it the receiver's work.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ownerDeptOf, pendingHandoverOf, ownerDeptResolver, sentAwayFrom, isSentAhead, isParkedOnRack, currentDeptOf } from "../src/utils/ownerDept.js";
import { factoryStages, needsActionRows } from "../src/modules/machine-tracker/mtFlow.js";
import { deptCounts, activeViewList, groupByDept, withDeptHeadings } from "../src/modules/machine-tracker/activeGroups.js";
import { todayCounts } from "../src/modules/machine-tracker/mtUx.js";
import { lateMachines } from "../src/modules/machine-tracker/lateMachines.js";
import { productionOverview } from "../src/modules/dashboard/dashboardStats.js";
import { machineVisibleTo } from "../src/modules/reports/reportCenterLogic.js";

const H = (n) => new Date(Date.UTC(2026, 11, 31, 6) - n * 3600e3).toISOString();
const mach = (id, dept, x = {}) => ({ id, bomKey: "M-10", serialNo: `SN-${id}`, status: "active", stage: dept, currentDepartment: dept, departmentEnteredAt: H(30), ...x });
// Electrical finished & transferred machine 7 to Trial 5 hours ago (accept window 2 h → overdue).
const sent = { id: 71, machineId: 7, status: "pending", fromDepartment: "Electrical", toDepartment: "Trial", sentAt: H(5) };

test("send → pending: the machine belongs to the receiving department (Electrical → Trial is Trial's)", () => {
  const m = mach(7, "Electrical", { pendingHandoverId: 71 });
  const h = pendingHandoverOf(m, [sent]);
  assert.equal(h, sent);
  assert.equal(currentDeptOf(m), "Electrical", "physically still in Electrical");
  assert.equal(ownerDeptOf(m, h), "Trial");
  assert.equal(isSentAhead(h), true);
  assert.equal(sentAwayFrom(m, h, ["Electrical"]), true, "no longer Electrical's");
  assert.equal(sentAwayFrom(m, h, ["Trial"]), false, "Trial's machine");
  assert.equal(ownerDeptResolver([sent])(m), "Trial");
});

test("a legacy row with no pending_handover_id is matched by machine id", () => {
  const m = mach(7, "Electrical", { pendingHandoverId: null });
  assert.equal(pendingHandoverOf(m, [sent]), sent);
  assert.equal(ownerDeptResolver([sent])(m), "Trial");
});

test("pull-back by admin (hand-over cancelled) returns it to the sender", () => {
  const m = mach(7, "Electrical", { pendingHandoverId: null });
  const back = [{ ...sent, status: "cancelled" }];
  assert.equal(pendingHandoverOf(m, back), null);
  assert.equal(ownerDeptOf(m, null), "Electrical");
  assert.equal(ownerDeptResolver(back)(m), "Electrical");
});

test("accept → the receiver's working machine", () => {
  const m = mach(7, "Trial", { pendingHandoverId: null });
  const acc = [{ ...sent, status: "accepted", acceptedAt: H(1) }];
  assert.equal(ownerDeptResolver(acc)(m), "Trial");
  assert.equal(sentAwayFrom(m, null, ["Electrical"]), false);
});

test("a hand-over parked on the rack has not reached the receiver: unchanged (current department)", () => {
  const m = mach(6, "Assembly", { pendingHandoverId: 32 });
  const parked = { id: 32, machineId: 6, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", sentAt: H(50), releaseRequired: true };
  assert.equal(isParkedOnRack(parked), true);
  assert.equal(ownerDeptOf(m, parked), "Assembly");
  assert.equal(ownerDeptOf(m, { ...parked, releasedAt: H(1) }), "Mechanical", "released → the receiver's");
});

test("Factory line: the sent machine and its late-accept ON HOLD count in Trial, never in Electrical", () => {
  const m7 = mach(7, "Electrical", { pendingHandoverId: 71 });
  const m8 = mach(8, "Electrical");
  const active = [m7, m8];
  const machineHandover = (x) => pendingHandoverOf(x, [sent]);
  const deptOf = ownerDeptResolver([sent]);
  const boxes = factoryStages({ active, completed: [], onRackMachines: [], lateNow: [m7], handovers: [sent], machineHandover, deptOf });
  const el = boxes.find((b) => b.dept === "Electrical"); const tr = boxes.find((b) => b.dept === "Trial");
  assert.equal(el.n, 1, "Electrical keeps only its own working machine");
  assert.equal(el.hold, 0, "the late accept is NOT Electrical's hold");
  assert.equal(tr.n, 1, "Trial owns the incoming machine");
  assert.equal(tr.hold, 1, "rule 33: late accept shows ON HOLD — under Trial");
  assert.equal(tr.coming, 1, "still shown as incoming (waiting to accept)");
  assert.equal(tr.comingIncl, true, "…and that incoming machine is INSIDE n (never added twice)");
  assert.equal(tr.late, 0, "a late accept is ON HOLD, not 'late' (rule 33)");
  assert.equal(el.late, 0, "and never the sender's late");
  // Without the owner resolver the old grouping is kept (backwards compatible helper)
  const old = factoryStages({ active, completed: [], onRackMachines: [], lateNow: [m7], handovers: [sent], machineHandover });
  assert.equal(old.find((b) => b.dept === "Electrical").hold, 1);
});

test("Needs action: a manual hold on a sent machine reads 'ON HOLD in Trial'; the late accept row is Trial's", () => {
  const held = mach(7, "Electrical", { pendingHandoverId: 71, holdActive: true, holdReason: "part missing" });
  const deptOf = ownerDeptResolver([sent]);
  const machineHandover = (x) => pendingHandoverOf(x, [sent]);
  const rows = needsActionRows({ active: [held], onHold: [held], machineHandover, deptOf });
  assert.equal(rows[0].kind, "hold"); assert.equal(rows[0].dept, "Trial"); assert.match(rows[0].text, /ON HOLD in Trial/);
  const late = mach(7, "Electrical", { pendingHandoverId: 71 });
  const rows2 = needsActionRows({ active: [late], lateNow: [late], machineHandover, deptOf });
  assert.equal(rows2[0].dept, "Trial"); assert.match(rows2[0].text, /not accepted in time by Trial/);
  const wait = needsActionRows({ active: [late], pendingAccept: [late], machineHandover, deptOf });
  assert.match(wait[0].text, /Waiting for Trial to accept · from Electrical/);
});

test("Department buttons + headings: the sent machine sits under Trial", () => {
  const m7 = mach(7, "Electrical", { pendingHandoverId: 71 }); const m8 = mach(8, "Electrical"); const m9 = mach(9, "Trial");
  const deptOf = ownerDeptResolver([sent]);
  assert.deepEqual(deptCounts([m7, m8, m9], deptOf), [{ dept: "Electrical", n: 1 }, { dept: "Trial", n: 2 }]);
  assert.deepEqual(activeViewList([m7, m8, m9], "Electrical", deptOf).map((m) => m.id), [8]);
  assert.deepEqual(activeViewList([m7, m8, m9], "Trial", deptOf).map((m) => m.id), [7, 9]);
  assert.deepEqual(groupByDept([m7, m8, m9], deptOf).map((m) => m.id), [8, 7, 9]);
  const els = [m8, m7, m9].map((m) => ({ key: String(m.id), props: {} }));
  const heads = withDeptHeadings(els, [m8, m7, m9], (d, n) => ({ head: d, n }), deptOf).filter((e) => e.head);
  assert.deepEqual(heads, [{ head: "Electrical", n: 1 }, { head: "Trial", n: 2 }]);
  // old callers (no deptOf) unchanged
  assert.deepEqual(deptCounts([m7, m8, m9]), [{ dept: "Electrical", n: 2 }, { dept: "Trial", n: 1 }]);
});

test("Today line: Electrical's 'on hold' / 'late' no longer counts a machine it sent; Trial's does", () => {
  const held = mach(7, "Electrical", { pendingHandoverId: 71, holdActive: true });
  const now = new Date(Date.UTC(2026, 11, 31, 6));
  const el = todayCounts({ handovers: [sent], machines: [held], depts: ["Electrical"], now });
  const tr = todayCounts({ handovers: [sent], machines: [held], depts: ["Trial"], now });
  assert.equal(el.held, 0); assert.equal(tr.held, 1);
  const late = mach(7, "Electrical", { pendingHandoverId: 71 });
  assert.equal(todayCounts({ handovers: [sent], machines: [late], depts: ["Electrical"], now, isLate: () => true }).late, 0);
  assert.equal(todayCounts({ handovers: [sent], machines: [late], depts: ["Trial"], now, isLate: () => true }).late, 1);
  // parked on the rack: stays with the holding department
  const parked = { id: 32, machineId: 6, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", sentAt: H(50), releaseRequired: true };
  const r = mach(6, "Assembly", { pendingHandoverId: 32, holdActive: true });
  assert.equal(todayCounts({ handovers: [parked], machines: [r], depts: ["Assembly"], now, isParked: isParkedOnRack }).held, 1);
  assert.equal(todayCounts({ handovers: [parked], machines: [r], depts: ["Mechanical"], now, isParked: isParkedOnRack }).held, 0);
  // Trial → Ready waiting for the admin: still Trial's
  const toReady = { id: 72, machineId: 9, status: "pending", fromDepartment: "Trial", toDepartment: "Ready", sentAt: H(1) };
  const t9 = mach(9, "Trial", { pendingHandoverId: 72, holdActive: true });
  assert.equal(todayCounts({ handovers: [toReady], machines: [t9], depts: ["Trial"], now }).held, 1);
});

test("the one late list already scopes a waiting hand-over to the receiver (kept)", () => {
  const late = mach(7, "Electrical", { pendingHandoverId: 71 });
  const handoverOf = (x) => pendingHandoverOf(x, [sent]);
  assert.equal(lateMachines({ machines: [late], depts: ["Electrical"], isLate: () => true, handoverOf }).length, 0);
  assert.equal(lateMachines({ machines: [late], depts: ["Trial"], isLate: () => true, handoverOf }).length, 1);
});

test("truth table: no hand-over / sent / rack / overdue / pulled back / accepted / legacy / Trial → Ready", () => {
  const m = (x = {}) => mach(7, "Electrical", { pendingHandoverId: 71, ...x });
  const rows = [
    ["no pending hand-over", mach(7, "Electrical"), [], "Electrical"],
    ["sent ahead, not parked", m(), [sent], "Trial"],
    ["rack-parked (release required, not released)", m(), [{ ...sent, releaseRequired: true }], "Electrical"],
    ["past the 2 h accept window (rule 33)", m(), [{ ...sent, sentAt: H(26) }], "Trial"],
    ["pulled back / cancelled", m({ pendingHandoverId: null }), [{ ...sent, status: "cancelled" }], "Electrical"],
    ["accepted", mach(7, "Trial"), [{ ...sent, status: "accepted" }], "Trial"],
    ["legacy row matched by machine id", m({ pendingHandoverId: null }), [sent], "Trial"],
    ["Trial → Ready waiting for the admin's accept: stays Trial's", mach(7, "Trial", { pendingHandoverId: 72 }), [{ id: 72, machineId: 7, status: "pending", fromDepartment: "Trial", toDepartment: "Ready", sentAt: H(1) }], "Trial"],
    ["hand-over with no toDepartment", m(), [{ ...sent, toDepartment: "" }], "Electrical"],
  ];
  for (const [name, mm, hos, want] of rows) assert.equal(ownerDeptResolver(hos)(mm), want, name);
});

test("no double count: every machine in production is in exactly one station; incoming is a subset of n", () => {
  const hos = [sent, { id: 72, machineId: 9, status: "pending", fromDepartment: "Trial", toDepartment: "Ready", sentAt: H(1) },
    { id: 73, machineId: 6, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", sentAt: H(1), releaseRequired: true }];
  const active = [mach(7, "Electrical", { pendingHandoverId: 71 }), mach(8, "Electrical"), mach(9, "Trial", { pendingHandoverId: 72 }), mach(5, "Assembly"), mach(6, "Assembly", { pendingHandoverId: 73 })];
  const machineHandover = (x) => pendingHandoverOf(x, hos);
  const deptOf = ownerDeptResolver(hos);
  const boxes = factoryStages({ active, completed: [], onRackMachines: [active[4]], lateNow: [], handovers: hos, machineHandover, isAwaitingRelease: isParkedOnRack, deptOf });
  const work = boxes.filter((b) => b.dept);
  assert.equal(work.reduce((a, b) => a + b.n, 0), active.length, "sum of the working stations = machines in production (none lost, none twice)");
  for (const b of work) assert.ok(b.coming <= b.n, `${b.dept}: incoming is inside n`);
  assert.equal(work.find((b) => b.dept === "Trial").n, 2, "Trial: its own Trial → Ready machine + the incoming Electrical one");
  assert.equal(boxes.find((b) => b.key === "completed").coming, 1, "Ready keeps '+1 coming' (additive, it is not in Ready's n)");
  assert.deepEqual(deptCounts(active, deptOf).map((c) => c.dept), ["Assembly", "Electrical", "Trial"], "no stray 'Ready' group");
});

test("timers: the receiver's department timer is not started by a send (rule 23 / 34 unchanged)", () => {
  // The machine row is not touched by a send: departmentEnteredAt still belongs to the sender's stint, which the
  // hand-over froze (#737). ownerDeptOf only moves where it is counted; it never writes or re-dates anything.
  const m = mach(7, "Electrical", { pendingHandoverId: 71, departmentEnteredAt: H(30) });
  const before = JSON.stringify(m);
  ownerDeptResolver([sent])(m);
  assert.equal(JSON.stringify(m), before, "pure: the machine is not changed");
});

test("Dashboard + Owner Brief use the same owner rule", () => {
  const live = [mach(7, "Electrical", { pendingHandoverId: 71 }), mach(8, "Electrical")];
  const ov = productionOverview({ machineLog: live, handovers: [sent], now: Date.UTC(2026, 11, 31, 6) });
  assert.equal(ov.byStage.Electrical, 1); assert.equal(ov.byStage.Trial, 1, "by stage: the sent machine is Trial's");
  const src = readFileSync(new URL("../src/utils/ownerBrief.js", import.meta.url), "utf8");
  assert.match(src, /const ownerOf = ownerDeptResolver\(handovers\);/);
  assert.match(src, /const dept = ownerOf\(m\);/);
});

test("Reports (decision): history is unchanged — the sender still sees a machine it sent, read-only, through its hand-over", () => {
  const m = mach(7, "Electrical", { pendingHandoverId: 71 });
  assert.equal(machineVisibleTo(new Set(["Electrical"]), m, [sent]), true);
  assert.equal(machineVisibleTo(new Set(["Trial"]), m, [sent]), true);
});
