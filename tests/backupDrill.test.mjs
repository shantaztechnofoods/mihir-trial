// Weak point 3 (owner 2026-12-21 18:36): a backup that skips must turn the run RED, and a
// restore drill proves a backup really restores. [BUG] = fails on main before this PR.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseDrillArgs, planDrill, insertSql, compareCounts } from "../scripts/restore-drill.mjs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("[BUG] drive backup: a PARTIAL run (skipped files / tables / ZIP) fails the GitHub run with an ::error line", () => {
  const src = read("scripts/drive-backup/backup.mjs");
  const tail = src.slice(src.indexOf('log("done", JSON.stringify(summary));'));
  assert.match(tail, /if \(problems\.length\) \{\s*\n\s*console\.error\(`::error::Drive backup only PARTLY made/);
  assert.match(tail, /process\.exitCode = 1;/);
  assert.ok(src.indexOf('status: problems.length ? "partial" : "ok"') < src.indexOf("process.exitCode = 1;"), "the run row is written first, then the job turns red");
});

test("[BUG] drive backup: a stop (e.g. Google Drive not connected) prints the reason as ::error and exits 1", () => {
  const src = read("scripts/drive-backup/backup.mjs");
  const c = src.slice(src.indexOf("main().catch(async (e) => {"));
  assert.match(c, /::error::Drive backup NOT made — /);
  assert.match(c, /process\.exit\(1\);/);
  assert.match(src, /if \(!r\.ok \|\| !body\.access_token\) throw new Error\(`Drive token:/, "no token = a thrown stop, never a silent skip");
});

// 2026-12-24 (owner 10:07, leftovers 5a): ERP LIVE has no drive-backup workflow, so a Live promotion failed here.
// The check runs whenever the file exists — always in Trial (fully active); skipped only where the workflow is absent.
const HAS_DRIVE_WF = fs.existsSync(new URL("../.github/workflows/drive-backup.yml", import.meta.url));
test("[LOCK] workflows: missing secret / URL still fail red (drive-backup + db-backup)", { skip: !HAS_DRIVE_WF && "no .github/workflows/drive-backup.yml in this repo (ERP LIVE)" }, () => {
  const wf = read(".github/workflows/drive-backup.yml");
  assert.match(wf, /::error::Drive backup NOT made — missing:/);
  assert.match(wf, /exit 1/);
  assert.doesNotMatch(wf.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n"), /exit 0/, "no step exits 0 (comments may mention the old behaviour)");
  assert.match(read(".github/workflows/db-backup.yml"), /node scripts\/db-backup\/offsite\.mjs --check/);
});

test("[LOCK] db-backup workflow keeps its offsite check (runs in every repo that has the workflow)", { skip: !fs.existsSync(new URL("../.github/workflows/db-backup.yml", import.meta.url)) && "no db-backup workflow" }, () => {
  assert.match(read(".github/workflows/db-backup.yml"), /node scripts\/db-backup\/offsite\.mjs --check/);
});

test("restore drill: arguments and refusals", () => {
  assert.deepEqual(planDrill(parseDrillArgs(["a.zip"])), []);
  assert.deepEqual(planDrill(parseDrillArgs(["--latest", "--keep", "--db", "erp_drill_x"])), []);
  assert.match(planDrill(parseDrillArgs([]))[0], /give a backup ZIP, or --latest/);
  assert.match(planDrill(parseDrillArgs(["a.zip", "--latest"])).join(" "), /not both/);
  assert.match(planDrill(parseDrillArgs(["a.zip", "--db", "postgres"])).join(" "), /refusing to use database "postgres"/);
  assert.match(planDrill(parseDrillArgs(["a.zip", "--db", "x; DROP"])).join(" "), /plain lower-case name/);
  assert.match(planDrill(parseDrillArgs(["a.zip", "--target-url", "x"])).join(" "), /unknown option/);
});

test("restore drill: rows load through json_populate_recordset, generated / identity columns handled, data cannot close the quote", () => {
  const rows = [{ id: 1, name: "a $drill$ b" }, { id: 2, name: "c" }];
  const [sql] = insertSql("items", ["id", "name"], rows);
  assert.match(sql, /^INSERT INTO public\."items" \("id", "name"\) OVERRIDING SYSTEM VALUE SELECT "id", "name" FROM json_populate_recordset\(NULL::public\."items", \$drillx\$/);
  assert.ok(sql.endsWith("$drillx$::json);"));
  assert.equal(insertSql("t", ["id"], Array.from({ length: 2500 }, (_, i) => ({ id: i }))).length, 3, "1000 rows per statement");
});

test("restore drill: every table must match the manifest count; a missing table fails", () => {
  const ok = compareCounts({ items: { rows: 3 }, audit_log: { rows: 0 } }, { items: 3, audit_log: 0 });
  assert.equal(ok.ok, true);
  const bad = compareCounts({ items: { rows: 3 }, ghost: { rows: 1 } }, { items: 2 });
  assert.equal(bad.ok, false);
  assert.ok(bad.lines.some((l) => l.startsWith("MISMATCH items")));
  assert.ok(bad.lines.some((l) => /MISMATCH ghost .*\(missing\)/.test(l)));
});

test("restore drill: never talks to a Supabase project except the optional --latest download (GET / LIST)", () => {
  const src = read("scripts/restore-drill.mjs");
  const fetches = [...src.matchAll(/fetch\(`([^`]+)`/g)].map((m) => m[1]);
  assert.deepEqual(fetches, ["${base}/storage/v1/object/list/${DB_BACKUP_BUCKET}", "${base}/storage/v1/object/${DB_BACKUP_BUCKET}/${encodeURIComponent(name)}"]);
  assert.doesNotMatch(src, /rest\/v1/);
  assert.match(read("docs/BACKUP-RESTORE.md"), /node scripts\/restore-drill\.mjs shantaz-erp-db-<ref>-<date>\.zip/);
});
