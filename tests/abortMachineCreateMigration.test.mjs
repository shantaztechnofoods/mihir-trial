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
const fnBody = sql.slice(sql.indexOf("FUNCTION public.abort_machine_create"));

test("081 is the only 081 migration and ships NO rollback file (owner rule)", () => {
  const files = readdirSync(MIG).filter((f) => f.startsWith("081"));
  assert.deepEqual(files, ["081_abort_machine_create.sql"]);
  assert.ok(!files.some((f) => /rollback/i.test(f)));
});

test("081 is additive and idempotent, and deletes nothing", () => {
  const code = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /\b(DROP\s+TABLE|DROP\s+COLUMN|ALTER\s+COLUMN|TRUNCATE|CREATE\s+POLICY|DROP\s+POLICY|ALTER\s+POLICY)\b/i);
  assert.equal((code.match(/ALTER\s+TABLE/gi) || []).length, 1, "one ALTER TABLE: the new column");
  assert.match(code, /ALTER TABLE public\.machine_log ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;/);
  assert.doesNotMatch(code, /\bDELETE\s+FROM\b/i, "no DELETE at all — the machine is cancelled, not removed");
  assert.doesNotMatch(code, /allow_hard_delete/, "the 070 escape hatch is never opened");
  assert.match(code, /CREATE OR REPLACE FUNCTION public\.machine_log_stamp_creator\(\)/);
  assert.match(code, /DROP TRIGGER IF EXISTS machine_log_stamp_creator ON public\.machine_log/);
  assert.match(code, /CREATE OR REPLACE FUNCTION public\.abort_machine_create\(p_machine_id bigint, p_issue_id bigint, p_reason text DEFAULT ''\)/);
});

test("functions: fixed search_path; the creator stamp and the RPC are SECURITY DEFINER", () => {
  const defs = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1);
  assert.equal(defs.length, 3);
  for (const d of defs) assert.match(d, /SET search_path = public, pg_temp/);
  for (const d of defs.filter((x) => !/^\s*public\.machine_log_cancel_guard/.test(x))) assert.match(d, /SECURITY DEFINER/);
});

test("cancel guard: app users can neither set/clear cancelled_at nor change a cancelled machine", () => {
  const g = sql.slice(sql.indexOf("FUNCTION public.machine_log_cancel_guard"), sql.indexOf("DROP TRIGGER IF EXISTS machine_log_cancel_guard"));
  assert.match(g, /current_user NOT IN \('authenticated', 'anon'\) OR public\.is_service_caller\(\)/);
  assert.match(g, /current_setting\('app\.machine_cancel', true\) = 'on'/);
  assert.match(g, /NEW\.cancelled_at IS DISTINCT FROM OLD\.cancelled_at THEN\s+RAISE EXCEPTION/);
  assert.match(g, /OLD\.cancelled_at IS NOT NULL THEN\s+RAISE EXCEPTION/);
  assert.match(sql, /CREATE TRIGGER machine_log_cancel_guard\s+BEFORE UPDATE ON public\.machine_log/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.machine_log_cancel_guard\(\) FROM PUBLIC, anon, authenticated;/);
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

test("audit snapshot first, then CANCEL (archive): cancelled_at + rack slot freed, owed jobs resolved", () => {
  const iAudit = fnBody.indexOf("INSERT INTO public.audit_log");
  const iOn = fnBody.indexOf("set_config('app.machine_cancel', 'on', true)");
  const iUpd = fnBody.indexOf("UPDATE public.machine_log");
  const iOff = fnBody.indexOf("set_config('app.machine_cancel', 'off', true)");
  assert.ok(iAudit > 0 && iAudit < iOn && iOn < iUpd && iUpd < iOff, "audit → flag on → cancel → flag off");
  assert.match(fnBody, /'machine_issue_abort_snapshot'/);
  assert.match(fnBody, /to_jsonb\(v_m\)/, "full row snapshot kept (incl. the old rack slot)");
  assert.match(fnBody, /pending_handover_items x WHERE x\.machine_id = p_machine_id/, "owed jobs snapshotted");
  assert.match(fnBody, /SET cancelled_at = now\(\),\s+rack_slot\s+= NULL/);
  assert.match(fnBody, /UPDATE public\.pending_handover_items\s+SET status = 'resolved'[\s\S]*?WHERE machine_id = p_machine_id AND status = 'open'/);
  // retry after success: same issue + same creator/admin → ok, nothing written twice
  const iRetry = fnBody.indexOf("IF v_m.cancelled_at IS NOT NULL THEN");
  assert.ok(iRetry > fnBody.indexOf("v_m.issue_id IS DISTINCT FROM p_issue_id") && iRetry < iAudit);
  assert.ok(iRetry > fnBody.indexOf("v_m.created_by IS DISTINCT FROM v_uid"));
});

test("serial re-use: the 049 rack guard only looks at rows with a rack slot, which cancel clears", () => {
  const g = read("049_rack_unit_guard.sql");
  assert.match(g, /m\.rack_slot IS NOT NULL/);
  assert.match(g, /lower\(btrim\(m\.serial_no\)\) = lower\(btrim\(NEW\.serial_no\)\)/);
});

test("client calls the same name and argument names as the migration", () => {
  assert.equal(ABORT_CREATE_RPC, "abort_machine_create");
  const args = abortRpcArgs({ issueId: "1733550000000" }, "42", "refused");
  assert.deepEqual(Object.keys(args).sort(), ["p_issue_id", "p_machine_id", "p_reason"]);
  for (const k of Object.keys(args)) assert.match(sql, new RegExp(`\\b${k}\\b`));
  assert.equal(abortRpcArgs({ issueId: null }, "42", "x"), null, "no issue id → no RPC, old path");
});
