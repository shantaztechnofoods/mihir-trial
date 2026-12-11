// Static guard for migration 101 (mt_emergency_who: the Google Sheet may never act as a
// Super Admin or an Admin). The behaviour is proven by
// tests/db/101_mt_emergency_who_no_admin_tests.sql (real Postgres); this file runs in
// `npm test` so CI fails if the guard or the function's locks are lost.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const strip = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const code = strip(read("supabase/migrations/101_mt_emergency_who_no_admin.sql"));
const rb = strip(read("supabase/migrations/101_mt_emergency_who_no_admin_rollback.sql"));

test("101: mt_emergency_who refuses Super Admin and Admin (real role keys, case-insensitive)", () => {
  assert.match(code, /lower\(btrim\(coalesce\(u\.role_key, ''\)\)\)/);
  assert.match(code, /if v_role is null or v_role in \('super_admin', 'admin'\) then return null; end if;/);
});

test("101: keeps the signature, STABLE, SECURITY DEFINER, search_path='' and the revokes", () => {
  assert.match(code, /create or replace function public\.mt_emergency_who\(p_who text\)\s+returns uuid\s+language plpgsql\s+stable\s+security definer\s+set search_path = ''/);
  assert.match(code, /revoke all on function public\.mt_emergency_who\(text\) from public, anon, authenticated;/);
  assert.doesNotMatch(code, /grant execute/i);
});

test("101: only replaces mt_emergency_who; nothing dropped or deleted", () => {
  const replaced = [...code.matchAll(/create or replace function public\.([a-z_0-9]+)/gi)].map((m) => m[1]);
  assert.deepEqual(replaced, ["mt_emergency_who"]);
  assert.doesNotMatch(code, /\b(drop|truncate|delete from|alter table|create policy)\b/i);
});

test("101 rollback: restores the 100 body (no role check) and keeps the revokes", () => {
  assert.match(rb, /create or replace function public\.mt_emergency_who\(p_who text\)/);
  assert.doesNotMatch(rb, /role_key/);
  assert.match(rb, /revoke all on function public\.mt_emergency_who\(text\) from public, anon, authenticated;/);
});

test("090 and 101 have real-Postgres test files", () => {
  assert.ok(fs.existsSync(path.join(root, "tests/db/090_pending_receipt_once_tests.sql")));
  assert.ok(fs.existsSync(path.join(root, "tests/db/101_mt_emergency_who_no_admin_tests.sql")));
});
