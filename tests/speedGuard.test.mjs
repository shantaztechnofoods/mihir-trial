// Speed guard (owner 2026-12-17 16:32: "the ERP must never get slower — if a change makes it slow, it must
// not go to Live"). Unit tests for the chunk SIZE gate (scripts/size-budget.mjs + scripts/vite-chunk-sizes.mjs),
// the page-SPEED gate logic (scripts/lib/speed-budget.mjs, used by tests/e2e/page-speed.mjs), the logic-lock
// rule (e) that makes a raised budget need the owner's recorded yes, and the CI wiring that makes both gate.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkSizes, sizeBudgetFor, sizeReport, sizeFailureLine, addNew, initBudget } from "../scripts/size-budget.mjs";
import { chunkKeys, kindOf } from "../scripts/vite-chunk-sizes.mjs";
import { median, speedBudgetFor, checkSpeed, speedReport, pageBaseline, pageBudget, calibrate, speedEnv } from "../scripts/lib/speed-budget.mjs";
import { applyBaselines, pooledMedians } from "../scripts/speed-budget.mjs";
import { evaluate, budgetWeakenings, speedStepWeakenings, SIZE_BUDGET, SPEED_BUDGET, LOCK_FILES } from "../scripts/logic-lock.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8");

// ── size gate ───────────────────────────────────────────────────────────────
const budget = { headroomPct: 8, minHeadroomBytes: 1024, chunks: {
  "index.html": { kind: "entry", raw: 200000, gz: 60000 },
  "chunk:react-vendor": { kind: "vendor", raw: 230000, gz: 70000 },
  "src/modules/inward/index.js": { kind: "page", raw: 21000, gz: 8000 },
  "chunk:old-gone": { kind: "shared", raw: 2000, gz: 1500 },
} };
const report = (over = {}) => ({ chunks: [
  { key: "index.html", file: "assets/index-a.js", kind: "entry", raw: 186000, gz: 58000 },
  { key: "chunk:react-vendor", file: "assets/react-vendor-b.js", kind: "vendor", raw: 212000, gz: 67000 },
  { key: "src/modules/inward/index.js", file: "assets/index-c.js", kind: "page", raw: 19000, gz: 7000, ...over },
] });

test("size gate: passes when every chunk is under its budget (stale budgets are only info)", () => {
  const v = checkSizes(report(), budget);
  assert.equal(v.failures.length, 0);
  assert.deepEqual(v.stale, ["chunk:old-gone"]);
  assert.match(sizeReport(v), /size budget: OK/);
});

test("size gate: fails when a page chunk goes over its raw OR gzip budget, and says which, by how much, how to fix", () => {
  const raw = checkSizes(report({ raw: 21001 }), budget);
  assert.equal(raw.failures.length, 1);
  assert.deepEqual(raw.failures[0].over, ["raw"]);
  const gz = checkSizes(report({ gz: 9000 }), budget);
  assert.deepEqual(gz.failures[0].over, ["gz"]);
  const text = sizeReport(gz);
  assert.match(text, /FAILED/);
  assert.match(text, /src\/modules\/inward\/index\.js \(page, assets\/index-c\.js\) GREW: gz 8\.8 KB > budget 7\.8 KB \(\+12\.5% over budget\)/);
  assert.match(text, /How to fix/);
  assert.match(text, /owner's yes/);
});

test("size gate: fails on a NEW chunk that has no budget, and tells how to add one", () => {
  const r = report(); r.chunks.push({ key: "chunk:plus", file: "assets/plus-z.js", kind: "vendor", raw: 330, gz: 270 });
  const v = checkSizes(r, budget);
  assert.equal(v.failures.length, 1);
  assert.equal(v.failures[0].status, "new");
  assert.match(sizeFailureLine(v.failures[0]), /NEW CHUNK without a budget: chunk:plus .*--add-new/);
});

test("size gate: budget = size + 8%, at least + 1 KB; --add-new adds only new chunks, never raises one", () => {
  assert.equal(sizeBudgetFor(100000), 108000);
  assert.equal(sizeBudgetFor(300), 1324);
  assert.throws(() => sizeBudgetFor(-1));
  const r = report({ raw: 999999 }); r.chunks.push({ key: "chunk:plus", file: "x", kind: "vendor", raw: 330, gz: 270 });
  const { budget: b2, added } = addNew(r, budget);
  assert.deepEqual(added, ["chunk:plus"]);
  assert.deepEqual(b2.chunks["src/modules/inward/index.js"], budget.chunks["src/modules/inward/index.js"]);
  assert.deepEqual(b2.chunks["chunk:plus"], { kind: "vendor", raw: 1354, gz: 1294 });
  const init = initBudget(report());
  assert.match(init._README.join(" "), /OWNER'S YES[\s\S]*owner-approved-logic/);
  assert.equal(init.chunks["index.html"].raw, sizeBudgetFor(186000));
});

test("chunk keys are stable: facade path, chunk name, name@largest module when names collide; kinds", () => {
  const root = "/r";
  const mk = (o) => ({ type: "chunk", name: "index", modules: {}, ...o });
  const page = mk({ facadeModuleId: "/r/src/modules/inward/index.js", isDynamicEntry: true, modules: { "/r/src/modules/inward/index.js": { renderedLength: 9 } } });
  const a = mk({ modules: { "/r/src/modules/dashboard/DashboardPage.jsx": { renderedLength: 900 }, "/r/src/modules/dashboard/x.js": { renderedLength: 10 } } });
  const b = mk({ modules: { "/r/node_modules/sonner/dist/index.mjs": { renderedLength: 500 } } });
  const v = mk({ name: "react-vendor", modules: { "/r/node_modules/react/index.js": { renderedLength: 1 } } });
  const entry = mk({ isEntry: true, facadeModuleId: "/r/index.html", modules: { "/r/src/main.jsx": { renderedLength: 1 } } });
  const k = chunkKeys([page, a, b, v, entry], root);
  assert.equal(k.get(page), "src/modules/inward/index.js");
  assert.equal(k.get(a), "chunk:index@src/modules/dashboard/DashboardPage.jsx");
  assert.equal(k.get(b), "chunk:index@npm:sonner/dist/index.mjs");
  assert.equal(k.get(v), "chunk:react-vendor");
  assert.equal(k.get(entry), "index.html");
  // a dependency facade gets the same key wherever node_modules is (CI 2026-12-17: "npm:recharts/es6/index.js"
  // on the runner vs "chunk:charts" in a worktree with a symlinked node_modules failed the first PR run)
  const dep = (id) => mk({ name: "charts", facadeModuleId: id, isDynamicEntry: true, modules: { [id]: { renderedLength: 5 } } });
  const ciKey = chunkKeys([dep("/r/node_modules/recharts/es6/index.js")], root);
  const wtKey = chunkKeys([dep("/elsewhere/node_modules/recharts/es6/index.js")], root);
  assert.equal([...ciKey.values()][0], "chunk:charts"); assert.equal([...wtKey.values()][0], "chunk:charts");
  const sonnerCi = mk({ facadeModuleId: "/r/node_modules/sonner/dist/index.mjs", isDynamicEntry: true, modules: { "/r/node_modules/sonner/dist/index.mjs": { renderedLength: 9 } } });
  assert.equal(chunkKeys([sonnerCi, a], root).get(sonnerCi), "chunk:index@npm:sonner/dist/index.mjs");
  assert.equal(kindOf(page), "page"); assert.equal(kindOf(a), "shared"); assert.equal(kindOf(v), "vendor"); assert.equal(kindOf(entry), "entry");
});

// ── page-speed gate logic ───────────────────────────────────────────────────
const speedDoc = { factor: 1.35, floorMs: 300, runs: 5, pages: {
  "390/login": { baselineMs: { local: 2000, ci: 1200 }, budgetMs: { local: speedBudgetFor(2000), ci: speedBudgetFor(1200) } },
  "1366/inward": { baselineMs: { ci: 60 }, budgetMs: { ci: speedBudgetFor(60) } },
} };

test("speed budget = baseline x 1.35, at least baseline + 300 ms, per environment (ci = the gate, local = dev box)", () => {
  assert.equal(speedBudgetFor(1200), 1620);
  assert.equal(speedBudgetFor(60), 360);
  assert.equal(speedBudgetFor(857), 1160);       // 1156.95 → rounded up to 10 ms
  assert.equal(pageBaseline(speedDoc.pages["390/login"], "ci"), 1200);
  assert.equal(pageBudget(speedDoc.pages["390/login"], "local"), 2700);
  assert.ok(Number.isNaN(pageBudget(speedDoc.pages["1366/inward"], "local")));
  assert.equal(speedEnv({ GITHUB_ACTIONS: "true" }), "ci"); assert.equal(speedEnv({}), "local"); assert.equal(speedEnv({ GITHUB_ACTIONS: "true", SPEED_ENV: "local" }), "local");
  assert.equal(median([5, 1, 3]), 3); assert.equal(median([4, 1, 3, 2]), 2.5); assert.ok(Number.isNaN(median([])));
  // the dev box budget never loosens the gate: the same 2100 ms login passes locally and fails on CI
  assert.equal(checkSpeed({ "390/login": [2100], "1366/inward": [10] }, speedDoc, {}, "ci").failures.length, 1);
  assert.equal(checkSpeed({ "390/login": [2100] }, { pages: { "390/login": speedDoc.pages["390/login"] } }, {}, "local").failures.length, 0);
});

test("CPU calibration: a GitHub runner gets 4x and plain wall time; a busy box is scaled to runner-equivalent ms", () => {
  const phone = { cpu: 4 }, laptop = { cpu: 1 };
  assert.deepEqual(calibrate(phone, 128), { rate: 4, norm: 1 });
  assert.deepEqual(calibrate(laptop, 128), { rate: 1, norm: 1 });
  assert.deepEqual(calibrate(phone, 256), { rate: 2, norm: 1 }, "a 2x slower machine is throttled 2x: same speed, no scaling");
  assert.deepEqual(calibrate(phone, 1024), { rate: 1, norm: 0.5 }, "too slow even at 1x: times x 0.5");
  assert.deepEqual(calibrate(laptop, 256), { rate: 1, norm: 0.5 });
  assert.deepEqual(calibrate(laptop, 64), { rate: 1, norm: 2 });
  assert.deepEqual(calibrate(laptop, 4000), { rate: 1, norm: 0.25 }, "scaling is capped");
  assert.deepEqual(calibrate(phone, 1024, { SPEED_FIXED_THROTTLE: "1", SPEED_NO_NORMALIZE: "1" }), { rate: 4, norm: 1 });
});

test("speed gate: passes when every median is within budget", () => {
  const v = checkSpeed({ "390/login": [1300, 1500, 1700, 1400, 9000], "1366/inward": [50, 60, 70, 40, 400] }, speedDoc);
  assert.equal(v.failures.length, 0, speedReport(v));
  assert.match(speedReport(v), /page speed: OK/);
});

test("speed gate: one slow round does not fail when a confirmation round is within budget (no flaky red)", () => {
  const v = checkSpeed({ "390/login": [1700, 1800, 1900, 1700, 1700], "1366/inward": [50, 50, 50, 50, 50] }, speedDoc,
    { "390/login": [[1700, 1700, 1700, 1700, 1700], [1400, 1500, 1450, 1300, 1600]] });
  assert.equal(v.failures.length, 0, speedReport(v));
});

test("speed gate: fails when the median AND every confirmation round are over budget, and says page, ms, % and how to fix", () => {
  const v = checkSpeed({ "390/login": [2000, 2100, 2050, 1990, 2200], "1366/inward": [50, 50, 50, 50, 50] }, speedDoc,
    { "390/login": [[2100, 2100, 2100, 2100, 2100], [1990, 2000, 2010, 2020, 2030]] });
  assert.equal(v.failures.length, 1);
  const t = speedReport(v);
  assert.match(t, /SLOW 390\/login/);
  assert.match(t, /390\/login is 2050 ms \(confirmation rounds 2100 ms \/ 2010 ms\) vs budget 1620 ms: \+27% over budget, \+71% vs the baseline 1200 ms/);
  assert.match(t, /How to fix/);
  assert.match(t, /owner's yes/);
  // no confirmation measured at all = a miss, never a silent pass
  assert.equal(checkSpeed({ "390/login": [2000, 2000, 2000], "1366/inward": [1] }, speedDoc).failures.length, 1);
});

test("speed gate: a measured page without a budget fails; a budgeted page that was not measured fails", () => {
  const v = checkSpeed({ "390/login": [1000], "1366/inward": [10], "390/vendors": [400] }, speedDoc);
  assert.deepEqual(v.failures.map((f) => [f.key, f.status]), [["390/vendors", "unbudgeted"]]);
  assert.match(speedReport(v), /390\/vendors: measured but has no "ci" budget/);
  const m = checkSpeed({ "390/login": [1000] }, speedDoc);
  assert.deepEqual(m.failures.map((f) => [f.key, f.status]), [["1366/inward", "missing"]]);
});

test("speed-budget writer: pooled medians per page; --add-new never touches an existing page", () => {
  assert.deepEqual(pooledMedians([{ measured: { a: [1, 2, 3] } }, { measured: { a: [10, 20] } }]), { a: 3 });
  const { doc, changed } = applyBaselines(speedDoc, "ci", { "390/login": 5000, "390/vendors": 400 }, { onlyNew: true });
  assert.deepEqual(changed, ["390/vendors"]);
  assert.deepEqual(doc.pages["390/login"].budgetMs, { local: 2700, ci: 1620 });
  assert.deepEqual(doc.pages["390/vendors"], { baselineMs: { ci: 400 }, budgetMs: { ci: 700 } });
  const l = applyBaselines(speedDoc, "local", { "1366/inward": 300 }, { onlyNew: true }).doc;
  assert.deepEqual(l.pages["1366/inward"], { baselineMs: { ci: 60, local: 300 }, budgetMs: { ci: 360, local: 600 } }, "a new environment for a page is new, not a raise");
  assert.ok(doc._README.some((l) => /OWNER'S YES/.test(l)));
});

// ── logic lock rule (e): raising a budget needs the owner's yes ─────────────
const sizeJ = (o = {}) => JSON.stringify({ headroomPct: 8, minHeadroomBytes: 1024, chunks: { "index.html": { kind: "entry", raw: 200000, gz: 60000 }, ...o } });
const speedJ = (o = {}, top = {}) => JSON.stringify({ factor: 1.35, floorMs: 300, runs: 5, ...top, pages: { "390/login": { baselineMs: { ci: 1200 }, budgetMs: { ci: 1620 } }, ...o } });
const APPROVED = { labels: ["owner-approved-logic"], body: 'Owner approval: 2026-12-17 16:32 "yes"' };

test("logic lock (e): a raised chunk budget fails without the owner's approval and passes with it", () => {
  const raised = sizeJ({ "index.html": { kind: "entry", raw: 250000, gz: 60000 } });
  const v = evaluate({ diff: "", baseSizeBudget: sizeJ(), headSizeBudget: raised });
  assert.equal(v.triggered, true); assert.equal(v.ok, false);
  assert.equal(v.items[0].rule, "e"); assert.match(v.items[0].why, /raw budget raised 200000 → 250000/);
  assert.equal(evaluate({ diff: "", baseSizeBudget: sizeJ(), headSizeBudget: raised, labels: ["owner-approved-logic"] }).ok, false, "the label alone is not enough");
  assert.equal(evaluate({ diff: "", baseSizeBudget: sizeJ(), headSizeBudget: raised, ...APPROVED }).ok, true);
});

test("logic lock (e): a NEW chunk / page budget, or a LOWER budget, passes without approval", () => {
  assert.equal(evaluate({ diff: "", baseSizeBudget: sizeJ(), headSizeBudget: sizeJ({ "chunk:plus": { kind: "vendor", raw: 1354, gz: 1294 } }) }).triggered, false);
  assert.equal(evaluate({ diff: "", baseSizeBudget: sizeJ(), headSizeBudget: sizeJ({ "index.html": { kind: "entry", raw: 190000, gz: 59000 } }) }).triggered, false);
  assert.equal(evaluate({ diff: "", baseSpeedBudget: speedJ(), headSpeedBudget: speedJ({ "390/vendors": { baselineMs: { ci: 400 }, budgetMs: { ci: 700 } } }) }).triggered, false);
  assert.equal(evaluate({ diff: "", baseSpeedBudget: speedJ(), headSpeedBudget: speedJ({ "390/login": { baselineMs: { ci: 1200, local: 3000 }, budgetMs: { ci: 1620, local: 4050 } } }) }).triggered, false, "adding the local budget of a page");
  assert.equal(evaluate({ diff: "", baseSizeBudget: null, headSizeBudget: sizeJ() }).triggered, false, "the PR that adds the guard");
});

test("logic lock (e): page budget / baseline raised, page or chunk removed, factor / floor / headroom raised, file deleted all trigger", () => {
  const w = (f, b, h) => budgetWeakenings(f, b, h).map((x) => x.why).join(" | ");
  assert.match(w(SPEED_BUDGET, speedJ(), speedJ({ "390/login": { baselineMs: { ci: 1200 }, budgetMs: { ci: 1700 } } })), /budgetMs\.ci raised 1620 → 1700/);
  assert.match(w(SPEED_BUDGET, speedJ(), speedJ({ "390/login": { baselineMs: { ci: 1300 }, budgetMs: { ci: 1620 } } })), /baselineMs\.ci raised/);
  assert.match(w(SPEED_BUDGET, speedJ(), speedJ({ "390/login": { baselineMs: { ci: 1200 }, budgetMs: {} } })), /budgetMs\.ci raised 1620 → undefined/, "dropping an environment's budget");
  assert.match(w(SPEED_BUDGET, speedJ(), JSON.stringify({ factor: 1.35, floorMs: 300, runs: 5, pages: {} })), /page budget removed/);
  assert.match(w(SPEED_BUDGET, speedJ(), speedJ({}, { factor: 1.5 })), /factor raised/);
  assert.match(w(SPEED_BUDGET, speedJ(), speedJ({}, { floorMs: 500 })), /floorMs raised/);
  assert.match(w(SPEED_BUDGET, speedJ(), speedJ({}, { runs: 1 })), /runs lowered/);
  assert.match(w(SIZE_BUDGET, sizeJ(), JSON.stringify({ headroomPct: 8, minHeadroomBytes: 1024, chunks: {} })), /chunk budget removed/);
  assert.match(w(SIZE_BUDGET, sizeJ(), JSON.stringify({ headroomPct: 20, minHeadroomBytes: 1024, chunks: JSON.parse(sizeJ()).chunks })), /headroomPct raised 8 → 20/);
  assert.match(w(SIZE_BUDGET, sizeJ(), null), /deleted/);
  assert.match(w(SIZE_BUDGET, sizeJ(), "{oops"), /no longer valid JSON/);
});

test("logic lock (e): removing or changing the CI speed-guard steps triggers; the guard files are lock files", () => {
  const ci = read(".github/workflows/ci.yml");
  assert.deepEqual(speedStepWeakenings(ci, ci), []);
  assert.match(speedStepWeakenings(ci, ci.replace("run: node scripts/size-budget.mjs --report dist.chunks.json", "run: node scripts/size-budget.mjs --report dist.chunks.json || true")).join(), /Chunk size budget" was changed/);
  assert.match(speedStepWeakenings(ci, ci.replace("- name: Chunk size budget", "- name: Something else")).join(), /Chunk size budget" was removed/);
  assert.match(speedStepWeakenings(ci, ci.replace("- name: Run the page-speed gate", "- name: Run the perf suites")).join(), /page-speed gate" was removed/);
  for (const f of ["scripts/size-budget.mjs", "scripts/lib/speed-budget.mjs", "scripts/vite-chunk-sizes.mjs", "tests/e2e/page-speed.mjs", "tests/speedGuard.test.mjs"]) assert.ok(LOCK_FILES.includes(f), f);
});

// ── the real budget files and the CI wiring ─────────────────────────────────
test("docs/perf budget files: owner rule in the header, every budget follows its formula, all 10 pages budgeted", () => {
  const size = JSON.parse(read(SIZE_BUDGET));
  assert.match(size._README.join(" "), /OWNER'S YES[\s\S]*owner-approved-logic/, "size budget header states the owner rule");
  assert.ok(Object.keys(size.chunks).length >= 50, "every chunk of the build has a budget");
  assert.ok(size.chunks["index.html"] && size.chunks["chunk:react-vendor"] && size.chunks["src/modules/machine-tracker/index.js"], "entry, vendor and page chunks are budgeted");
  const speed = JSON.parse(read(SPEED_BUDGET));
  assert.match(speed._README.join(" "), /OWNER'S YES[\s\S]*owner-approved-logic/, "speed budget header states the owner rule");
  assert.equal(speed.factor, 1.35); assert.equal(speed.floorMs, 300); assert.equal(speed.runs, 5);
  const want = ["390", "1366"].flatMap((v) => ["login", "dashboard", "machines", "inventory", "inward"].map((p) => `${v}/${p}`)).sort();
  assert.deepEqual(Object.keys(speed.pages).sort(), want);
  for (const [k, e] of Object.entries(speed.pages)) {
    for (const env of ["ci", "local"]) {
      assert.ok(Number.isFinite(e.baselineMs[env]), `${k}: ${env} baseline recorded`);
      assert.equal(e.budgetMs[env], speedBudgetFor(e.baselineMs[env], speed.factor, speed.floorMs), `${k}: budgetMs.${env} follows the formula`);
    }
  }
});

test("CI: the size budget gates job ci; the page-speed suite gates the e2e check; frame/INP stay report-only", () => {
  const ci = read(".github/workflows/ci.yml");
  const job = (name) => { const i = ci.indexOf(`\n  ${name}:\n`); assert.ok(i > 0, name); const j = ci.slice(i + 1).search(/\n  [a-z0-9-]+:\n/); return ci.slice(i, j < 0 ? undefined : i + 1 + j); };
  assert.match(job("ci"), /- name: Chunk size budget[\s\S]*run: node scripts\/size-budget\.mjs --report dist\.chunks\.json\n/);
  const perf = job("e2e-perf");
  assert.doesNotMatch(perf, /continue-on-error/, "the perf job gates now");
  assert.match(perf, /needs: \[e2e-plan\]\n/, "runs alongside the shards, so the gate waits no longer than before");
  assert.match(perf, /E2E_REPORT_ONLY: "1"/, "frame-time / INP suites stay report-only");
  const gate = job("e2e");
  assert.match(gate, /needs: \[e2e-plan, e2e-build, e2e-shard, e2e-perf\]/);
  assert.match(gate, /case "\$PERF_RESULT" in success\|skipped\) ;; \*\) .*exit 1/);
  assert.ok(gate.indexOf("PERF_RESULT\" in") < gate.indexOf('[ "$SHARDS" = "[]" ]'), "the speed result is checked before the no-shard early exit");
  assert.match(ci, /perf=frame-budget inp-guard dashboard-3d-phone-4x page-speed\\n/, "a full run plans page-speed");
  const sh = read("scripts/e2e-ci.sh");
  assert.match(sh, /^GATED=" page-speed "/m);
  assert.match(sh, /\[ "\$RO" = 1 \] && \[\[ "\$GATED" == \*" \$s "\* \]\]; then[\s\S]*?else bad=1;/);
  assert.match(read("scripts/e2e-pick.py"), /^PERF = \[[^\]]*"page-speed"\]/m);
  assert.match(read("vite.config.js"), /chunkSizes\(\)\]/, "the build writes <outDir>.chunks.json");
  assert.match(read(".gitignore"), /^\*\.chunks\.json$/m);
});
