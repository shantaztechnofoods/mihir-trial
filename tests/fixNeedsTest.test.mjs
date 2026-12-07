// tests/fixNeedsTest.test.mjs — the root-cause guard (CLAUDE.md rule 14,
// docs/OWNER-RULES.md "Process rules", owner 2026-12-07 16:39):
// "Fix the root cause, and every bug fix gets a test, so the same bug can never come back."
// Pins scripts/fix-needs-test.mjs (title/branch detection, files list, escape
// hatch) and its wiring into the `ci` job of .github/workflows/ci.yml.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isFixPr, testFilesTouched, findEscapeHatch, evaluate, ESCAPE_LABEL } from "../scripts/fix-needs-test.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");

// ── title / branch detection ────────────────────────────────────────────────
test("a title starting with fix (any case) marks a fix PR", () => {
  for (const title of ["fix: late-by wording", "fix(mt): hold timer", "Fix Fill Rack shortage", "FIX stock", "  fix: leading space"]) {
    const r = isFixPr({ title, branch: "feature/x" });
    assert.equal(r.fix, true, title);
    assert.equal(r.byTitle, true, title);
  }
});

test("a branch starting with fix/ marks a fix PR even when the title does not", () => {
  const r = isFixPr({ title: "Late-by wording", branch: "fix/late-by-wording" });
  assert.deepEqual(r, { fix: true, byTitle: false, byBranch: true });
  assert.equal(isFixPr({ title: "x", branch: "Fix/Upper" }).fix, true);
});

test("other titles and branches are not fix PRs", () => {
  for (const [title, branch] of [
    ["ci: every fix must ship with a test (root-cause guard)", "ci/root-cause-guard"],
    ["feat: hotfix banner", "feature/hotfix-banner"],      // "fix" not at the start
    ["Add prefix search", "fixes"],                          // branch "fixes" has no "fix/"
    ["test: e2e owner flows", "test/e2e-owner-flows"],
    ["", ""],
  ]) assert.equal(isFixPr({ title, branch }).fix, false, `${title} | ${branch}`);
  assert.equal(isFixPr().fix, false, "no input = not a fix");
});

// ── files list ──────────────────────────────────────────────────────────────
test("only added / modified / renamed files under tests/ count", () => {
  const files = [
    { filename: "src/modules/outward/handlers.js", status: "modified" },
    { filename: "tests/lateByWording.test.mjs", status: "added" },
    { filename: "tests/e2e/rack.mjs", status: "modified" },
    { filename: "tests/old.test.mjs", status: "removed" },
    { filename: "tests/moved.test.mjs", status: "renamed" },
    { filename: "docs/tests/notes.md", status: "added" },        // not under tests/
    { filename: "mytests/x.mjs", status: "added" },
  ];
  assert.deepEqual(testFilesTouched(files), ["tests/lateByWording.test.mjs", "tests/e2e/rack.mjs", "tests/moved.test.mjs"]);
  assert.deepEqual(testFilesTouched([{ filename: "tests/a.test.mjs", status: "removed" }]), [], "deleting a test is not adding one");
  assert.deepEqual(testFilesTouched([]), []);
  assert.deepEqual(testFilesTouched(), []);
});

// ── escape hatch ────────────────────────────────────────────────────────────
test("escape hatch: the no-test-needed label", () => {
  assert.equal(ESCAPE_LABEL, "no-test-needed");
  const h = findEscapeHatch({ labels: [{ name: "bug" }, { name: "no-test-needed" }], body: "" });
  assert.deepEqual(h, { label: true, reason: null, used: true });
  assert.equal(findEscapeHatch({ labels: ["No-Test-Needed"] }).label, true, "plain strings, any case");
  assert.equal(findEscapeHatch({ labels: [{ name: "no-tests" }] }).used, false);
});

test("escape hatch: a 'No test needed: <reason>' line, and the reason is returned", () => {
  const body = "## Root cause\nTypo in a label.\n\nNo test needed: copy-only change in a README\n";
  assert.deepEqual(findEscapeHatch({ body }), { label: false, reason: "copy-only change in a README", used: true });
  assert.equal(findEscapeHatch({ body: "- **No test needed:** docs only" }).reason, "docs only", "markdown bullet / bold");
  assert.equal(findEscapeHatch({ body: "no test needed: lower case\r\nnext" }).reason, "lower case");
});

test("escape hatch: no reason, a mid-sentence mention or the template comment do not count", () => {
  assert.equal(findEscapeHatch({ body: "No test needed:" }).used, false, "empty reason");
  assert.equal(findEscapeHatch({ body: "No test needed:   **" }).used, false, "only markup");
  assert.equal(findEscapeHatch({ body: "I think No test needed: here" }).used, false, "must start the line");
  assert.equal(findEscapeHatch({ body: "<!--\nNo test needed: <reason>\n-->" }).used, false, "HTML comments are ignored");
  assert.equal(findEscapeHatch({ body: read(".github/pull_request_template.md") }).used, false, "the empty template never opens the hatch");
  assert.equal(findEscapeHatch({ body: null }).used, false);
});

// ── the decision ────────────────────────────────────────────────────────────
const SRC_ONLY = [{ filename: "src/utils/workDays.js", status: "modified" }];

test("a fix PR without a test fails with a clear message", () => {
  const r = evaluate({ title: "fix: tuesday timer", branch: "fix/tuesday", body: "", labels: [], files: SRC_ONLY });
  assert.equal(r.ok, false);
  const log = r.lines.join("\n");
  assert.match(log, /FAIL: this PR is marked as a fix but adds or modifies no file under tests\//);
  assert.match(log, /every bug fix gets a test/);
  assert.match(log, /no-test-needed/);
  assert.match(log, /No test needed: <the reason>/);
});

test("a fix PR with a test passes and lists the test files", () => {
  const r = evaluate({ title: "fix: tuesday timer", branch: "x", files: [...SRC_ONLY, { filename: "tests/workDays.test.mjs", status: "modified" }] });
  assert.equal(r.ok, true);
  assert.ok(r.lines.includes("  - tests/workDays.test.mjs"));
});

test("a fix PR without a test passes through the escape hatch and prints the reason", () => {
  const byBody = evaluate({ title: "fix: typo", branch: "fix/typo", body: "No test needed: comment typo only", files: SRC_ONLY });
  assert.equal(byBody.ok, true);
  assert.ok(byBody.lines.includes("  - reason: comment typo only"));
  const byLabel = evaluate({ title: "fix: typo", branch: "fix/typo", labels: [{ name: "no-test-needed" }], files: SRC_ONLY });
  assert.equal(byLabel.ok, true);
  assert.ok(byLabel.lines.includes('  - label "no-test-needed"'));
  assert.match(byLabel.lines.join("\n"), /reason: \(none given/);
});

test("a PR that is not a fix is never blocked", () => {
  const r = evaluate({ title: "feat: rack colours", branch: "feature/rack-colours", files: SRC_ONLY });
  assert.equal(r.ok, true);
  assert.match(r.lines.join("\n"), /Not a fix PR/);
});

test("outside a pull_request event the script skips and exits 0", () => {
  const script = fileURLToPath(new URL("scripts/fix-needs-test.mjs", ROOT));
  const r = spawnSync(process.execPath, [script], { env: { ...process.env, GITHUB_EVENT_NAME: "push" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /not a pull request: skipped/);
});

// ── wiring ──────────────────────────────────────────────────────────────────
test("the ci job runs the guard on pull requests through the REST API (no GraphQL)", () => {
  const ci = read(".github/workflows/ci.yml");
  const job = ci.slice(ci.indexOf("\n  ci:\n"), ci.indexOf("\n  health:\n"));
  assert.match(job, /run: node scripts\/fix-needs-test\.mjs/);
  assert.match(job, /if: \$\{\{ !cancelled\(\) && github\.event_name == 'pull_request' \}\}/);
  assert.match(job, /GITHUB_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(job, /pull-requests: read/);
  assert.match(ci, /types: \[opened, synchronize, reopened, edited, labeled, unlabeled\]/, "title / body / label changes re-run the check");
  assert.doesNotMatch(read("scripts/fix-needs-test.mjs"), /\/graphql|gh api graphql/i, "REST only");
});

test("the PR template asks for the root cause and the proving test", () => {
  assert.ok(existsSync(new URL(".github/pull_request_template.md", ROOT)));
  const t = read(".github/pull_request_template.md");
  for (const h of ["Root cause", "Fix", "Test that proves it", "Behaviour for valid input unchanged (yes/no)", "Live impact"]) {
    assert.match(t, new RegExp(`^## ${h.replace(/[()/]/g, "\\$&")}$`, "m"), h);
  }
});
