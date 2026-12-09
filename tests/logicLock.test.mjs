// LOGIC LOCK — unit tests for the CI guard scripts/logic-lock.mjs (owner rule P2, CLAUDE.md rule 15).
// The guard must fail a PR that removes or changes protected logic without the owner's recorded
// yes, and must PASS pure additions (new guards, new tests, new features, new migrations).
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseUnifiedDiff, meaningfulRemovals, isBusinessRuleFile, isCommentOrBlank,
  featureWeakenings, ownerRuleWeakenings, evidenceLosses, evidenceList,
  approvalLine, approval, evaluate, report, LABEL, READ_FIRST,
  extractCiStep, ciStepProblem, ciStepWeakenings, STEP_IF,
} from "../scripts/logic-lock.mjs";
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Build a git-style diff: files = [{ file, status?, removed?, added? }]
const mk = (files) => files.map(({ file, status = "modified", removed = [], added = [] }) => [
  `diff --git a/${file} b/${file}`,
  status === "added" ? "new file mode 100644" : status === "deleted" ? "deleted file mode 100644" : "index 1..2 100644",
  status === "added" ? "--- /dev/null" : `--- a/${file}`,
  status === "deleted" ? "+++ /dev/null" : `+++ b/${file}`,
  "@@ -1 +1 @@",
  ...removed.map((l) => "-" + l),
  ...added.map((l) => "+" + l),
].join("\n")).join("\n") + "\n";

const FEAT = (features) => JSON.stringify({ version: 1, features });
const F1 = { id: "bom-duplicate", description: "Duplicate a BOM", ui: ["Duplicate BOM"], symbols: ["handleDuplicateBOM"], status: "locked" };
const F2 = { id: "rack-fill", description: "Fill Rack", ui: ["Fill Rack"], symbols: ["handleFillRack"], status: "locked" };
const BASEF = FEAT([F1, F2]);
const RULES = "| # | Rule | Status |\n|---|---|---|\n| 1 | BOM issue offers Rack or Direct Production | locked |\n| 4 | Fill Rack is never hidden | TODO: not on main |\n";
const OK_BODY = 'Why: owner asked.\nOwner approval: 2026-12-07 17:08 "haan, yeh logic badal do"\n';

// ── diff parsing ────────────────────────────────────────────────────────────
test("parseUnifiedDiff reads added, deleted and modified files with their lines", () => {
  const d = parseUnifiedDiff(mk([
    { file: "src/a.js", removed: ["x"], added: ["y", "z"] },
    { file: "supabase/migrations/090_new.sql", status: "added", added: ["create table t();"] },
    { file: "src/stores/old.js", status: "deleted", removed: ["export const a = 1;"] },
  ]));
  assert.equal(d.length, 3);
  assert.deepEqual(d[0], { file: "src/a.js", oldFile: "src/a.js", status: "modified", removed: ["x"], added: ["y", "z"], binary: false });
  assert.equal(d[1].status, "added");
  assert.equal(d[2].status, "deleted");
  assert.equal(d[2].file, "src/stores/old.js");
});

test("parseUnifiedDiff does not mistake '---'/'+++' content lines inside a hunk for headers when they follow @@", () => {
  const d = parseUnifiedDiff("diff --git a/src/stores/s.js b/src/stores/s.js\n--- a/src/stores/s.js\n+++ b/src/stores/s.js\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n");
  assert.deepEqual(d[0].removed, ["const a = 1;"]);
  assert.deepEqual(d[0].added, ["const a = 2;"]);
});

// ── (c) which files are business rules ──────────────────────────────────────
test("business-rule files: *Rules.js, handlers.js, src/stores/*.js, supabase/migrations/*", () => {
  for (const p of ["src/modules/trial-certificate/certRules.js", "src/auth/userRules.js", "src/modules/bom/handlers.js",
    "src/stores/itemsStore.js", "supabase/migrations/074_x.sql", "supabase/migrations/080_y_rollback.sql"]) assert.ok(isBusinessRuleFile(p), p);
  for (const p of ["src/modules/bom/BOMDrawer.jsx", "src/stores/sub/x.js", "src/modules/x/handlers.test.js", "tests/handlers.js",
    "src/utils/rules.js", "docs/OWNER-RULES.md", "supabase/functions/x/index.ts"]) assert.ok(!isBusinessRuleFile(p), p);
});

test("Machine Tracker lock (owner 2026-12-09 09:37): every file in machine-tracker, pending-jobs, trial-certificate is protected", () => {
  for (const p of ["src/modules/machine-tracker/MachinePage.jsx", "src/modules/machine-tracker/machine3dScene.js",
    "src/modules/pending-jobs/MODULE.json", "src/modules/trial-certificate/SrmCertFields.jsx", "src/modules/trial-certificate/README.md"]) assert.ok(isBusinessRuleFile(p), p);
  for (const p of ["src/modules/machine-trackers/x.jsx", "src/modules/bom/BOMDrawer.jsx", "src/modules/pending-stock/PendingStockPage.jsx",
    "src/app/App.jsx", "tests/machine-tracker/x.js"]) assert.ok(!isBusinessRuleFile(p), p);
});

test("a changed line in MachinePage.jsx is protected", () => {
  const v = evaluate({ diff: mk([{ file: "src/modules/machine-tracker/MachinePage.jsx",
    removed: ['  const canAccept = canDo("machines", "accept") && !onHold;'], added: ['  const canAccept = canDo("machines", "accept");'] }]) });
  assert.equal(v.triggered, true);
  assert.equal(v.ok, false);
  assert.equal(v.items[0].rule, "c");
  assert.match(v.items[0].where, /machine-tracker\/MachinePage\.jsx/);
  const ok = evaluate({ diff: mk([{ file: "src/modules/machine-tracker/MachinePage.jsx",
    removed: ['  const canAccept = canDo("machines", "accept") && !onHold;'], added: ['  const canAccept = canDo("machines", "accept");'] }]),
    labels: [LABEL], body: OK_BODY });
  assert.equal(ok.ok, true, "passes with the label and the Owner approval line");
});

test("a pure addition in SrmCertFields.jsx passes", () => {
  const v = evaluate({ diff: mk([{ file: "src/modules/trial-certificate/SrmCertFields.jsx",
    added: ['      <Field label="Remarks" value={cert.remarks} onChange={set("remarks")} />'] }]) });
  assert.equal(v.triggered, false);
  assert.equal(v.ok, true);
});

test("a changed line in a file outside the three locked folders is unaffected", () => {
  const v = evaluate({ diff: mk([{ file: "src/modules/bom/BOMDrawer.jsx",
    removed: ['  const title = "Old";'], added: ['  const title = "New";'] }]) });
  assert.equal(v.triggered, false);
  assert.equal(v.ok, true);
});

// ── (c) the careful heuristic ───────────────────────────────────────────────
test("pure additions to a business-rule file pass", () => {
  const v = evaluate({ diff: mk([{ file: "src/modules/bom/handlers.js", added: ["  if (!key) return { ok: false };", "  logAudit({ type: 'x' });"] }]) });
  assert.equal(v.triggered, false);
  assert.equal(v.ok, true);
});

test("a new migration file passes; changing an existing migration does not", () => {
  assert.equal(evaluate({ diff: mk([{ file: "supabase/migrations/090_guard.sql", status: "added", added: ["create index i on t(a);"] }]) }).ok, true);
  const v = evaluate({ diff: mk([{ file: "supabase/migrations/074_rpc.sql", removed: ["  if v_qty < 0 then raise exception 'neg'; end if;"], added: ["  null;"] }]) });
  assert.equal(v.ok, false);
  assert.equal(v.items[0].rule, "c");
});

test("a changed condition in a handler is caught", () => {
  const v = evaluate({ diff: mk([{ file: "src/modules/machine-tracker/handlers.js",
    removed: ["  if (!chk.ok) return refuse('short');"], added: ["  if (false) return refuse('short');"] }]) });
  assert.equal(v.triggered, true);
  assert.match(v.items[0].why, /1 line\(s\) removed or changed/);
  assert.match(v.items[0].where, /machine-tracker\/handlers\.js/);
});

test("a changed number in a store is caught", () => {
  const v = evaluate({ diff: mk([{ file: "src/stores/itemsStore.js", removed: ["const CRIT_SHARE = 0.15;"], added: ["const CRIT_SHARE = 0.10;"] }]) });
  assert.equal(v.ok, false);
});

test("deleting a whole business-rule file is caught and says so", () => {
  const v = evaluate({ diff: mk([{ file: "src/modules/trial-certificate/certRules.js", status: "deleted", removed: ["export const A = 1;", "export function f() {}"] }]) });
  assert.equal(v.ok, false);
  assert.match(v.items[0].why, /file deleted/);
});

test("removed comments and blank lines are neutral (also SQL -- comments and JSX comments)", () => {
  assert.ok(isCommentOrBlank("   // old note"));
  assert.ok(isCommentOrBlank(" * jsdoc line"));
  assert.ok(isCommentOrBlank(" */"));
  assert.ok(isCommentOrBlank("{/* label */}"));
  assert.ok(isCommentOrBlank("-- why", "supabase/migrations/1.sql"));
  assert.ok(isCommentOrBlank("   "));
  assert.ok(!isCommentOrBlank("-- why", "src/a.js"));
  assert.ok(!isCommentOrBlank("  * qty;"), "a wrapped multiplication is code");
  assert.ok(!isCommentOrBlank("const a = 1; // trailing comment"));
  const v = evaluate({ diff: mk([{ file: "src/stores/a.js", removed: ["// stale comment", ""], added: ["// better comment"] }]) });
  assert.equal(v.ok, true);
});

test("a re-indented or moved line is neutral, also between two protected files", () => {
  const v = evaluate({ diff: mk([
    { file: "src/stores/a.js", removed: ["    return total;"], added: ["  if (x) {", "      return total;", "  }"] },
    { file: "src/modules/bom/handlers.js", removed: ["  const k = norm(key);"] },
    { file: "src/modules/outward/handlers.js", added: ["  const k = norm(key);"] },
  ]) });
  assert.equal(v.ok, true, report(v));
});

test("a line moved OUT of protected files into an unprotected file is still caught", () => {
  const v = evaluate({ diff: mk([
    { file: "src/modules/bom/handlers.js", removed: ["  const k = norm(key);"] },
    { file: "src/utils/somewhere.js", added: ["  const k = norm(key);"] },
  ]) });
  assert.equal(v.ok, false);
});

test("appending to a list (only a trailing comma added) is neutral", () => {
  const v = evaluate({ diff: mk([{ file: "src/stores/auditStore.js", removed: ['  "po_received"'], added: ['  "po_received",', '  "po_reopened"'] }]) });
  assert.equal(v.ok, true);
});

test("widening an import / export list is neutral; dropping a name is not", () => {
  const wide = evaluate({ diff: mk([{ file: "src/modules/bom/handlers.js",
    removed: ['import { a, b } from "../../stores/x.js";'], added: ['import { a, b, c } from "../../stores/x.js";'] }]) });
  assert.equal(wide.ok, true);
  const narrow = evaluate({ diff: mk([{ file: "src/modules/bom/handlers.js",
    removed: ['import { a, b } from "../../stores/x.js";'], added: ['import { a } from "../../stores/x.js";'] }]) });
  assert.equal(narrow.ok, false);
  const exp = evaluate({ diff: mk([{ file: "src/stores/itemsStore.js", removed: ["export { a, b };"], added: ["export { a, b, c };"] }]) });
  assert.equal(exp.ok, true);
});

test("moved line counts are matched one-for-one (two removed, one re-added → one counts)", () => {
  const hits = meaningfulRemovals(parseUnifiedDiff(mk([{ file: "src/stores/a.js", removed: ["  guard();", "  guard();"], added: ["  guard();"] }])));
  assert.equal(hits.length, 1);
});

test("changes outside protected files and outside evidence pass (screens, docs, tests)", () => {
  const v = evaluate({
    diff: mk([
      { file: "src/modules/bom/BOMDrawer.jsx", removed: ['<div className="a">'], added: ['<div className="b">'] },
      { file: "docs/README.md", removed: ["old"], added: ["new"] },
      { file: "tests/other.test.mjs", removed: ["assert.ok(1)"], added: ["assert.ok(2)"] },
    ]),
    baseFeatures: BASEF, headFeatures: BASEF,
  });
  assert.equal(v.ok, true, report(v));
});

// ── (a) FEATURES.json ───────────────────────────────────────────────────────
test("removing a FEATURES.json entry is caught", () => {
  const w = featureWeakenings(BASEF, FEAT([F2]));
  assert.deepEqual(w, [{ id: "bom-duplicate", why: "feature entry removed" }]);
});

test("dropping an evidence string or unlocking an entry is caught; adding entries or editing text is not", () => {
  assert.match(featureWeakenings(BASEF, FEAT([{ ...F1, ui: [] }, F2]))[0].why, /evidence dropped: ui "Duplicate BOM"/);
  assert.match(featureWeakenings(BASEF, FEAT([{ ...F1, symbols: ["x"] }, F2]))[0].why, /symbol handleDuplicateBOM/);
  assert.match(featureWeakenings(BASEF, FEAT([{ ...F1, status: "pending" }, F2]))[0].why, /locked → pending/);
  const more = FEAT([{ ...F1, description: "Duplicate a BOM (-COPY)", ui: ["Duplicate BOM", "-COPY"] }, F2,
    { id: "new-thing", description: "n", ui: ["N"], symbols: ["n"], status: "locked" }]);
  assert.deepEqual(featureWeakenings(BASEF, more), []);
  assert.deepEqual(featureWeakenings(null, BASEF), [], "no inventory on the base yet → nothing to weaken");
  assert.match(featureWeakenings(BASEF, "{ broken")[0].why, /no longer valid JSON/);
});

// ── (a) OWNER-RULES.md ──────────────────────────────────────────────────────
test("removing, rewording or unlocking an owner rule is caught; TODO → locked and new rules are not", () => {
  assert.deepEqual(ownerRuleWeakenings(RULES, RULES.replace(/\| 1 \|.*\n/, "")), [{ id: "1", why: "rule removed" }]);
  assert.deepEqual(ownerRuleWeakenings(RULES, RULES.replace("Rack or Direct Production", "Rack only")), [{ id: "1", why: "rule text changed" }]);
  assert.match(ownerRuleWeakenings(RULES, RULES.replace("Production | locked", "Production | TODO"))[0].why, /status "locked" → "TODO"/);
  assert.deepEqual(ownerRuleWeakenings(RULES, RULES.replace("TODO: not on main", "locked")), []);
  const withP = RULES + "\n| # | Rule | Pinned by | Status |\n|---|---|---|---|\n| P2 | Logic lock | scripts/logic-lock.mjs | locked |\n";
  assert.deepEqual(ownerRuleWeakenings(RULES, withP), []);
  assert.deepEqual(ownerRuleWeakenings(withP, withP.replace(/\| P2 .*\n/, "")), [{ id: "P2", why: "rule removed" }]);
});

// ── (b) evidence deleted from src/ ──────────────────────────────────────────
test("deleting a line with an evidence string from src/ is caught (net loss)", () => {
  const files = parseUnifiedDiff(mk([{ file: "src/modules/outward/OutwardPage.jsx", removed: ["<span>Duplicate BOM</span>"] }]));
  const l = evidenceLosses(files, evidenceList(BASEF));
  assert.equal(l.length, 1);
  assert.match(l[0].why, /ui "Duplicate BOM": 1 line\(s\) deleted, 0 added back/);
  const v = evaluate({ diff: files, baseFeatures: BASEF, headFeatures: BASEF });
  assert.equal(v.ok, false);
  assert.equal(v.items[0].rule, "b");
});

test("editing a line but keeping the evidence string, or moving it, passes", () => {
  const v = evaluate({ diff: mk([
    { file: "src/modules/outward/OutwardPage.jsx", removed: ['<button onClick={dup}>Duplicate BOM</button>'], added: ['<button className="x" onClick={dup}>Duplicate BOM</button>'] },
    { file: "src/app/App.jsx", removed: ["  onFill={handleFillRack}"] },
    { file: "src/app/Other.jsx", added: ["  onFill={handleFillRack}"] },
  ]), baseFeatures: BASEF, headFeatures: BASEF });
  assert.equal(v.ok, true, report(v));
});

test("symbols match whole words only (handleFillRackX is not handleFillRack)", () => {
  const files = parseUnifiedDiff(mk([{ file: "src/app/App.jsx", removed: ["const handleFillRackX = 1;"] }]));
  assert.deepEqual(evidenceLosses(files, evidenceList(BASEF)), []);
});

test("evidence of a pending feature is not enforced", () => {
  const p = FEAT([{ ...F1, status: "pending" }]);
  assert.deepEqual(evidenceList(p), []);
});

// ── (d) the lock itself ─────────────────────────────────────────────────────
test("weakening the lock itself is caught: guard lines removed, or the ci.yml step dropped", () => {
  const v = evaluate({ diff: mk([{ file: "tests/ownerRules.test.mjs", removed: ['test("A signature is required on every Accept", () => {'] }]) });
  assert.equal(v.ok, false);
  assert.equal(v.items[0].rule, "d");
  const ci = evaluate({ diff: mk([{ file: ".github/workflows/ci.yml", removed: ["        run: node scripts/logic-lock.mjs"] }]),
    baseCi: "jobs:\n  ci:\n    steps:\n      - name: Logic lock\n        if: ${{ !cancelled() && github.event_name == 'pull_request' }}\n        run: node scripts/logic-lock.mjs\n",
    headCi: "jobs:\n  ci:\n    steps:\n      - run: echo\n" });
  assert.equal(ci.ok, false);
  assert.match(ci.items.map((i) => i.why).join(), /logic-lock step was removed/);
  assert.equal(evaluate({ diff: mk([{ file: "tests/logicLock.test.mjs", added: ["test('more', () => {});"] }]) }).ok, true);
});

// ── approval ────────────────────────────────────────────────────────────────
test("approval line: date + time + quoted words, several spellings", () => {
  for (const b of [
    'Owner approval: 2026-12-07 17:08 "logic kabhi na badle"',
    "Owner approval: 7 Dec 17:08 “haan kar do”",
    'Owner approval: 7 Dec 2026 at 17:08: "haan kar do"',
    '- **Owner approval:** 2026-12-07 17:08 IST — "haan"',
    "owner approval: 07/12/2026 9:05 'yes do it'",
    'Owner approval: Dec 7, 2026 17:08 "ok"',
  ]) assert.ok(approvalLine(`text\n${b}\nmore`), b);
  for (const b of [
    "Owner approval: yes",                         // no date / time / quote
    'Owner approval: 2026-12-07 "haan"',           // no time
    "Owner approval: 2026-12-07 17:08 haan",       // not quoted
    'Owner approval: 17:08 "haan"',                // no date
    'Approval: 2026-12-07 17:08 "haan"',           // wrong key
    "",
  ]) assert.equal(approvalLine(b), null, b);
});

test("a protected change passes only with BOTH the label and the approval line", () => {
  const diff = mk([{ file: "src/stores/itemsStore.js", removed: ["const A = 1;"], added: ["const A = 2;"] }]);
  assert.equal(evaluate({ diff }).ok, false);
  assert.equal(evaluate({ diff, labels: [{ name: LABEL }] }).ok, false, "label alone is not enough");
  assert.equal(evaluate({ diff, body: OK_BODY }).ok, false, "body line alone is not enough");
  const v = evaluate({ diff, labels: [{ name: "x" }, { name: LABEL }], body: OK_BODY });
  assert.equal(v.ok, true);
  assert.match(report(v), /owner approval recorded/);
  assert.deepEqual(approval({ labels: [LABEL], body: OK_BODY }).ok, true);
});

test("the failure message lists the protected items, the files to read first and the fix", () => {
  const v = evaluate({ diff: mk([{ file: "src/stores/itemsStore.js", removed: ["const A = 1;"] }]), labels: [{ name: LABEL }] });
  const msg = report(v);
  assert.match(msg, /FAILED/);
  assert.match(msg, /\(c\) src\/stores\/itemsStore\.js — 1 line\(s\) removed or changed: "const A = 1;"/);
  for (const f of READ_FIRST) assert.ok(msg.includes(f), f);
  assert.deepEqual(READ_FIRST, ["docs/OWNER-RULES.md", "docs/FEATURES.json", "docs/FEATURE-MAP.md"]);
  assert.match(msg, /\[x\] the label "owner-approved-logic"/);
  assert.match(msg, /\[ \] a body line: Owner approval:/);
  assert.match(msg, /only ADD and GUARD/);
});

test("an untouched PR reports OK", () => {
  assert.match(report(evaluate({ diff: "" })), /logic-lock: OK/);
});

// ── Gap 2: the CI self-check judges the real step, not "the text appears somewhere" ──
const REAL_CI = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const stepYml = ({ job = "ci", ifLine = `if: ${STEP_IF}`, run = '          node "$RUNNER_TEMP/logic-lock.mjs"', extra = "" } = {}) => [
  "name: ci", "on: [pull_request]", "jobs:", `  ${job}:`, "    runs-on: ubuntu-latest", "    steps:",
  "      - name: Checkout", "        uses: actions/checkout@v4",
  "      - name: Logic lock (owner approval for removed / changed logic)",
  "        # comment that mentions scripts/logic-lock.mjs",
  ...(ifLine ? [`        ${ifLine}`] : []), ...(extra ? [extra] : []),
  "        run: |", run,
  "  health:", "    runs-on: ubuntu-latest", "    steps:", "      - run: echo hi", ""].join("\n");

test("the real ci.yml has a live logic-lock step in job ci (pull_request if:, really runs node …logic-lock.mjs)", () => {
  const st = extractCiStep(REAL_CI);
  assert.ok(st, "step found");
  assert.equal(st.job, "ci");
  assert.equal(ciStepProblem(st), "");
});

test("CI self-check: an unchanged step, or only its comments changed, passes", () => {
  assert.deepEqual(ciStepWeakenings(stepYml(), stepYml()), []);
  assert.deepEqual(ciStepWeakenings(stepYml(), stepYml().replace("comment that mentions", "reworded comment about")), []);
  assert.deepEqual(ciStepWeakenings(null, stepYml()), [], "main without the step: nothing to weaken");
});

test("CI self-check: the old text test is not enough — mentioning logic-lock.mjs in a comment while the run does nothing fails", () => {
  const fake = stepYml({ run: "          echo skipped" });
  assert.ok(/logic-lock\.mjs/.test(fake), "the file still names the script");
  assert.match(ciStepWeakenings(stepYml(), fake)[0], /no longer runs `node …logic-lock\.mjs`/);
});

test("CI self-check: removed step, changed if:, other job, continue-on-error, swallowed exit, changed run all fail", () => {
  const base = stepYml();
  const cases = [
    [base.replace(/      - name: Logic lock[\s\S]*?(?=  health:)/, ""), /was removed/],
    [stepYml({ ifLine: "if: false" }), /if: is not/],
    [stepYml({ ifLine: "if: ${{ github.event_name == 'push' }}" }), /if: is not/],
    [stepYml({ ifLine: "" }), /if: is not/],
    [stepYml({ job: "lint" }), /moved out of job ci/],
    [stepYml({ extra: "        continue-on-error: true" }), /continue-on-error/],
    [stepYml({ run: '          node "$RUNNER_TEMP/logic-lock.mjs" || true' }), /swallows/],
    [stepYml({ run: '          node "$RUNNER_TEMP/logic-lock.mjs"\n          exit 0' }), /swallows/],
    [stepYml({ run: "          node scripts/logic-lock.mjs" }), /lines differ from main's/],
  ];
  for (const [head, re] of cases) {
    const w = ciStepWeakenings(base, head);
    assert.equal(w.length, 1, `expected one finding for ${re}`);
    assert.match(w[0], re);
  }
  const v = evaluate({ diff: "", baseCi: base, headCi: stepYml({ ifLine: "if: false" }) });
  assert.equal(v.ok, false);
  assert.equal(v.items[0].rule, "d");
});

// ── Gap 1: CI runs the BASE copy of the script, so a PR cannot weaken its own judge ──
function runStepInRepo({ baseHasScript, baseExit = 0 }) {
  const st = extractCiStep(REAL_CI);
  const i = st.lines.findIndex((l) => /^\s*run:\s*\|/.test(l));
  assert.ok(i >= 0, "run: | block");
  const ind = st.lines[i + 1].length - st.lines[i + 1].trimStart().length;
  const script = st.lines.slice(i + 1).map((l) => l.slice(ind)).join("\n");
  const dir = mkdtempSync(join(tmpdir(), "ll-judge-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t"); g("config", "commit.gpgsign", "false");
    mkdirSync(join(dir, "scripts"));
    writeFileSync(join(dir, "README"), "base\n");
    if (baseHasScript) writeFileSync(join(dir, "scripts/logic-lock.mjs"), `console.log("BASE-JUDGE"); process.exit(${baseExit});\n`);
    g("add", "-A"); g("commit", "-qm", "base");
    // The PR (HEAD = merge commit, HEAD^1 = base) ships a weakened script that always passes.
    writeFileSync(join(dir, "scripts/logic-lock.mjs"), 'console.log("PR-JUDGE"); process.exit(0);\n');
    g("add", "-A"); g("commit", "-qm", "pr");
    const tmp = join(dir, ".runner-temp"); mkdirSync(tmp);
    return spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], { cwd: dir, encoding: "utf8", env: { ...process.env, RUNNER_TEMP: tmp } });
  } finally { setTimeout(() => rmSync(dir, { recursive: true, force: true }), 0); }
}

test("CI step judges with main's copy of the script, not the PR's", () => {
  const r = runStepInRepo({ baseHasScript: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /BASE-JUDGE/);
  assert.doesNotMatch(r.stdout, /PR-JUDGE/);
});

test("CI step: when main's judge fails, the step fails even though the PR's copy would pass", () => {
  const r = runStepInRepo({ baseHasScript: true, baseExit: 1 });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /BASE-JUDGE/);
});

test("CI step: main without a copy yet falls back to the PR's copy (the PR that adds the lock)", () => {
  const r = runStepInRepo({ baseHasScript: false });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /PR-JUDGE/);
  assert.match(r.stdout, /main has no scripts\/logic-lock\.mjs yet/);
});
