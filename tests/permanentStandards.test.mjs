// Owner 2026-12-21 19:00–19:03: the permanent standards and the Development Speed Protocol must stay in the
// repo and be referenced from CLAUDE.md, so every session and agent gets them automatically. The
// "every LIVE release needs the owner's separate approval" rule must not be removed or weakened silently.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const FILES = [
  "docs/PRODUCT-MASTER-STANDARDS.md", "docs/UI-UX-DESIGN-STANDARDS.md", "docs/BUSINESS-LOGIC-STANDARDS.md",
  "docs/TESTING-AND-RELEASE-STANDARDS.md", "docs/OWNER-DECISIONS.md", "docs/DEVELOPMENT-SPEED-PROTOCOL.md",
  "docs/modules/README.md",
  "docs/SKILLS-AND-PLUGINS-PROTOCOL.md", "docs/SKILLS-REGISTRY.md",   // owner 2026-12-21 19:16
];

test("every permanent standard file exists and is not empty", () => {
  for (const f of FILES) assert.ok(read(f).trim().length > 200, `${f} missing or empty`);
});

test("CLAUDE.md points every session to every permanent standard", () => {
  const c = read("CLAUDE.md");
  for (const f of FILES.filter((x) => !x.endsWith("README.md"))) assert.ok(c.includes(f), `CLAUDE.md does not reference ${f}`);
  assert.ok(c.includes("docs/modules/"), "CLAUDE.md does not reference docs/modules/");
});

test("the LIVE approval rule is present in the protocol, the release standard and CLAUDE.md", () => {
  assert.match(read("docs/DEVELOPMENT-SPEED-PROTOCOL.md"), /Every LIVE deployment needs a separate, explicit owner approval/);
  assert.match(read("docs/TESTING-AND-RELEASE-STANDARDS.md"), /Every LIVE deployment needs the owner's separate, explicit approval/);
  assert.match(read("CLAUDE.md"), /every LIVE release needs the owner's separate explicit approval/);
});

test("the protocol keeps its hard limits (2 heavy agents, no budget raise, dry-run housekeeping)", () => {
  const p = read("docs/DEVELOPMENT-SPEED-PROTOCOL.md");
  assert.match(p, /at most \*\*2 heavy agents\*\*/);
  assert.match(p, /Never raise a size or speed budget/);
  const h = read("scripts/worktree-housekeeping.sh");
  assert.match(h, /DRY RUN ONLY/);
  const code = h.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  for (const [re, what] of [[/worktree\s+remove/, "worktree remove"], [/worktree\s+prune/, "worktree prune"],
    [/(^|[\s;&|(`])rm\s/m, "rm"], [/git\s+clean/, "git clean"]]) {
    assert.doesNotMatch(code, re, `the housekeeping script must stay dry-run: it may not call ${what}`);
  }
});

test("the lead-time log has its header", () => {
  assert.match(read("docs/perf/dev-lead-times.csv").split("\n")[0], /^date,task,mode,dev_min,test_min,ci_min,review_fix_min,wait_min,trial_ready_at,owner_wait_min,live_at,first_pass_review,ci_failures,flaky_reruns,post_release_defects/);
});

// ── owner rule 52: LIVE approval protection (owner 2026-12-21 19:00 + 19:11: keep permanently) ──
const SCRIPT = "scripts/promote-to-live.sh";
const isWrite = (l) => /\bgh\s+api\b/.test(l) && /(\s-X\s*(PUT|POST|PATCH|DELETE)|\s--method\s|\s-[fF]\s)/.test(l);

test("LIVE approval protection stays in the promote script, bound to one release (owner 2026-12-21 19:11: keep permanently)", () => {
  const s = read(SCRIPT);
  assert.match(s, /LIVE_APPROVAL:-/, "the owner's dated approval words must be required");
  assert.match(s, /LIVE_APPROVAL_SHA/, "the approval must name the exact Trial commit");
  assert.match(s, /REFUSED: Trial main is now/, "a moved Trial main must be refused");
  // Line order, not one indexOf: EVERY approval refusal must come before the FIRST write to GitHub and the FIRST push.
  const lines = s.split("\n").map((l) => l.replace(/^\s*#.*$/, ""));
  const refusals = lines.flatMap((l, n) => (/REFUSED/.test(l) && /exit 3/.test(l) ? [n] : []));
  const refusedLines = lines.flatMap((l, n) => (/REFUSED/.test(l) ? [n] : []));
  assert.ok(refusals.length >= 3, `expected 3 approval refusals (words, SHA missing, SHA moved), found ${refusals.length}`);
  for (const n of refusedLines) assert.match(lines[n], /exit 3/, `every REFUSED must exit 3 on the same line: ${lines[n].trim()}`);
  const firstWrite = lines.findIndex(isWrite);
  const firstPush = lines.findIndex((l) => /\bgit\s+push\b/.test(l));
  const firstLive = lines.findIndex((l) => /erp-live/.test(l));
  assert.ok(firstWrite > 0, "the script's gh api write (open PR / merge) was not found — the order check would be empty");
  assert.ok(firstPush > 0, "the script's git push was not found — the order check would be empty");
  const lastRefusal = Math.max(...refusals);
  for (const [name, at] of [["first gh api write", firstWrite], ["first git push", firstPush], ["first Live repo step", firstLive]]) {
    assert.ok(lastRefusal < at, `every approval refusal must come before the ${name} (refusal line ${lastRefusal + 1}, ${name} line ${at + 1})`);
  }
});

// Behaviour: run the real script with fake gh/git that only log their arguments; no real network or repo is touched.
const LIVE_VERSION_BEFORE = "ERP LIVE runs MIHIR TRIAL commit 0000000 (old)\nRelease: promote/trial-0000000 (2026-12-01)\n";
function runStubbed(env, ghBody = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "promote-stub-"));
  const log = path.join(dir, "calls.log");
  // Fake Trial + Live checkouts inside the temp dir: the real /home/claude repos are never touched.
  const trialDir = path.join(dir, "trial"); const liveDir = path.join(dir, "live");
  fs.mkdirSync(trialDir); fs.mkdirSync(liveDir);
  fs.writeFileSync(path.join(liveDir, "LIVE-VERSION.txt"), LIVE_VERSION_BEFORE);
  // gh and git only log + echo; bash/sleep/cp are stubbed too, so even a broken script can never run the Live
  // promotion script, wait, or copy files (the script itself is started with the absolute /bin/bash)
  for (const name of ["gh", "git", "bash", "sleep", "cp"]) {
    const f = path.join(dir, name);
    const body = name === "gh" ? ghBody : "";
    fs.writeFileSync(f, `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> "${log}"\n${body}\necho "${name} $*"\n`);
    fs.chmodSync(f, 0o755);
  }
  const clean = { ...process.env };
  delete clean.LIVE_APPROVAL; delete clean.LIVE_APPROVAL_SHA;
  const r = spawnSync("/bin/bash", [path.join(ROOT, SCRIPT), "stub-test"], {
    env: { ...clean, ...env, PATH: `${dir}:${process.env.PATH}`, PROMOTE_TRIAL_DIR: trialDir, PROMOTE_LIVE_DIR: liveDir },
    encoding: "utf8", timeout: 20000, cwd: dir,
  });
  const raw = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
  const liveVersion = fs.readFileSync(path.join(liveDir, "LIVE-VERSION.txt"), "utf8");
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: `${r.stdout}${r.stderr}`, calls: raw.split("\n").filter(Boolean), raw, liveVersion };
}
const assertRefusedClean = (r, why) => {
  assert.equal(r.code, 3, `${why}: expected exit 3, got ${r.code}\n${r.out}`);
  assert.match(r.out, /REFUSED/, why);
  assert.deepEqual(r.calls.filter(isWrite), [], `${why}: a gh write was called`);
  assert.deepEqual(r.calls.filter((c) => /^git\s+(push|commit|merge|switch)\b/.test(c)), [], `${why}: a git write was called`);
};

test("promote-to-live with no approval exits 3 and writes nothing (stubbed gh/git)", { skip: process.platform === "win32" }, () => {
  const r = runStubbed({});
  assertRefusedClean(r, "no LIVE_APPROVAL");
  assert.deepEqual(r.calls, [], "with no approval the script must not call gh or git at all");
});

test("promote-to-live with LIVE_APPROVAL but no LIVE_APPROVAL_SHA exits 3 and writes nothing (stubbed gh/git)", { skip: process.platform === "win32" }, () => {
  const r = runStubbed({ LIVE_APPROVAL: '2026-12-21 20:10 "haan live karo"' });
  assertRefusedClean(r, "LIVE_APPROVAL without SHA");
  assert.deepEqual(r.calls, [], "without the approved SHA the script must not call gh or git at all");
});

test("promote-to-live approved for another Trial commit exits 3 and writes nothing (stubbed gh/git)", { skip: process.platform === "win32" }, () => {
  // the fake gh answers with its own arguments, which never equal the approved SHA → the moved-main refusal fires
  const r = runStubbed({ LIVE_APPROVAL: '2026-12-21 20:10 "haan live karo"', LIVE_APPROVAL_SHA: "deadbeefcafe" });
  assertRefusedClean(r, "approved SHA is not Trial main");
  assert.match(r.out, /REFUSED: Trial main is now/);
});

test("an approved promotion records the owner's words and the exact approved SHA in the Live PR body and LIVE-VERSION.txt (owner 2026-12-21 19:17)", { skip: process.platform === "win32" }, () => {
  const SHA = "0123456789abcdef0123456789abcdef01234567";
  const WORDS = '2026-12-21 20:10 "haan, speed wala live karo"';
  // fake gh: Trial main = the approved SHA, ci + e2e green, Live PR #99 opens, its checks pass, merge succeeds
  const gh = `case "$*" in
  *"commits/main --jq .sha"*) echo ${SHA}; exit 0;;
  *"check-runs?per_page=60"*) echo "ci=completed/success e2e=completed/success"; exit 0;;
  *"pulls -f title="*) echo 99; exit 0;;
  *"pulls/99 --jq .head.sha"*) echo feedface; exit 0;;
  *"commits/feedface/check-runs"*) echo success; exit 0;;
  *"-X PUT"*) echo true; exit 0;;
  *statuses*) echo "success deployed"; exit 0;;
esac`;
  const r = runStubbed({ LIVE_APPROVAL: WORDS, LIVE_APPROVAL_SHA: SHA }, gh);
  assert.equal(r.code, 0, r.out);
  const create = r.raw.slice(r.raw.indexOf("gh api repos/mihirshantaz-afk/erp-live/pulls -f title="));
  assert.ok(create.length > 0, "the Live PR was not opened");
  assert.ok(create.includes(`Owner approval: ${WORDS}`), "PR body lacks the owner's words");
  assert.ok(create.includes(`Approved Trial commit: ${SHA}`), "PR body lacks the approved SHA");
  assert.ok(create.includes(`Trial main SHA promoted: ${SHA} (equals the approved commit`), "PR body must state promoted SHA = approved SHA");
  // LIVE-VERSION.txt: only appended — the old content stays byte-for-byte, plus one line with date, SHA and words
  assert.ok(r.liveVersion.startsWith(LIVE_VERSION_BEFORE), "LIVE-VERSION.txt was rewritten instead of appended");
  const added = r.liveVersion.slice(LIVE_VERSION_BEFORE.length).split("\n").filter(Boolean);
  assert.equal(added.length, 1, `expected exactly one appended line, got: ${added.join(" | ")}`);
  assert.match(added[0], new RegExp(`^\\d{4}-\\d{2}-\\d{2} ${SHA} approved: `));
  assert.ok(added[0].endsWith(`approved: ${WORDS}`), added[0]);
  assert.ok(r.calls.some((c) => c === "git add LIVE-VERSION.txt"), "the appended line must be committed");
  // the version line is added before the commit is amended and pushed
  const at = (re) => r.calls.findIndex((c) => re.test(c));
  assert.ok(at(/^git add LIVE-VERSION\.txt$/) < at(/^git commit /) && at(/^git commit /) < at(/^git push /));
});

test("the skills & plugins protocol keeps its steps, report line and new-tool rules (owner 2026-12-21 19:16)", () => {
  const p = read("docs/SKILLS-AND-PLUGINS-PROTOCOL.md");
  for (const re of [/Load\*\* the applicable skills BEFORE implementation/, /FAST \/ STANDARD \/ DEEP/, /Skills\/plugins used:/,
    /Install only free tools/, /No third-party tool may get unrestricted production access/, /Install no duplicates/,
    /Ask the owner before granting any sensitive permission/, /shantaz-erp-tool-router/, /Required tools on every task/,
    /docs\/SKILLS-REGISTRY\.md/]) assert.match(p, re);
  const r = read("docs/SKILLS-REGISTRY.md");
  assert.match(r, /\| Task type \| Skills \/ plugins \| Status \| Added on \|/);
  for (const t of ["Always", "UI", "Motion / 3D", "Speed", "DB", "Security", "Debug", "MT / Pending / Trial cert", "Ship / CI", "Docs", "Research"])
    assert.match(r, new RegExp(`^\\| ${t.replace(/[/]/g, "\\/")} \\|`, "m"), `registry row ${t} missing`);
  assert.match(r, /only after the review steps/);
});

test("a multi-line LIVE_APPROVAL is refused (review 2026-12-21: a hidden valid line must not pass)", () => {
  const s = read("scripts/promote-to-live.sh");
  assert.match(s, /\*\$'\\n'\*/, "the approval check must reject newlines");
  assert.doesNotMatch(s, /printf '%s' "\$\{LIVE_APPROVAL:-\}" \| grep -qE/, "line-by-line grep lets a multi-line value pass");
});
