// Inward safety fixes (2026-12-06): reload-safe undo marker, Enter respects
// inward.submit, Export Log Status column, one date format.
process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const U = await import("../src/utils/stockEntryUndo.js");
const L = await import("../src/modules/inward/inwardLog.js");

const NOW = Date.parse("2026-12-06T08:00:00Z");
const admin = { isAdmin: true, canAdjust: true, now: NOW };
const tempId = NOW - 10 * 60 * 1000;                       // Date.now() at submit
const local = { id: tempId, createdAt: new Date(tempId).toISOString(), date: "6 Dec 2026", code: "C1", item: "Bolt", unit: "pcs", qty: 10 };
// The same entry after a reload: DB id + server created_at (a second later), ISO date.
const reloaded = { id: 4711, createdAt: new Date(tempId + 1200).toISOString(), date: "2026-12-06", code: "C1", item: "Bolt", unit: "pcs", qty: 10, fromPO: "" };
const undoEvent = (entry, details = {}) => ({
  type: U.UNDO_AUDIT_TYPE, ref: U.undoKey("inward", entry), user_name: "Mihir", ts: new Date(NOW).toISOString(),
  details: { kind: "inward", entryId: entry.id, code: entry.code, qty: entry.qty, entryCreatedAt: entry.createdAt, delta: -entry.qty, undoneBy: "Mihir", reason: "wrong qty", ...details },
});

test("undo logged on the temp id still blocks the reloaded DB row (no double stock removal)", () => {
  const map = U.undoneMapFromAudit([undoEvent(local)]);
  assert.equal(U.isEntryUndone("inward", reloaded, map), true);
  const r = U.canUndoEntry("inward", reloaded, { ...admin, undoneMap: map });
  assert.equal(r.ok, false);
  assert.match(r.reason, /already undone/);
  assert.equal(U.undoneInfo("inward", reloaded, map).undoneBy, "Mihir");
});

test("legacy undo event (no code/createdAt in details, remote row shape) still matches via the temp id", () => {
  const legacy = { type: U.UNDO_AUDIT_TYPE, ref: `inward:${tempId}`, user_name: "Mihir", ts: "x", details: { kind: "inward", entryId: tempId, delta: -10, reason: "r" } };
  assert.equal(U.isEntryUndone("inward", reloaded, U.undoneMapFromAudit([legacy])), true);
});

test("natural key does not match a different item, qty, or a far-apart time", () => {
  const map = U.undoneMapFromAudit([undoEvent(local)]);
  assert.equal(U.isEntryUndone("inward", { ...reloaded, code: "C2" }, map), false);
  assert.equal(U.isEntryUndone("inward", { ...reloaded, qty: 11 }, map), false);
  assert.equal(U.isEntryUndone("inward", { ...reloaded, createdAt: new Date(tempId + 10 * 60 * 1000).toISOString() }, map), false);
  assert.equal(U.isEntryUndone("outward", reloaded, map), false);
});

test("applySavedInwardRow swaps the temp id for the DB id and clears savePending", () => {
  const list = [{ ...local, savePending: true }, { id: 1, code: "X" }];
  const out = U.applySavedInwardRow(list, tempId, { id: 4711, createdAt: reloaded.createdAt });
  assert.equal(out[0].id, 4711);
  assert.equal(out[0].createdAt, reloaded.createdAt);
  assert.equal("savePending" in out[0], false);
  assert.equal(out[1], list[1]);
  const failed = U.applySavedInwardRow(list, tempId, null);
  assert.equal(failed[0].id, tempId);
  assert.equal("savePending" in failed[0], false);
  assert.equal(U.applySavedInwardRow(list, 999, { id: 5 }), list);   // nothing to swap (e.g. realtime refetch already did)
});

test("undo is refused while the entry is still saving (temp id)", () => {
  const r = U.canUndoEntry("inward", { ...local, savePending: true }, admin);
  assert.equal(r.ok, false);
  assert.match(r.reason, /still saving/);
  assert.equal(U.canUndoEntry("inward", local, admin).ok, true);
});

test("Export Log: ISO date + Status column; display date is one format", () => {
  const map = U.undoneMapFromAudit([undoEvent(local)]);
  const rows = L.inwardExportRows([reloaded, { ...local, id: 1, code: "C9", createdAt: "" }], map);
  assert.equal(rows[0].Date, "2026-12-06");
  assert.equal(rows[0].Status, "Undone by Mihir · wrong qty");
  assert.equal(rows[1].Date, "2026-12-06");
  assert.equal(rows[1].Status, "");
  assert.ok("Status" in rows[1]);
  assert.equal(L.inwardDisplayDate(reloaded), L.inwardDisplayDate(local));
  assert.doesNotMatch(L.inwardDisplayDate(reloaded), /^\d{4}-/);
});

test("Inward page: Enter in Qty and handleSubmit both check inward.submit; export uses the helpers", () => {
  const s = fs.readFileSync(new URL("../src/modules/inward/InwardPage.jsx", import.meta.url), "utf8");
  assert.match(s, /e\.key === "Enter" && canDo\("inward", "submit"\) && handleSubmit\(\)/);
  const a = s.indexOf("const handleSubmit = async");
  assert.match(s.slice(a, a + 300), /if \(!canDo\("inward", "submit"\)\) return;/);
  assert.match(s, /inwardExportRows\(/);
  assert.match(s, /inwardDisplayDate\(entry\)/);
  const app = fs.readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /applySavedInwardRow\(prev, entry\.id, r\?\.success \? r\.entry : null\)/);
});
