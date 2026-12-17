#!/usr/bin/env node
// Chunk SIZE gate (owner 2026-12-17 16:32: "the ERP must never get slower — if a change makes it slow,
// it must not go to Live"). CI job "ci", step "Chunk size budget", right after `npm run build`.
//
// Every JS chunk (entry, vendor, page and shared chunks) and every CSS file of the build has a budget in
// docs/perf/size-budget.json: its size on the day it was added + 8% (at least +1 KB, so a 300-byte icon
// chunk is not failed by one changed byte), for raw AND gzip bytes. The build's chunk list comes from
// <outDir>.chunks.json, written by scripts/vite-chunk-sizes.mjs (stable keys such as
// "src/modules/inward/index.js": Vite names 18 different chunks "index-<hash>.js").
// FAILS when a chunk is over its budget, or when the build has a chunk with no budget.
//
//   node scripts/size-budget.mjs                       check dist.chunks.json (after npm run build)
//   node scripts/size-budget.mjs --report <file>       check another build (vite build --outDir x → x.chunks.json)
//   node scripts/size-budget.mjs --add-new             add budgets for NEW chunks only (size + 8%); existing ones untouched
//   node scripts/size-budget.mjs --init                write every budget from this build (first setup only)
// Raising an existing budget (or removing one, or raising the headroom) needs the owner's yes:
// the logic lock (scripts/logic-lock.mjs, rule e) fails the PR without the label owner-approved-logic
// and an "Owner approval:" body line. Adding a budget for a new chunk is a pure addition and passes.
// Logic is pure and exported; tests in tests/speedGuard.test.mjs.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const SIZE_BUDGET_FILE = "docs/perf/size-budget.json";
export const README = [
  "Chunk size budgets (owner 2026-12-17 16:32: \"the ERP must never get slower — if a change makes it slow, it must not go to Live\").",
  "RULE: raising any budget below, removing a chunk's budget, or raising headroomPct / minHeadroomBytes needs the OWNER'S YES in chat:",
  "the PR must carry the label owner-approved-logic AND a body line Owner approval: <date> <time> \"<owner's words>\" (checked by scripts/logic-lock.mjs, rule e).",
  "Adding a budget for a NEW chunk is allowed without approval: node scripts/size-budget.mjs --add-new (size + 8%, at least + 1 KB).",
  "A chunk that no longer exists keeps its entry (it is only reported as stale); never delete entries to make room.",
  "Keys: the chunk's source module (src/modules/inward/index.js), chunk:<name> for vendor/shared chunks, <key>.css for CSS. Sizes in bytes (raw, gzip level 9).",
];

export function sizeBudgetFor(bytes, pct = 8, minBytes = 1024) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) throw new Error(`bad size ${bytes}`);
  return Math.ceil(n + Math.max((n * pct) / 100, minBytes));
}

// report: { chunks: [{ key, file, kind, raw, gz }] }   budget: { headroomPct, minHeadroomBytes, chunks: { key: { kind, raw, gz } } }
// → { rows: [{ key, file, kind, raw, gz, budget, status: ok|over|new }], failures, stale: [keys] }
export function checkSizes(report, budget) {
  const B = budget?.chunks || {};
  const rows = [];
  const seen = new Set();
  for (const c of report?.chunks || []) {
    seen.add(c.key);
    const b = B[c.key];
    if (!b) { rows.push({ ...c, status: "new" }); continue; }
    const over = [];
    if (c.raw > b.raw) over.push("raw");
    if (c.gz > b.gz) over.push("gz");
    rows.push({ ...c, budget: b, status: over.length ? "over" : "ok", over });
  }
  const failures = rows.filter((r) => r.status !== "ok");
  const stale = Object.keys(B).filter((k) => !seen.has(k)).sort();
  return { rows, failures, stale };
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const pct = (a, b) => `${a >= b ? "+" : ""}${(((a - b) / b) * 100).toFixed(1)}%`;

export function sizeFailureLine(f) {
  if (f.status === "new") return `NEW CHUNK without a budget: ${f.key} (${f.kind}, ${f.file}) ${kb(f.raw)} raw / ${kb(f.gz)} gzip — if this split is intended, run: node scripts/size-budget.mjs --add-new (then commit ${SIZE_BUDGET_FILE})`;
  const parts = (f.over || []).map((w) => `${w} ${kb(f[w])} > budget ${kb(f.budget[w])} (${pct(f[w], f.budget[w])} over budget)`);
  return `${f.key} (${f.kind}, ${f.file}) GREW: ${parts.join(", ")}`;
}

export function sizeReport({ rows, failures, stale }) {
  const L = [];
  const by = (k) => rows.filter((r) => r.kind === k);
  const sum = (rs, w) => rs.reduce((n, r) => n + (r[w] || 0), 0);
  for (const k of ["entry", "entry-css", "vendor", "page", "page-css", "shared", "shared-css"]) {
    const rs = by(k); if (!rs.length) continue;
    L.push(`  ${k.padEnd(10)} ${String(rs.length).padStart(3)} file(s)  ${kb(sum(rs, "raw")).padStart(10)} raw  ${kb(sum(rs, "gz")).padStart(9)} gzip`);
  }
  if (stale.length) L.push(`  info: ${stale.length} budget(s) for chunks this build no longer has (kept on purpose): ${stale.slice(0, 6).join(", ")}${stale.length > 6 ? " …" : ""}`);
  if (!failures.length) { L.unshift(`size budget: OK — all ${rows.length} chunks / CSS files are within their budgets (${SIZE_BUDGET_FILE}).`); return L.join("\n"); }
  L.unshift(`size budget: FAILED — ${failures.length} chunk(s) over budget or without a budget. This change must not go to Live as it is.`);
  for (const f of failures) L.push(`  ${sizeFailureLine(f)}`);
  L.push("How to fix a chunk that GREW:");
  L.push("  * Move code that is not needed on first open behind import() / React.lazy (heavy libraries, rarely used dialogs).");
  L.push("  * Import single functions/icons, not whole libraries; check no new dependency got bundled into the entry or a page chunk.");
  L.push("  * See what is inside: npx vite build --sourcemap, then npx source-map-explorer on the chunk named above.");
  L.push(`  Raising a budget in ${SIZE_BUDGET_FILE} needs the owner's yes (label owner-approved-logic + 'Owner approval:' line; the logic lock checks it).`);
  return L.join("\n");
}

export function initBudget(report, { pct = 8, minBytes = 1024, date = "" } = {}) {
  const chunks = {};
  for (const c of [...(report.chunks || [])].sort((a, b) => (a.key < b.key ? -1 : 1))) chunks[c.key] = { kind: c.kind, raw: sizeBudgetFor(c.raw, pct, minBytes), gz: sizeBudgetFor(c.gz, pct, minBytes) };
  return { _README: README, measuredOn: date, headroomPct: pct, minHeadroomBytes: minBytes, chunks };
}
export function addNew(report, budget) {
  const out = { ...budget, chunks: { ...budget.chunks } };
  const added = [];
  for (const c of report.chunks || []) {
    if (out.chunks[c.key]) continue;
    out.chunks[c.key] = { kind: c.kind, raw: sizeBudgetFor(c.raw, budget.headroomPct, budget.minHeadroomBytes), gz: sizeBudgetFor(c.gz, budget.headroomPct, budget.minHeadroomBytes) };
    added.push(c.key);
  }
  out.chunks = Object.fromEntries(Object.entries(out.chunks).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { budget: out, added };
}

function main(argv) {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const reportPath = resolve(ROOT, arg("--report") || "dist.chunks.json");
  const budgetPath = resolve(ROOT, arg("--budget") || SIZE_BUDGET_FILE);
  if (!existsSync(reportPath)) { console.error(`size budget: no chunk report at ${reportPath} — run the build first (npm run build writes dist.chunks.json)`); return 1; }
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  if (!report.chunks?.length) { console.error(`size budget: ${reportPath} lists no chunks`); return 1; }
  const write = (b) => writeFileSync(budgetPath, JSON.stringify(b, null, 1) + "\n");
  if (argv.includes("--init")) {
    if (existsSync(budgetPath) && !argv.includes("--force")) { console.error(`size budget: ${budgetPath} exists; --init only sets it up the first time (use --add-new for new chunks)`); return 1; }
    write(initBudget(report, { date: new Date().toISOString().slice(0, 10) }));
    console.log(`size budget: wrote ${report.chunks.length} budgets to ${budgetPath}`); return 0;
  }
  if (!existsSync(budgetPath)) { console.error(`size budget: no budget file ${budgetPath}`); return 1; }
  const budget = JSON.parse(readFileSync(budgetPath, "utf8"));
  if (argv.includes("--add-new")) {
    const r = addNew(report, budget); write(r.budget);
    console.log(r.added.length ? `size budget: added ${r.added.length} new chunk budget(s): ${r.added.join(", ")}` : "size budget: no new chunks"); return 0;
  }
  const v = checkSizes(report, budget);
  console.log(sizeReport(v));
  if (process.env.GITHUB_ACTIONS) for (const f of v.failures) console.log(`::error title=Chunk size budget::${sizeFailureLine(f)}`);
  return v.failures.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
