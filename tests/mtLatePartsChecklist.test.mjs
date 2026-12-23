// 2026-12-18 (owner 11:04 / 11:14) — ONE late count, "Parts machines are waiting for", "Checklist 6/8".
// Never-again guards: before this PR one Machine Tracker screen showed four different "late" numbers
// (the Today chip counted the On HOLD list: manual hold + accept overdue, and missed machines over their
// department target). Every counter must now be lateMachines().length.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { lateMachines, lateIdSet } from "../src/modules/machine-tracker/lateMachines.js";
import { todayCounts, myWorkSummary } from "../src/modules/machine-tracker/mtUx.js";
import { partsBlocking, partsBlockingText, flatStockItems, canSeePartsBlocking } from "../src/modules/machine-tracker/partsBlocking.js";
import { owedPartLines } from "../src/modules/pending-jobs/partArrived.js";
import { checklistProgressFor, checklistProgressText } from "../src/modules/machine-tracker/checklistProgress.js";

const MP = fs.readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");

// ── Seed: hold, overdue accept, late (over target), on time, rack, ready ──
const machines = [
  { id: 1, serialNo: "S1", stage: "Mechanical", currentDepartment: "Mechanical", holdActive: true, _overrun: true },   // manual ON HOLD (timer paused) — not late
  { id: 2, serialNo: "S2", stage: "Mechanical", currentDepartment: "Mechanical", pendingHandoverId: 20 },                // sent to Electrical, accept deadline passed — late
  { id: 3, serialNo: "S3", stage: "Electrical", currentDepartment: "Electrical", _overrun: true },                        // over the department target — late (the old chip missed it)
  { id: 4, serialNo: "S4", stage: "Electrical", currentDepartment: "Electrical" },                                       // on time
  { id: 5, serialNo: "S5", stage: "BOM Issued", currentDepartment: "Assembly", _overrun: true },                         // on the rack — never late
  { id: 6, serialNo: "S6", stage: "Ready", status: "completed", _overrun: true },                                        // finished — never late
  { id: 7, serialNo: "S7", stage: "Assembly", currentDepartment: "Assembly", pendingHandoverId: 21 },                    // parked on the rack (release required) — not late
  { id: 8, serialNo: "S8", stage: "Trial", currentDepartment: "Trial", _overrun: true },                                 // over target in Trial — late
  { id: 9, serialNo: "S9", stage: "Trial", currentDepartment: "Trial", holdActive: true, pendingHandoverId: 22 },        // on hold with an overdue hand-over — on hold, not late
];
const handovers = [
  { id: 20, machineId: 2, status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical", _late: true },
  { id: 21, machineId: 7, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", releaseRequired: true, releasedAt: null, _late: true },
  { id: 22, machineId: 9, status: "pending", fromDepartment: "Trial", toDepartment: "Ready", _late: true },
];
const isParked = (h) => !!(h && h.status === "pending" && h.releaseRequired && !h.releasedAt);
const handoverOf = (m) => handovers.find((h) => h.status === "pending" && (h.id === m.pendingHandoverId || h.machineId === m.id)) || null;
// The page's existing single-card rule (todayLate): hand-over waiting → accept deadline; else department timer.
const isLate = (m) => { const h = handoverOf(m); if (h) return !isParked(h) && !!h._late; return !!m._overrun; };
const L = (depts = null) => lateMachines({ machines, depts, isLate, handoverOf, isParked });

test("lateMachines: hold, overdue-accept and over-target cases", () => {
  assert.deepEqual(L().map((m) => m.id), [2, 3, 8]);
  assert.ok(!lateIdSet(L()).has("1"), "manual ON HOLD is counted as on hold, not late");
  assert.ok(!lateIdSet(L()).has("5") && !lateIdSet(L()).has("6") && !lateIdSet(L()).has("7"), "rack / ready / parked never late");
});

test("lateMachines: department scope = the department that must act now", () => {
  assert.deepEqual(L(["Electrical"]).map((m) => m.id), [2, 3], "Electrical owes the overdue accept of S2 and is over target on S3");
  assert.deepEqual(L(["Mechanical"]).map((m) => m.id), [], "the sender is not late for a machine the next department has not accepted");
  assert.deepEqual(L(["Trial"]).map((m) => m.id), [8]);
  assert.deepEqual(L([]).map((m) => m.id), []);
});

test("every counter equals lateMachines().length on the seed", () => {
  const n = L().length;
  // Today line (admin): todayCounts with the same single-card rule
  assert.equal(todayCounts({ handovers, machines, depts: null, isLate }).late, n);
  // My work (Electrical head): rows built as the page builds them (accept rows + working rows)
  const mine = ["Electrical"];
  const rows = [];
  for (const h of handovers.filter((x) => !isParked(x) && mine.includes(x.toDepartment))) {
    const m = machines.find((x) => x.id === h.machineId);
    if (m && m.status !== "completed") rows.push({ m, toAccept: true, late: !!h._late, held: !!m.holdActive });
  }
  for (const m of machines.filter((x) => x.status !== "completed" && !x.pendingHandoverId && mine.includes(x.currentDepartment))) rows.push({ m, late: !!m._overrun, held: !!m.holdActive });
  assert.equal(myWorkSummary(rows).late, L(mine).length);
  // The old Today chip counted the On HOLD list (hold + accept overdue) — a different number. Never again.
  const oldChip = machines.filter((m) => m.status !== "completed" && m.stage !== "BOM Issued" && (m.holdActive || (handoverOf(m) && !isParked(handoverOf(m)) && handoverOf(m)._late))).map((m) => m.id);
  assert.notDeepEqual(oldChip, L().map((m) => m.id), "the old chip listed held machines (1, 9) instead of the late ones");
  assert.deepEqual(L().map((m) => m.id).includes(3), true, "the over-target machine the old chip missed is now counted");
});

test("MachinePage wires every late counter to the one list", () => {
  assert.match(MP, /const lateNow = lateMachines\(\{ machines: started, depts: todayScope, isLate: todayLate, handoverOf: machineHandover, isParked: isAwaitingRelease \}\);/);
  assert.match(MP, /const lateNowCount = lateNow\.length;/);
  // 2026-12-23 (owner 11:26, MT audit C2): the admin's late is lateNow; a department login's is lateNow minus its
  // accept-overdue hand-overs, which are shown apart as "+N accept overdue" (same list, split — splitAcceptOverdue).
  assert.match(MP, /const lateSplit = splitAcceptOverdue\(lateNow, machineHandover, isAwaitingRelease\);/);
  assert.match(MP, /const todayStats = \{ \.\.\.todayCounts\([^\n]*\), late: deptSplit \? lateSplit\.late\.length : lateNow\.length, \.\.\.\(deptSplit \? \{ acceptOverdue: lateSplit\.acceptOverdue\.length \} : \{\}\) \};/);
  assert.match(MP, /\{ key: "late",\s+tab: "production", icon: "🔴", n: lateNow\.length,\s+word: "late"/);
  assert.match(MP, /filter === "late" \? lateNow\b/, "the chip, the Late list and My work today share ONE list (2026-12-21 sweep fix 1: lateNow, same department scope)");
  assert.match(MP, /summary=\{ownSummaryOne\}/);
  assert.match(MP, /lateNow=\{lateNowCount\}/);
  assert.doesNotMatch(MP, /n: onHold\.length,\s+word: "late"/, "the late chip never counts the On HOLD list again");
  assert.doesNotMatch(MP, /const lateList = /, "no second list named lateList (mwtBuild owns that name)");
});

test("My work today (mwtBuild) uses the same late list", () => {
  const mwt = fs.readFileSync(new URL("../src/modules/machine-tracker/mwtBuild.js", import.meta.url), "utf8");
  assert.match(mwt, /export const lateList = \(started, isLate\) => lateMachines\(\{ machines: started, isLate \}\);/);
  assert.match(mwt, /lateIdSet\(lateMachines\(\{ machines: c\.myWorking, isLate: /);
  // admin (depts = null): the filter / My work today list equals the counted list
  const viaMwt = machines.filter((m) => m.status !== "completed" && m.stage !== "BOM Issued");
  assert.deepEqual(lateMachines({ machines: viaMwt, isLate }).map((m) => m.id), L().map((m) => m.id));
});

// ── Item 7: parts machines are waiting for ──
const prodMachines = [
  { id: 11, serialNo: "A1", bomKey: "M-10", stage: "Mechanical", currentDepartment: "Mechanical" },
  { id: 12, serialNo: "A2", bomKey: "M-10", stage: "Electrical", currentDepartment: "Electrical" },
  { id: 13, serialNo: "A3", bomKey: "R-15", stage: "Assembly", currentDepartment: "Assembly" },
  { id: 14, serialNo: "A4", bomKey: "R-15", stage: "Ready", status: "completed" },
];
const jobs = [
  { id: 1, machineId: 11, status: "open", kind: "owed", itemCode: "BRG-6205", itemName: "Bearing 6205", qty: 2, raisedAt: "2026-12-10T08:00:00Z" },
  { id: 2, machineId: 12, status: "open", kind: "owed", itemCode: "BRG-6205", itemName: "Bearing 6205", qty: 1, raisedAt: "2026-12-11T08:00:00Z" },
  { id: 3, machineId: 11, status: "open", kind: "owed", itemCode: "BRG-6205", itemName: "Bearing 6205", qty: 1, raisedAt: "2026-12-12T08:00:00Z" },   // same machine twice → still 1 machine
  { id: 4, machineId: 13, status: "open", kind: "owed", itemCode: "MTR-1HP", itemName: "Motor 1 HP", qty: 1, raisedAt: "2026-12-12T08:00:00Z" },
  { id: 5, machineId: 13, status: "resolved", kind: "owed", itemCode: "SW-01", itemName: "Switch", qty: 1 },                                          // closed → not listed
  { id: 6, machineId: 14, status: "open", kind: "owed", itemCode: "SW-02", itemName: "Switch 2", qty: 1 },                                           // finished machine → not listed
  { id: 7, machineId: 12, status: "open", kind: "fault", description: "Loose wire" },                                                               // no part → not listed
];
const pendingLog = [{ id: 90, code: "GSK-9", name: "Gasket 9", pendingQty: 3, serialNo: "A3", bomKey: "R-15", date: "2026-12-09" }];
const items = { Bearings: [{ code: "BRG-6205", name: "Bearing 6205", stock: 1 }], Motors: [{ code: "MTR-1HP", name: "Motor 1 HP", stock: 0 }] };

test("partsBlocking groups open owed / not-issued parts by part, most machines first", () => {
  const g = partsBlocking({ lines: owedPartLines({ items: jobs, pendingLog, machines: prodMachines }), items });
  assert.deepEqual(g.map((x) => x.code), ["BRG-6205", "GSK-9", "MTR-1HP"]);
  assert.equal(g[0].machineCount, 2);
  assert.equal(g[0].inStock, 1);
  assert.equal(`${g[0].name} — ${partsBlockingText(g[0])}`, "Bearing 6205 — 2 machines waiting · 1 in stock");
  assert.equal(partsBlockingText(g[2]), "1 machine waiting · 0 in stock");
  assert.deepEqual(g[0].machines.map((m) => m.id), [11, 12]);
  assert.equal(partsBlocking({ lines: [], items }).length, 0);
  assert.equal(flatStockItems(items).length, 2);
});

test("partsBlocking view gate: admin, heads and Stores only", () => {
  assert.equal(canSeePartsBlocking({ isAdmin: true }), true);
  assert.equal(canSeePartsBlocking({ isHead: true }), true);
  assert.equal(canSeePartsBlocking({ canReceiveParts: true }), true);
  assert.equal(canSeePartsBlocking({}), false);
  assert.match(MP, /showPartsBlocking && <PartsBlockingPanel jobs=\{pendingHandoverItems\} pendingLog=\{pendingLog\} machines=\{machineLog\} items=\{items\}/);
  assert.match(MP, /: filter === "partWait" \? started\.filter\(\(m\) => !!partPick && partPick\.ids\.includes\(String\(m\.id\)\)\)/);
});

// ── Item 10: checklist progress ──
test("checklistProgressFor: latest During-Work response in the current department since arrival", () => {
  const tpl = { items: Array.from({ length: 8 }, (_, i) => ({ label: `P${i}` })) };
  const m = { id: 5, currentDepartment: "Mechanical", departmentEnteredAt: "2026-12-18T05:00:00Z" };
  const ans = (n) => Array.from({ length: 8 }, (_, i) => ({ checked: i < n }));
  assert.equal(checklistProgressFor(tpl, [], m), null, "no response yet → nothing (button says N left)");
  const rs = [
    { machineId: 5, department: "Mechanical", stage: "during_work", submittedAt: "2026-12-17T05:00:00Z", answers: ans(8) },   // before arrival → ignored
    { machineId: 5, department: "Mechanical", stage: "during_work", submittedAt: "2026-12-18T06:00:00Z", answers: ans(4) },
    { machineId: 5, department: "Mechanical", stage: "during_work", submittedAt: "2026-12-18T07:00:00Z", answers: ans(6) },   // latest
    { machineId: 5, department: "Assembly", stage: "during_work", submittedAt: "2026-12-18T08:00:00Z", answers: ans(1) },     // other department
    { machineId: 5, department: "Mechanical", stage: "before_transfer", submittedAt: "2026-12-18T09:00:00Z", answers: ans(2) },
    { machineId: 6, department: "Mechanical", stage: "during_work", submittedAt: "2026-12-18T09:00:00Z", answers: ans(3) },  // other machine
  ];
  const p = checklistProgressFor(tpl, rs, m);
  assert.deepEqual(p, { done: 6, total: 8 });
  assert.equal(checklistProgressText(p), "Checklist 6/8");
  assert.equal(checklistProgressFor(null, rs, m), null);
  assert.match(MP, /<CkProgress p=\{checklistProgressFor\(duringTemplateOf\(m\), checklistResponses, m\)\} \/>/);
  assert.match(MP, /<CkProgress p=\{checklistProgressFor\(duringTemplateOf\(machine\), checklistResponses, machine\)\} \/>/);
});
