// tests/dataHealth.test.mjs — utils/dataHealth.js (show-only self-check).
// Each check: a clean fixture finds nothing, a broken one finds exactly the bad rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  runHealthChecks, healthSummary, flattenItems, MAX_EXAMPLES,
  checkStock, checkItemNameUnit, checkDuplicateCodes, checkReceivedNoDate, checkPoLines,
  checkStuckMachines, checkOrphanHandovers, checkOpenJobsOnReady, checkDuplicateSerials,
} from "../src/utils/dataHealth.js";

const item = (o = {}) => ({ code: "RM-1", name: "Bolt", unit: "pcs", stock: 5, ...o });
const DAY = 24 * 60 * 60 * 1000;
// Wednesday 2 Dec 2026 noon local; Tuesday is the factory's weekly off.
const NOW = new Date(2026, 11, 2, 12, 0, 0).getTime();
const NO_OFF = { department_workflow: { weekly_off_days: [], holidays: [] } };

test("clean data: no problems, summary says All good", () => {
  const r = runHealthChecks({
    items: { Hardware: [item(), item({ code: "RM-2", stock: 0 })] },
    pos: [{ id: "PO-1", status: "received", receivedDate: "2026-12-01", lineItems: [{ code: "RM-1", qty: 2, rate: 0 }] },
          { id: "PO-2", status: "draft", lineItems: [{ code: "RM-1", qty: 0 }] }],
    machineLog: [{ id: "m1", bomKey: "M-10", serialNo: "1", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: new Date(NOW - DAY).toISOString() },
                 { id: "m2", bomKey: "M-10", serialNo: "2", stage: "Ready", status: "completed" }],
    handovers: [{ id: "h1", machineId: "m1", status: "accepted" }],
    pendingHandoverItems: [{ id: "j1", machineId: "m2", status: "resolved" }],
    settings: NO_OFF, nowMs: NOW,
  });
  assert.deepEqual(r, []);
  assert.equal(healthSummary(r), "All good ✓");
  assert.deepEqual(runHealthChecks(), []);
});

test("flattenItems reads the grouped {category: [items]} shape", () => {
  assert.deepEqual(flattenItems({ A: [item()], B: [item({ code: "X" })] }).map((i) => [i.code, i.category]), [["RM-1", "A"], ["X", "B"]]);
  assert.deepEqual(flattenItems(null), []);
});

test("stock: negative and non-number flagged; zero and positive are fine", () => {
  assert.deepEqual(checkStock([item(), item({ stock: 0 })]), []);
  const r = checkStock([item({ code: "A", stock: -2 }), item({ code: "B", stock: "5" }), item({ code: "C", stock: NaN }), item({ code: "D" })]);
  assert.deepEqual(r.map((x) => x.ref), ["A", "B", "C"]);
});

test("name / unit: blank or whitespace flagged", () => {
  assert.deepEqual(checkItemNameUnit([item()]), []);
  const r = checkItemNameUnit([item({ code: "A", name: " " }), item({ code: "B", unit: "" }), item({ code: "C" })]);
  assert.deepEqual(r.map((x) => x.ref), ["A", "B"]);
  assert.match(r[1].label, /no unit/);
});

test("duplicate codes: case and space variants grouped; distinct codes fine", () => {
  assert.deepEqual(checkDuplicateCodes([item({ code: "RM-1" }), item({ code: "RM-10" })]), []);
  const r = checkDuplicateCodes([item({ code: "rm-1" }), item({ code: "RM 1" }), item({ code: "RM_1" }), item({ code: "RM-2" })]);
  assert.equal(r.length, 0, "\"RM 1\" vs \"rm-1\" differ by a dash, not only case/space");
  const r2 = checkDuplicateCodes([item({ code: "rm-1" }), item({ code: "RM-1 " }), item({ code: "R M-1" }), item({ code: "RM-2" })]);
  assert.equal(r2.length, 1);
  assert.match(r2[0].label, /"rm-1", "RM-1 ", "R M-1"/);
});

test("received PO with no received date", () => {
  assert.deepEqual(checkReceivedNoDate([{ id: "P1", status: "received", receivedDate: "2026-12-01" }, { id: "P2", status: "ordered", receivedDate: null }]), []);
  assert.deepEqual(checkReceivedNoDate([{ id: "P3", status: "received", receivedDate: null }, { id: "P4", status: "received", receivedDate: "" }]).map((x) => x.ref), ["P3", "P4"]);
});

test("PO lines: qty <= 0 or missing rate on approved+ POs only; rate 0 is allowed", () => {
  const ok = [
    { id: "P1", status: "approved", lineItems: [{ code: "A", qty: 1, rate: 0 }] },
    { id: "P2", status: "pending", lineItems: [{ code: "A", qty: 0 }] },
    { id: "P3", status: "draft", lineItems: [{ code: "A", qty: 1 }] },
    { id: "P4", status: "rejected", lineItems: [{ code: "A", qty: -1 }] },
  ];
  assert.deepEqual(checkPoLines(ok), []);
  const r = checkPoLines([
    { id: "B1", status: "approved", lineItems: [{ code: "A", qty: 0, rate: 5 }] },
    { id: "B2", status: "ordered", lineItems: [{ code: "A", qty: 2 }] },
    { id: "B3", status: "received", lineItems: [{ code: "A", qty: 2, rate: "" }, { code: "B", qty: 1, rate: 3 }] },
  ]);
  assert.deepEqual(r.map((x) => x.ref), ["B1", "B2", "B3"]);
  assert.match(r[0].label, /qty 0/);
  assert.match(r[1].label, /no rate/);
});

test("stuck machines: over 3x target flagged; on hold / waiting hand-over / Ready / unknown dept skipped", () => {
  const at = (days) => new Date(NOW - days * DAY).toISOString();
  // Electrical target 1 day (default).
  const ms = [
    { id: "ok", bomKey: "M", serialNo: "1", currentDepartment: "Electrical", departmentEnteredAt: at(2) },
    { id: "stuck", bomKey: "M", serialNo: "2", currentDepartment: "Electrical", departmentEnteredAt: at(4) },
    { id: "hold", currentDepartment: "Electrical", departmentEnteredAt: at(10), holdActive: true },
    { id: "link", currentDepartment: "Electrical", departmentEnteredAt: at(10), pendingHandoverId: "h9" },
    { id: "hov", currentDepartment: "Electrical", departmentEnteredAt: at(10) },
    { id: "ready", stage: "Ready", status: "completed", currentDepartment: "Ready", departmentEnteredAt: at(100) },
    { id: "bom", stage: "BOM Issued", departmentEnteredAt: at(100) },
    { id: "nodate", currentDepartment: "Electrical" },
    { id: "own", currentDepartment: "Electrical", departmentEnteredAt: at(4), deptDurations: { Electrical: { minutes: 3 * 24 * 60 } } },
  ];
  const r = checkStuckMachines(ms, [{ id: "h1", machineId: "hov", status: "pending" }], NO_OFF, NOW);
  assert.deepEqual(r.map((x) => x.ref), ["stuck"]);
  assert.match(r[0].label, /Electrical: 4× its target time/);
});

test("stuck machines: closed days pause the clock (Tuesday off by default)", () => {
  // Entered just over 3 days before Wed 2 Dec noon. Electrical target is 1 day:
  // with no off days that is > 3× (stuck); minus Tuesday it is ~2× (not stuck).
  const m = [{ id: "a", currentDepartment: "Electrical", departmentEnteredAt: new Date(NOW - 3 * DAY - 60000).toISOString() }];
  assert.equal(checkStuckMachines(m, [], NO_OFF, NOW).length, 1, "just over 3 days with no off days");
  assert.equal(checkStuckMachines(m, [], {}, NOW).length, 0, "Tuesday does not count");
});

test("orphan hand-overs: only a WAITING hand-over to a missing machine", () => {
  const ms = [{ id: "m1" }];
  assert.deepEqual(checkOrphanHandovers(ms, [{ id: "h1", machineId: "m1", status: "pending" }, { id: "h2", machineId: "gone", status: "accepted" }]), []);
  assert.deepEqual(checkOrphanHandovers(ms, [{ id: "h3", machineId: "gone", status: "pending" }]).map((x) => x.ref), ["h3"]);
});

test("open job on a Ready machine; resolved or fully received jobs are fine", () => {
  const ms = [{ id: "r", bomKey: "M", serialNo: "5", stage: "Ready", status: "completed" }, { id: "w", stage: "Trial" }];
  assert.deepEqual(checkOpenJobsOnReady(ms, [
    { machineId: "r", status: "resolved" },
    { machineId: "r", status: "open", itemCode: "A", receivedAt: "2026-12-01" },
    { machineId: "w", status: "open", description: "fix" },
  ]), []);
  const r = checkOpenJobsOnReady(ms, [{ machineId: "r", status: "open", description: "Paint chipped" }, { machineId: "r", status: "open", itemName: "Motor" }]);
  assert.equal(r.length, 2);
  assert.match(r[0].label, /Paint chipped/);
});

test("duplicate serials: same BOM + serial flagged; other BOM, blank or cancelled fine", () => {
  assert.deepEqual(checkDuplicateSerials([
    { id: "1", bomKey: "M-10", serialNo: "7" }, { id: "2", bomKey: "R-10", serialNo: "7" },
    { id: "3", bomKey: "M-10", serialNo: "" }, { id: "4", bomKey: "M-10", serialNo: "" },
    { id: "5", bomKey: "M-10", serialNo: "8" }, { id: "6", bomKey: "M-10", serialNo: "8", status: "cancelled" },
  ]), []);
  const r = checkDuplicateSerials([{ id: "1", bomKey: "M-10", serialNo: "s-9" }, { id: "2", bomKey: "M-10", serialNo: "S-9 " }]);
  assert.equal(r.length, 1);
  assert.match(r[0].label, /used by 2 machines/);
});

test("runner: errors first, counts and at most 5 examples, summary wording", () => {
  const bad = Array.from({ length: 7 }, (_, n) => item({ code: `N${n}`, stock: -1 }));
  const r = runHealthChecks({ items: { A: [...bad, item({ code: "U", unit: "" })] }, pos: [{ id: "P", status: "received" }] });
  assert.deepEqual(r.map((x) => [x.id, x.severity]), [["stock-invalid", "error"], ["item-name-unit-missing", "warn"], ["po-received-no-date", "warn"]]);
  assert.equal(r[0].count, 7);
  assert.equal(r[0].examples.length, MAX_EXAMPLES);
  assert.equal(r[0].where, "inventory");
  assert.equal(healthSummary(r), "3 things to check");
  assert.equal(healthSummary(r.slice(0, 1)), "1 thing to check");
});
