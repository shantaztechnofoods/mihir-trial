// Static guard for migration 100 (mt_emergency_import). The behaviour is proven by
// tests/db/100_mt_emergency_import_tests.sql (real Postgres); this file runs in `npm test`
// so CI fails if the migration loses its safety properties.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const mig = fs.readFileSync(path.join(root, "supabase/migrations/100_mt_emergency_import.sql"), "utf8");
const rb = fs.readFileSync(path.join(root, "supabase/migrations/100_mt_emergency_import_rollback.sql"), "utf8");
const code = mig.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");

test("100: the entry point is a dry run unless told otherwise, and uses the sheet pairing-key auth", () => {
  assert.match(code, /function public\.mt_emergency_import\(\s*p_key\s+text,\s*p_entries\s+jsonb,\s*p_dry_run\s+boolean default true\s*\)/);
  assert.match(code, /v_client := public\.mt_sheet_auth\(p_key\);/);
  assert.match(code, /if v_dry then\s+raise exception using errcode = 'P0D02'/);
  assert.match(code, /when sqlstate 'P0D02' then\s+null;/);
});

test("100: only the entry point is callable by anon; helpers are revoked", () => {
  assert.match(code, /grant execute on function public\.mt_emergency_import\(text, jsonb, boolean\) to anon, authenticated;/);
  assert.match(code, /revoke all on function public\.mt_emergency_who\(text\) from public, anon, authenticated;/);
  assert.match(code, /revoke all on function public\.mt_emergency_apply_one\(uuid, bigint, text, text, text, timestamptz\) from public, anon, authenticated;/);
  assert.doesNotMatch(code, /grant execute on function public\.mt_emergency_(who|apply_one)/);
});

test("100: idempotent by Entry ID, append-only record, Super Admin read only", () => {
  assert.match(code, /entry_id\s+text primary key/);
  assert.match(code, /pg_advisory_xact_lock/);
  assert.match(code, /'duplicate'/);
  assert.match(code, /enable row level security/);
  assert.match(code, /for select to authenticated using \(\(select public\.is_super_admin\(\)\)\)/);
  assert.match(code, /before update on public\.mt_emergency_imports\s+for each row execute function public\.reject_immutable_change\(\)/);
  assert.match(code, /before delete on public\.mt_emergency_imports\s+for each row execute function public\.reject_immutable_change\(\)/);
  assert.doesNotMatch(code, /create policy[^;]+for (insert|update|delete|all)/i);
});

test("100: actions go only through existing ERP functions; the rest is needs_review", () => {
  assert.match(code, /public\.machine_append_history\(/);
  assert.match(code, /public\.machine_release_hold\(/);
  assert.match(code, /'accept', 'finish & transfer', 'part received', 'checklist done'\) then\s+return jsonb_build_object\('status', 'needs_review'/);
  // never writes Machine Tracker tables directly
  assert.doesNotMatch(code, /(insert into|update|delete from)\s+public\.(machine_log|handover_events|pending_handover_items|checklist_responses)\b/i);
  // one audit row per line, type mt_emergency_import
  assert.match(code, /insert into public\.audit_log[\s\S]+'mt_emergency_import', 'Machine'/);
});

test("100: additive only — no existing object is altered, replaced or dropped", () => {
  const replaced = [...code.matchAll(/create or replace function public\.([a-z_0-9]+)/gi)].map((m) => m[1]).sort();
  assert.deepEqual(replaced, ["mt_emergency_apply_one", "mt_emergency_import", "mt_emergency_who"]);
  assert.doesNotMatch(code, /\balter table public\.(?!mt_emergency_imports\b)/i);
  assert.doesNotMatch(code, /\bdrop (table|function)\b/i);
  assert.doesNotMatch(code, /\b(truncate|delete from)\b/i);
});

test("100 rollback: drops only the three new functions and keeps the import record", () => {
  const drops = [...rb.matchAll(/drop function if exists public\.([a-z_0-9]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(drops, ["mt_emergency_apply_one", "mt_emergency_import", "mt_emergency_who"]);
  assert.doesNotMatch(rb, /drop table/i);
});
