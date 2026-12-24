// fix/leftovers-1224b (owner 2026-12-24 10:07: "finish all pending work"). Leftovers after PRs #732–#734.
// [BUG] = fails on main 4e6349a.
//   1. Ready card: the "History PDF" button sat under the progress bar; it now sits in the grey "Documents" row
//      (same handler, same gate, 44 px on a phone). No other button moves or hides.
//   2. Ready login header said "Ready · 1 machine" while its Ready list showed 2 (MT audit N5, second part):
//      the header counts the machines in Ready with the ONE Ready rule (isReadyNow).
//   3. Owner Brief "machines made Ready today" counted machines dispatched today: now the Dashboard rule
//      (became Ready today AND not dispatched).
// Item 4 (BOM attempt window) is in tests/stockRetryKeys1224.test.mjs; item 5 (Live CI guards) is in
// tests/backupDrill.test.mjs + tests/ownerRules.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as mtUx from "../src/modules/machine-tracker/mtUx.js";
import { computeOwnerBrief } from "../src/utils/ownerBrief.js";
import { buildProductionLine } from "../src/modules/dashboard/productionLine.js";
import { productionOverview } from "../src/modules/dashboard/dashboardStats.js";
import { isCountedPO, poAmount } from "../src/modules/analytics/poAnalytics.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-24T16:00:00+05:30").getTime();
const GP = { gatePassNo: "GP-0009", at: "2026-12-24T15:00:00+05:30" };
const ready = (id, o = {}) => ({ id, serialNo: `SN-${id}`, stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-20", history: [{ stage: "Ready", at: "2026-12-20T10:00:00+05:30" }], ...o });
const today = (id, o = {}) => ready(id, { completedDate: "2026-12-24", history: [{ stage: "Ready", at: "2026-12-24T11:00:00+05:30" }], ...o });

test("[BUG] 1 — Ready card: History PDF in the grey Documents row (direct child, records group), not under the progress bar", () => {
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  const gate = 'canPdf={isAdminUser || isDeptHead || !!canDo("machines", "release")}';
  // the card line keeps its PDF button on an Active Builds card, drops it on a Ready card
  assert.match(mp, /<JourneyRow noPdf=\{!!isComplete\} machine=\{machine\} handovers=\{handovers\} nowMs=\{nowTick\} canPdf=\{isAdminUser \|\| isDeptHead \|\| !!canDo\("machines", "release"\)\}/);
  // the Documents row gets it, just before the serials + History buttons, with the SAME gate
  const docs = mp.indexOf('{isComplete && <JourneyRow placement="docs"');
  assert.ok(docs > 0, "docs placement on the Ready card");
  assert.ok(mp.slice(docs, docs + 400).includes(gate), "same gate (admin / heads / release)");
  const serials = mp.indexOf("<MachineSerialsButton machine={machine}", docs);
  const label = mp.indexOf('{isComplete ? "Documents" : "Records"}', docs);
  assert.ok(serials > docs && label > serials, "inside the card actions, before the Documents label");
  // the phone History panel keeps its own PDF (nothing hidden)
  assert.match(mp, /<JourneyRow placement="history" machine=\{machine\}/);
  const jb = read("src/modules/machine-tracker/JourneyBar.jsx");
  const d = jb.slice(jb.indexOf('if (placement === "docs")'), jb.indexOf('if (placement === "history" ? !phone : phone)'));
  assert.ok(d.length > 0, "docs branch runs before the phone / laptop check, so it shows at every width");
  assert.match(d, /if \(!canPdf\) return null;/);
  assert.match(d, /data-act="records" data-card-history-pdf=\{machine\.id\}/, "records group (grey row) + same test hook");
  assert.match(d, /onClick=\{\(\) => setPdf\(true\)\}/, "same handler");
  assert.match(d, />History PDF\n/);
  assert.doesNotMatch(d, /minHeight/, "no inline height, so the 44 px phone rule (mtPolish.css .mt-card-actions > button) applies");
  assert.match(d, /text-\[12px\]/, "text ≥ 12 px");
  assert.match(jb, /const showPdf = canPdf && !noPdf;/);
  assert.match(read("src/modules/machine-tracker/mtPolish.css"), /html body \.mt-premium \.mt-card-actions > button,[\s\S]{0,140}min-height: 44px/);
});

test("[BUG] 2 — Ready login header counts the machines in Ready (isReadyNow); admin-only hand-overs read 'N coming'", () => {
  assert.equal(typeof mtUx.readyLoginSummary, "function");
  assert.equal(typeof mtUx.machinesInReady, "function");
  const log = [ready(1), today(2), today(3, { dispatch: GP }), { id: 4, status: "active", stage: "Trial", currentDepartment: "Trial" }];
  assert.deepEqual(mtUx.machinesInReady(log).map((m) => m.id), [1, 2], "dispatched SN-3 is not Ready; a Trial machine is not");
  const rows = [{ toAccept: true, adminOnly: true, m: { id: 4 } }];
  const s = mtUx.readyLoginSummary(mtUx.myWorkSummary(rows), rows, mtUx.machinesInReady(log).length);
  assert.equal(mtUx.summaryText(s), "2 machines · 1 coming", "was '1 machine'");
  assert.equal(mtUx.summaryText(mtUx.myWorkSummary([{ late: true }])), "1 machine · 1 late", "other logins unchanged");
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /const readyLoginHead = !isProdHead && myDepartments\.includes\("Ready"\);/);
  assert.match(mp, /summary=\{ownSummaryHead\}/);
  assert.match(read("src/modules/machine-tracker/mtUx.js"), /import \{ isReadyNow \} from "\.\.\/\.\.\/utils\/readyRule\.js";/);
});

test("[BUG] 3 — Owner Brief 'made Ready today' = Dashboard 'ready today' (Ready today AND not dispatched)", () => {
  const machines = [ready(1), today(2), today(3, { dispatch: GP }), today(4, { dispatch: GP })];
  const b = computeOwnerBrief({ items: {}, pos: [], machineLog: machines, handovers: [], pendingHandoverItems: [], settings: {}, productionOverview, isCountedPO, poAmount, now: NOW });
  const L = buildProductionLine({ machines, handovers: [], now: NOW });
  assert.equal(b.ready.value, 1, "SN-3 / SN-4 were dispatched today");
  assert.equal(b.ready.value, L.readyToday, "same number as the Dashboard");
  // an undone dispatch is Ready again
  const b2 = computeOwnerBrief({ items: {}, pos: [], machineLog: [today(5, { dispatch: { ...GP, undoneAt: "2026-12-24T15:30:00+05:30" } })], handovers: [], pendingHandoverItems: [], settings: {}, productionOverview, isCountedPO, poAmount, now: NOW });
  assert.equal(b2.ready.value, 1);
});

test("Rack View untouched (owner 2026-12-23 18:59) and the History button stays", () => {
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /data-card-history=\{machine\.id\} data-act="records"/);
  assert.match(mp, /<MachineSerialsButton machine=\{machine\}/);
});
