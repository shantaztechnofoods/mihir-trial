// Owner 2026-12-21 19:00–19:03: the permanent standards and the Development Speed Protocol must stay in the
// repo and be referenced from CLAUDE.md, so every session and agent gets them automatically. The
// "every LIVE release needs the owner's separate approval" rule must not be removed or weakened silently.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const FILES = [
  "docs/PRODUCT-MASTER-STANDARDS.md", "docs/UI-UX-DESIGN-STANDARDS.md", "docs/BUSINESS-LOGIC-STANDARDS.md",
  "docs/TESTING-AND-RELEASE-STANDARDS.md", "docs/OWNER-DECISIONS.md", "docs/DEVELOPMENT-SPEED-PROTOCOL.md",
  "docs/modules/README.md",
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
  assert.match(read("scripts/worktree-housekeeping.sh"), /DRY RUN ONLY/);
  assert.doesNotMatch(read("scripts/worktree-housekeeping.sh"), /worktree remove|rm -rf/);
});

test("the lead-time log has its header", () => {
  assert.match(read("docs/perf/dev-lead-times.csv").split("\n")[0], /^date,task,mode,dev_min,test_min,ci_min,review_fix_min,wait_min,trial_ready_at,owner_wait_min,live_at,first_pass_review,ci_failures,flaky_reruns,post_release_defects/);
});

test("LIVE approval protection stays in the promote script, bound to one release (owner 2026-12-21 19:11: keep permanently)", () => {
  const s = read("scripts/promote-to-live.sh");
  assert.match(s, /LIVE_APPROVAL:-/, "the owner's dated approval words must be required");
  assert.match(s, /LIVE_APPROVAL_SHA/, "the approval must name the exact Trial commit");
  assert.match(s, /REFUSED: Trial main is now/, "a moved Trial main must be refused");
  assert.ok(s.indexOf("exit 3") < s.indexOf("gh api -X PUT"), "the refusal must come before any merge to Live");
});
