// Page speed GATE (owner 2026-12-17 16:32: "the ERP must never get slower — if a change makes it slow,
// it must not go to Live"). LOCAL TEST DATA ONLY (the go-live-workflows seed, localStorage mode).
//
// Time to first USABLE screen, median of SPEED_RUNS (5) runs, for Login, Dashboard, Machine Tracker,
// Item Master and Inward, at 390x844 (phone, 4x CPU throttle, calibrated: see REF_BENCH) and 1366x900 (laptop, no throttle).
// Every run is a fresh browser context with the HTTP cache off (cold: what a user gets after a deploy):
//   login      navigation start → the live (React) sign-in form is on screen and enabled
//   dashboard  navigation start (reload with a saved session) → Dashboard heading, no page skeleton
//   machines / inventory / inward   sidebar tap (after the app went quiet) → the page heading AND its first content
//              (machine cards / item status / the inward item picker), no page skeleton
// The first-usable moment is read in a requestAnimationFrame loop installed before any app script.
// Budgets: docs/perf/speed-budget.json, one per environment ("ci" = GitHub runner, the gate; "local" = dev box)
// (logic: scripts/lib/speed-budget.mjs, tests/speedGuard.test.mjs).
// A page over budget is measured again (up to SPEED_CONFIRM_ROUNDS=2 confirmation rounds of the same
// number of runs); it fails only when every one of those medians is over budget too. CI: job "e2e perf" runs this suite as its GATING step;
// the frame-time / INP suites in the same job stay report-only (scripts/e2e-ci.sh GATED list).
// Env: SPEED_RUNS (5), SPEED_OUT=<file> (write the measured runs as JSON), SPEED_REPORT_ONLY=1 (never exit 1).
import fs from "fs";
import { BASE, track, settle } from "./lib/helpers.mjs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { checkSpeed, speedReport, failureLine, calibrate, speedEnv, SPEED_BUDGET_FILE } from "../../scripts/lib/speed-budget.mjs";

const RUNS = Number(process.env.SPEED_RUNS || 5);
const ENV = speedEnv(process.env);   // "ci" on GitHub Actions, else "local" (SPEED_ENV overrides): which budgets apply
const TIMEOUT = 30000;
const budgetDoc = JSON.parse(fs.readFileSync(new URL(`../../${SPEED_BUDGET_FILE}`, import.meta.url), "utf8"));
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");

export const VIEWPORTS = [
  { id: "390", viewport: { width: 390, height: 844 }, mobile: true, cpu: 4 },
  { id: "1366", viewport: { width: 1366, height: 900 }, mobile: false, cpu: 1 },
];
const TAPS = [["machines", "Machine Tracker"], ["inventory", "Item Master"], ["inward", "Inward"]];

// Runs in the page before any app script: seeds the local data once, then records (performance.now(),
// i.e. ms since navigation start) the first animation frame in which each screen is usable.
const probe = `(() => {
  try { if (!localStorage.getItem("erp_users")) (${seedSrc})(); } catch (e) {}
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const page = (id, h1, content) => () => {
    const main = document.querySelector('main#main-content[data-page="' + id + '"]');
    if (!main || document.querySelector("[data-page-loading]")) return false;
    const h = [...document.querySelectorAll(".page-header h1, main h1")].find((x) => vis(x) && (!h1 || h1.test(x.textContent)));
    return !!h && (!content || vis(document.querySelector(content)));
  };
  const checks = {
    login: () => { const f = document.querySelector("[data-login-screen] #login-username"); return vis(f) && !f.disabled; },
    dashboard: page("dashboard", null, null),
    machines: page("machines", /Machine Tracker/, "[data-card-jobs]"),
    inventory: page("inventory", /Item Master/, "[data-im-status]"),
    inward: page("inward", /Inward/, "[data-inward-item]"),
  };
  const ready = (window.__speedReady = {});
  const loop = () => { const t = performance.now(); for (const k in checks) if (!(k in ready)) { try { if (checks[k]()) ready[k] = t; } catch (e) {} } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})();`;

// CPU calibration (same benchmark as frame-budget.mjs). Machines differ in speed and a shared or busy
// box is much slower than the GitHub runner the gate runs on (dev box with other agents' browsers,
// 2026-12-17, load 30 on 2 cores: one page 870 ms .. 16944 ms). Before every run the machine is measured
// unthrottled (REF_BENCH = a GitHub runner, ≈128 ms) and
//   1. at 390 it is slowed to the SAME target speed (REF_BENCH x 4): rate = target / measured, kept
//      between 1x and 4x — on a GitHub runner that is the 4x CPU throttle;
//   2. a machine that still cannot reach the target speed (too slow even at 1x: a busy box), or is faster
//      than it, has its times scaled to runner-equivalent ms: x target / (measured x rate), kept in 0.25..2.
// On the GitHub runner both are ≈ 1: the gate sees plain wall-clock time. The raw ms and the factor are
// printed. SPEED_FIXED_THROTTLE=1 forces 4x; SPEED_NO_NORMALIZE=1 keeps raw times.
async function cpuBench(p) {
  return p.evaluate(() => {
    const t = [];
    for (let k = 0; k < 5; k++) {
      const s = performance.now(); let x = 0;
      for (let i = 0; i < 3e6; i++) x += Math.sqrt(i) * Math.sin(i);
      const a = []; for (let i = 0; i < 2e5; i++) a.push({ i, s: String(i) });
      a.sort((u, v) => v.i - u.i); t.push(performance.now() - s + (x > 0 ? 0 : 0));
    }
    return t.sort((a, b2) => a - b2)[2];
  });
}
const benches = []; const raw = {};

const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const waitReady = (p, key) => p.waitForFunction((k) => k in (window.__speedReady || {}), key, { timeout: TIMEOUT, polling: 50 })
  .then(() => p.evaluate((k) => window.__speedReady[k], key));

// One run at one viewport → { "<vp>/login": ms, "<vp>/dashboard": ms, ... } (a page that never got usable is left out)
async function oneRun(vp, only = null) {
  const ctx = await b.newContext({ viewport: vp.viewport, isMobile: vp.mobile, hasTouch: vp.mobile });
  await ctx.addInitScript(probe);
  const p = await ctx.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Network.enable"); await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  // the new page is still about:blank: no app code runs during the benchmark
  const bench = await cpuBench(p); const { rate, norm } = calibrate(vp, bench, process.env);
  benches.push({ vp: vp.id, bench: Math.round(bench), rate: Number(rate.toFixed(2)), norm: Number(norm.toFixed(2)) });
  if (rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  const out = {}; const want = (k) => !only || only.includes(`${vp.id}/${k}`);
  try {
    await p.goto(BASE, { waitUntil: "commit" });
    const tLogin = await waitReady(p, "login");
    if (want("login")) out[`${vp.id}/login`] = tLogin;
    await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
    await p.getByRole("button", { name: "Sign In" }).click();
    await p.locator("#login-username").waitFor({ state: "detached", timeout: TIMEOUT });
    // Dashboard: cold reload with the saved session (navigation start → usable)
    await p.reload({ waitUntil: "commit" });
    const tDash = await waitReady(p, "dashboard");
    if (want("dashboard")) out[`${vp.id}/dashboard`] = tDash;
    // Before each tap the page goes quiet: the background prefetch of page chunks has finished and the
    // DOM is still. Without this a tap measured either "chunk already prefetched" or "still downloading"
    // at random (91 ms vs 724 ms for the same page, dev box 2026-12-17). Chunk growth is gated by size.
    const quiet = async () => { await p.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}); await settle(p, 3000, 300); };
    for (const [id, label] of TAPS) {
      await quiet();
      const t = await p.evaluate(([id, label]) => new Promise((res, rej) => {
        delete window.__speedReady[id];
        const btn = [...document.querySelectorAll("aside button.sb-item")].find((x) => x.innerText.trim().startsWith(label));
        if (!btn) return rej(new Error(`no sidebar button ${label}`));
        const t0 = performance.now(); btn.click();
        const wait = () => (id in window.__speedReady ? res(window.__speedReady[id] - t0) : performance.now() - t0 > 30000 ? rej(new Error(`${id} never usable`)) : setTimeout(wait, 20));
        wait();
      }), [id, label]);
      if (want(id)) out[`${vp.id}/${id}`] = t;
    }
  } catch (e) {
    console.log(`  run error at ${vp.id}: ${String(e).split("\n")[0].slice(0, 200)}`);
  }
  if (errs.length) console.log(`  page errors at ${vp.id}: ${errs.slice(0, 3).join(" | ")}`);
  await ctx.close();
  for (const k of Object.keys(out)) { raw[k] ||= []; raw[k].push(Math.round(out[k])); out[k] *= norm; }
  return out;
}

async function round(only = null) {
  const runs = {};
  for (let i = 0; i < RUNS; i++) {
    for (const vp of VIEWPORTS) {
      if (only && !only.some((k) => k.startsWith(`${vp.id}/`))) continue;
      const r = await oneRun(vp, only);
      for (const [k, v] of Object.entries(r)) (runs[k] ||= []).push(Math.round(v));
    }
  }
  return runs;
}

// warm-up run (not counted): the OS file cache, Chromium's first launch and the preview server
await oneRun(VIEWPORTS[1]);
const measured = await round();
let v = checkSpeed(measured, budgetDoc, {}, ENV);
const missed = v.rows.filter((r) => r.status === "miss").map((r) => r.key);
const CONFIRM_ROUNDS = Number(process.env.SPEED_CONFIRM_ROUNDS || 2);
const confirm = {};
let still = missed;
for (let r = 1; r <= CONFIRM_ROUNDS && still.length; r++) {
  console.log(`over budget: ${still.join(", ")} — confirmation round ${r}/${CONFIRM_ROUNDS} (${RUNS} runs)`);
  const again = await round(still);
  for (const k of still) (confirm[k] ||= []).push(again[k] || []);
  v = checkSpeed(measured, budgetDoc, confirm, ENV);
  still = v.rows.filter((x) => x.status === "miss").map((x) => x.key);
}
console.log(`cpu benchmark per run (vp: ms unthrottled -> throttle, time factor; runner = ${process.env.SPEED_REF_BENCH_MS || 128} ms): ${benches.map((x) => `${x.vp}: ${x.bench}->${x.rate}x,x${x.norm}`).join("  ")}`);
console.log(`budgets: "${ENV}" (docs/perf/speed-budget.json)`);
console.log(speedReport(v));
if (process.env.SPEED_OUT) fs.writeFileSync(process.env.SPEED_OUT, JSON.stringify({ runs: RUNS, measured, confirm, benches, raw }, null, 1) + "\n");
if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = v.rows.map((r) => `| ${r.key} | ${Math.round(r.median) || "n/a"} | ${r.budget || "n/a"} | ${Math.round(r.baseline) || "n/a"} | ${r.status === "ok" ? "ok" : "**SLOW**"} |`);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Page speed gate (median of ${RUNS} runs, ms)\n\n| page | median | budget | baseline | result |\n|---|---|---|---|---|\n${rows.join("\n")}\n\n`);
}
for (const f of v.failures) if (process.env.GITHUB_ACTIONS) console.log(`::error title=Page got slower (speed gate)::${failureLine(f)}`);
await b.close();
console.log(`\n${v.rows.length - v.failures.length}/${v.rows.length} passed`);
process.exit(v.failures.length && process.env.SPEED_REPORT_ONLY !== "1" ? 1 : 0);
