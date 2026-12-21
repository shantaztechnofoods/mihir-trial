#!/usr/bin/env node
// LOGIC LOCK — CI guard: old logic is never removed or changed silently
// (owner, 2026-12-07 17:08: "logic kabhi na badle uske liye kya karna chahiye vo bhi kar dena").
//
// A pull request is PROTECTED (needs the owner's recorded yes) when it:
//   (a) removes or weakens an entry of docs/FEATURES.json (entry gone, an evidence
//       string / symbol dropped, or status no longer "locked"), or removes / rewrites /
//       unlocks a rule row of docs/OWNER-RULES.md;
//   (b) deletes a line in src/ holding a FEATURES.json evidence string or symbol, and the
//       PR does not add it back somewhere in src/ (net loss of that evidence);
//   (c) removes or modifies a line of a business-rule file: src/**/*Rules.js,
//       src/**/handlers.js, src/stores/*.js, supabase/migrations/* (pure additions pass);
//   (d) weakens the lock itself: removes lines from this script, its tests, the feature
//       inventory test or tests/ownerRules.test.mjs, or drops this step from ci.yml.
//   (e) raises the speed guard's budgets (owner 2026-12-17 16:32: "the ERP must never get slower — if a
//       change makes it slow, it must not go to Live"): any chunk budget in docs/perf/size-budget.json or
//       page budget in docs/perf/speed-budget.json goes UP or is removed, the headroom / factor / floor goes
//       up, the file is deleted, or the CI steps that run the speed guard ("Chunk size budget" in job ci,
//       "Run the page-speed gate" in job e2e-perf) are removed or changed. NEW chunk / page budgets pass.
// A protected PR passes only with BOTH the label `owner-approved-logic` AND a PR-body line
//   Owner approval: <date> <time> "<the owner's words>"
// e.g.  Owner approval: 2026-12-07 17:08 "logic kabhi na badle uske liye kya karna chahiye vo bhi kar dena"
//
// Careful diff heuristic for (c)/(d) — a removed line is NOT counted when it is
//   * blank or a comment only (// … , /* … , * … , */ , {/* … */}, -- … in SQL);
//   * re-added unchanged (ignoring indentation) in a protected file of the same PR
//     (a move or re-indent);
//   * re-added with only a trailing "," or ";" added/removed (appending an entry to a list);
//   * an `import { … } from "x"` / `export { … }` line re-added with every old name kept.
// Everything else (a changed condition, number, string, call) counts.
//
// Usage
//   CI (pull_request):  node scripts/logic-lock.mjs
//       reads GITHUB_EVENT_PATH / GITHUB_REPOSITORY / GITHUB_TOKEN; PR labels + body via the
//       REST API (GET /repos/{repo}/pulls/{n}); the diff from git: the checkout is the PR merge
//       commit with fetch-depth 2, so HEAD^1 is the base and `git diff HEAD^1 HEAD` is the PR.
//   Local:  node scripts/logic-lock.mjs --base origin/main [--head HEAD] [--labels a,b] [--body-file f]
//   One merged PR (simulation):  node scripts/logic-lock.mjs --pr 512   (REST + local git)
// Logic is pure and exported; tests in tests/logicLock.test.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const LABEL = "owner-approved-logic";
export const READ_FIRST = ["docs/OWNER-RULES.md", "docs/FEATURES.json", "docs/FEATURE-MAP.md"];
const FEATURES = "docs/FEATURES.json";
const OWNER_RULES = "docs/OWNER-RULES.md";
const CI_YML = ".github/workflows/ci.yml";
export const LOCK_FILES = [
  "scripts/logic-lock.mjs",
  "tests/logicLock.test.mjs",
  "tests/featureInventory.test.mjs",
  "tests/ownerRules.test.mjs",
  // (2026-12-17) the speed guard: its checkers and the page-speed suite may not be weakened silently
  "scripts/size-budget.mjs",
  "scripts/lib/speed-budget.mjs",
  "scripts/vite-chunk-sizes.mjs",
  "tests/e2e/page-speed.mjs",
  "tests/speedGuard.test.mjs",
  // (2026-12-21, owner rule 52) every LIVE release needs the owner's separate approval: the promote script,
  // its test and the permanent standards may not be weakened silently
  "docs/DEVELOPMENT-SPEED-PROTOCOL.md",
  "docs/TESTING-AND-RELEASE-STANDARDS.md",
  "docs/PRODUCT-MASTER-STANDARDS.md",
  "scripts/promote-to-live.sh",
  "tests/permanentStandards.test.mjs",
  // (2026-12-21 19:16) the permanent skills & plugins protocol and its registry
  "docs/SKILLS-AND-PLUGINS-PROTOCOL.md",
  "docs/SKILLS-REGISTRY.md",
  // (2026-12-21 review) the rest of the permanent standards and the owner decision index
  "docs/UI-UX-DESIGN-STANDARDS.md",
  "docs/BUSINESS-LOGIC-STANDARDS.md",
  "docs/OWNER-DECISIONS.md",
];

// ── paths ────────────────────────────────────────────────────────────────────
export function isBusinessRuleFile(p) {
  return /^src\/(?:.+\/)?[^/]*Rules\.js$/.test(p)
    || /^src\/(?:.+\/)?handlers\.js$/.test(p)
    || /^src\/stores\/[^/]+\.js$/.test(p)
    // Machine Tracker, Pending Jobs and Trial Certificate are LOCKED in Trial (owner 2026-12-09 09:37):
    // every file in these folders is protected; pure additions still pass.
    || /^src\/modules\/(?:machine-tracker|pending-jobs|trial-certificate)\/.+/.test(p)
    || /^supabase\/migrations\/.+/.test(p);
}
export const isLockFile = (p) => LOCK_FILES.includes(p);
export const isProtectedFile = (p) => isBusinessRuleFile(p) || isLockFile(p);

// ── unified diff ─────────────────────────────────────────────────────────────
// Parses `git diff --no-renames -U0`-style output (any context size works).
// → [{ file, oldFile, status: "added"|"deleted"|"modified", removed: [..], added: [..] }]
export function parseUnifiedDiff(text) {
  const out = [];
  let cur = null;
  const lines = String(text || "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith("diff --git ")) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(l);
      cur = { file: m ? m[2] : "", oldFile: m ? m[1] : "", status: "modified", removed: [], added: [], binary: false };
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    if (l.startsWith("new file mode")) { cur.status = "added"; continue; }
    if (l.startsWith("deleted file mode")) { cur.status = "deleted"; continue; }
    if (l.startsWith("Binary files")) { cur.binary = true; continue; }
    if (l.startsWith("--- ")) { if (l === "--- /dev/null") cur.status = "added"; continue; }
    if (l.startsWith("+++ ")) {
      if (l === "+++ /dev/null") { cur.status = "deleted"; cur.file = cur.oldFile; }
      else cur.file = l.replace(/^\+\+\+ b\//, "");
      continue;
    }
    if (l.startsWith("@@") || l.startsWith("\\ No newline")) continue;
    if (l.startsWith("-")) cur.removed.push(l.slice(1));
    else if (l.startsWith("+")) cur.added.push(l.slice(1));
  }
  return out;
}

// ── (c)/(d) meaningful removed lines ─────────────────────────────────────────
export function isCommentOrBlank(line, file = "") {
  const t = String(line).trim();
  if (!t) return true;
  if (/^(\/\/|\/\*|\*\/)/.test(t)) return true;
  // "* text" inside a block comment — but not a code line that starts with "*" (a wrapped
  // multiplication such as "* qty;" or "* rate)" ends like code).
  if (/^\*(\s|$)/.test(t) && !/[;,)\]}]\s*$/.test(t)) return true;
  if (/^\{\s*\/\*.*\*\/\s*\}$/.test(t)) return true;
  if (/\.sql$/i.test(file) && t.startsWith("--")) return true;
  if (/^#/.test(t) && /\.(ya?ml|sh)$/i.test(file)) return true;
  return false;
}
const norm = (s) => String(s).trim().replace(/\s+/g, " ");
const normLoose = (s) => norm(s).replace(/[,;]\s*$/, "");
const IMPORT_RE = /^(import|export)\s*(type\s+)?\{([^}]*)\}\s*(from\s*(['"][^'"]+['"]))?\s*;?$/;
const names = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);

// removed lines of `files` that change behaviour, after the neutral rules above.
// `pool` = every added line of every protected file in the PR (moves between them are neutral).
export function meaningfulRemovals(files) {
  const pool = new Map();
  const loose = new Map();
  const imports = [];
  for (const f of files) {
    for (const a of f.added) {
      pool.set(norm(a), (pool.get(norm(a)) || 0) + 1);
      loose.set(normLoose(a), (loose.get(normLoose(a)) || 0) + 1);
      const m = IMPORT_RE.exec(norm(a));
      if (m) imports.push({ kind: m[1], from: m[5] || "", names: new Set(names(m[3])) });
    }
  }
  const take = (map, k) => { const n = map.get(k) || 0; if (n > 0) { map.set(k, n - 1); return true; } return false; };
  const hits = [];
  for (const f of files) {
    for (const r of f.removed) {
      if (isCommentOrBlank(r, f.file)) continue;
      if (take(pool, norm(r))) { take(loose, normLoose(r)); continue; }
      if (take(loose, normLoose(r))) continue;
      const m = IMPORT_RE.exec(norm(r));
      if (m) {
        const old = names(m[3]);
        const from = m[5] || "";
        if (imports.some((i) => i.kind === m[1] && i.from === from && old.every((n) => i.names.has(n)))) continue;
      }
      hits.push({ file: f.file, line: r.trim() });
    }
  }
  return hits;
}

// ── (a) FEATURES.json ────────────────────────────────────────────────────────
export function parseFeatures(text) {
  if (!text) return null;
  const j = JSON.parse(text);
  const m = new Map();
  for (const f of j.features || []) m.set(f.id, f);
  return m;
}
export function featureWeakenings(baseText, headText) {
  const base = parseFeatures(baseText);
  if (!base) return [];
  let head;
  try { head = parseFeatures(headText) || new Map(); } catch { return [{ id: "*", why: "docs/FEATURES.json is no longer valid JSON" }]; }
  const out = [];
  for (const [id, b] of base) {
    const h = head.get(id);
    if (!h) { out.push({ id, why: "feature entry removed" }); continue; }
    const lost = [...(b.ui || []).filter((s) => !(h.ui || []).includes(s)).map((s) => `ui ${JSON.stringify(s)}`),
      ...(b.symbols || []).filter((s) => !(h.symbols || []).includes(s)).map((s) => `symbol ${s}`)];
    if (lost.length) out.push({ id, why: `evidence dropped: ${lost.join(", ")}` });
    if (b.status === "locked" && h.status !== "locked") out.push({ id, why: `status locked → ${h.status}` });
  }
  return out;
}

// ── (a) OWNER-RULES.md ───────────────────────────────────────────────────────
// Every table row whose first cell is a rule number (12) or a process rule (P2).
export function parseOwnerRules(md) {
  const m = new Map();
  for (const line of String(md || "").split("\n")) {
    const r = /^\|\s*(P?\d+)\s*\|(.*)\|\s*$/.exec(line.trim());
    if (!r) continue;
    const cells = r[2].split("|").map((c) => c.trim());
    m.set(r[1], { text: cells[0] || "", status: cells[cells.length - 1] || "" });
  }
  return m;
}
export function ownerRuleWeakenings(baseMd, headMd) {
  const base = parseOwnerRules(baseMd);
  const head = parseOwnerRules(headMd);
  const out = [];
  for (const [id, b] of base) {
    const h = head.get(id);
    if (!h) { out.push({ id, why: "rule removed" }); continue; }
    if (norm(h.text) !== norm(b.text)) out.push({ id, why: "rule text changed" });
    if (/^locked\b/i.test(b.status) && !/^locked\b/i.test(h.status)) out.push({ id, why: `status "${b.status}" → "${h.status}"` });
  }
  return out;
}

// ── (b) evidence strings deleted from src/ ───────────────────────────────────
export function evidenceList(featuresText) {
  const m = parseFeatures(featuresText);
  if (!m) return [];
  const out = [];
  for (const f of m.values()) {
    if (f.status !== "locked") continue;
    for (const s of f.ui || []) out.push({ id: f.id, kind: "ui", s });
    for (const s of f.symbols || []) out.push({ id: f.id, kind: "symbol", s });
  }
  return out;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function lineHas(line, ev) {
  if (ev.kind === "symbol") return new RegExp(`(^|[^A-Za-z0-9_$])${esc(ev.s)}(?![A-Za-z0-9_$])`).test(line);
  return line.includes(ev.s);
}
export function evidenceLosses(files, evidence) {
  const src = files.filter((f) => f.file.startsWith("src/") || f.oldFile.startsWith("src/"));
  const out = [];
  for (const ev of evidence) {
    let rem = 0, add = 0; const where = new Set();
    for (const f of src) {
      for (const r of f.removed) if (lineHas(r, ev)) { rem++; where.add(f.file); }
      for (const a of f.added) if (lineHas(a, ev)) add++;
    }
    if (rem > add) out.push({ id: ev.id, why: `${ev.kind} ${JSON.stringify(ev.s)}: ${rem} line(s) deleted, ${add} added back (${[...where].join(", ")})` });
  }
  return out;
}

// ── approval ─────────────────────────────────────────────────────────────────
const MON = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
const DATE = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[ -]${MON}(?:[ -,]+\\d{4})?|${MON} \\d{1,2}(?:,? \\d{4})?|\\d{1,2}/\\d{1,2}/\\d{2,4})`;
const APPROVAL_RE = new RegExp(
  `^\\s*(?:[-*>]\\s*)?(?:\\*\\*)?Owner approval:(?:\\*\\*)?\\s*(${DATE})[\\s,]*(?:at\\s*)?(\\d{1,2}:\\d{2})(?:\\s*(?:ist|am|pm))?\\s*[:\\-–—]?\\s*(["“”'‘’].+["“”'‘’])\\s*$`, "i");
export function approvalLine(body) {
  for (const raw of String(body || "").split(/\r?\n/)) {
    const m = APPROVAL_RE.exec(raw);
    if (m) return { line: raw.trim(), date: m[1], time: m[2], quote: m[3] };
  }
  return null;
}
export function approval({ labels = [], body = "" }) {
  const label = labels.map((l) => (typeof l === "string" ? l : l?.name)).includes(LABEL);
  const line = approvalLine(body);
  return { label, line, ok: label && !!line };
}

// ── (d) the CI step itself ───────────────────────────────────────────────────
// The step is judged by its real lines, not by "logic-lock.mjs appears somewhere in ci.yml":
// it must sit in job `ci`, keep exactly this `if:`, really run `node …logic-lock.mjs`, never
// `continue-on-error`, and (once main has it) stay line-for-line what main has.
export const STEP_NAME = "Logic lock";
export const STEP_IF = "${{ !cancelled() && github.event_name == 'pull_request' }}";
const indentOf = (l) => l.length - l.trimStart().length;
const isYamlComment = (l) => /^\s*#/.test(l);
// → { job, name, lines: [code lines, comments and blanks dropped, right-trimmed] } or null
export function extractCiStep(yml, name = STEP_NAME) {
  if (!yml) return null;
  const L = String(yml).split("\n");
  let inJobs = false, job = null;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/^jobs:\s*$/.test(l)) { inJobs = true; continue; }
    if (/^\S/.test(l) && !isYamlComment(l)) inJobs = /^jobs:/.test(l);
    const jm = inJobs && /^  ([A-Za-z0-9_-]+):\s*(#.*)?$/.exec(l);
    if (jm) { job = jm[1]; continue; }
    const sm = /^(\s*)- name:\s*(.*?)\s*$/.exec(l);
    if (!sm || !sm[2].replace(/^["']|["']$/g, "").startsWith(name)) continue;
    const ind = sm[1].length;
    const lines = [l.trimEnd()];
    for (let j = i + 1; j < L.length; j++) {
      const n = L[j];
      if (!n.trim() || isYamlComment(n)) continue;
      if (indentOf(n) <= ind) break;
      lines.push(n.trimEnd());
    }
    return { job, name: sm[2], lines };
  }
  return null;
}
// "" when the step is a real, blocking pull_request step; otherwise why not.
export function ciStepProblem(step) {
  if (!step) return "the logic-lock step was removed";
  if (step.job !== "ci") return `the logic-lock step moved out of job ci (now in ${step.job || "no job"})`;
  const ifs = step.lines.filter((l) => /^\s*if:/.test(l)).map((l) => l.trim().replace(/^if:\s*/, ""));
  if (ifs.length !== 1 || ifs[0] !== STEP_IF) return `the logic-lock step's if: is not ${STEP_IF} (found ${ifs.join(" / ") || "none"})`;
  if (step.lines.some((l) => /^\s*continue-on-error:\s*(?!false\s*$)/.test(l))) return "the logic-lock step was made continue-on-error";
  const runIdx = step.lines.findIndex((l) => /^\s*run:/.test(l));
  if (runIdx < 0) return "the logic-lock step has no run:";
  const runInd = indentOf(step.lines[runIdx]);
  const run = [step.lines[runIdx].replace(/^\s*run:\s*[|>]?-?\s*/, ""), ...step.lines.slice(runIdx + 1).filter((l) => indentOf(l) > runInd)];
  const runsNode = run.some((l) => /^\s*(exec\s+)?node\s+("[^"]*|\S*)logic-lock\.mjs"?\s*(\|\||$)/.test(l) && !/^\s*#/.test(l));
  if (!runsNode) return "the logic-lock step no longer runs `node …logic-lock.mjs`";
  if (run.some((l) => /\|\|\s*(true|:|exit 0)\b/.test(l) || /^\s*exit\s+0\b/.test(l))) return "the logic-lock step swallows the script's failure";
  return "";
}
export function ciStepWeakenings(baseCi, headCi) {
  const b = extractCiStep(baseCi);
  if (!b) return [];                          // main has no step yet: nothing to weaken
  const h = extractCiStep(headCi);
  const p = ciStepProblem(h);
  if (p) return [p];
  if (b.lines.join("\n") !== h.lines.join("\n")) return ["the logic-lock step was changed (its lines differ from main's)"];
  return [];
}

// ── (e) speed guard budgets (owner 2026-12-17 16:32) ─────────────────────────
export const SIZE_BUDGET = "docs/perf/size-budget.json";
export const SPEED_BUDGET = "docs/perf/speed-budget.json";
export const SPEED_GUARD_STEPS = [{ name: "Chunk size budget", job: "ci" }, { name: "Run the page-speed gate", job: "e2e-perf" }];
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : NaN);
// base / head file texts → [{ where, why }]. No base file yet (the PR that adds the guard): nothing to weaken.
export function budgetWeakenings(file, baseText, headText) {
  if (baseText == null) return [];
  let base; try { base = JSON.parse(baseText); } catch { return []; }
  if (headText == null) return [{ where: file, why: "budget file deleted" }];
  let head; try { head = JSON.parse(headText); } catch { return [{ where: file, why: "budget file is no longer valid JSON" }]; }
  const out = [];
  const up = (where, what, b, h) => { if (num(h) > num(b) || (Number.isFinite(num(b)) && !Number.isFinite(num(h)))) out.push({ where, why: `${what} raised ${b} → ${h}` }); };
  if (file === SIZE_BUDGET) {
    up(file, "headroomPct", base.headroomPct, head.headroomPct);
    up(file, "minHeadroomBytes", base.minHeadroomBytes, head.minHeadroomBytes);
    for (const [k, b] of Object.entries(base.chunks || {})) {
      const h = (head.chunks || {})[k];
      if (!h) { out.push({ where: `${file} ${k}`, why: "chunk budget removed" }); continue; }
      up(`${file} ${k}`, "raw budget", b.raw, h.raw);
      up(`${file} ${k}`, "gzip budget", b.gz, h.gz);
    }
  } else {
    up(file, "factor", base.factor, head.factor);
    up(file, "floorMs", base.floorMs, head.floorMs);
    if (num(head.runs) < num(base.runs)) out.push({ where: file, why: `runs lowered ${base.runs} → ${head.runs}` });
    for (const [k, b] of Object.entries(base.pages || {})) {
      const h = (head.pages || {})[k];
      if (!h) { out.push({ where: `${file} ${k}`, why: "page budget removed" }); continue; }
      for (const [env, ms] of Object.entries(b.budgetMs || {})) up(`${file} ${k}`, `budgetMs.${env}`, ms, (h.budgetMs || {})[env]);
      for (const [env, ms] of Object.entries(b.baselineMs || {})) up(`${file} ${k}`, `baselineMs.${env}`, ms, (h.baselineMs || {})[env]);
    }
  }
  return out;
}
// The CI steps that run the speed guard: once main has one, the PR must keep it line for line.
export function speedStepWeakenings(baseCi, headCi) {
  const out = [];
  for (const st of SPEED_GUARD_STEPS) {
    const b = extractCiStep(baseCi, st.name);
    if (!b) continue;
    const h = extractCiStep(headCi, st.name);
    if (!h) { out.push(`the speed-guard step "${st.name}" was removed`); continue; }
    if (h.job !== b.job) { out.push(`the speed-guard step "${st.name}" moved from job ${b.job} to ${h.job}`); continue; }
    if (b.lines.join("\n") !== h.lines.join("\n")) out.push(`the speed-guard step "${st.name}" was changed (its lines differ from main's)`);
  }
  return out;
}

// ── verdict ──────────────────────────────────────────────────────────────────
export function evaluate({ diff, baseFeatures = null, headFeatures = null, baseRules = null, headRules = null,
  baseCi = null, headCi = null, labels = [], body = "",
  baseSizeBudget = null, headSizeBudget = null, baseSpeedBudget = null, headSpeedBudget = null }) {
  const files = typeof diff === "string" ? parseUnifiedDiff(diff) : diff;
  const items = [];
  for (const w of featureWeakenings(baseFeatures, headFeatures)) items.push({ rule: "a", where: `${FEATURES} ${w.id}`, why: w.why });
  if (baseRules != null) for (const w of ownerRuleWeakenings(baseRules, headRules)) items.push({ rule: "a", where: `${OWNER_RULES} rule ${w.id}`, why: w.why });
  for (const w of evidenceLosses(files, evidenceList(baseFeatures || headFeatures))) items.push({ rule: "b", where: `feature ${w.id}`, why: w.why });
  const prot = files.filter((f) => isProtectedFile(f.file) || isProtectedFile(f.oldFile));
  const byFile = new Map();
  for (const h of meaningfulRemovals(prot)) {
    if (!byFile.has(h.file)) byFile.set(h.file, []);
    byFile.get(h.file).push(h.line);
  }
  for (const [file, ls] of byFile) {
    const rule = isLockFile(file) ? "d" : "c";
    const st = prot.find((f) => f.file === file)?.status;
    items.push({ rule, where: file, why: `${st === "deleted" ? "file deleted" : `${ls.length} line(s) removed or changed`}: ${ls.slice(0, 3).map((x) => JSON.stringify(x.length > 90 ? x.slice(0, 87) + "…" : x)).join("; ")}${ls.length > 3 ? " …" : ""}` });
  }
  for (const why of ciStepWeakenings(baseCi, headCi)) items.push({ rule: "d", where: CI_YML, why });
  for (const w of budgetWeakenings(SIZE_BUDGET, baseSizeBudget, headSizeBudget)) items.push({ rule: "e", ...w });
  for (const w of budgetWeakenings(SPEED_BUDGET, baseSpeedBudget, headSpeedBudget)) items.push({ rule: "e", ...w });
  for (const why of speedStepWeakenings(baseCi, headCi)) items.push({ rule: "e", where: CI_YML, why });
  const appr = approval({ labels, body });
  const triggered = items.length > 0;
  return { triggered, items, approval: appr, ok: !triggered || appr.ok };
}

export function report(v) {
  const L = [];
  if (!v.triggered) {
    L.push("logic-lock: OK — no protected logic was removed or changed (pure additions only).");
    return L.join("\n");
  }
  L.push(`logic-lock: this PR touches PROTECTED logic (${v.items.length} item(s)):`);
  for (const i of v.items) L.push(`  (${i.rule}) ${i.where} — ${i.why}`);
  if (v.ok) {
    L.push(`logic-lock: OK — owner approval recorded: label "${LABEL}" + "${v.approval.line.line}"`);
    return L.join("\n");
  }
  L.push("");
  L.push("logic-lock: FAILED — old logic must never be removed or changed silently (owner rule P2, CLAUDE.md rule 15).");
  L.push(`READ FIRST: ${READ_FIRST.join(", ")}.`);
  L.push("If the owner did NOT say yes in chat: put the old logic back — only ADD and GUARD.");
  L.push("If the owner DID say yes, the PR needs both:");
  L.push(`  ${v.approval.label ? "[x]" : "[ ]"} the label "${LABEL}"`);
  L.push(`  ${v.approval.line ? "[x]" : "[ ]"} a body line: Owner approval: <date> <time> "<the owner's words>"`);
  L.push('      e.g. Owner approval: 2026-12-07 17:08 "logic kabhi na badle uske liye kya karna chahiye vo bhi kar dena"');
  return L.join("\n");
}

// ── I/O (CI and CLI) ─────────────────────────────────────────────────────────
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
const show = (ref, p) => { try { return git("show", `${ref}:${p}`); } catch { return null; } };
async function rest(path, { method = "GET", body } = {}) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const res = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "logic-lock",
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}
// The label is normally created once by hand (it exists on the repo). If it is missing, try to
// create it; the CI token is read-only (least privilege), so a 403 only prints how to add it.
async function ensureLabel(repo) {
  const r = await rest(`repos/${repo}/labels/${LABEL}`);
  if (r.status === 200) return;
  const c = await rest(`repos/${repo}/labels`, { method: "POST", body: { name: LABEL, color: "b60205", description: "Owner said yes (quoted with date + time in the PR body) to removing or changing existing logic" } });
  if (c.status === 201) console.log(`logic-lock: created the label "${LABEL}".`);
  else console.log(`logic-lock: the label "${LABEL}" does not exist yet and this token cannot create it (HTTP ${c.status}); create it in GitHub → Labels.`);
}

function runOn(baseRef, headRef, labels, body) {
  const diff = git("diff", "--no-renames", "--no-color", "-U0", baseRef, headRef);
  return evaluate({
    diff,
    baseFeatures: show(baseRef, FEATURES), headFeatures: show(headRef, FEATURES),
    baseRules: show(baseRef, OWNER_RULES), headRules: show(headRef, OWNER_RULES),
    baseCi: show(baseRef, CI_YML), headCi: show(headRef, CI_YML),
    baseSizeBudget: show(baseRef, SIZE_BUDGET), headSizeBudget: show(headRef, SIZE_BUDGET),
    baseSpeedBudget: show(baseRef, SPEED_BUDGET), headSpeedBudget: show(headRef, SPEED_BUDGET),
    labels, body,
  });
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const repo = process.env.GITHUB_REPOSITORY || "shantaztechnofoods/mihir-trial";
  if (arg("--pr")) {   // simulate one merged PR: its merge commit vs its first parent
    const n = arg("--pr");
    // Local simulation: read the PR through the gh CLI's REST call (it carries the local login).
    const pr = JSON.parse(execFileSync("gh", ["api", `repos/${repo}/pulls/${n}`], { encoding: "utf8" }));
    const mcs = pr.merge_commit_sha;
    const v = runOn(`${mcs}^1`, mcs, pr.labels || [], pr.body || "");
    if (argv.includes("--json")) console.log(JSON.stringify({ pr: Number(n), title: pr.title, ...v }));
    else console.log(`#${n} ${pr.title}\n${report(v)}`);
    return 0;
  }
  if (arg("--base")) {
    const body = arg("--body-file") ? readFileSync(arg("--body-file"), "utf8") : "";
    const v = runOn(arg("--base"), arg("--head") || "HEAD", (arg("--labels") || "").split(",").filter(Boolean), body);
    console.log(report(v));
    return v.ok ? 0 : 1;
  }
  const evPath = process.env.GITHUB_EVENT_PATH;
  if (!evPath || !existsSync(evPath)) { console.error("logic-lock: no GITHUB_EVENT_PATH; use --base <ref> locally"); return 2; }
  const ev = JSON.parse(readFileSync(evPath, "utf8"));
  const prEv = ev.pull_request;
  if (!prEv) { console.log("logic-lock: not a pull_request event — nothing to check."); return 0; }
  // Fresh labels + body (a re-run would otherwise see the event's old copy).
  const r = await rest(`repos/${repo}/pulls/${prEv.number}`);
  const pr = r.status === 200 ? r.json : prEv;
  // actions/checkout (fetch-depth 2) checks out refs/pull/N/merge: HEAD^1 = base, HEAD = PR merged into it.
  let base = "HEAD^1";
  try { git("rev-parse", "--verify", "HEAD^1"); } catch { git("fetch", "--no-tags", "--depth=1", "origin", prEv.base.sha); base = prEv.base.sha; }
  const v = runOn(base, "HEAD", pr.labels || [], pr.body || "");
  console.log(report(v));
  if (v.triggered && !v.approval.label) await ensureLabel(repo).catch(() => {});
  if (!v.ok) console.log(`::error title=logic-lock::Protected logic touched without owner approval. Read ${READ_FIRST.join(", ")}. Needs label ${LABEL} + body line "Owner approval: <date> <time> <quote>".`);
  return v.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error("logic-lock:", e?.stack || e); process.exit(2); });
}
