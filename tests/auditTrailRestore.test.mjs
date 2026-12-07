// 2026-12-07 — fix/audit-trail: regression-hunt 12-reports items 4 + 5 (#406)
// and English labels for the newer audit types.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeAuditRows } from "../src/modules/audit-trail/auditMerge.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const page = () => read("src/modules/audit-trail/AuditHistoryPage.jsx");

test("item 4: a local-only failed save stays visible after someone logs a newer action", () => {
  const failed = { ts: "2026-12-07T09:00:00.000Z", type: "po_approved", ref: "PO-7", action: "Approved PO-7" };
  const remote = [
    { id: 9, ts: "2026-12-07T09:30:00.000Z", type: "login", ref: "", action: "Login", user: "Someone Else" },
    { id: 8, ts: "2026-12-07T08:00:00.000Z", type: "po_created", ref: "PO-7", action: "Created PO-7" },
  ];
  const out = mergeAuditRows(remote, [failed]);
  assert.equal(out.length, 3);
  assert.ok(out.includes(failed), "the failed (local-only) row must still be shown");
  assert.deepEqual(out.map((r) => r.ts), [
    "2026-12-07T09:30:00.000Z", "2026-12-07T09:00:00.000Z", "2026-12-07T08:00:00.000Z",
  ]);
});

test("item 4: an older local row already in the DB is still not doubled", () => {
  const remote = [
    { id: 2, ts: "2026-12-07T10:00:00.000Z", type: "login", ref: "", action: "Login" },
    { id: 1, ts: "2026-12-07T09:00:40.000Z", type: "po_approved", ref: "PO-7", action: "Approved PO-7" },
  ];
  const local = [{ ts: "2026-12-07T09:00:00.000Z", type: "po_approved", ref: "PO-7", action: "Approved PO-7" }];
  assert.deepEqual(mergeAuditRows(remote, local).map((r) => r.id), [2, 1]);
});

test("item 4: works with no DB rows at all (first read failed)", () => {
  const local = [{ ts: "2026-12-07T09:00:00.000Z", type: "login", ref: "", action: "Login" }];
  assert.equal(mergeAuditRows(null, local).length, 1);
});

test("item 5: Supabase mode follows the local log at once, not only after the DB read", () => {
  const src = page();
  // The live-mode subscription must set the rows from the local log it is handed
  // before (and independent of) the DB pull.
  assert.match(src, /subscribeAudit\(\(next\) => \{\s*if \(cancelled\) return;\s*setLogs\(merge(?:AuditRows|Live)\(remoteRef\.current \|\| \[\], next\)\);\s*pull\(\);/);
  assert.doesNotMatch(src, /subscribeAudit\(\(\) => \{ pull\(\); \}\)/);
});

test("audit types have English labels: pending part fit, work day override, backups", () => {
  const src = page();
  const meta = src.slice(src.indexOf("const TYPE_META"), src.indexOf("function fmtTs"));
  for (const t of ["pending_item_fitted", "pending_item_fit_failed", "work_day_override_set",
                   "data_backup_downloaded", "data_backup_failed"]) {
    assert.match(meta, new RegExp(`\\b${t}:\\s*\\{\\s*label: "[A-Za-z ()-]+"`), `${t} needs an English label`);
  }
});

test("item 4 + #406: with older DB pages not loaded, a local row below the loaded window is not shown", () => {
  const remote = [
    { id: 2, ts: "2026-12-07T10:00:00.000Z", type: "login", ref: "", action: "Login" },
    { id: 1, ts: "2026-12-07T09:00:00.000Z", type: "login", ref: "", action: "Login" },
  ];
  const old = { ts: "2026-12-01T09:00:00.000Z", type: "po_approved", ref: "PO-1", action: "Approved PO-1" };
  const failed = { ts: "2026-12-07T09:30:00.000Z", type: "po_approved", ref: "PO-7", action: "Approved PO-7" };
  const partial = mergeAuditRows(remote, [failed, old], { complete: false });
  assert.deepEqual(partial.map((r) => r.ts), [remote[0].ts, failed.ts, remote[1].ts]);
  assert.equal(mergeAuditRows(remote, [failed, old]).length, 4, "all pages loaded: the old local-only row shows");
  assert.match(page(), /complete: !hasOlderRef\.current/);
});
