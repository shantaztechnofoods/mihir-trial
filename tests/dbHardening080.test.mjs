// Static checks for migration 080_db_hardening.sql and the WhatsApp Edge Function
// auth (hardening review C-db, items 1, 2, 3, 5, 7, 8). Reads the files as text;
// no database is touched.
//
// Run:  node --test tests/dbHardening080.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const MIG = new URL("../supabase/migrations/", import.meta.url);
const raw = readFileSync(new URL("080_db_hardening.sql", MIG), "utf8");
const sql = raw.replace(/--.*$/gm, "");           // code only, comments stripped
const readFn = (n) => readFileSync(new URL(`../supabase/functions/${n}/index.ts`, import.meta.url), "utf8");
const section = (from, to) => {
  const a = sql.indexOf(from);
  assert.ok(a >= 0, `missing: ${from}`);
  const b = to ? sql.indexOf(to, a + from.length) : sql.length;
  return sql.slice(a, b < 0 ? sql.length : b);
};

test("080 is additive and has no rollback file (owner decision)", () => {
  assert.doesNotMatch(sql, /\b(DROP\s+(TABLE|COLUMN|FUNCTION)|DELETE\s+FROM\s+public\.(?!outward_log|machine_log|pending_log))/i);
  assert.doesNotMatch(sql, /^\s*TRUNCATE\b/im, "no TRUNCATE statement (REVOKE ... TRUNCATE is fine)");
  assert.doesNotMatch(sql, /ALTER\s+TABLE[^;]*\bDROP\b/i);
  assert.doesNotMatch(sql, /ALTER\s+COLUMN/i);
  assert.equal(existsSync(new URL("080_db_hardening_rollback.sql", MIG)), false);
  assert.equal(readdirSync(MIG).filter((f) => /^080_/.test(f)).length, 1);
});

test("080 is safe to run twice", () => {
  for (const m of sql.matchAll(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/gi)) assert.ok(m[1], "every function is CREATE OR REPLACE");
  assert.match(sql, /DROP TRIGGER IF EXISTS purchase_orders_status_guard ON public\.purchase_orders;\s*CREATE TRIGGER purchase_orders_status_guard/);
  assert.match(sql, /DROP POLICY IF EXISTS stock_movements_insert ON public\.stock_movements/);
  assert.match(sql, /IF NOT EXISTS \(SELECT 1 FROM pg_constraint/, "constraints are added only when missing");
  assert.doesNotMatch(sql, /CREATE\s+POLICY/i);
  assert.doesNotMatch(sql, /CREATE\s+(TABLE|INDEX)\s+(?!IF NOT EXISTS)/i);
});

test("#1 PO guard: received cannot go back, and received is never set directly", () => {
  const fn = section("FUNCTION public.purchase_orders_status_guard", "CREATE TRIGGER");
  assert.match(fn, /current_user NOT IN \('authenticated', 'anon'\) OR public\.is_service_caller\(\)/, "definer RPCs / service role pass");
  assert.match(fn, /NEW\.status = 'received' AND OLD\.status IS DISTINCT FROM 'received'/, "no direct PATCH to received");
  assert.match(fn, /TG_OP = 'INSERT'[\s\S]*NEW\.status = 'received'/, "no INSERT as received");
  assert.match(fn, /OLD\.status = 'received' AND NEW\.status IS DISTINCT FROM 'received'\s+AND NOT public\.is_super_admin\(\)/,
    "only Super Admin may leave received (Receive Reversed)");
  assert.match(fn, /ERRCODE = '42501'/);
  assert.match(fn, /SET search_path = public, pg_temp/);
  assert.doesNotMatch(fn, /SECURITY DEFINER/, "guard must see the caller's current_user");
  assert.match(sql, /BEFORE INSERT OR UPDATE OF status ON public\.purchase_orders\s+FOR EACH ROW EXECUTE FUNCTION public\.purchase_orders_status_guard\(\)/);
});

test("#2 fulfil_pending_on_inward refuses a pending id listed twice, before any lock or stock move", () => {
  const fn = section("FUNCTION public.fulfil_pending_on_inward", "$$;");
  const dup = fn.search(/count\(DISTINCT \(value ->> 'id'\)\) FROM jsonb_array_elements\(p_fulfilments\)\)\s*<> jsonb_array_length\(p_fulfilments\)/);
  assert.ok(dup > 0, "duplicate-id check present");
  assert.ok(dup < fn.indexOf("FOR UPDATE"), "check runs before the row locks");
  assert.ok(dup < fn.indexOf("record_stock_movement"), "check runs before stock moves");
  assert.match(fn, /SECURITY DEFINER SET search_path = public/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.fulfil_pending_on_inward\(text, jsonb\) FROM PUBLIC, anon;/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.fulfil_pending_on_inward\(text, jsonb\) TO authenticated;/);
});

test("#3 stock_movements: no direct INSERT from API roles, and the app never inserts there", () => {
  assert.match(sql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\.stock_movements FROM PUBLIC, anon, authenticated;/);
  const store = readFileSync(new URL("../src/stores/stockMovementsStore.js", import.meta.url), "utf8");
  assert.doesNotMatch(store, /from\("stock_movements"\)\s*\.(insert|upsert|update|delete)/);
  // No other src file talks to the table directly.
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(new URL(`${d.name}/`, dir)) : /\.(jsx?|mjs)$/.test(d.name) ? [new URL(d.name, dir)] : []);
  const hits = walk(new URL("../src/", import.meta.url))
    .filter((u) => /\.from\(\s*["'`]stock_movements["'`]\s*\)[\s\S]{0,80}\.(insert|upsert)\(/.test(readFileSync(u, "utf8")));
  assert.deepEqual(hits.map(String), []);
});

const CHECKS = [
  ["items", "items_stock_nonneg", "stock >= 0"],
  ["items", "items_reserved_stock_nonneg", "reserved_stock >= 0"],
  ["stock_movements", "stock_movements_after_nonneg", "after_stock >= 0"],
  ["inward_log", "inward_log_qty_nonneg", "qty >= 0"],
  ["outward_log", "outward_log_units_nonneg", "units >= 0"],
  ["pending_log", "pending_log_pending_qty_nonneg", "pending_qty >= 0"],
  ["pending_log", "pending_log_issue_qty_nonneg", "issue_qty >= 0"],
];

test("#5 qty CHECKs: NOT VALID first, then VALIDATE only after a zero-row pre-check, in a later transaction", () => {
  assert.match(sql, /ADD CONSTRAINT %I CHECK \(%s\) NOT VALID/);
  assert.match(sql, /SELECT count\(\*\) FROM public\.%I WHERE \(NOT \(%s\)\) IS TRUE/);
  assert.match(sql, /IF n = 0 THEN\s+EXECUTE format\('ALTER TABLE public\.%I VALIDATE CONSTRAINT %I'/);
  const commit = sql.indexOf("COMMIT;");
  assert.ok(commit > 0 && sql.indexOf("NOT VALID") < commit, "constraints added inside the main transaction");
  assert.ok(sql.indexOf("VALIDATE CONSTRAINT") > commit, "VALIDATE runs after COMMIT (no long exclusive lock)");
  assert.match(sql, /SET lock_timeout/);
  for (const [tbl, con, expr] of CHECKS) {
    const row = new RegExp(`\\('${tbl}',\\s*'${con}',\\s*'${expr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'\\)`, "g");
    assert.equal((sql.match(row) || []).length, 2, `${con} listed in both the add and the validate step`);
  }
});

test("#5 the read-only pre-check covers every constraint (when the hardening outputs folder is present)", (t) => {
  const p = "/mnt/user-data/outputs/hardening/080-precheck.sql";
  if (!existsSync(p)) { t.skip("pre-check file lives outside the repo"); return; }
  const pre = readFileSync(p, "utf8").replace(/--.*$/gm, "");
  assert.doesNotMatch(pre, /\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|TRUNCATE|GRANT|REVOKE)\b/i, "SELECT only");
  for (const [, con] of CHECKS) assert.match(pre, new RegExp(`'${con}'`));
});

test("#8 admin_cleanup_machines is Super Admin only and stays revoked from API roles", () => {
  const fn = section("FUNCTION public.admin_cleanup_machines", "$$;");
  assert.match(fn, /IF NOT \(v_user\.role_key = 'super_admin' AND public\.is_super_admin\(\)\) THEN/);
  assert.doesNotMatch(fn, /configDept/, "Admin's machines.configDept no longer opens it");
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.admin_cleanup_machines\(bigint\[\], boolean, bigint\[\]\) FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(sql, /GRANT EXECUTE ON FUNCTION public\.admin_cleanup_machines/);
});

test("#7 WhatsApp Edge Functions require a signed-in active ERP user before doing anything", () => {
  for (const name of ["whatsapp-send", "whatsapp-agent"]) {
    const src = readFn(name);
    assert.match(src, /async function requireActiveUser\(req: Request\)/, name);
    assert.match(src, /auth\.getUser\(\)/, name);
    assert.match(src, /rpc\("is_active_user"\)/, name);
    assert.match(src, /active !== true\) return json\(403/, name);
    const serveAt = src.indexOf("serve(async");
    const guard = src.indexOf("const denied = await requireActiveUser(req);", serveAt);
    assert.ok(guard > serveAt && guard < src.indexOf("await req.json()", serveAt), `${name}: auth runs before the body is read`);
    assert.doesNotMatch(src, /[ऀ-ॿ]/, `${name}: English only`);
  }
});
