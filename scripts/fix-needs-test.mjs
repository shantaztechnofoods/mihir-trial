#!/usr/bin/env node
// scripts/fix-needs-test.mjs — root-cause guard (owner rule, 2026-12-07 16:39):
// "Fix the root cause, and every bug fix gets a test, so the same bug can never come back."
//
// On a pull request that is marked as a fix — the title starts with "fix"
// (any case: "fix:", "fix(mt):", "Fix ...") or the branch starts with "fix/" —
// at least one file under tests/ must be added or modified. Otherwise the
// check fails with a clear message.
//
// Escape hatch (printed in the log so a reviewer sees it):
//   * the label `no-test-needed`, or
//   * a line `No test needed: <reason>` in the PR body (the reason is required).
//
// Data: the PR number comes from the github.event payload (GITHUB_EVENT_PATH).
// The title, branch, body and labels are re-read through the REST API with
// GITHUB_TOKEN (so a re-run sees a label added after the push), and the
// changed files come from REST `GET /repos/{owner}/{repo}/pulls/{n}/files`.
// No GraphQL. Without a token the payload's title/body/labels are used and the
// files call is made unauthenticated (works for this public repo).
//
//   node scripts/fix-needs-test.mjs        # in CI (pull_request event); any other event: skip, exit 0
//
// The pure functions below are exported for tests/fixNeedsTest.test.mjs.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ESCAPE_LABEL = "no-test-needed";
export const TESTS_DIR = "tests/";

/** A PR is a fix when its title starts with "fix" or its branch starts with "fix/" (case-insensitive). */
export function isFixPr({ title = "", branch = "" } = {}) {
  const byTitle = String(title).trim().toLowerCase().startsWith("fix");
  const byBranch = String(branch).trim().toLowerCase().startsWith("fix/");
  return { fix: byTitle || byBranch, byTitle, byBranch };
}

// REST statuses that mean the file exists in the PR head with new content.
const COUNTED = new Set(["added", "modified", "renamed", "copied", "changed"]);

/** Files under tests/ that the PR adds or modifies (a removed test file does not count). */
export function testFilesTouched(files = []) {
  return files
    .filter((f) => f && typeof f.filename === "string" && f.filename.startsWith(TESTS_DIR))
    .filter((f) => COUNTED.has(String(f.status || "modified")))
    .map((f) => f.filename);
}

/** The escape hatch: label `no-test-needed` and/or a `No test needed: <reason>` line (HTML comments ignored). */
export function findEscapeHatch({ labels = [], body = "" } = {}) {
  const names = labels.map((l) => (typeof l === "string" ? l : l?.name || "")).map((n) => n.trim().toLowerCase());
  const label = names.includes(ESCAPE_LABEL);
  const text = String(body || "").replace(/<!--[\s\S]*?-->/g, "");
  let reason = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^[\s>*_-]*No test needed:\**\s*(.*?)\s*$/i);
    if (m && m[1].replace(/[*_`\s]/g, "") !== "") { reason = m[1].trim(); break; }
  }
  return { label, reason, used: label || reason !== null };
}

/** Decide the check. Returns { ok, lines } — lines are printed as the log. */
export function evaluate({ title = "", branch = "", body = "", labels = [], files = [] } = {}) {
  const f = isFixPr({ title, branch });
  const lines = [`PR title: ${title}`, `PR branch: ${branch}`];
  if (!f.fix) {
    lines.push("Not a fix PR (title does not start with \"fix\", branch does not start with \"fix/\"): nothing to check.");
    return { ok: true, lines };
  }
  const why = [f.byTitle && "title starts with \"fix\"", f.byBranch && "branch starts with \"fix/\""].filter(Boolean).join(" and ");
  lines.push(`Fix PR (${why}): it must add or modify at least one file under ${TESTS_DIR}`);
  const touched = testFilesTouched(files);
  if (touched.length > 0) {
    lines.push(`OK: ${touched.length} test file(s) added or modified:`, ...touched.map((t) => `  - ${t}`));
    return { ok: true, lines };
  }
  const hatch = findEscapeHatch({ labels, body });
  if (hatch.used) {
    lines.push("No test file changed, but the escape hatch is used:");
    if (hatch.label) lines.push(`  - label "${ESCAPE_LABEL}"`);
    lines.push(`  - reason: ${hatch.reason ?? "(none given: add a line 'No test needed: <reason>' to the PR body)"}`);
    return { ok: true, lines };
  }
  lines.push(
    "FAIL: this PR is marked as a fix but adds or modifies no file under tests/.",
    "Owner rule: fix the root cause, and every bug fix gets a test, so the same bug can never come back.",
    "Do one of these:",
    "  1. Add a test under tests/ that fails without the fix and passes with it (preferred).",
    `  2. If no test is possible, add the label "${ESCAPE_LABEL}" or a line in the PR body:`,
    "       No test needed: <the reason>",
  );
  return { ok: false, lines };
}

// ── CI entry point ───────────────────────────────────────────────────────────
const API = process.env.GITHUB_API_URL || "https://api.github.com";

async function rest(path) {
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "fix-needs-test" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`${API}${path}`, { headers });
  if (!res.ok) throw new Error(`GET ${path} -> HTTP ${res.status}`);
  return res.json();
}

async function listFiles(repo, n) {
  const out = [];
  for (let page = 1; page <= 30; page++) {           // REST caps this list at 3000 files
    const batch = await rest(`/repos/${repo}/pulls/${n}/files?per_page=100&page=${page}`);
    out.push(...batch.map((f) => ({ filename: f.filename, status: f.status })));
    if (batch.length < 100) break;
  }
  return out;
}

async function main() {
  const evName = process.env.GITHUB_EVENT_NAME || "";
  if (!evName.startsWith("pull_request")) {
    console.log(`fix-needs-test: event "${evName || "none"}" is not a pull request: skipped.`);
    return 0;
  }
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  let pr = event.pull_request;
  const repo = process.env.GITHUB_REPOSITORY || event.repository?.full_name;
  if (!pr || !repo) throw new Error("no pull_request / repository in the event payload");
  try {
    pr = await rest(`/repos/${repo}/pulls/${pr.number}`);   // live title/body/labels
  } catch (e) {
    console.log(`fix-needs-test: could not re-read the PR (${e.message}); using the event payload.`);
  }
  const files = await listFiles(repo, pr.number);
  const r = evaluate({ title: pr.title, branch: pr.head?.ref, body: pr.body, labels: pr.labels || [], files });
  for (const l of r.lines) console.log(l);
  if (!r.ok) console.log("::error title=Fix PR without a test::This PR is marked as a fix but adds or modifies no file under tests/. Add a test, or the label \"no-test-needed\" / a line \"No test needed: <reason>\" in the PR body.");
  return r.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then((code) => process.exit(code), (e) => {
    console.error(`::error title=fix-needs-test crashed::${e.message}`);
    process.exit(1);
  });
}
