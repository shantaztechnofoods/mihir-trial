// SEC-003 — migration 112: the database, not only the client, enforces that only Admin / Super
// Admin may name someone else as Main Employee on a hand-over (the "Acting Main Employee").
// Pins the SQL and the app rule it mirrors. Behaviour per caller (Super Admin, Admin, Production,
// dept_staff, disabled Admin, anon) is tests/db/112_acting_main_employee_admin_only_tests.sql.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MIG = read("supabase/migrations/112_acting_main_employee_admin_only.sql");
const RB = read("supabase/migrations/112_acting_main_employee_admin_only_rollback.sql");
const code = MIG.replace(/^--.*$/gm, "");

test("the app rule 112 mirrors is still the one in handleFinishTransfer", () => {
  const h = read("src/modules/machine-tracker/handlers.js");
  assert.match(h, /if \(actingMainEmployeeId\) \{\s*const isAdmin = currentUser\?\.role === "super_admin" \|\| currentUser\?\.role === "Admin";\s*if \(!isAdmin\) return \{ success: false, error: "Only an admin can assign an Acting Main Employee\." \};\s*if \(actingMainEmployeeId !== mainEmployeeId\)/);
  // Every non-admin send path stores the sender himself (Finish & Transfer) or nobody (Trial → Ready).
  const p = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(p, /mainEmployeeId: currentUser\.id,\s*mainEmployeeRef: currentUser\.id,/);
  assert.match(p, /workedBySnapshot: null,\s*mainEmployeeId: null,\s*mainEmployeeSignatureSvg: null,\s*trialCertificate: cert,/);
});

test("112 adds ONE restrictive INSERT policy on handover_events for authenticated", () => {
  assert.match(code, /CREATE POLICY handover_events_main_employee_admin ON public\.handover_events\s+AS RESTRICTIVE FOR INSERT TO authenticated/);
  assert.equal((code.match(/CREATE POLICY/g) || []).length, 1);
  assert.equal((code.match(/DROP POLICY IF EXISTS (\w+)/g) || []).join(), "DROP POLICY IF EXISTS handover_events_main_employee_admin", "drops only its own policy (re-run safe)");
  assert.doesNotMatch(code, /ALTER POLICY|PERMISSIVE|FOR UPDATE|FOR DELETE|FOR SELECT|\bGRANT\b|\bREVOKE\b|INSERT INTO|UPDATE public\.|DELETE FROM|ALTER TABLE|CREATE (OR REPLACE )?FUNCTION|CREATE TRIGGER/i);
});

test("allowed: no Main Employee, the sender himself, or an active Super Admin / Admin caller", () => {
  const check = code.slice(code.indexOf("WITH CHECK"));
  assert.match(check, /main_employee_id IS NULL/);
  assert.match(check, /OR main_employee_id = \(SELECT auth\.uid\(\)\)/);
  assert.match(check, /OR EXISTS \(SELECT 1 FROM public\.users u\s+WHERE u\.id = \(SELECT auth\.uid\(\)\)\s+AND u\.status = 'active'\s+AND u\.role_key IN \('super_admin', 'Admin'\)\)/);
  assert.doesNotMatch(check, /Production|dept_staff|Store|Purchase/, "no other role is allowed to assign");
});

test("rollback (documentation only) drops exactly that policy", () => {
  assert.match(RB, /DOCUMENTATION ONLY, never applied by us/);
  assert.deepEqual(RB.replace(/^--.*$/gm, "").match(/\b(DROP|CREATE|ALTER)\b[^;]*;/g), ["DROP POLICY IF EXISTS handover_events_main_employee_admin ON public.handover_events;"]);
});
