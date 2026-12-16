// Migration 111 — RLS InitPlan wrap (speed only). Pins the SQL so the wrap can never change
// WHO may read or write: every new expression, with "(select public.helper(...))" stripped back
// to "helper(...)", must equal the expected old predicate text, and the rollback file must put
// back exactly those old predicates. The behaviour proof per caller (super admin, Admin, Store,
// Purchase, Production, dept_staff, disabled, anon) is tests/db/111_rls_helper_wrap_tests.sql.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MIG = read("supabase/migrations/111_rls_helper_wrap.sql");
const RB = read("supabase/migrations/111_rls_helper_wrap_rollback.sql");

// ('tbl','pol', <old using>|NULL, <old check>|NULL, <new using>|NULL, <new check>|NULL)
const LIT = String.raw`(NULL|'(?:[^']|'')*')`;
const ROW = new RegExp(String.raw`\('(\w+)','(\w+)',\s*${LIT},\s*${LIT},\s*${LIT},\s*${LIT}\)`, "g");
const unlit = (s) => (s === "NULL" ? null : s.slice(1, -1).replace(/''/g, "'"));
const rows = [...MIG.matchAll(ROW)].map((m) => ({
  tbl: m[1], pol: m[2], oldUsing: unlit(m[3]), oldCheck: unlit(m[4]), newUsing: unlit(m[5]), newCheck: unlit(m[6]),
}));

// Strip the InitPlan wrapper and put back the ::text casts Postgres prints for literals.
const unwrap = (e) => e == null ? null : e.replace(
  /\(select public\.(is_active_user|is_super_admin|has_permission)\(([^()]*)\)\)/g,
  (_, fn, args) => `${fn}(${args.replace(/'(\w+)'/g, "'$1'::text")})`,
);

const LOCKED_OR_EXCLUDED = ["machine_log", "handover_events", "pending_handover_items", "pending_item_fits",
  "pending_item_receipts", "machine_attachments", "checklist_templates", "checklist_responses",
  "department_ratings", "bom_definitions", "outward_log", "pending_log"];

test("111 rewrites exactly 28 policies on 11 tables; item_history_insert (102's guard) is not one of them", () => {
  assert.equal(rows.length, 28);
  assert.equal(new Set(rows.map((r) => `${r.tbl}.${r.pol}`)).size, 28, "no duplicates");
  assert.equal(new Set(rows.map((r) => r.tbl)).size, 11);
  assert.ok(!rows.some((r) => r.pol === "item_history_insert"), "102 owns item_history_insert");
  assert.ok(!/item_history_insert/.test(RB.replace(/^--.*$/gm, "")), "rollback must not revert 102's guard");
  for (const r of rows) assert.ok(!LOCKED_OR_EXCLUDED.includes(r.tbl), `${r.tbl} is out of scope`);
});

test("equivalence: every new predicate, wrapping stripped, is byte-for-byte the old predicate", () => {
  for (const r of rows) {
    assert.equal(r.newUsing === null, r.oldUsing === null, `${r.pol}: USING presence unchanged`);
    assert.equal(r.newCheck === null, r.oldCheck === null, `${r.pol}: WITH CHECK presence unchanged`);
    assert.equal(unwrap(r.newUsing), r.oldUsing, `${r.pol} USING`);
    assert.equal(unwrap(r.newCheck), r.oldCheck, `${r.pol} WITH CHECK`);
    for (const e of [r.newUsing, r.newCheck].filter(Boolean)) {
      const bare = e.replace(/\(select public\.(is_active_user|is_super_admin|has_permission)\([^()]*\)\)/g, "");
      assert.doesNotMatch(bare, /(is_active_user|is_super_admin|has_permission)\(/, `${r.pol}: every helper call is wrapped`);
    }
  }
});

test("only ALTER POLICY ... USING/WITH CHECK: no role, command, permissive or other object changes", () => {
  const code = MIG.replace(/^--.*$/gm, "");
  assert.match(code, /EXECUTE format\('ALTER POLICY %I ON public\.%I USING \(%s\)'/);
  assert.match(code, /EXECUTE format\('ALTER POLICY %I ON public\.%I WITH CHECK \(%s\)'/);
  assert.doesNotMatch(code, /\b(CREATE|DROP)\s+POLICY\b|\bTO\s+(public|anon|authenticated)\b|\bGRANT\b|\bREVOKE\b|\bDISABLE ROW LEVEL\b|\bAS RESTRICTIVE\b/i);
  assert.doesNotMatch(code, /\b(INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE|DROP TABLE|ALTER TABLE)\b/i, "no data or table change");
});

test("drift guard: stops with an error (nothing changed) when a policy is not the expected pre-111 text", () => {
  assert.match(MIG, /RAISE EXCEPTION '111: policy %\.% not found/);
  assert.match(MIG, /RAISE EXCEPTION '111: policy %\.% text differs from the expected pre-111 text/);
  assert.match(MIG, /IF cur_using IS NOT DISTINCT FROM r\.old_using AND cur_check IS NOT DISTINCT FROM r\.old_check THEN/);
  assert.match(MIG, /already wrapped, skipped/, "re-run safe");
});

test("rollback (documentation only) restores each of the 28 old predicates exactly", () => {
  const alters = [...RB.matchAll(/^ALTER POLICY (\w+) ON public\.(\w+) (USING|WITH CHECK) \((.*)\);$/gm)];
  assert.equal(alters.length, 28);
  for (const r of rows) {
    const a = alters.find((m) => m[1] === r.pol && m[2] === r.tbl);
    assert.ok(a, `rollback has ${r.tbl}.${r.pol}`);
    const want = a[3] === "USING" ? r.oldUsing : r.oldCheck;
    assert.equal(a[4], want, `${r.pol}: rollback text`);
  }
  assert.match(RB, /DOCUMENTATION ONLY, never applied by us/);
});
