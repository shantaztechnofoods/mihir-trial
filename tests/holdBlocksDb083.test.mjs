// Migration 083 — the database backstop for PR #548: a machine ON HOLD also
// refuses Report Issue, the During-Work / Before-Starting checklist and adding /
// removing files (owner 2026-12-09 12:09 IST "4 हाँ"; DB layer 12:26 IST).
// Static checks on supabase/migrations/083_hold_blocks_more.sql: which tables and
// operations are guarded, which are NOT, and that the migration is additive.
// The real database behaviour is proven by tests/db/083_hold_blocks_more_tests.sql.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const MIG = new URL("../supabase/migrations/", import.meta.url);
const raw = readFileSync(new URL("083_hold_blocks_more.sql", MIG), "utf8");
const sql = raw.replace(/--.*$/gm, "");
const HOLD_MSG = "Machine is on hold — release it first";

const fnBody = (() => {
  const a = sql.indexOf("FUNCTION public.machine_hold_block_write()");
  assert.ok(a >= 0, "machine_hold_block_write is defined");
  return sql.slice(a, sql.indexOf("$fn$;", a));
})();
const triggers = [...sql.matchAll(/CREATE TRIGGER (\w+)\s+BEFORE ([A-Z ]+?) ON public\.(\w+)\s+FOR EACH ROW\s+(?:WHEN \(([\s\S]*?)\)\s+)?EXECUTE FUNCTION public\.(\w+)\(\)/g)]
  .map((m) => ({ name: m[1], ops: m[2].split(/\s+OR\s+/).map((s) => s.trim()).sort(), table: m[3], when: (m[4] || "").replace(/\s+/g, " ").trim(), fn: m[5] }));
const byTable = Object.fromEntries(triggers.map((t) => [t.table, t]));

test("083: exactly three triggers, one per guarded table, all on the hold-block function", () => {
  assert.equal((sql.match(/CREATE TRIGGER/g) || []).length, 3);
  assert.deepEqual(triggers.map((t) => t.table).sort(), ["checklist_responses", "machine_attachments", "pending_handover_items"]);
  for (const t of triggers) assert.equal(t.fn, "machine_hold_block_write", t.name);
});

test("083: guarded operations — Report Issue insert, checklist insert, attachment insert + delete", () => {
  assert.deepEqual(byTable.pending_handover_items.ops, ["INSERT"]);
  assert.deepEqual(byTable.checklist_responses.ops, ["INSERT"]);
  assert.deepEqual(byTable.machine_attachments.ops, ["DELETE", "INSERT"]);
});

test("083: NOT guarded — no UPDATE trigger anywhere (Part received / Work completed / Release / captions)", () => {
  for (const t of triggers) assert.ok(!t.ops.includes("UPDATE"), `${t.name} must not fire on UPDATE`);
  assert.doesNotMatch(sql, /ON public\.machine_log\b/, "no trigger on machine_log: Release (082) is untouched");
  assert.doesNotMatch(sql, /pending_item_receipts/, "receive_pending_part / fit_pending_part receipts untouched");
});

test("083: NOT guarded — Accept / Finish & Transfer rows (hand-over) and BOM Outward jobs (source)", () => {
  assert.equal(byTable.pending_handover_items.when, "NEW.raised_in_handover_id IS NULL AND NEW.source IS NULL");
  assert.equal(byTable.checklist_responses.when, "NEW.handover_id IS NULL");
  assert.equal(byTable.machine_attachments.when, "", "every attachment upload / delete is checked");
});

test("083: hold state comes from machine_log.hold_active (same source as machine_hold_guard)", () => {
  assert.match(fnBody, /SELECT m\.hold_active INTO v_held FROM public\.machine_log m WHERE m\.id = v_machine_id;/);
  assert.match(fnBody, /IF TG_OP = 'DELETE' THEN\s+v_machine_id := OLD\.machine_id;\s+ELSE\s+v_machine_id := NEW\.machine_id;/);
  assert.match(fnBody, /IF COALESCE\(v_held, false\) THEN/, "a machine that is not on hold (or gone) is never refused");
});

test("083: the refusal is the app's English message (utils/holdRule.js HOLD_BLOCK_MSG), SQLSTATE 55000", () => {
  assert.ok(fnBody.includes(`RAISE EXCEPTION '${HOLD_MSG}'`));
  assert.match(fnBody, /ERRCODE = '55000'/);
  const holdRule = new URL("../src/utils/holdRule.js", import.meta.url);
  if (existsSync(holdRule)) {
    assert.ok(readFileSync(holdRule, "utf8").includes(`"${HOLD_MSG}"`), "same text as HOLD_BLOCK_MSG");
  }
  assert.doesNotMatch(raw.replace(/^--.*$/gm, ""), /[ऀ-ॿ]/, "no Devanagari outside comments");
});

test("083: SECURITY DEFINER with search_path pinned; service caller exception like 055/082; no EXECUTE for API roles", () => {
  assert.match(fnBody, /RETURNS trigger\s+LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS \$fn\$/);
  assert.match(fnBody, /IF public\.is_service_caller\(\) THEN\s+RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.machine_hold_block_write\(\) FROM PUBLIC, anon, authenticated;/);
});

test("083: additive — nothing dropped or altered, no policy / data change; rollback + check + DB test exist", () => {
  assert.doesNotMatch(sql, /\b(DROP|ALTER|TRUNCATE|DELETE FROM|UPDATE public|INSERT INTO|POLICY|GRANT)\b/i);
  assert.equal((sql.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 1, "only the new function");
  assert.match(sql, /^\s*BEGIN;[\s\S]*COMMIT;\s*$/);
  assert.deepEqual(readdirSync(MIG).filter((f) => /^083_/.test(f)).sort(), ["083_hold_blocks_more.sql", "083_hold_blocks_more_rollback.sql"]);
  const rb = readFileSync(new URL("083_hold_blocks_more_rollback.sql", MIG), "utf8");
  for (const n of ["pending_handover_items_hold_block", "checklist_responses_hold_block", "machine_attachments_hold_block"]) assert.ok(rb.includes(n), n);
  assert.match(rb, /DROP FUNCTION IF EXISTS public\.machine_hold_block_write\(\);/);
  assert.ok(existsSync(new URL("../supabase/ops/083_hold_blocks_more_check.sql", import.meta.url)));
  assert.ok(existsSync(new URL("./db/083_hold_blocks_more_tests.sql", import.meta.url)));
});

test("083: the check file is read-only (its probe is commented out and rolls back)", () => {
  const chk = readFileSync(new URL("../supabase/ops/083_hold_blocks_more_check.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.doesNotMatch(chk, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE)\b/i);
});

test("083: the offline / localStorage path is untouched (stores still write locally first)", () => {
  for (const f of ["attachmentsStore.js", "checklistsStore.js", "pendingItemsStore.js"]) {
    const src = readFileSync(new URL(`../src/stores/${f}`, import.meta.url), "utf8");
    assert.match(src, /if \(!isSupabaseEnabled\(\)\)/, f);
  }
});

// Watcher #549 note: the app's pendingItemsStore.isMissingColumnError reads the
// hint too, and words like "reason"/"kind"/"source" make it retry the insert with
// columns stripped. The 083 message and hint must not contain any of them.
test("083 message and hint never look like a missing-column error to the app", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../supabase/migrations/083_hold_blocks_more.sql", import.meta.url), "utf8");
  const raise = sql.slice(sql.indexOf("RAISE EXCEPTION"), sql.indexOf("END IF;", sql.indexOf("RAISE EXCEPTION"))).toLowerCase();
  for (const w of ["assigned_department", "kind", "item_code", "item_name", "qty", "reason", "received_at", "critical", "part_serial_no", "source", "schema cache", "does not exist"]) {
    assert.ok(!raise.includes(w), `083 raise text must not contain "${w}"`);
  }
});
