// Dashboard v2 (owner 2026-12-17): ONE shared count selector (src/modules/dashboard/dashCounts.js).
// Every count on the Dashboard comes from dashboardCounts(); these tests pin that the numbers that used
// to disagree now agree, on data that reproduces each old contradiction.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dashboardCounts, lateOverviewFrom, readySeries, receivedSeries, hasHistory, sparkPath, summaryText, summaryParts, CHIP_STAGES, WORK_STAGES } from "../src/modules/dashboard/dashCounts.js";
import { buildProductionLine, lineSummary } from "../src/modules/dashboard/productionLine.js";
import { productionOverview, machineCounts } from "../src/modules/dashboard/dashboardStats.js";
import { computeOwnerBrief } from "../src/utils/ownerBrief.js";
import { isCountedPO, poAmount } from "../src/modules/analytics/poAnalytics.js";

const NOW = Date.parse("2026-12-17T15:00:00+05:30");          // a Thursday, working day
const h = (n) => new Date(NOW - n * 3600e3).toISOString();
const PO = { isCountedPO, poAmount };
const m = (id, stage, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Roti Machine", serialNo: `SN-${id}`, stage, status: "active", currentDepartment: stage, departmentEnteredAt: h(2), history: [], ...extra });
// Electrical has NO target (0 minutes): the old "Delayed" rule said never late, the line said late after 1 day.
const settings = { department_workflow: { dept_durations: { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 0 }, Trial: { minutes: 240 } }, accept_timeout_minutes: 120 } };
const machineLog = [
  m(1, "BOM Issued"),
  m(2, "Assembly", { pendingHandoverId: 22 }),                                   // assembled, parked on the rack
  m(3, "Assembly", { departmentEnteredAt: h(1) }),
  m(4, "Mechanical", { departmentEnteredAt: h(30) }),                            // late
  m(5, "Mechanical", { holdActive: true, holdReason: "Gearbox awaited", holdAt: h(1) }),
  m(6, "Electrical", { departmentEnteredAt: h(40) }),                            // late on the line only (no target)
  m(7, "Electrical", { pendingHandoverId: 27 }),                                 // sent to Trial, waiting accept
  m(8, "Trial", { departmentEnteredAt: h(1) }),
  m(9, "Ready", { status: "active" }),                                           // at Ready, not marked completed
  m(10, "Ready", { status: "completed", history: [{ stage: "Ready", at: h(1) }] }),   // Ready today
  m(11, "Ready", { status: "completed", history: [{ stage: "Ready", at: h(30) }] }),  // Ready yesterday
];
const handovers = [
  { id: 22, machineId: 2, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: null },
  { id: 27, machineId: 7, fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: h(0.2), acceptTimeoutMinutes: 120 },
  { id: 99, machineId: 999, fromDepartment: "Trial", toDepartment: "Mechanical", status: "pending", sentAt: h(10), acceptTimeoutMinutes: 60 },   // machine not in the log
];
const items = { Mech: [{ code: "A", name: "Bolt", stock: 1, min: 10, status: "critical" }, { code: "B", name: "Nut", stock: 4, min: 5, status: "warning" }, { code: "C", name: "Pin", stock: 50, min: 5, status: "safe" }] };
const pos = [
  { id: "PO-1", status: "Pending", amount: 1000 }, { id: "PO-2", status: "review", amount: 500 }, { id: "PO-3", status: "approved", amount: 0, subtotal: 2000 },
  { id: "PO-4", status: "ordered", amount: 700 }, { id: "PO-5", status: "cancelled", amount: 9000 }, { id: "PO-6", status: "rejected", amount: 4000 },
  { id: "PO-7", status: "received", amount: 300, receivedDate: h(2) },
];
const base = { items, pos, machineLog, handovers, pendingHandoverItems: [], pendingLog: [{ code: "A", pendingQty: 5 }], followUps: [{ id: 1 }], settings, now: NOW, ...PO };
const C = dashboardCounts(base);

test("Ready is ONE number: the stage chips' Ready = Machines Ready = the line's ready in total (old chips said 0)", () => {
  const old = productionOverview({ machineLog, handovers, settings, now: NOW });
  assert.notEqual(old.byStage.Ready, machineCounts(machineLog).ready, "fixture reproduces the old 'Ready 0 vs Machines Ready N'");
  assert.equal(C.readyTotal, 3);
  assert.equal(C.byStage.Ready, C.readyTotal);
  assert.equal(C.readyTotal, machineCounts(machineLog).ready);
  assert.equal(C.readyTotal, buildProductionLine({ machines: machineLog, handovers, settings, now: NOW }).readyTotal);
  assert.equal(C.readyToday, 1);
  assert.deepEqual(C.readyTodayList.map((r) => r.serial), ["SN-10"]);
});

test("stage chips = the Production line's columns (a parked hand-over is on the Rack, an un-accepted one at the department it goes to)", () => {
  const L = buildProductionLine({ machines: machineLog, handovers, settings, now: NOW });
  for (const s of L.stages.filter((x) => x.key !== "Ready")) assert.equal(C.byStage[s.key], s.count, s.key);
  assert.equal(C.byStage.Rack, 2, "BOM issued + parked");
  assert.equal(C.byStage.Assembly, 1);
  assert.equal(C.byStage.Trial, 2, "Trial + the one waiting to be accepted into Trial");
  assert.deepEqual(CHIP_STAGES, ["Rack", ...WORK_STAGES, "Ready"]);
});

test("the chips add up: Rack + departments (+ waiting for Ready) = In Production; In Production + Ready = all machines", () => {
  const sum = ["Rack", ...WORK_STAGES].reduce((n, k) => n + C.byStage[k], 0) + C.toReady;
  assert.equal(sum, C.inProgress);
  assert.equal(C.inProgress, machineCounts(machineLog).inProgress);
  assert.equal(C.inProgress + C.readyTotal, C.total);
  // a Trial → Ready hand-over waiting to be accepted keeps the sum right
  const log2 = [...machineLog, m(12, "Trial", { pendingHandoverId: 31 })];
  const ho2 = [...handovers, { id: 31, machineId: 12, fromDepartment: "Trial", toDepartment: "Ready", status: "pending", sentAt: h(0.1), acceptTimeoutMinutes: 120 }];
  const c2 = dashboardCounts({ ...base, machineLog: log2, handovers: ho2 });
  assert.equal(c2.toReady, 1);
  assert.equal(["Rack", ...WORK_STAGES].reduce((n, k) => n + c2.byStage[k], 0) + c2.toReady, c2.inProgress);
});

test("Active machines = the machines in production on the line (not Ready, not on the rack)", () => {
  assert.equal(C.activeMachines.length, C.inProduction);
  assert.deepEqual(C.activeMachines.map((x) => x.id), [3, 4, 5, 6, 7, 8]);
  assert.ok(!C.activeMachines.some((x) => x.id === 2), "parked on the rack is not active");
  assert.ok(!C.activeMachines.some((x) => x.id === 9), "a machine at stage Ready is not active");
});

test("late is ONE list: Delayed tile = line late = Owner Brief 'Late now' (the old Delayed rule missed a no-target department)", () => {
  const L = buildProductionLine({ machines: machineLog, handovers, settings, now: NOW });
  const lineLate = L.attention.filter((a) => a.kind === "late").map((a) => a.id).sort();
  const oldDelayed = productionOverview({ machineLog, handovers, settings, now: NOW }).delayed.map((x) => x.id).sort();
  assert.notDeepEqual(oldDelayed, lineLate, "fixture reproduces the old disagreement");
  assert.deepEqual(C.late.map((x) => x.id).sort(), lineLate);
  assert.equal(C.lateCount, 2);
  const brief = computeOwnerBrief({ items, pos, machineLog, handovers, pendingHandoverItems: [], settings, now: NOW, ...PO, productionOverview: lateOverviewFrom(C) });
  assert.equal(brief.late.value, C.lateCount);
  assert.match(lineSummary(L), new RegExp(`^${C.lateCount} late`));
});

test("On hold is ONE number: the line's holds (a hand-over of a machine that is not in the log is not counted twice)", () => {
  const L = buildProductionLine({ machines: machineLog, handovers, settings, now: NOW });
  assert.equal(C.holdCount, L.attention.filter((a) => a.kind === "hold").length);
  assert.equal(C.holdCount, 1);
  assert.equal(C.awaiting, 1, "the Electrical → Trial hand-over");
  assert.equal(C.onRackParked, 1);
});

test("Owner Brief and the cards agree: Ready today, Critical / Low stock, open POs", () => {
  const brief = computeOwnerBrief({ items, pos, machineLog, handovers, pendingHandoverItems: [], settings, now: NOW, ...PO, productionOverview: lateOverviewFrom(C) });
  assert.equal(brief.ready.value, C.readyToday);
  assert.equal(brief.stock.value, C.critical + C.warning);
  assert.equal(brief.stock.value, C.stockAlerts);
  assert.equal(brief.pos.value, C.openPOCount);
  assert.equal(brief.pos.amount, C.openPOValue);
  assert.equal(C.openPOs.length, C.openPOCount);
});

test("open POs: cancelled is never money, a subtotal-only PO is not ₹0, status case does not matter", () => {
  assert.deepEqual(C.openPOs.map((p) => p.id), ["PO-1", "PO-2", "PO-3", "PO-4"]);
  assert.equal(C.openPOValue, 1000 + 500 + 2000 + 700);
  assert.equal(C.openPOUnpriced, 0);
  assert.equal(C.awaitingApproval, 2, "Pending (capital P) + review");
  assert.equal(C.awaitingApprovalList.length, C.awaitingApproval);
  assert.equal(C.approvedNotReceived, 2);
  assert.equal(C.awaitingApproval + C.approvedNotReceived, C.openPOCount);
});

test("stock + materials + follow-ups", () => {
  assert.equal(C.totalSKUs, 3); assert.equal(C.critical, 1); assert.equal(C.warning, 1); assert.equal(C.safe, 1);
  assert.equal(C.criticalItems.length, C.critical);
  assert.equal(C.pendingMaterials, 1); assert.equal(C.blocking.length, 1); assert.equal(C.followUps, 1);
});

test("empty / null data: zeros, no throw", () => {
  const e = dashboardCounts({ items: null, pos: null, machineLog: null, handovers: null, pendingLog: null, followUps: null, settings: null });
  for (const k of ["total", "readyTotal", "readyToday", "inProgress", "inProduction", "lateCount", "holdCount", "awaiting", "totalSKUs", "openPOCount", "openPOValue", "awaitingApproval"]) assert.equal(e[k], 0, k);
  assert.equal(summaryText(e), "0 machines made Ready today. No machines in production. Stock is fine.");
});

test("summary sentence is built from the same counts", () => {
  assert.equal(summaryText(C), "1 machine made Ready today. 2 are late, most in Mechanical, and 1 is on hold. 2 items are low on stock, and 2 POs wait for approval.");
  assert.equal(summaryText(C, { showPOs: false }), "1 machine made Ready today. 2 are late, most in Mechanical, and 1 is on hold. 2 items are low on stock.");
  const tones = summaryParts(C).filter((p) => p.tone).map((p) => p.tone);
  assert.deepEqual(tones, ["ok", "late", "hold", "hold", "brand"], "late amber, on hold red");
});

test("7-day history: only real data, oldest → today", () => {
  const r = readySeries(machineLog, NOW);
  assert.equal(r.length, 7);
  assert.deepEqual(r.slice(-2), [1, 1], "yesterday 1, today 1");
  assert.equal(hasHistory(r), true);
  assert.equal(hasHistory([0, 0, 0, 0, 0, 0, 0]), false, "a flat zero line is not drawn");
  assert.equal(hasHistory(null), false);
  const rec = receivedSeries(pos, NOW, 7, PO);
  assert.equal(rec[6], 300);
  assert.equal(rec.slice(0, 6).every((v) => v === 0), true);
  const p = sparkPath([0, 1, 2], 100, 28, 2);
  assert.match(p.line, /^M0 26 L50 14 L100 2$/);
  assert.deepEqual(p.last, { x: 100, y: 2 });
  assert.equal(sparkPath([1]).line, "");
});

test("the Dashboard reads its counts from the one selector", () => {
  const src = readFileSync(new URL("../src/modules/dashboard/DashboardPage.jsx", import.meta.url), "utf8");
  assert.match(src, /const c = useMemo\(\(\) => dashboardCounts\(/);
  assert.match(src, /<ProductionLinePanel [^>]*line=\{line\}/);
  assert.match(src, /lateOverview=\{lateOverview\}/);
  assert.doesNotMatch(src, /productionOverview\(\{/, "no second production count on the page");
  assert.doesNotMatch(src, /machineLog\.filter\(\(m\) => m\.status === "active"/, "Active machines come from the selector");
  const panel = readFileSync(new URL("../src/modules/dashboard/ProductionLinePanel.jsx", import.meta.url), "utf8");
  assert.match(panel, /const line = shared \|\| own;/);
});
