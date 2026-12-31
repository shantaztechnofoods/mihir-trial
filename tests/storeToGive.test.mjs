// Store "To give" list (owner 2026-12-31 10:16): every open part owed by Stores, oldest first, ready only when
// stock covers the full qty after older jobs (same queue rule as Parts arrived).
import test from "node:test";
import assert from "node:assert/strict";
import { storeToGiveList } from "../src/modules/pending-stock/storeToGive.js";

const owed = (id, machineId, itemCode, qty, raisedAt, extra = {}) => ({ id, machineId, itemCode, itemName: itemCode, qty, raisedAt, status: "open", kind: "owed", assignedDepartment: "Stores", source: "not_issued", receivedQty: 0, ...extra });
const machines = [{ id: 1, serialNo: "SN-1", currentDepartment: "Mechanical" }, { id: 2, serialNo: "SN-2", currentDepartment: "BOM Issued" }];
const items = { Mechanical: [{ code: "GBX", name: "Gearbox", unit: "Nos", stock: 5 }] };

test("lists every open owed part, oldest first, with the holding department", () => {
  const rows = storeToGiveList({ jobs: [owed(2, 2, "GBX", 1, "2026-12-02"), owed(1, 1, "GBX", 2, "2026-12-01")], machines, items });
  assert.deepEqual(rows.map((r) => r.jobId), [1, 2]);
  assert.deepEqual(rows.map((r) => r.department), ["Mechanical", "Assembly"]);
  assert.ok(rows.every((r) => r.ready));
});
test("ready only when stock covers the full qty after older jobs; a younger job never jumps the queue", () => {
  const rows = storeToGiveList({ jobs: [owed(1, 1, "GBX", 6, "2026-12-01"), owed(2, 2, "GBX", 1, "2026-12-02")], machines, items });
  assert.deepEqual(rows.map((r) => r.ready), [false, false]);
});
test("a part not in the Item Master is listed as waiting", () => {
  const rows = storeToGiveList({ jobs: [owed(1, 1, "NEW-1", 1, "2026-12-01")], machines, items });
  assert.equal(rows.length, 1); assert.equal(rows[0].ready, false);
});
test("closed, received or non-store jobs and unknown machines are left out", () => {
  const rows = storeToGiveList({ jobs: [
    owed(1, 1, "GBX", 1, "2026-12-01", { status: "done" }), owed(2, 1, "GBX", 1, "2026-12-01", { receivedQty: 1 }),
    { id: 3, machineId: 1, description: "Wire lamp", kind: "owed", assignedDepartment: "Electrical", status: "open", qty: 1 },
    owed(4, 99, "GBX", 1, "2026-12-01"),
  ], machines, items });
  assert.equal(rows.length, 0);
});
