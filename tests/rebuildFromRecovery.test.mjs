// Backend rebuild from surviving files (2026-12-11, owner spec section 11; docs/RECOVERY-RUNBOOK.md).
// Pure parts of scripts/rebuild-from-recovery.mjs: every refusal happens BEFORE any connection,
// Live and Trial can never be a target, migrations run in number order without rollbacks, loading
// keeps every value (new columns → defaults, old columns → recovery_extra), and the runbook
// stays complete (every edge function, every secret name, no secret value).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  parseArgs, planRebuild, parseDbUrl, migrationList, fixMigrationSql, dollarTag, insertSql, canonicalRows,
  authPlan, columnDrift, sideColumnsSql, extraTables, PROTECTED_REFS, BUSINESS_TABLES, main,
} from "../scripts/rebuild-from-recovery.mjs";
import { INSTANCES } from "../supabase/functions/_shared/dbBackupCore.js";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
const LOCAL = "postgresql://postgres@localhost/erp_rebuild";
const plan = (argv) => planRebuild(parseArgs(argv));
const quiet = () => { const lines = []; return { lines, log: (s) => lines.push(s), error: (s) => lines.push(s) }; };

test("refuses without explicit flags (nothing to do, no target, no confirmation)", () => {
  assert.match(plan([]).errors.join("\n"), /nothing to do/);
  assert.match(plan(["--schema"]).errors.join("\n"), /--target-db .* is required/);
  assert.match(plan(["--schema", "--target-db", LOCAL]).errors.join("\n"), /--i-understand-this-writes-to erp_rebuild is required/);
  assert.match(plan(["--schema", "--target-db", LOCAL, "--i-understand-this-writes-to", "other"]).errors.join("\n"), /does not match/);
  assert.deepEqual(plan(["--schema", "--target-db", LOCAL, "--i-understand-this-writes-to", "erp_rebuild"]).errors, []);
  assert.match(plan(["--schema", "--bogus"]).errors.join("\n"), /unknown option/);
});

test("ERP LIVE and MIHIR TRIAL are never a target — no override flag exists", () => {
  assert.deepEqual([...PROTECTED_REFS].sort(), [INSTANCES.live.ref, INSTANCES.trial.ref].sort());
  for (const ref of PROTECTED_REFS) {
    for (const url of [`postgresql://postgres@db.${ref}.supabase.co:5432/postgres`, `postgresql://postgres.${ref}@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`]) {
      const e = plan(["--schema", "--data", "x.zip", "--target-db", url, "--i-understand-this-writes-to", "postgres", "--live", "--force"]).errors.join("\n");
      assert.match(e, /NEW empty project only/, url);
    }
  }
  assert.doesNotMatch(read("scripts/rebuild-from-recovery.mjs"), /--allow-live|--force/);
});

test("password never on the command line; local stubs never on Supabase", () => {
  assert.match(plan(["--schema", "--target-db", "postgresql://u:secret@localhost/x", "--i-understand-this-writes-to", "x"]).errors.join("\n"), /PGPASSWORD/);
  assert.match(plan(["--schema", "--local-stubs", "--target-db", "postgresql://postgres@db.abcdefghijklmnopqrst.supabase.co/postgres", "--i-understand-this-writes-to", "postgres"]).errors.join("\n"), /plain local Postgres only/);
  assert.equal(parseDbUrl("https://x.supabase.co"), null);
  assert.equal(parseDbUrl(LOCAL).db, "erp_rebuild");
});

test("main() refuses with exit 2 before reading or connecting", async () => {
  const o = quiet();
  assert.equal(await main(["--data", "/no/such.zip", "--target-db", `postgresql://postgres@db.${INSTANCES.live.ref}.supabase.co/postgres`, "--i-understand-this-writes-to", "postgres"], {}, o), 2);
  assert.match(o.lines.join("\n"), /REFUSED/);
});

test("every forward migration, in number order, never a rollback", () => {
  const dir = new URL("supabase/migrations/", ROOT);
  const list = migrationList(dir.pathname);
  assert.ok(list.length > 50);
  assert.deepEqual(list, [...list].sort());
  assert.ok(list.every((f) => !/rollback/i.test(f)));
  // letter-suffixed migrations (079b_, 085d_) are real forward migrations: none may be skipped
  const all = fs.readdirSync(dir.pathname).filter((f) => f.endsWith(".sql") && !/rollback/i.test(f));
  assert.deepEqual(list, [...all].sort());
  assert.ok(list.includes("079b_advisor_indexes.sql") && list.includes("085d_mt_sheet_recent_details.sql"));
  assert.ok(migrationList(dir.pathname, "010").every((f) => f.slice(0, 3) <= "010"));
  assert.equal(fixMigrationSql("036_x.sql", "a\nRELEASE FROM THE RACK\nb"), "a\n-- RELEASE FROM THE RACK\nb");
  assert.equal(fixMigrationSql("037_x.sql", "RELEASE FROM THE RACK"), "RELEASE FROM THE RACK");
});

test("insert SQL quotes safely and keeps exact values", () => {
  const rows = [{ id: 1, note: "it's $rb0$ tricky", data: { a: [1, 2] } }];
  const sql = insertSql("items", rows, ["id", "note", "data"]);
  const tag = dollarTag(JSON.stringify(rows));
  assert.notEqual(tag, "$rb0$");
  assert.ok(sql.includes(`${tag}${JSON.stringify(rows)}${tag}::jsonb`));
  assert.match(sql, /INSERT INTO public\."items" \("id", "note", "data"\) OVERRIDING SYSTEM VALUE/);
  assert.match(insertSql("x", [], ["id"]), /0 rows/);
});

test("column drift: newer columns get defaults, old columns are kept, generated ones recomputed", () => {
  const rows = [{ id: 1, stock: 5, available_stock: 5, qty_after: 9 }];
  const d = columnDrift(rows, ["id", "stock", "is_active"], ["available_stock"]);
  assert.deepEqual(d, { load: ["id", "stock"], onlyInTarget: ["is_active"], onlyInBackup: ["qty_after"] });
  const side = sideColumnsSql("item_history", rows, ["id"], ["qty_after"]);
  assert.match(side, /CREATE TABLE recovery_extra\."item_history__columns"/);
  assert.ok(side.includes('"key":{"id":1}') && side.includes('"data":{"qty_after":9}'));
  assert.deepEqual(extraTables({ tables: { a: {}, cleanup_backup_x: {} } }, new Set(["a"])), ["cleanup_backup_x"]);
  assert.ok(BUSINESS_TABLES.includes("machine_log") && BUSINESS_TABLES.includes("audit_log") && !BUSINESS_TABLES.includes("roles"));
});

test("row comparison ignores order and key order only", () => {
  const a = [{ id: 2, v: { y: 1, x: 2 } }, { id: 1, v: null }];
  const b = [{ v: null, id: 1 }, { id: 2, v: { x: 2, y: 1 } }];
  assert.deepEqual(canonicalRows(a, ["id"]), canonicalRows(b, ["id"]));
  assert.notDeepEqual(canonicalRows(a, ["id"]), canonicalRows([{ id: 1, v: null }, { id: 2, v: { x: 2, y: 2 } }], ["id"]));
});

test("auth plan: same ids, login e-mail from the username, never a password", () => {
  const p = authPlan([{ id: "u1", username: "Ramesh", full_name: "R", role_key: "production", status: "active", password: "x" }]);
  assert.deepEqual(p, [{ id: "u1", email: "ramesh@erp.shantaz.internal", username: "Ramesh", full_name: "R", role_key: "production", status: "active" }]);
  assert.ok(!JSON.stringify(p).includes("password"));
});

test("runbook covers schema, data, edge functions, logins, policies, secrets — names only", () => {
  const doc = read("docs/RECOVERY-RUNBOOK.md");
  for (const s of ["supabase/migrations", "rebuild-from-recovery.mjs", "--i-understand-this-writes-to", "recovery_extra", "reset link", "RLS"]) assert.ok(doc.includes(s), s);
  const fns = fs.readdirSync(new URL("supabase/functions/", ROOT)).filter((f) => !f.startsWith("_"));
  for (const f of fns) assert.ok(doc.includes(`\`${f}\``), `edge function ${f} missing from the runbook`);
  const names = new Set();
  for (const f of fns) for (const m of read(`supabase/functions/${f}/index.ts`).matchAll(/env\.get\(\s*["'`]([A-Z0-9_]+)/g)) names.add(m[1]);
  for (const n of names) assert.ok(doc.includes(n), `secret name ${n} missing from the runbook`);
  assert.doesNotMatch(doc, /eyJ[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9]|AIza[0-9A-Za-z_-]{20}|ghp_[A-Za-z0-9]{20}/);
});
