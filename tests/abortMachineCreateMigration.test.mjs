// PR #497 — static checks for migration 081_abort_machine_create.sql (the
// database half of "an aborted BOM issue leaves an empty machine"). No database
// is touched: this reads the SQL and the client helper.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { ABORT_CREATE_RPC, abortRpcArgs } from "../src/modules/outward/abortMachine.js";

const MIG = new URL("../supabase/migrations/", import.meta.url);
const read = (f) => readFileSync(new URL(f, MIG), "utf8");
const sql = read("081_abort_machine_create.sql");
const rb = read("081_abort_machine_create_rollback.sql");
const fnBody = sql.slice(sql.indexOf("FUNCTION public.abort_machine_create"));

test("081 is the only 081 migration and has a rollback", () => {
  const files = readdirSync(MIG).filter((f) => f.startsWith("081"));
  assert.deepEqual(files.sort(), ["081_abort_machine_create.sql", "081_abort_machine_create_rollback.sql"]);
});

test("081 is additive and idempotent", () => {
  const code = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /\b(DROP\s+TABLE|DROP\s+COLUMN|ALTER\s+TABLE|TRUNCATE|CREATE\s+POLICY|DROP\s+POLICY|ALTER\s+POLICY)\b/i);
  assert.doesNotMatch(code, /DELETE\s+FROM\s+public\.(?!machine_log\s+WHERE\s+id\s*=\s*p_machine_id)/i, "only the one guarded DELETE");
  assert.equal((code.match(/DELETE\s+FROM/gi) || []).length, 1);
  assert.match(code, /CREATE OR REPLACE FUNCTION public\.machine_log_stamp_creator\(\)/);
  assert.match(code, /DROP TRIGGER IF EXISTS machine_log_stamp_creator ON public\.machine_log/);
  assert.match(code, /CREATE OR REPLACE FUNCTION public\.abort_machine_create\(p_machine_id bigint, p_issue_id bigint, p_reason text DEFAULT ''\)/);
});

test("both functions are SECURITY DEFINER with a fixed search_path", () => {
  const defs = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1);
  assert.equal(defs.length, 2);
  for (const d of defs) {
    assert.match(d, /SECURITY DEFINER/);
    assert.match(d, /SET search_path = public, pg_temp/);
  }
});

test("execute: authenticated only; the trigger function is callable by nobody", () => {
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.abort_machine_create\(bigint, bigint, text\) FROM PUBLIC, anon;/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.abort_machine_create\(bigint, bigint, text\) TO authenticated;/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.machine_log_stamp_creator\(\) FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(sql, /GRANT[^;]*TO\s+anon/i);
});

test("caller checks: signed in, active, outward.bom or admin", () => {
  assert.match(fnBody, /v_uid IS NULL THEN\s+RAISE EXCEPTION 'Not authenticated'/);
  assert.match(fnBody, /v_user\.status IS DISTINCT FROM 'active'/);
  assert.match(fnBody, /v_admin := v_user\.role_key IN \('super_admin', 'Admin'\)/);
  assert.match(fnBody, /has_permission\('outward', 'bom'\)/);
});

test("non-admins: only the creator, only within the short window", () => {
  const block = fnBody.slice(fnBody.indexOf("IF NOT v_admin THEN"));
  assert.match(block, /v_m\.created_by IS DISTINCT FROM v_uid/);
  assert.match(block, /v_m\.created_at < now\(\) - interval '15 minutes'/);
  assert.match(sql, /NEW\.created_by := auth\.uid\(\)/, "creator is stamped by the database, not the client");
  assert.match(sql, /BEFORE INSERT ON public\.machine_log/);
});

test("everyone (admin too): same issue, untouched, no stock, no work", () => {
  assert.match(fnBody, /v_m\.issue_id IS DISTINCT FROM p_issue_id/);
  assert.match(fnBody, /v_m\.status IS DISTINCT FROM 'active' OR v_m\.stage NOT IN \('BOM Issued', 'Assembly'\)/);
  assert.match(fnBody, /FROM public\.outward_log WHERE issue_id = p_issue_id/);
  assert.match(fnBody, /FROM public\.pending_log WHERE issue_id = p_issue_id/);
  for (const t of ["handover_events", "checklist_responses", "machine_attachments", "department_ratings"]) {
    assert.match(fnBody, new RegExp(`FROM public\\.${t}\\s+WHERE machine_id = p_machine_id`));
  }
  assert.match(fnBody, /FOR UPDATE/);
});

test("audit snapshot is written before the delete, escape hatch closed after", () => {
  const iAudit = fnBody.indexOf("INSERT INTO public.audit_log");
  const iOn = fnBody.indexOf("set_config('app.allow_hard_delete', 'on', true)");
  const iDel = fnBody.indexOf("DELETE FROM public.machine_log WHERE id = p_machine_id");
  const iOff = fnBody.indexOf("set_config('app.allow_hard_delete', 'off', true)");
  assert.ok(iAudit > 0 && iAudit < iOn && iOn < iDel && iDel < iOff, "audit → hatch on → delete → hatch off");
  assert.match(fnBody, /'machine_issue_abort_snapshot'/);
  assert.match(fnBody, /to_jsonb\(v_m\)/);
});

test("rollback drops only what 081 added", () => {
  assert.match(rb, /DROP FUNCTION IF EXISTS public\.abort_machine_create\(bigint, bigint, text\)/);
  assert.match(rb, /DROP TRIGGER IF EXISTS machine_log_stamp_creator ON public\.machine_log/);
  assert.match(rb, /DROP FUNCTION IF EXISTS public\.machine_log_stamp_creator\(\)/);
  assert.doesNotMatch(rb, /DROP TABLE|DELETE FROM|TRUNCATE/i);
});

test("client calls the same name and argument names as the migration", () => {
  assert.equal(ABORT_CREATE_RPC, "abort_machine_create");
  const args = abortRpcArgs({ issueId: "1733550000000" }, "42", "refused");
  assert.deepEqual(Object.keys(args).sort(), ["p_issue_id", "p_machine_id", "p_reason"]);
  for (const k of Object.keys(args)) assert.match(sql, new RegExp(`\\b${k}\\b`));
  assert.equal(abortRpcArgs({ issueId: null }, "42", "x"), null, "no issue id → no RPC, old path");
});
