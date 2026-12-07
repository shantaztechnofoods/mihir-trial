// 2026-12-06 — pending jobs + rack abort fixes (fix/pending-rack).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canActOnPendingJob, pendingJobOwnedBy, pendingJobActorDepartment,
  pendingJobNeedsClose, planFitOnReceipt, fitToastTitle,
} from "../src/modules/pending-jobs/pendingJobs.js";
import { abortPathFor, abortHoldReason, abortAskAdminMessage, machineLabelOf } from "../src/modules/outward/abortMachine.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── 1. Part received → fitted to the machine ─────────────────────────────────
test("planFitOnReceipt: a receipt that was added to stock is issued out to the machine", () => {
  assert.deepEqual(planFitOnReceipt({ stockInwarded: true, itemCode: "P-1", category: "Spares", qty: 2, canIssue: true }), { fit: true, why: "" });
});
test("planFitOnReceipt: nothing to issue when no stock was added", () => {
  assert.equal(planFitOnReceipt({ stockInwarded: false, itemCode: "P-1", category: "Spares", qty: 2, canIssue: true }).fit, false);
  assert.equal(planFitOnReceipt({ stockInwarded: true, itemCode: "", category: null, qty: 2, canIssue: true }).why, "not-in-item-master");
  assert.equal(planFitOnReceipt({ stockInwarded: true, itemCode: "P-1", category: "Spares", qty: 0, canIssue: true }).why, "no-qty");
});
test("planFitOnReceipt: a user who cannot issue stock is reported, not silently skipped", () => {
  assert.deepEqual(planFitOnReceipt({ stockInwarded: true, itemCode: "P-1", category: "Spares", qty: 1, canIssue: false }), { fit: false, why: "no-permission" });
});
test("fit toast names the machine", () => {
  assert.equal(fitToastTitle({ serialNo: "SN-9", bomKey: "M1" }), "Part received · fitted to SN-9");
  assert.equal(fitToastTitle({ bomKey: "M1" }), "Part received · fitted to M1");
});
test("handleReceivePendingItem issues the received qty out through the outward path, audited", () => {
  const src = read("src/modules/pending-jobs/handlers.js");
  const i = src.indexOf("const handleReceivePendingItem");
  const body = src.slice(i, src.indexOf("const handleIssuePendingPart"));
  assert.match(body, /planFitOnReceipt\(/);
  // Supabase: fit_pending_part (migration 078) does the issue; local: client stock-out.
  assert.match(body, /await fitPendingPart\(id, \{ qty: recvQty, receiptId: receipt\.id/);
  assert.match(body, /handleUpdateStock\(cat, p\.itemCode, -recvQty/);
  assert.match(body, /handleAddOutward\(\{/);
  assert.match(body, /type: "pending_item_fitted"/);
  assert.match(body, /type: "pending_item_fit_failed"/);
  // the issue comes AFTER the receipt succeeded
  assert.ok(body.indexOf("receivePendingPart(") < body.indexOf("planFitOnReceipt("));
  assert.ok(body.indexOf("if (!res.success) return res;") < body.indexOf("planFitOnReceipt("));
});

// ── 2. The owing department, the department holding the machine, or admin ────
// 2026-12-07 (owner, restore 950a982 — fix/mt-regressions): the department that
// HOLDS the machine may close / receive again (database pending_can_act).
const job = { id: 1, machineId: 7, assignedDepartment: "Electrical", status: "open" };
const mach = { id: 7, currentDepartment: "Testing" };
test("the department holding the machine can close / receive work owed by another department (restored)", () => {
  assert.equal(canActOnPendingJob({ job, machine: mach, myDepartments: ["Testing"], canFinish: true }), true);
  assert.equal(canActOnPendingJob({ job, machine: mach, myDepartments: ["Testing"], canFinish: true, action: "receive" }), true);
  assert.equal(canActOnPendingJob({ job, machine: mach, myDepartments: ["Assembly"], canFinish: true }), false, "a third department still cannot");
});
test("assigned department and admin can act", () => {
  assert.equal(canActOnPendingJob({ job, machine: mach, myDepartments: ["Electrical"], canFinish: true }), true);
  assert.equal(canActOnPendingJob({ job, machine: mach, isAdmin: true }), true);
  assert.equal(canActOnPendingJob({ job, machine: mach, myDepartments: ["Electrical"], canFinish: false }), false);
});
test("unassigned job falls back to the machine's department; Stores parts to inward permission", () => {
  assert.equal(pendingJobOwnedBy({ assignedDepartment: "" }, mach, ["Testing"]), true);
  assert.equal(pendingJobOwnedBy({ assignedDepartment: "" }, mach, ["Assembly"]), false);
  assert.equal(canActOnPendingJob({ job: { assignedDepartment: "Stores" }, machine: mach, myDepartments: ["Stores"], canInward: true, action: "receive" }), true);
  assert.equal(canActOnPendingJob({ job: { assignedDepartment: "Stores" }, machine: mach, myDepartments: ["Stores"], canInward: true, action: "complete" }), false);
});
test("actor's real department is recorded", () => {
  assert.equal(pendingJobActorDepartment({ currentUser: { departments: ["Electrical"] }, job, machine: mach }), "Electrical");
  assert.equal(pendingJobActorDepartment({ currentUser: { departments: ["Testing"] }, job, machine: mach }), "Testing");
  // 2026-12-07 (fix/mt-regressions) — an admin without a department records the machine's current department, never "Admin".
  assert.equal(pendingJobActorDepartment({ currentUser: { role: "Admin", departments: [] }, job, machine: mach }), mach.currentDepartment || mach.stage);
  const src = read("src/modules/pending-jobs/handlers.js");
  assert.doesNotMatch(src, /const receivedInDepartment = p\.assignedDepartment \|\|/);
});

// ── 3. Close job for a fully received part ───────────────────────────────────
test("pendingJobNeedsClose: received in full but still open", () => {
  assert.equal(pendingJobNeedsClose({ status: "open", itemCode: "P", qty: 2, receivedQty: 2 }), true);
  assert.equal(pendingJobNeedsClose({ status: "open", itemCode: "P", qty: 2, receivedQty: 1 }), false);
  assert.equal(pendingJobNeedsClose({ status: "open", itemName: "Belt", qty: null, receivedAt: "2026-12-06" }), true);
  assert.equal(pendingJobNeedsClose({ status: "resolved", itemCode: "P", qty: 2, receivedQty: 2 }), false);
  assert.equal(pendingJobNeedsClose({ status: "open", description: "paint", qty: null }), false);
  assert.match(read("src/modules/machine-tracker/MachinePage.jsx"), /pendingJobNeedsClose\(p\)[\s\S]{0,400}Close job/);
});

// ── 4. raisedInDepartment at Accept ──────────────────────────────────────────
// 2026-12-07 (owner, restore 950a982 — fix/mt-regressions): back to the SENDING department.
test("Accept-time pending items are raised in the sending department (restored)", () => {
  const src = read("src/modules/machine-tracker/handlers.js");
  assert.match(src, /raisedInHandoverId: handoverId,[\s\S]{0,300}raisedInDepartment: handover\.fromDepartment/);
  assert.match(src, /details: \{ handoverId, machineId: handover\.machineId, raisedInDepartment: handover\.fromDepartment/);
});

// ── 6. Abort uses sanctioned paths ───────────────────────────────────────────
test("abort: rack machine → rack_remove_machine, direct → hold, else ask Super Admin", () => {
  assert.equal(abortPathFor({ stage: "BOM Issued" }), "rack");
  assert.equal(abortPathFor({ stage: "Assembly" }), "hold");
  assert.equal(abortPathFor(null), "hold");
  assert.equal(machineLabelOf({ serialNo: "SN-1" }, 5), "SN-1");
  assert.match(abortHoldReason("SN-1"), /Ask Super Admin to delete SN-1/);
  assert.match(abortAskAdminMessage("SN-1"), /^Ask Super Admin to delete SN-1/);
  const src = read("src/modules/outward/handlers.js");
  const body = src.slice(src.indexOf("const handleAbortMachineCreate"), src.indexOf("const handleRemoveRackMachine"));
  assert.match(body, /rpc\("rack_remove_machine"/);
  assert.match(body, /appendMachineHistory\(/);
  assert.doesNotMatch(body, /await machineDelete\(/);   // refused since migration 070
  // local state is not cleared before the database confirms
  assert.ok(body.indexOf("rpc(\"rack_remove_machine\"") < body.indexOf("dropLocal();\n          if (outIds"));
});

// ── 7. BOM rollback checks { success:false } ─────────────────────────────────
test("BOM rollback reports parts that were not returned", () => {
  const src = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(src, /const notReturned = rollbacks\.filter\(\(r\) => !r\.ok\)/);
  assert.match(src, /NOT returned to stock/);
});

// ── 5. Zero-row update filtered by RLS is not "already done" ─────────────────
test("explainZeroRowUpdate: refused vs already done", async () => {
  const { explainZeroRowUpdate, NOT_ALLOWED_JOB_MSG } = await import("../src/stores/pendingItemsStore.js");
  assert.equal(NOT_ALLOWED_JOB_MSG, "You can't change this job.");
  assert.equal(explainZeroRowUpdate({ status: "open" }, "resolve"), NOT_ALLOWED_JOB_MSG);
  assert.equal(explainZeroRowUpdate(null, "receive"), NOT_ALLOWED_JOB_MSG);
  assert.equal(explainZeroRowUpdate({ status: "resolved" }, "resolve"), "Item is already resolved.");
  assert.equal(explainZeroRowUpdate({ status: "open", received_at: "2026-12-06" }, "receive"), "This job is already received or completed.");
  const src = read("src/stores/pendingItemsStore.js");
  assert.match(src, /if \(!data\)  return \{ success: false, error: await zeroRowReason\(c, id, "resolve"\) \};/);
  assert.match(src, /if \(!data\)  return \{ success: false, error: await zeroRowReason\(c, id, "receive"\) \};/);
});
