// Migrations 087 / 088 / 089 (owner 2026-12-11 10:36): stock goes up only via
// Inward / PO / Super Admin, Production Head audit scope, Store Manager BOM
// issue. Static checks of the migration files + the client labels that the
// 087 guard must keep working. The SQL behaviour itself is proven in
// tests/db/087_089_db_security_tests.sql (local Postgres, 47 checks).
//
// Run:  node --test tests/dbSecurity087.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});
const { inferMovementType } = await import("../src/stores/stockMovementsStore.js");

const MIG = new URL("../supabase/migrations/", import.meta.url);
const read = (f) => readFileSync(new URL(f, MIG), "utf8");
const code = (f) => read(f).replace(/--.*$/gm, "");
const FILES = ["087_stock_increase_inward_only", "088_audit_production_head_scope", "089_bom_issuer_machine_visibility"];

test("087-089 exist, each with a documentation-only rollback, and are additive", () => {
  for (const f of FILES) {
    assert.ok(existsSync(new URL(`${f}.sql`, MIG)), `${f}.sql`);
    assert.ok(existsSync(new URL(`${f}_rollback.sql`, MIG)), `${f}_rollback.sql`);
    assert.match(read(`${f}_rollback.sql`), /documentation only — never applied/);
    const sql = code(`${f}.sql`);
    assert.doesNotMatch(sql, /\bDELETE\s+FROM\b|^\s*TRUNCATE\b|DROP\s+(TABLE|COLUMN|FUNCTION)|ALTER\s+COLUMN|ALTER\s+TABLE[^;]*\bDROP\b/im, `${f}: no data / schema removal`);
    assert.doesNotMatch(sql, /\bUPDATE\s+public\./i, `${f}: changes no rows`);
    for (const m of sql.matchAll(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/gi)) assert.ok(m[1], `${f}: CREATE OR REPLACE`);
    for (const m of sql.matchAll(/SECURITY DEFINER\s+SET search_path = ([^\n]+)/g)) assert.equal(m[1].trim(), "public, pg_temp", `${f}: pinned search_path`);
    assert.doesNotMatch(sql, /DROP POLICY IF EXISTS (audit_select|machine_select|machine_insert)\b(?!_)/, `${f}: existing policies are not replaced`);
  }
});

test("087: a positive movement needs inward/PO, Super Admin / adjust, a named return flow, or an undo of the caller's own issue", () => {
  const sql = code("087_stock_increase_inward_only.sql");
  assert.match(sql, /BEFORE INSERT ON public\.stock_movements\s+FOR EACH ROW EXECUTE FUNCTION public\.stock_movements_increase_guard\(\)/);
  assert.match(sql, /IF COALESCE\(NEW\.qty, 0\) <= 0 OR public\.is_service_caller\(\) THEN\s+RETURN NEW;/, "decreases untouched");
  assert.match(sql, /public\.is_super_admin\(\) OR public\.has_permission\('inventory', 'adjust'\)/);
  assert.match(sql, /p_movement_type = 'purchase_in' THEN\s+RETURN public\.has_permission\('inward', 'submit'\) OR public\.has_permission\('pipeline', 'receive'\)/);
  assert.match(sql, /p_movement_type NOT IN \('production_issue', 'return_in'\) THEN\s+RETURN false;/);
  assert.match(sql, /created_by = v_uid\s+AND item_code = p_item_code\s+AND created_at > now\(\) - interval '30 minutes'/, "own recent issues only");
  assert.match(sql, /RETURN v_net \+ p_qty <= 0;/, "never above the start");
  assert.match(sql, /NEW\.movement_type = 'return_in' AND NEW\.reference_type = 'rack_remove'\s+AND v_ctx ~ 'function \(public\\\.\)\?rack_remove_machine\\\('/);
  assert.match(sql, /NEW\.movement_type = 'purchase_in' AND v_ctx ~ 'function \(public\\\.\)\?receive_pending_part\\\('/);
  assert.match(sql, /ERRCODE = '42501'/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.stock_increase_allowed\(text, text, numeric\) FROM PUBLIC, anon, authenticated;/);
});

test("087 keeps the app's own positive stock flows on a path the guard allows", () => {
  // undo of the caller's own issue → production_issue / return_in (allowed only as an undo)
  assert.equal(inferMovementType("BOM rollback: M-10", 3), "production_issue");
  assert.equal(inferMovementType("Fulfill undone (not saved): M-10", 2), "production_issue");
  assert.equal(inferMovementType("Pending part issued: M-10 [SN-1] — undo (already received elsewhere)", 2), "return_in");
  // Inward / PO / adjust labels stay purchase_in / manual_adjustment (permission-checked as before)
  assert.equal(inferMovementType("Inward", 5), "purchase_in");
  assert.equal(inferMovementType("Restock", 5), "purchase_in");
  assert.equal(inferMovementType("PO: PO-7 (pending fill not saved)", 5), "purchase_in");
  assert.equal(inferMovementType("Correction: count", 5), "manual_adjustment");
  assert.equal(inferMovementType("Undo Inward entry (stock adjust)", 5), "manual_adjustment");
  // a positive production_issue is no longer a way to add stock — the 074 test that only checked -1 now has a +1000 refusal next to it
  assert.match(readFileSync(new URL("../tests/db/087_089_db_security_tests.sql", import.meta.url), "utf8"), /dept_staff production_issue \+1000 REFUSED 42501/);
});

test("088: restrictive Production Head audit policy; other roles untouched", () => {
  const sql = code("088_audit_production_head_scope.sql");
  assert.match(sql, /CREATE POLICY audit_select_production_head_scope ON public\.audit_log\s+AS RESTRICTIVE\s+FOR SELECT\s+TO authenticated/);
  assert.match(sql, /CASE WHEN \(SELECT public\.is_production_head\(\)\)\s+THEN user_id = \(SELECT auth\.uid\(\)\)/);
  assert.match(sql, /ELSE true\s+END/, "every other role unchanged");
  assert.match(sql, /\(SELECT public\.my_departments\(\)\), \(SELECT public\.my_scope_machine_ids\(\)\)/, "scope computed once per query");
  assert.match(sql, /role_key = 'Production Head'/);
  for (const k of ["department", "toDepartment", "fromDepartment", "assignedDepartment", "machineId"]) assert.ok(sql.includes(`'${k}'`), k);
});

test("089: Store Manager sees the machine he creates; the DB refuses a duplicate BOM + serial", () => {
  const sql = code("089_bom_issuer_machine_visibility.sql");
  assert.match(sql, /CREATE POLICY machine_select_bom_issuer ON public\.machine_log\s+FOR SELECT\s+TO authenticated/);
  assert.match(sql, /\(SELECT public\.has_permission\('outward', 'bom'\)\)\s+AND \(created_by = \(SELECT auth\.uid\(\)\)\s+OR \(stage = 'BOM Issued' AND cardinality\(\(SELECT public\.my_departments\(\)\)\) = 0\)\)/);
  assert.match(sql, /NEW\.created_by := auth\.uid\(\);/, "creator stamped, never spoofed");
  assert.match(sql, /BEFORE INSERT ON public\.machine_log\s+FOR EACH ROW EXECUTE FUNCTION public\.machine_log_serial_guard\(\)/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /is already active for % \(rack or in production\)/, "same words as activeSerialClash");
  assert.match(sql, /a finished machine cannot go back to the rack/);
  assert.match(sql, /ERRCODE = '23505'/);
});
