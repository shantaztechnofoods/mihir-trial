// Data-safety hunt 2026-12-17 (owner 16:40: "fix the 15 holes, and code so strong this can never happen
// again") — pure helpers behind items 1, 2, 3, 5 and 11. Each test fails on the code before the fix
// (the helper did not exist and the handler wrote the unsafe way; the handler-level tests are in
// tests/dataSafetyHunt17Handlers.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { casPendingTake } from "../src/utils/pendingCas.js";
import { adoptSavedPendingIds } from "../src/modules/outward/pendingIdAdopt.js";
import { rollbackSettings } from "../src/utils/settingsRollback.js";
import { sanitizeUserAudit, userCreatedAudit, userDeletedAudit, userStatusAudit, userPasswordAudit } from "../src/modules/users-roles/userAudit.js";
import { reclassifyImportRows } from "../src/modules/vendors/vendorImport.js";
import { reclassifyItemRows, mergeItemLists } from "../src/modules/item-master/itemImport.js";

// ── #2 compare-and-set pending take ──
function fakeDb(rows) {
  const db = new Map(rows.map((r) => [r.id, { ...r }]));
  const calls = [];
  const match = (id, cas) => db.has(id) && (!cas || Math.abs(db.get(id).pendingQty - cas.expectedPendingQty) < 0.00005);
  return {
    db, calls,
    update: async (id, u, cas) => { calls.push(["update", id, u, cas]); if (!match(id, cas)) return { success: false, conflict: !!cas, error: "conflict" }; Object.assign(db.get(id), u); return { success: true }; },
    del: async (id, cas) => { calls.push(["delete", id, cas]); if (!match(id, cas)) return { success: false, conflict: !!cas, error: "conflict" }; db.delete(id); return { success: true }; },
    fetchRow: async (id) => ({ success: true, row: db.has(id) ? { ...db.get(id) } : null }),
  };
}

test("#2 casPendingTake: every write carries expectedPendingQty (compare-and-set) and rounds", async () => {
  const f = fakeDb([{ id: 1, pendingQty: 0.7, issueQty: 0.1 }]);
  const r = await casPendingTake({ id: 1, pendingQty: 0.7, issueQty: 0.1 }, 0.4, f);
  assert.equal(r.success, true);
  assert.equal(r.applied, 0.4);
  assert.equal(r.remaining, 0.3, "0.7 - 0.4 is rounded to 0.3, not 0.29999999999999993");
  assert.deepEqual(f.calls[0][3], { expectedPendingQty: 0.7 });
  assert.equal(f.db.get(1).pendingQty, 0.3);
  assert.equal(f.db.get(1).issueQty, 0.5);
});

test("#2 casPendingTake: a line changed on another device is re-read and only what is STILL short is taken", async () => {
  const f = fakeDb([{ id: 1, pendingQty: 3, issueQty: 7 }]);        // DB: another device already gave 7 of 10
  const r = await casPendingTake({ id: 1, pendingQty: 10, issueQty: 0 }, 5, f);   // this screen still thinks 10 are short
  assert.equal(r.success, true);
  assert.equal(r.conflict, true);
  assert.equal(r.applied, 3, "never more than the 3 still short — no double deduction");
  assert.equal(f.db.has(1), false, "the line is closed");
});

test("#2 casPendingTake: a line closed elsewhere takes nothing (the caller puts it all back in stock)", async () => {
  const f = fakeDb([]);
  const r = await casPendingTake({ id: 9, pendingQty: 4, issueQty: 0 }, 4, f);
  assert.equal(r.success, false);
  assert.equal(r.applied, 0);
  assert.equal(r.gone, true);
});

test("#2 casPendingTake: a non-conflict failure is reported, nothing applied", async () => {
  const r = await casPendingTake({ id: 1, pendingQty: 4 }, 2, { update: async () => ({ success: false, error: "RLS" }), del: async () => ({ success: true }), fetchRow: async () => ({ success: true, row: null }) });
  assert.deepEqual([r.success, r.applied, r.error], [false, 0, "RLS"]);
});

// ── #3 per-line pending id adoption ──
test("#3 adoptSavedPendingIds: two BOM lines with the same code get their OWN ids", () => {
  const a = { issueId: "I1", code: "BOLT", pendingQty: 2 };
  const b = { issueId: "I1", code: "BOLT", pendingQty: 5 };
  const other = { id: 77, issueId: "I0", code: "BOLT", pendingQty: 1 };
  const out = adoptSavedPendingIds([a, b, other], "I1", [{ id: 101, issueId: "I1", code: "BOLT", pendingQty: 2 }, { id: 102, issueId: "I1", code: "BOLT", pendingQty: 5 }]);
  assert.deepEqual(out.map((p) => p.id), [101, 102, 77], "old code gave both lines id 102");
  assert.equal(out[0].pendingQty, 2);
  assert.equal(out[1].pendingQty, 5);
});

test("#3 adoptSavedPendingIds: an id already on screen (realtime first) is not given to a second row", () => {
  const a = { issueId: "I1", code: "BOLT" };
  const out = adoptSavedPendingIds([{ id: 101, issueId: "I1", code: "BOLT" }, a], "I1", [{ id: 101, issueId: "I1", code: "BOLT" }]);
  assert.deepEqual(out.map((p) => p.id), [101, undefined]);
});

// ── #5 settings rollback ──
test("#5 rollbackSettings: a refused save puts back the keys it changed, keeps a newer change", () => {
  const before = { companyName: "Old", gst: "G1", departmentHeads: { a: 1 } };
  const attempted = { companyName: "New", gst: "G1", phone: "999", departmentHeads: { a: 1 } };
  const current = { ...attempted, departmentHeads: { a: 2 } };          // the bell changed heads meanwhile
  const out = rollbackSettings(current, before, attempted);
  assert.equal(out.companyName, "Old");
  assert.equal("phone" in out, false, "a key the failed save added is removed again");
  assert.deepEqual(out.departmentHeads, { a: 2 }, "a change made meanwhile is kept");
  assert.equal(rollbackSettings(before, before, before), before, "nothing changed → same object");
});

test("#5 rollbackSettings: keys the database already saved (partial Admin save) are NOT rolled back (watcher #699)", () => {
  const before = { departmentHeads: { a: 1 }, report: { master: { x: 1 } } };
  const attempted = { departmentHeads: { a: 2 }, report: { master: { x: 2 } } };
  const out = rollbackSettings(attempted, before, attempted, { savedKeys: ["departmentHeads"] });
  assert.deepEqual(out.departmentHeads, { a: 2 }, "saved key keeps the new value");
  assert.deepEqual(out.report, { master: { x: 1 } }, "the key that failed goes back");
  const out2 = rollbackSettings(attempted, before, attempted, { savedKeys: ["report.master"] });
  assert.deepEqual(out2.report, { master: { x: 2 } }, "'report.master' saved keeps report");
  assert.deepEqual(out2.departmentHeads, { a: 1 });
});

test("#2 casPendingTake: a refused write on an UNCHANGED line is not a conflict and is not retried (watcher #699 (4))", async () => {
  const calls = [];
  const r = await casPendingTake({ id: 1, pendingQty: 4 }, 4, {
    update: async () => ({ success: true }),
    del: async (id, cas) => { calls.push(cas); return { success: false, conflict: true, error: "Already given on another device" }; },
    fetchRow: async () => ({ success: true, row: { id: 1, pendingQty: 4 } }),
  });
  assert.equal(calls.length, 1);
  assert.deepEqual([r.success, r.conflict, r.applied], [false, false, 0]);
});

test("#1 Supabase create: the audit logs the departments actually SENT to the server (watcher #699 (3))", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../src/modules/users-roles/UserManagementPage.jsx", import.meta.url), "utf8");
  const a = src.indexOf("const sentDepartments =");
  assert.ok(a > 0, "sentDepartments is computed once");
  const block = src.slice(a, src.indexOf("setCreated({", a));
  assert.match(block, /departments: sentDepartments,/, "the server gets sentDepartments");
  assert.match(block, /userCreatedAudit\(\{[\s\S]*departments: \[\.\.\.sentDepartments\]/, "the audit logs sentDepartments, not form.departments");
});

// ── #1 user audit rows ──
test("#1 user audit rows never carry a password value", () => {
  const e = sanitizeUserAudit({ type: "user_edit", newValue: { role: "x", password: "Secret#1" }, details: { pw: "Secret#1", passwordChanged: true, nested: { newPassword: "s" } } });
  const text = JSON.stringify(e);
  assert.doesNotMatch(text, /Secret#1/);
  assert.equal(e.details.passwordChanged, true, "a true/false flag stays");
  assert.equal(e.details.nested.newPassword, undefined);
  for (const row of [userCreatedAudit({ id: 1, username: "ram", role: "r", status: "active", password: "Secret#1" }), userPasswordAudit({ id: 1, username: "ram" }, 1, "edit"), userPasswordAudit(null, 5)]) {
    assert.doesNotMatch(JSON.stringify(row), /Secret#1/);
  }
  assert.equal(userDeletedAudit({ id: 1, username: "ram", role: "r", status: "active" }).type, "user_delete");
  assert.equal(userStatusAudit({ id: 1, username: "ram" }, "active", "disabled").type, "user_disabled");
  assert.equal(userStatusAudit({ id: 1, username: "ram" }, "disabled", "active", "edit").details.via, "edit");
});

// ── #11 de-duplicate against a FRESH list ──
test("#11 reclassifyImportRows: a 'new' vendor added on another device meanwhile becomes an update, not a duplicate", () => {
  const rows = [{ _status: "ready", name: "Shree  Steel" }, { _status: "ready", name: "shree steel" }, { _status: "ready", name: "Brand New" }, { _status: "ready", name: "Gone Co" }];
  const fresh = [{ id: "v9", name: "Shree Steel" }, { id: "v8", name: "Gone Co", archived: true }];
  const out = reclassifyImportRows(rows, fresh);
  assert.deepEqual(out.map((r) => r._status), ["update", "duplicate", "ready", "archived"]);
  assert.equal(out[0]._existingId, "v9");
});

test("#11 reclassifyItemRows: a 'new' item that now exists (code or name) fills it instead of a '-2' copy", () => {
  const fresh = { Mechanical: [{ code: "BOLT-1", name: "Bolt M8" }], Electrical: [{ code: "FUSE", name: "Fuse 10A" }] };
  const out = reclassifyItemRows([{ _status: "ready", code: "bolt-1", name: "x" }, { _status: "ready", code: "", name: "fuse 10a" }, { _status: "ready", code: "", name: "Washer" }], fresh);
  assert.deepEqual(out.map((r) => [r._status, r._existingCode, r._existingCategory]), [["update", "BOLT-1", "Mechanical"], ["update", "FUSE", "Electrical"], ["ready", undefined, undefined]]);
  const merged = mergeItemLists(fresh, { Mechanical: [{ code: "bolt-1", name: "stale copy" }, { code: "NEW", name: "Just added here" }] });
  assert.deepEqual(merged.Mechanical.map((i) => i.code), ["BOLT-1", "NEW"], "the fresh row wins; a row only on screen is kept");
});
