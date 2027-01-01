// fix/session-user-race-0101 (owner 2027-01-01 10:15, security audit on main 1ca2f611, LOW):
// migration 118's mt_direct_issue_handover accepted ANY accept timeout (the hand-over clock could be made
// endless) and its header promised "not dispatched" without checking machine_log.dispatch (114).
// Migration 120 re-creates the same function with the clock bounded to 1…1440 minutes and dispatched
// machines refused. Behaviour is proven on a real Postgres by tests/db/120_direct_issue_handover_bounds_tests.sql
// (12 PASS on a 120 build, 5 FAIL on a 118 build); this file pins the SQL so it cannot silently regress.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const M = "supabase/migrations/120_direct_issue_handover_bounds.sql";
const R = "supabase/migrations/120_direct_issue_handover_bounds_rollback.sql";
const code = (s) => s.replace(/--.*$/gm, "");

test("migration 120 exists with its rollback and DB test, and 120 is the only migration numbered 120", () => {
  assert.ok(existsSync(new URL(`../${M}`, import.meta.url)));
  assert.ok(existsSync(new URL(`../${R}`, import.meta.url)));
  assert.ok(existsSync(new URL("../tests/db/120_direct_issue_handover_bounds_tests.sql", import.meta.url)));
  const n120 = readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter((f) => f.startsWith("120_") && !f.includes("rollback"));
  assert.deepEqual(n120, ["120_direct_issue_handover_bounds.sql"]);
});

test("120 bounds the accept clock to 1…1440 minutes (default 120) and refuses a dispatched machine", () => {
  const s = code(read(M));
  assert.match(s, /LEAST\(GREATEST\(1, COALESCE\(p_accept_timeout_minutes, 120\)\), 1440\)/);
  assert.ok(!/[^(]GREATEST\(1, COALESCE\(p_accept_timeout_minutes, 120\)\), false\)/.test(s), "no unbounded clock left");
  assert.match(s, /OR m\.dispatch IS NOT NULL/);
  assert.match(s, /CREATE OR REPLACE FUNCTION public\.mt_direct_issue_handover\(p_machine_id bigint, p_accept_timeout_minutes integer DEFAULT 120\)/);
});

test("120 keeps every 118 guard, SECURITY DEFINER, fixed search_path and grants; no RLS / table change", () => {
  const s = code(read(M));
  const old = code(read("supabase/migrations/118_direct_issue_handover.sql"));
  for (const guard of [
    "SECURITY DEFINER", "SET search_path = public, pg_temp",
    "public.has_permission('outward', 'bom') OR public.has_permission('machines', 'updateStage')",
    "m.created_by IS NOT DISTINCT FROM v_uid OR public.dept_unscoped()",
    "m.rack_slot IS NOT NULL OR m.hold_active", "m.pending_handover_id IS NOT NULL OR m.created_at < now() - interval '24 hours'",
    "EXISTS (SELECT 1 FROM public.handover_events x WHERE x.machine_id = m.id)",
    "REVOKE ALL ON FUNCTION public.mt_direct_issue_handover(bigint, integer) FROM PUBLIC, anon;",
    "GRANT EXECUTE ON FUNCTION public.mt_direct_issue_handover(bigint, integer) TO authenticated;",
  ]) {
    assert.ok(old.includes(guard), `118 had: ${guard}`);
    assert.ok(s.includes(guard), `120 keeps: ${guard}`);
  }
  assert.ok(!/DROP POLICY|ALTER POLICY|CREATE POLICY|DROP TABLE|ALTER TABLE|DISABLE ROW LEVEL/i.test(s), "additive: no policy or table change");
});

test("the 120 rollback restores 118's body (documentation only)", () => {
  const r = code(read(R));
  assert.match(r, /GREATEST\(1, COALESCE\(p_accept_timeout_minutes, 120\)\), false\)/);
  assert.ok(!/m\.dispatch IS NOT NULL/.test(r));
  assert.match(read(R), /DOCUMENTATION ONLY/);
});
