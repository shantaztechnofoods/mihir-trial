#!/usr/bin/env node
// Writes page-speed baselines into docs/perf/speed-budget.json from tests/e2e/page-speed.mjs results
// (SPEED_OUT=<file>). Owner 2026-12-17 16:32: "the ERP must never get slower".
//
//   node scripts/speed-budget.mjs --add-new <env> <results.json> [...]    budgets for NEW pages only
//   node scripts/speed-budget.mjs --set-baseline <env> <results.json> [...]   (re)set <env>'s baseline of every
//        measured page and recompute its budget. A budget that goes UP needs the owner's yes: the logic lock
//        (scripts/logic-lock.mjs, rule e) fails the PR without label owner-approved-logic + "Owner approval:".
// <env> = where the runs were measured: "ci" (GitHub runner, where the gate runs) or "local" (dev box).
// Baseline = median of every run of the page in the given files (first rounds only, never confirmation runs).
// Budget (per environment) = baseline x factor, at least + floorMs (scripts/lib/speed-budget.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { median, speedBudgetFor, SPEED_BUDGET_FILE } from "./lib/speed-budget.mjs";

export const README = [
  "Page-speed budgets (owner 2026-12-17 16:32: \"the ERP must never get slower — if a change makes it slow, it must not go to Live\").",
  "Gate: tests/e2e/page-speed.mjs in CI job \"e2e perf\" (the e2e check needs it). Time to first usable screen, median of 5 cold runs, 390 = phone with 4x CPU throttle, 1366 = laptop.",
  "Per environment: budgetMs.<env> = baselineMs.<env> x factor (1.35), at least baseline + floorMs (300), rounded up to 10 ms. ci = GitHub runner (the gate), local = the shared dev box (SPEED_ENV=local).",
  "RULE: raising any budgetMs or baselineMs, removing a page, or raising factor / floorMs needs the OWNER'S YES in chat:",
  "the PR must carry the label owner-approved-logic AND a body line Owner approval: <date> <time> \"<owner's words>\" (checked by scripts/logic-lock.mjs, rule e).",
  "Adding a NEW page is allowed without approval: node scripts/speed-budget.mjs --add-new <env> <results.json>.",
];

export function pooledMedians(results) {
  const runs = {};
  for (const r of results) for (const [k, v] of Object.entries(r.measured || {})) (runs[k] ||= []).push(...v);
  return Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, Math.round(median(v))]));
}

export function applyBaselines(doc, env, medians, { onlyNew = false } = {}) {
  const out = { _README: README, ...doc };
  out._README = README;
  out.pages = { ...(doc.pages || {}) };
  const changed = [];
  for (const [key, ms] of Object.entries(medians)) {
    const old = out.pages[key] || {};
    if (onlyNew && old.budgetMs?.[env] != null) continue;
    out.pages[key] = { baselineMs: { ...(old.baselineMs || {}), [env]: ms }, budgetMs: { ...(old.budgetMs || {}), [env]: speedBudgetFor(ms, doc.factor ?? 1.35, doc.floorMs ?? 300) } };
    changed.push(key);
  }
  out.pages = Object.fromEntries(Object.entries(out.pages).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { doc: out, changed };
}

function main(argv) {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const mode = argv[0]; const env = argv[1]; const files = argv.slice(2);
  if (!["--add-new", "--set-baseline"].includes(mode) || !/^[a-z0-9-]+$/.test(env || "") || !files.length) {
    console.error("usage: node scripts/speed-budget.mjs --add-new|--set-baseline <ci|local> <results.json> [...]"); return 2;
  }
  const path = resolve(ROOT, SPEED_BUDGET_FILE);
  const doc = JSON.parse(readFileSync(path, "utf8"));
  const medians = pooledMedians(files.map((f) => JSON.parse(readFileSync(f, "utf8"))));
  const r = applyBaselines(doc, env, medians, { onlyNew: mode === "--add-new" });
  writeFileSync(path, JSON.stringify(r.doc, null, 1) + "\n");
  for (const k of r.changed) console.log(`${k.padEnd(18)} baseline ${JSON.stringify(r.doc.pages[k].baselineMs)}  budget ${JSON.stringify(r.doc.pages[k].budgetMs)}`);
  return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
