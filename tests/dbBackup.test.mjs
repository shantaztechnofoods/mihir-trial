// Database backup that really runs (2026-12-11, notes 11-backup; owner 10:40 + 11:01):
//   * shared core (supabase/functions/_shared/dbBackupCore.js): ZIP, manifest, sha256, verify,
//     instance guard, complete table list, read-only dump with exact counts
//   * restore tool (scripts/restore-from-backup.mjs): dry run by default + every refusal
//   * workflow db-backup.yml: a missing secret / variable is RED, never green; names no project
// Portable: the same file runs in MIHIR TRIAL and ERP LIVE. Trial-only parts (migrations 092/093,
// edge functions, drive-backup.yml, the bell) are in tests/dbBackupTrial.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import {
  EXPECTED_TABLES, OPTIONAL_TABLES, SKIP_TABLES, INSTANCES, LIVE_REF, checkTarget, refFromUrl, parseMigrationTables, zipWrite, zipRead,
  buildBackupZip, verifyBackupZip, dumpProject, tablesFromOpenApi, restoreOrder, pruneList, newestBackup,
  backupTimeFromName, backupFileName, redactRows, utf8, fromUtf8, crc32, KEEP_COPIES, STALE_HOURS, DB_BACKUP_BUCKET,
} from "../supabase/functions/_shared/dbBackupCore.js";
import { parseArgs, planRestore, planAgainstManifest, main as restoreMain } from "../scripts/restore-from-backup.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
const TRIAL_URL = `https://${INSTANCES.trial.ref}.supabase.co`;
const LIVE_URL = `https://${INSTANCES.live.ref}.supabase.co`;

const sampleTables = (extra = {}) => {
  const t = {};
  for (const n of EXPECTED_TABLES) t[n] = { rows: [], pk: n === "roles" ? ["key"] : ["id"] };
  t.items = { rows: [{ id: 1, name: "Bearing 6204", stock: 10 }, { id: 2, name: "Motor 1 HP", stock: 2 }], pk: ["id"] };
  t.roles = { rows: [{ key: "Admin" }], pk: ["key"] };
  t.audit_log = { rows: [{ id: 7, type: "x" }], pk: ["id"] };
  t.machine_log = { rows: [{ id: 96, serial_no: "SRM112026001" }], pk: ["id"] };
  return { ...t, ...extra };
};
const sampleZip = (ref = INSTANCES.trial.ref, extra) =>
  buildBackupZip({ tables: sampleTables(extra), storageObjects: [{ bucket: "item-media", path: "a.jpg", size: 3 }], meta: { ref, instance: "trial", source: "test", createdAt: "2026-12-11T05:00:00Z" } });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "dbbk-"));

// ── table list is complete ──────────────────────────────────────────────────
test("db backup: EXPECTED_TABLES = every table the migrations create (minus secrets)", () => {
  const dir = new URL("supabase/migrations/", ROOT);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).map((name) => ({ name, sql: fs.readFileSync(new URL(name, dir), "utf8") }));
  const fromMigrations = parseMigrationTables(files).filter((t) => !SKIP_TABLES.includes(t));
  // same test file runs in MIHIR TRIAL and ERP LIVE: optional tables may not be migrated there yet
  for (const t of fromMigrations) assert.ok(EXPECTED_TABLES.includes(t), `migration table ${t} must be added to EXPECTED_TABLES (dbBackupCore.js)`);
  for (const t of EXPECTED_TABLES) assert.ok(fromMigrations.includes(t) || OPTIONAL_TABLES.includes(t), `EXPECTED_TABLES lists ${t}, which no migration creates`);
  assert.ok(fromMigrations.includes("machine_log") && fromMigrations.includes("items"));
  for (const t of ["backup_secrets", "sheet_sync_clients"]) assert.ok(!EXPECTED_TABLES.includes(t) && SKIP_TABLES.includes(t), `${t} never goes into a backup file`);
});

test("db backup: parseMigrationTables follows create → drop → re-create order, ignores rollbacks", () => {
  const t = parseMigrationTables([
    { name: "001_a.sql", sql: "CREATE TABLE public.a (id int); CREATE TABLE IF NOT EXISTS b (id int);" },
    { name: "002_b.sql", sql: "DROP TABLE IF EXISTS public.b CASCADE; -- CREATE TABLE c (x int)\n" },
    { name: "003_b.sql", sql: "create table if not exists public.b (id int);" },
    { name: "003_b_rollback.sql", sql: "DROP TABLE public.a;" },
  ]);
  assert.deepEqual(t, ["a", "b"]);
});

// ── instance guard ──────────────────────────────────────────────────────────
test("db backup: checkTarget refuses missing settings and names each one", () => {
  const r = checkTarget({});
  assert.equal(r.ok, false);
  const all = r.errors.join("\n");
  for (const n of ["BACKUP_INSTANCE", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) assert.ok(all.includes(n), n);
});

test("db backup: checkTarget never lets Live read Trial (or the other way round)", () => {
  assert.equal(checkTarget({ instance: "live", url: TRIAL_URL, repo: INSTANCES.live.repo, hasKey: true }).ok, false);
  assert.equal(checkTarget({ instance: "trial", url: LIVE_URL, repo: INSTANCES.trial.repo, hasKey: true }).ok, false);
  assert.equal(checkTarget({ instance: "trial", url: TRIAL_URL, repo: INSTANCES.live.repo, hasKey: true }).ok, false, "Trial settings copied into the Live repo");
  assert.equal(checkTarget({ instance: "live", url: LIVE_URL, repo: INSTANCES.trial.repo, hasKey: true }).ok, false);
  assert.equal(checkTarget({ instance: "prod", url: LIVE_URL, hasKey: true }).ok, false);
  assert.equal(checkTarget({ instance: "live", url: "http://evil.example.com", hasKey: true }).ok, false);
  const ok = checkTarget({ instance: "live", url: `${LIVE_URL}/`, repo: INSTANCES.live.repo, hasKey: true });
  assert.equal(ok.ok, true); assert.equal(ok.ref, LIVE_REF);
  assert.equal(checkTarget({ instance: "trial", url: TRIAL_URL, repo: INSTANCES.trial.repo, hasKey: true }).ok, true);
  assert.equal(refFromUrl("https://abc.supabase.co"), null);
});

// ── ZIP + manifest ──────────────────────────────────────────────────────────
test("db backup: ZIP round trip (deflate + stored), CRC known value, utf-8 names", async () => {
  assert.equal(crc32(utf8("123456789")), 0xcbf43926);
  const big = utf8(JSON.stringify(Array.from({ length: 500 }, (_, i) => ({ id: i, name: "Bearing ₹ ✓" }))));
  const zip = await zipWrite([{ name: "tables/ä.json", data: big }, { name: "x.txt", data: utf8("hi") }]);
  assert.ok(zip.length < big.length, "compressed");
  const files = await zipRead(zip);
  assert.equal(fromUtf8(files.get("tables/ä.json")), fromUtf8(big));
  assert.equal(fromUtf8(files.get("x.txt")), "hi");
  const bad = zip.slice(); bad[60] ^= 0xff; // inside the first entry's compressed data
  await assert.rejects(() => zipRead(bad));
  await assert.rejects(() => zipRead(utf8("not a zip")), /not a ZIP/);
});

test("db backup: the ZIP opens with a standard unzip tool (python zipfile)", async (t) => {
  const py = spawnSync("python3", ["-c", "print(1)"]);
  if (py.status !== 0) { t.skip("python3 not available"); return; }
  const { zip } = await sampleZip();
  const d = tmp(); const f = path.join(d, "b.zip"); fs.writeFileSync(f, zip);
  const r = spawnSync("python3", ["-I", "-c", "import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; m=json.loads(z.read('manifest.json')); print(m['tables']['items']['rows'])", f], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "2");
});

test("db backup: manifest has rows + sha256 per table; verify catches tampering", async () => {
  const { zip, manifest, name } = await sampleZip();
  assert.match(name, /^shantaz-erp-db-kneklzurkwayfpawtdvf-20261211-0500Z\.zip$/);
  assert.equal(manifest.tables.items.rows, 2);
  assert.match(manifest.tables.items.sha256, /^[0-9a-f]{64}$/);
  assert.equal(manifest.project_ref, INSTANCES.trial.ref);
  assert.equal(manifest.restore_order[0], "roles");
  assert.equal(manifest.restore_order.at(-1), "audit_log");
  const v = await verifyBackupZip(zip);
  assert.equal(v.ok, true, v.errors.join("; "));
  assert.equal(v.counts.items, 2);
  // swap a table file → sha mismatch
  const files = await zipRead(zip);
  files.set("tables/items.json", utf8(JSON.stringify([{ id: 1 }, { id: 2 }])));
  const tampered = await zipWrite([...files].map(([n, data]) => ({ name: n, data })));
  const v2 = await verifyBackupZip(tampered);
  assert.equal(v2.ok, false);
  assert.match(v2.errors.join(), /items: sha256 mismatch/);
  // drop a table → expected table missing
  const t2 = sampleTables(); delete t2.machine_log;
  const z3 = await buildBackupZip({ tables: t2, meta: { ref: "x" } });
  assert.match((await verifyBackupZip(z3.zip)).errors.join(), /machine_log: expected table missing/);
});

test("db backup: settings secrets are hidden, other tables untouched", () => {
  const [r] = redactRows("settings", [{ key: "org", value: { companyName: "SHANTA G", waApiKey: "abcdefghijklmnopqrstu", bomKey: "M-10" } }]);
  assert.match(r.value.waApiKey, /hidden/); assert.equal(r.value.bomKey, "M-10"); assert.equal(r.value.companyName, "SHANTA G");
  assert.deepEqual(redactRows("items", [{ apiKey: "x" }]), [{ apiKey: "x" }]);
});

test("db backup: retention keeps the newest 30 zips (+ their manifests); newest/age from names", () => {
  const names = [];
  for (let d = 1; d <= 33; d++) {
    const n = backupFileName("r", new Date(Date.UTC(2026, 10, d, 20, 47)));
    names.push(n, n.replace(/\.zip$/, ".manifest.json"));
  }
  const old = pruneList(names);
  assert.equal(KEEP_COPIES, 30);
  assert.equal(old.length, 6);
  assert.ok(old.includes(backupFileName("r", new Date(Date.UTC(2026, 10, 1, 20, 47)))));
  assert.ok(!old.some((n) => n.includes("20261133")));
  const newest = newestBackup(names);
  assert.equal(newest, backupFileName("r", new Date(Date.UTC(2026, 11, 3, 20, 47))));
  assert.equal(backupTimeFromName(newest), Date.UTC(2026, 11, 3, 20, 47));
  assert.equal(newestBackup(["foo.zip"]), null);
});

// ── read-only dump with exact counts (mock PostgREST) ───────────────────────
function mockProject({ rows = {}, drop = [], lie = {} } = {}) {
  const calls = [];
  const defs = {};
  for (const t of [...EXPECTED_TABLES, "backup_secrets", "sheet_sync_clients", "v_dept_roster"]) {
    if (drop.includes(t)) continue;
    defs[t] = { properties: { [t === "roles" ? "key" : "id"]: { description: "Note:\nThis is a Primary Key.<pk/>" }, name: {} } };
  }
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ method: opts.method || "GET", path: u.pathname, search: u.search });
    const ok = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers });
    if (u.pathname === "/rest/v1/") return ok({ definitions: defs });
    if (u.pathname === "/storage/v1/bucket") return ok([{ id: "item-media" }, { id: "erp-db-backups" }, { id: "erp-backups" }]);
    if (u.pathname.startsWith("/storage/v1/object/list/")) {
      const body = JSON.parse(opts.body);
      if (body.prefix === "") return ok([{ name: "designs", id: null }, { name: "top.png", id: "1", metadata: { size: 5, mimetype: "image/png" } }]);
      return ok([{ name: "d.pdf", id: "2", metadata: { size: 9, mimetype: "application/pdf" } }]);
    }
    const t = decodeURIComponent(u.pathname.replace("/rest/v1/", ""));
    const all = rows[t] || [];
    const off = Number(u.searchParams.get("offset")); const lim = Number(u.searchParams.get("limit"));
    return ok(all.slice(off, off + lim), { "content-range": `${off}-${off + lim - 1}/${lie[t] ?? all.length}` });
  };
  return { fetchFn, calls };
}

test("db backup: dumpProject reads every table (paged, exact count), skips secrets + views, lists files, GET only", async () => {
  const many = Array.from({ length: 2345 }, (_, i) => ({ id: i + 1 }));
  const { fetchFn, calls } = mockProject({ rows: { audit_log: many, items: [{ id: 1 }], settings: [{ key: "org", value: { waApiKey: "abcdefghijklmnopqrstu" } }] } });
  const { zip, manifest } = await dumpProject({ url: TRIAL_URL, key: "service-key", fetch: fetchFn, now: new Date("2026-12-11T00:00:00Z") });
  assert.equal(manifest.tables.audit_log.rows, 2345);
  assert.equal(manifest.project_ref, INSTANCES.trial.ref);
  assert.ok(!("backup_secrets" in manifest.tables) && !("v_dept_roster" in manifest.tables));
  assert.ok(!("sheet_sync_clients" in manifest.tables), "Sheet pairing-key hashes never in a backup");
  assert.deepEqual(manifest.skipped.sort(), ["backup_secrets (secrets)", "sheet_sync_clients (pairing-key hashes)", "v_dept_roster (view)"]);
  assert.ok(!calls.some((c) => c.path === "/rest/v1/sheet_sync_clients"), "skipped tables are not even read");
  assert.equal(manifest.storage.objects, 2, "nested folder walked, backup buckets skipped");
  const v = await verifyBackupZip(zip);
  assert.equal(v.ok, true, v.errors.join());
  assert.match(fromUtf8(v.files.get("tables/settings.json")), /hidden in backup/);
  assert.ok(calls.filter((c) => c.method !== "GET").every((c) => c.path.startsWith("/storage/v1/object/list/")), "only GET + storage LIST");
  assert.ok(calls.some((c) => c.path === "/rest/v1/audit_log" && /order=id\.asc/.test(c.search)));
  assert.ok(calls.some((c) => c.path === "/rest/v1/roles" && /order=key\.asc/.test(c.search)));
});

test("db backup: an optional table (db_backup_runs, migration 093) may be absent", async () => {
  const { fetchFn } = mockProject({ drop: ["db_backup_runs"] });
  const { zip, manifest } = await dumpProject({ url: TRIAL_URL, key: "k", fetch: fetchFn });
  assert.ok(!("db_backup_runs" in manifest.tables));
  assert.equal((await verifyBackupZip(zip)).ok, true);
});

test("db backup: dumpProject FAILS when a table is unreadable or rows go missing (never a partial ok)", async () => {
  await assert.rejects(() => dumpProject({ url: TRIAL_URL, key: "k", fetch: mockProject({ drop: ["machine_log"] }).fetchFn }), /machine_log/);
  await assert.rejects(() => dumpProject({ url: TRIAL_URL, key: "k", fetch: mockProject({ rows: { items: [{ id: 1 }] }, lie: { items: 5 } }).fetchFn }), /items: read 1 rows but the table has 5/);
  await assert.rejects(() => dumpProject({ url: "", key: "k" }), /required/);
});

// ── restore tool ────────────────────────────────────────────────────────────
const capture = () => { const lines = []; return { lines, out: { log: (s) => lines.push(String(s)), error: (s) => lines.push(`ERR ${s}`) } }; };
async function zipFile(ref) { const { zip } = await sampleZip(ref); const f = path.join(tmp(), "b.zip"); fs.writeFileSync(f, zip); return f; }

test("restore: default is a DRY RUN that validates and prints row counts", async () => {
  const f = await zipFile();
  const { lines, out } = capture();
  assert.equal(await restoreMain([f], {}, out), 0);
  const txt = lines.join("\n");
  assert.match(txt, /Backup OK: project kneklzurkwayfpawtdvf/);
  assert.match(txt, /items\s+2/);
  assert.match(txt, /DRY RUN — nothing was changed/);
});

test("restore: CLI dry run exit 0; damaged ZIP exit 1", async () => {
  const f = await zipFile();
  const ok = spawnSync(process.execPath, ["scripts/restore-from-backup.mjs", f], { cwd: new URL(".", ROOT), encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /DRY RUN/);
  const bad = path.join(tmp(), "bad.zip"); const b = fs.readFileSync(f); b[60] ^= 0xff; fs.writeFileSync(bad, b);
  const r = spawnSync(process.execPath, ["scripts/restore-from-backup.mjs", bad], { cwd: new URL(".", ROOT), encoding: "utf8" });
  assert.equal(r.status, 1); assert.match(r.stderr, /INVALID backup/);
});

test("restore: refusals — both flags needed, Live needs --live, never Trial data into Live, key from env", () => {
  const p = (argv, hasKey = true) => planRestore(parseArgs(argv), { hasKey });
  assert.deepEqual(p(["b.zip"]).errors, []); assert.equal(p(["b.zip"]).mode, "dry");
  assert.match(p([]).errors.join(), /give the backup ZIP/);
  assert.match(p(["b.zip", "--target-url", TRIAL_URL]).errors.join(), /--yes-i-am-sure/);
  assert.match(p(["b.zip", "--yes-i-am-sure"]).errors.join(), /--target-url/);
  assert.match(p(["b.zip", "--target-url", LIVE_URL, "--yes-i-am-sure"]).errors.join(), /ERP LIVE — refusing without --live/);
  assert.deepEqual(p(["b.zip", "--target-url", LIVE_URL, "--yes-i-am-sure", "--live"]).errors, []);
  assert.match(p(["b.zip", "--target-url", TRIAL_URL, "--yes-i-am-sure"], false).errors.join(), /RESTORE_SERVICE_ROLE_KEY/);
  assert.match(p(["b.zip", "--target-url", "https://evil.example.com", "--yes-i-am-sure"]).errors.join(), /must be https/);
  assert.match(p(["b.zip", "--force"]).errors.join(), /unknown option/);
  assert.match(p(["b.zip", "--live"]).errors.join(), /--live only makes sense/);
  const live = p(["b.zip", "--target-url", LIVE_URL, "--yes-i-am-sure", "--live"]);
  assert.match(planAgainstManifest(live, { project_ref: INSTANCES.trial.ref }).join(), /can never be restored into Live/);
  assert.deepEqual(planAgainstManifest(live, { project_ref: LIVE_REF }), []);
});

function mockTarget() {
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => { body += c; });
    req.on("end", () => { hits.push({ method: req.method, url: req.url, prefer: req.headers.prefer, auth: req.headers.apikey, rows: body ? JSON.parse(body).length : 0 }); res.writeHead(201); res.end(); });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, hits, url: `http://127.0.0.1:${server.address().port}` })));
}

test("restore: a refused run sends NOTHING (Live target without --live, Trial backup into Live)", async () => {
  const f = await zipFile();
  for (const argv of [[f, "--target-url", LIVE_URL, "--yes-i-am-sure"], [f, "--target-url", LIVE_URL, "--yes-i-am-sure", "--live"], [f, "--target-url", TRIAL_URL]]) {
    const { lines, out } = capture();
    let fetched = 0; const orig = globalThis.fetch; globalThis.fetch = async () => { fetched++; return new Response("", { status: 201 }); };
    try { assert.equal(await restoreMain(argv, { RESTORE_SERVICE_ROLE_KEY: "k" }, out), 2, lines.join("\n")); } finally { globalThis.fetch = orig; }
    assert.equal(fetched, 0, `no request for ${argv.slice(1).join(" ")}`);
    assert.match(lines.join("\n"), /REFUSED/);
  }
});

test("restore: real restore into a scratch target is insert-only, parents first", async () => {
  const f = await zipFile();
  const t = await mockTarget();
  try {
    const { lines, out } = capture();
    assert.equal(await restoreMain([f, "--target-url", t.url, "--yes-i-am-sure"], { RESTORE_SERVICE_ROLE_KEY: "scratch-key" }, out), 0, lines.join("\n"));
    assert.ok(t.hits.every((h) => h.method === "POST" && /resolution=ignore-duplicates/.test(h.prefer) && h.auth === "scratch-key"), "insert-only, ON CONFLICT DO NOTHING");
    const order = t.hits.map((h) => h.url.split("?")[0].replace("/rest/v1/", ""));
    assert.equal(order[0], "roles"); assert.equal(order.at(-1), "audit_log");
    assert.ok(order.indexOf("items") < order.indexOf("machine_log"));
    assert.equal(t.hits.find((h) => h.url.startsWith("/rest/v1/items")).rows, 2);
    assert.match(t.hits.find((h) => h.url.startsWith("/rest/v1/roles")).url, /on_conflict=key/);
  } finally { t.server.close(); }
});

// ── workflows: red when not set up, no Trial default ────────────────────────
test("workflows: db-backup fails when settings are missing, names no project, keeps 90-day artifact", () => {
  const wf = read(".github/workflows/db-backup.yml");
  assert.match(wf, /offsite\.mjs --check/);
  assert.match(wf, /vars\.BACKUP_INSTANCE/); assert.match(wf, /vars\.SUPABASE_URL \}\}/);
  assert.match(wf, /secrets\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(wf, /retention-days: \$\{\{ vars\.BACKUP_RETENTION_DAYS \|\| 90 \}\}/);
  assert.match(wf, /if-no-files-found: error/);
  assert.match(wf, /restore-from-backup\.mjs "\$z"/, "every copy is verified by the restore dry run");
  assert.match(wf, /contents: read/);
  for (const ref of [INSTANCES.trial.ref, INSTANCES.live.ref]) assert.ok(!wf.includes(ref), `no project ref in the workflow (${ref})`);
  assert.ok(!/exit 0/.test(wf));
  const off = read("scripts/db-backup/offsite.mjs");
  assert.match(off, /if \(!t\.ok\)[\s\S]{0,200}process\.exit\(1\)/);
});

test("offsite: --check exits 1 and names what is missing; Trial settings inside Live repo refused", () => {
  const run = (env) => spawnSync(process.execPath, ["scripts/db-backup/offsite.mjs", "--check"], { cwd: new URL(".", ROOT), encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  const a = run({});
  assert.equal(a.status, 1); assert.match(a.stdout, /::error::Backup NOT made: variable BACKUP_INSTANCE/); assert.match(a.stdout, /SUPABASE_SERVICE_ROLE_KEY/);
  const b = run({ BACKUP_INSTANCE: "live", SUPABASE_URL: TRIAL_URL, SUPABASE_SERVICE_ROLE_KEY: "x", GITHUB_REPOSITORY: INSTANCES.live.repo });
  assert.equal(b.status, 1); assert.match(b.stdout, /refusing to back up the wrong ERP/);
  const c = run({ BACKUP_INSTANCE: "trial", SUPABASE_URL: TRIAL_URL, SUPABASE_SERVICE_ROLE_KEY: "x", GITHUB_REPOSITORY: INSTANCES.trial.repo });
  assert.equal(c.status, 0, c.stdout + c.stderr); assert.match(c.stdout, /settings OK: trial/);
});
