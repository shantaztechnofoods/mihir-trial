// Admin Undo of a wrong Inward / Manual Outward entry (2026-12-05) — pure rules.
process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const U = await import("../src/utils/stockEntryUndo.js");

const NOW = Date.parse("2026-12-05T13:00:00Z");   // 18:30 IST
const admin = { isAdmin: true, canAdjust: true, now: NOW };
const inward = { id: NOW - 60 * 60 * 1000, date: "05 Dec 2026", code: "C1", item: "Bolt", unit: "pcs", qty: 10, notes: "INV-1" };
const manualOut = { id: NOW - 2 * 60 * 60 * 1000, type: "manual", ref: "MANUAL", date: "05 Dec 2026", note: "x", dept: "Prod",
  items: [{ code: "C1", name: "Bolt", unit: "pcs", issueQty: 4, pendingQty: 0 }] };

test("admin roles: only super_admin and Admin", () => {
  assert.equal(U.isAdminUser({ role: "super_admin" }), true);
  assert.equal(U.isAdminUser({ role: "Admin" }), true);
  assert.equal(U.isAdminUser({ role: "Store Manager" }), false);
  assert.equal(U.isAdminUser(null), false);
});

test("eligible: recent manual inward and plain manual outward, admin with inventory.adjust", () => {
  assert.equal(U.canUndoEntry("inward", inward, admin).ok, true);
  assert.equal(U.canUndoEntry("outward", manualOut, admin).ok, true);
});

test("not admin or no inventory.adjust → no undo", () => {
  assert.equal(U.canUndoEntry("inward", inward, { ...admin, isAdmin: false }).ok, false);
  assert.equal(U.canUndoEntry("inward", inward, { ...admin, canAdjust: false }).ok, false);
});

test("PO receive inward is skipped (Reverse Receive owns it)", () => {
  const r = U.canUndoEntry("inward", { ...inward, fromPO: "PO-1" }, admin);
  assert.equal(r.ok, false); assert.match(r.reason, /Reverse Receive/);
});

test("BOM issue and machine-linked outward are skipped", () => {
  assert.equal(U.canUndoEntry("outward", { ...manualOut, type: "bom", ref: "BOM-1" }, admin).ok, false);
  assert.equal(U.canUndoEntry("outward", { ...manualOut, serialNo: "SN-9" }, admin).ok, false);
  assert.equal(U.canUndoEntry("outward", { ...manualOut, issueId: 5 }, admin).ok, false);
  assert.equal(U.canUndoEntry("outward", { ...manualOut, ref: "POUCH-1" }, admin).ok, false);
});

test("24 hour window: by timestamp, by created_at, and by IST date only", () => {
  assert.equal(U.canUndoEntry("inward", { ...inward, id: NOW - 25 * 3600e3 }, admin).ok, false);
  assert.equal(U.isWithinUndoWindow({ id: 7, createdAt: new Date(NOW - 23 * 3600e3).toISOString() }, NOW), true);
  assert.equal(U.isWithinUndoWindow({ id: 7, createdAt: new Date(NOW - 30 * 3600e3).toISOString() }, NOW), false);
  // DB id (not a timestamp), date only: today and yesterday (IST) count, older does not.
  assert.equal(U.isWithinUndoWindow({ id: 7, date: "2026-12-05" }, NOW), true);
  assert.equal(U.isWithinUndoWindow({ id: 7, date: "2026-12-04" }, NOW), true);
  assert.equal(U.isWithinUndoWindow({ id: 7, date: "2026-12-03" }, NOW), false);
  assert.equal(U.isWithinUndoWindow({ id: 7 }, NOW), false);
});

test("already undone (local marker or audit marker) → no second undo", () => {
  assert.equal(U.canUndoEntry("inward", { ...inward, undoneAt: "x" }, admin).ok, false);
  const map = U.undoneMapFromAudit([{ type: "stock_entry_undone", ref: `inward:${inward.id}`, user: "Mihir", details: { reason: "typo" } }]);
  assert.equal(U.canUndoEntry("inward", inward, { ...admin, undoneMap: map }).ok, false);
  assert.deepEqual(U.undoneInfo("inward", inward, map), { undoneAt: "", undoneBy: "Mihir", reason: "typo" });
  // Supabase audit row shape (snake_case) also works; other types are ignored.
  const m2 = U.undoneMapFromAudit([{ type: "stock_entry_undone", ref: "outward:9", user_name: "A", created_at: "t", details: { reason: "r" } }, { type: "inward_manual", ref: "inward:1" }]);
  assert.equal(m2.size, 1); assert.equal(m2.get("outward:9").undoneBy, "A");
});

test("negative guard: undoing an inward never takes stock below zero", () => {
  assert.equal(U.checkInwardUndoStock(10, 10).ok, true);
  assert.equal(U.checkInwardUndoStock(25, 10).ok, true);
  const r = U.checkInwardUndoStock(6, 10);
  assert.equal(r.ok, false); assert.match(r.error, /already used/);
  assert.equal(U.checkInwardUndoStock(5, 0).ok, false);
});

test("movement direction: inward undo takes out, outward undo puts back", () => {
  assert.equal(U.undoMovementFor("inward", inward).delta, -10);
  assert.equal(U.undoMovementFor("outward", manualOut).delta, 4);
  assert.equal(U.undoMovementFor("outward", manualOut).code, "C1");
});

test("the handler's stock event is a manual_adjustment (inventory.adjust, migration 074)", async () => {
  const { inferMovementType } = await import("../src/stores/stockMovementsStore.js");
  assert.equal(inferMovementType("Undo Inward entry (stock adjust)", -10), "manual_adjustment");
  assert.equal(inferMovementType("Undo Manual Outward entry (stock adjust)", 4), "manual_adjustment");
  const src = fs.readFileSync(new URL("../src/modules/inward/handlers.js", import.meta.url), "utf8");
  assert.match(src, /Undo \$\{label\} entry \(stock adjust\)/);
  assert.match(src, /type: "stock_entry_undone"/);
});
