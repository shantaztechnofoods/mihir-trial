// Migration 102 (roles audit 2026-12-11 #1 #3 #7 #9; owner 2026-12-14 11:18):
// stock movement sign by type, Pending Stock whole-row delete needs
// pending.clear, item-media overwrite/delete needs inventory.edit, and
// item_history direct inserts need an Item Master permission.
// Static checks of the migration + the client labels / pendingStore fulfil path
// that must keep working. The SQL behaviour itself is proven in
// tests/db/102_db_guards_tests.sql (local Postgres, 33 checks; 20 fail on a 101 build).
//
// Run:  node --experimental-test-module-mocks --test tests/dbGuards102.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => true, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});
const { inferMovementType } = await import("../src/stores/stockMovementsStore.js");
const pending = await import("../src/stores/pendingStore.js");

const MIG = new URL("../supabase/migrations/", import.meta.url);
const F = "102_db_guards_stock_pending_media";
const raw = readFileSync(new URL(`${F}.sql`, MIG), "utf8");
const sql = raw.replace(/--.*$/gm, "");

// Fake client: each awaited chain takes the next response from `queue`; every chain is recorded.
function fakeClient(queue) {
  const chains = [];
  return {
    chains,
    from(table) {
      const ops = []; const b = {};
      chains.push({ table, ops });
      for (const m of ["select", "eq", "gte", "lte", "not", "update", "delete", "insert"]) b[m] = (...args) => { ops.push({ op: m, args }); return b; };
      b.then = (res, rej) => Promise.resolve(queue.shift() || { data: [], error: null }).then(res, rej);
      return b;
    },
  };
}
const quiet = async (fn) => { const o = [console.info, console.error, console.warn]; console.info = console.error = console.warn = () => {}; try { return await fn(); } finally { [console.info, console.error, console.warn] = o; } };
const kinds = (c) => c.chains.map((ch) => ch.ops.find((o) => ["update", "delete"].includes(o.op))?.op);

test("102 exists with a documentation-only rollback; changes no rows and drops nothing", () => {
  assert.ok(existsSync(new URL(`${F}_rollback.sql`, MIG)));
  assert.match(readFileSync(new URL(`${F}_rollback.sql`, MIG), "utf8"), /documentation only — never applied/);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b|\bTRUNCATE\b|\bDROP\s+(TABLE|COLUMN|FUNCTION|POLICY|TRIGGER)\b|\bUPDATE\s+public\./i);
  for (const m of sql.matchAll(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/gi)) assert.ok(m[1], "CREATE OR REPLACE");
  assert.match(sql, /SECURITY DEFINER SET search_path = public, pg_temp/);
});

test("102 A: the sign must match the movement type unless the caller may adjust stock", () => {
  assert.match(sql, /IF NOT public\.has_permission\('inventory', 'adjust'\) THEN/);
  assert.match(sql, /p_movement_type IN \('purchase_in', 'return_in'\) AND COALESCE\(p_qty, 0\) < 0 THEN\s+RETURN false;/);
  assert.match(sql, /p_movement_type IN \('sales_out', 'return_out'\) AND COALESCE\(p_qty, 0\) > 0 THEN\s+RETURN false;/);
  // the app's own flows keep a sign the guard allows
  assert.equal(inferMovementType("Inward", 5), "purchase_in");
  assert.equal(inferMovementType("PO: PO-7 (pending fill not saved)", 5), "purchase_in");
  assert.equal(inferMovementType("Pending part issued: M-1 [S1] — undo (already received elsewhere)", 2), "return_in");
  assert.equal(inferMovementType("Rack remove: M-1 — undo (remove aborted)", -2), "production_issue");
  assert.equal(inferMovementType("Auto-fulfill pending", -2), "production_issue");
  assert.equal(inferMovementType("Pending part issued (received): M-1", -2), "production_issue");
  assert.equal(inferMovementType("BOM rollback: M-1", 3), "production_issue", "positive production_issue = undo, bounded by 087");
  assert.equal(inferMovementType("Undo Inward entry (stock adjust)", -5), "manual_adjustment");
  assert.equal(inferMovementType("PO Receive Reversed: PO-1", -5), "manual_adjustment");
});

test("102 B/C/D: policies are rewritten in place with the narrower check", () => {
  assert.match(sql, /ALTER POLICY pending_delete ON public\.pending_log USING \(\s+\(SELECT public\.has_permission\('pending', 'clear'\)\)\s+OR \(\(SELECT public\.has_permission\('pending', 'fulfill'\)\) AND COALESCE\(pending_qty, 0\) <= 0\)/);
  for (const p of ["item_media_auth_update", "item_media_auth_delete"]) assert.match(sql, new RegExp(`ALTER POLICY ${p} ON storage\\.objects`));
  assert.equal((sql.match(/SELECT public\.has_permission\('inventory', 'edit'\)/g) || []).length >= 3, true);
  assert.match(sql, /name LIKE 'bom-photos\/%' AND \(SELECT public\.has_permission\('outward', 'editBOM'\)\)/);
  assert.match(sql, /ALTER POLICY item_history_insert ON public\.item_history WITH CHECK \(\s+\(SELECT public\.is_active_user\(\)\)\s+AND/);
});

test("[GUARD] deletePending: a Give Material user's delete sets the row to 0 (compare-and-set), then deletes it", async () => {
  CLIENT = fakeClient([{ data: [], error: null }, { data: [{ id: 7 }], error: null }, { data: [{ id: 7 }], error: null }]);
  const r = await quiet(() => pending.deletePending(7, { expectedPendingQty: 5 }));
  assert.equal(r.success, true);
  assert.deepEqual(kinds(CLIENT), ["delete", "update", "delete"]);
  const zero = CLIENT.chains[1].ops;
  assert.deepEqual(zero.find((o) => o.op === "update").args[0], { pending_qty: 0 });
  assert.ok(zero.some((o) => o.op === "gte" && o.args[0] === "pending_qty"), "zero-first keeps the compare-and-set");
  assert.ok(CLIENT.chains[2].ops.some((o) => o.op === "lte" && o.args[0] === "pending_qty"), "second delete only a zero row");
});

test("[GUARD] deletePending: if the delete after zeroing fails, the qty is put back and failure is reported", async () => {
  CLIENT = fakeClient([{ data: [], error: null }, { data: [{ id: 7 }], error: null }, { data: [], error: null }, { data: [{ id: 7 }], error: null }]);
  const r = await quiet(() => pending.deletePending(7, { expectedPendingQty: 5 }));
  assert.equal(r.success, false);
  assert.deepEqual(kinds(CLIENT), ["delete", "update", "delete", "update"]);
  assert.deepEqual(CLIENT.chains[3].ops.find((o) => o.op === "update").args[0], { pending_qty: 5 });
});

test("[LOCK] deletePending: a direct delete that works (pending.clear) sends one DELETE only; another device = conflict", async () => {
  CLIENT = fakeClient([{ data: [{ id: 7 }], error: null }]);
  assert.equal((await quiet(() => pending.deletePending(7, { expectedPendingQty: 5 }))).success, true);
  assert.deepEqual(kinds(CLIENT), ["delete"]);
  CLIENT = fakeClient([{ data: [], error: null }, { data: [], error: null }]);
  const r = await quiet(() => pending.deletePending(7, { expectedPendingQty: 5 }));
  assert.equal(r.conflict, true);
  assert.deepEqual(kinds(CLIENT), ["delete", "update"]);
  CLIENT = fakeClient([{ data: [], error: null }]);
  const r2 = await quiet(() => pending.deletePending(7));
  assert.equal(r2.success, false);
  assert.match(r2.error, /was not deleted/);
  assert.deepEqual(kinds(CLIENT), ["delete"], "no compare-and-set qty → no zero-first fallback");
});
