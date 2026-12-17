// Page-speed budget logic (owner 2026-12-17 16:32: "the ERP must never get slower — if a change makes
// it slow, it must not go to Live"). Pure functions, used by tests/e2e/page-speed.mjs (the CI gate in
// job "e2e perf"), scripts/speed-budget.mjs (writes baselines) and tests/speedGuard.test.mjs.
//
// Budget of one page = its baseline median × factor (1.35), but at least baseline + floorMs (300 ms),
// rounded up to 10 ms — PER ENVIRONMENT: "ci" (the GitHub runner, where the gate runs; used whenever
// GITHUB_ACTIONS is set) and "local" (the shared dev box, SPEED_ENV=local, the default off CI). One
// budget cannot serve both: the dev box is up to 10x slower and far noisier (other agents' browsers),
// and a budget loose enough for it would let a real slowdown through on the runner.
// A page misses only when the MEDIAN of its runs is over budget AND every confirmation round (2 more
// rounds of the same number of runs, measured only for the pages that missed) is over budget too: a noisy
// round never turns CI red, a real slowdown misses all three.

export const SPEED_BUDGET_FILE = "docs/perf/speed-budget.json";

export function median(xs) {
  const a = (xs || []).filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function speedBudgetFor(baselineMs, factor = 1.35, floorMs = 300) {
  const b = Number(baselineMs);
  if (!Number.isFinite(b) || b < 0) throw new Error(`bad baseline ${baselineMs}`);
  return Math.ceil(Math.max(b * factor, b + floorMs) / 10) * 10;
}

export const speedEnv = (env = {}) => env.SPEED_ENV || (env.GITHUB_ACTIONS ? "ci" : "local");
// baseline / budget of a page entry in one environment ({ baselineMs: { ci, local }, budgetMs: { ci, local } })
export const pageBaseline = (entry, env) => num(entry?.baselineMs?.[env]);
export const pageBudget = (entry, env) => num(entry?.budgetMs?.[env]);
const num = (x) => (x == null || x === "" ? NaN : Number(x));

// measured: { "<viewport>/<page>": [ms, ms, ...] }  (runs of the first round)
// confirm:  { "<viewport>/<page>": [[ms, ...], [ms, ...]] } confirmation rounds, only for the pages that
//           missed in round one (may be {}; a single round [ms, ...] is accepted too)
// → { rows: [{ key, median, budget, baseline, runs, confirmMedian, status: ok|miss|unbudgeted|missing }], failures: [...] }
export function checkSpeed(measured, budgetDoc, confirm = {}, env = "ci") {
  const pages = budgetDoc?.pages || {};
  const rows = [];
  for (const [key, runs] of Object.entries(measured || {})) {
    const med = median(runs);
    const entry = pages[key];
    const budget = pageBudget(entry, env);
    if (!entry || !Number.isFinite(budget)) { rows.push({ key, median: med, runs, status: "unbudgeted", env }); continue; }
    const baseline = pageBaseline(entry, env);
    const row = { key, median: med, runs, budget, baseline };
    if (!Number.isFinite(med)) row.status = "missing";
    else if (med <= budget) row.status = "ok";
    else {
      const c = confirm[key] || [];
      const rounds = c.length && !Array.isArray(c[0]) ? [c] : c;
      row.confirmMedians = rounds.map(median);
      row.confirmMedian = row.confirmMedians.length ? Math.min(...row.confirmMedians) : NaN;
      // passes only when a confirmation round is under budget; no confirmation = a miss
      row.status = Number.isFinite(row.confirmMedian) && row.confirmMedian <= budget ? "ok" : "miss";
    }
    rows.push(row);
  }
  for (const key of Object.keys(pages)) if (!(key in (measured || {}))) rows.push({ key, status: "missing", budget: pageBudget(pages[key], env) });
  const failures = rows.filter((r) => r.status !== "ok");
  return { rows, failures };
}

const ms = (x) => (Number.isFinite(x) ? `${Math.round(x)} ms` : "n/a");
const pct = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? `${a >= b ? "+" : ""}${Math.round(((a - b) / b) * 100)}%` : "");

// One line per page; a failure says which page, by how much, and how to fix it.
export function speedReport({ rows, failures }) {
  const L = ["page speed (median of the runs; budget = baseline x 1.35, at least +300 ms):"];
  for (const r of rows) {
    const conf = (r.confirmMedians || []).length ? `, confirmation round(s) ${r.confirmMedians.map(ms).join(" / ")}` : "";
    L.push(`  ${r.status === "ok" ? "ok  " : "SLOW"} ${r.key.padEnd(24)} ${ms(r.median).padStart(8)}  budget ${ms(r.budget).padStart(8)}  baseline ${ms(r.baseline).padStart(8)} ${pct(r.median, r.baseline).padStart(5)} vs baseline${conf}  [${(r.runs || []).map(Math.round).join(", ")}]`);
  }
  if (!failures.length) { L.push("page speed: OK — every page is within its budget."); return L.join("\n"); }
  L.push("");
  L.push(`page speed: FAILED — ${failures.length} page(s) got slower than allowed. This change must not go to Live as it is.`);
  for (const f of failures) L.push(`  ${failureLine(f)}`);
  L.push("How to fix:");
  L.push("  1. Find what the change added to the page's first render: a new static import (use React.lazy / import() for heavy code),");
  L.push("     a big list drawn at once (slice or virtualise it), work in render (useMemo), or a new effect that runs on open.");
  L.push("  2. Compare chunk sizes: npm run build, then node scripts/size-budget.mjs (shows which chunk grew).");
  L.push("  3. Re-measure locally: vite build --outDir <dir>, vite preview --port <p>, E2E_BASE=http://localhost:<p>/ node tests/e2e/page-speed.mjs");
  L.push("  Raising a budget in docs/perf/speed-budget.json needs the owner's yes (label owner-approved-logic + 'Owner approval:' line; the logic lock checks it).");
  return L.join("\n");
}

export function failureLine(f) {
  if (f.status === "unbudgeted") return `${f.key}: measured but has no "${f.env}" budget in ${SPEED_BUDGET_FILE} (add it: node scripts/speed-budget.mjs --add-new ${f.env} <results.json>)`;
  if (f.status === "missing") return `${f.key}: has a budget but was not measured (page did not become usable within the time limit, or the suite lost it)`;
  const conf = (f.confirmMedians || []).length ? ` (confirmation rounds ${f.confirmMedians.map(ms).join(" / ")})` : "";
  return `${f.key} is ${ms(f.median)}${conf} vs budget ${ms(f.budget)}: ${pct(f.median, f.budget)} over budget, ${pct(f.median, f.baseline)} vs the baseline ${ms(f.baseline)}`;
}

// CPU calibration of one run (see tests/e2e/page-speed.mjs): bench = the machine's unthrottled benchmark ms,
// REF = a GitHub runner's (128 ms). At vp.cpu > 1 the CPU is slowed to REF x cpu (rate in 1..cpu); a machine
// that cannot reach that speed (or is faster) gets its times scaled by norm (0.25..2) to runner-equivalent ms.
export function calibrate(vp, bench, env = {}) {
  const ref = Number(env.SPEED_REF_BENCH_MS || 128);
  const target = ref * vp.cpu;
  const rate = vp.cpu <= 1 ? 1 : env.SPEED_FIXED_THROTTLE === "1" ? vp.cpu : Math.min(vp.cpu, Math.max(1, target / bench));
  const norm = env.SPEED_NO_NORMALIZE === "1" ? 1 : Math.min(2, Math.max(0.25, target / (bench * rate)));
  return { rate, norm };
}
