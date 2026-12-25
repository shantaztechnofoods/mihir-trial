// 2026-12-24 (owner 10:07: finish all pending work) — Ready leftovers after PR #732 (MT end-to-end audit N4, N5, N11,
// N12, N13 and this morning's review). Each test fails on main 847203f:
//   A  Dashboard "N ready today" counted a machine dispatched today ("2 Ready · 3 ready today" could appear);
//   B  the Ready popup listed a machine made Ready and dispatched before the admin looked;
//   C  the bell wrote the stored ISO date ("Ready 2026-12-20");
//   D  a Ready worker's route "Accept 1" / header "1 to accept" counted a Trial → Ready hand-over only an admin may accept;
//   E  Active Builds did not say what is inside it, so the tiles did not add up;
//   F  the Ready card said Ready twice, painted done steps in four colours and called its documents "Records".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildProductionLine, stageStatusLines } from "../src/modules/dashboard/productionLine.js";
import { newReadySince } from "../src/utils/readyPopup.js";
import { bellDesc } from "../src/app/layout/bellReadyDate.js";
import { myWorkSummary, isAdminOnlyAccept, summaryText } from "../src/modules/machine-tracker/mtUx.js";
import { activeBreakdown } from "../src/modules/machine-tracker/activeGroups.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-24T16:00:00+05:30").getTime();
const GP = { gatePassNo: "GP-0007", at: "2026-12-24T15:00:00+05:30" };
const ready = (id, o = {}) => ({ id, serialNo: `SN-${id}`, stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-20", history: [{ stage: "Ready", at: "2026-12-20T10:00:00+05:30" }], ...o });
const today = (id, o = {}) => ready(id, { completedDate: "2026-12-24", history: [{ stage: "Ready", at: "2026-12-24T11:00:00+05:30" }], ...o });

test("A — Dashboard: 'ready today' = made Ready today AND not dispatched; never bigger than the big Ready number", () => {
  const machines = [ready(1), today(2), today(3, { dispatch: GP }), today(4, { dispatch: GP })];
  const L = buildProductionLine({ machines, handovers: [], now: NOW });
  assert.equal(L.readyTotal, 2, "big Ready number: finished, not dispatched");
  assert.equal(L.readyToday, 1, "ready today: only SN-2 (SN-3 / SN-4 were dispatched today)");
  assert.equal(L.dispatchedTotal, 2, "dispatched shown separately");
  assert.deepEqual(L.readyList.map((r) => r.id), [2], "the 3D Ready pad shows the same machines");
  const col = L.stages.find((s) => s.key === "Ready");
  assert.ok(stageStatusLines(col).some((l) => l.text === "1 ready today"));
  assert.ok(L.readyToday <= L.readyTotal);
});

test("B — Ready popup: a machine made Ready then dispatched before the admin looked is not listed", () => {
  const seen = new Date("2026-12-24T09:00:00+05:30").getTime();
  const out = newReadySince([today(2), today(3, { dispatch: GP }), today(5, { dispatch: { ...GP, undoneAt: "2026-12-24T15:30:00+05:30" } })], seen, NOW);
  assert.deepEqual(out.map((r) => r.machine.id).sort(), [2, 5], "dispatched SN-3 left out; an undone dispatch is Ready again");
  // App gates the popup on this list, so an all-dispatched list shows no popup at all
  assert.match(read("src/app/App.jsx"), /readyAdmin && readyPopupItems\.length > 0/);
});

test("C — bell: Ready date written '20 Dec 2026'; the bell panel is lazy so the App chunk stays in budget", () => {
  assert.equal(bellDesc({ type: "machine_ready", desc: "Packer · S/N: SN-1 · Ready 2026-12-20 · Trial signed by Ravi" }), "Packer · S/N: SN-1 · Ready 20 Dec 2026 · Trial signed by Ravi");
  assert.equal(bellDesc({ type: "machine_ready", desc: "Packer · Ready 20 Dec 2026" }), "Packer · Ready 20 Dec 2026", "already formatted: unchanged");
  assert.equal(bellDesc({ type: "critical", desc: "Ready 2026-12-20" }), "Ready 2026-12-20", "other alert types untouched");
  assert.match(read("src/app/layout/NotificationPanel.jsx"), /\{bellDesc\(n\)\}/);
  const app = read("src/app/App.jsx");
  assert.doesNotMatch(app, /import \{ NotificationPanel \} from "\.\/layout\/NotificationPanel\.jsx"/, "no static import (it sat in the App chunk)");
  assert.match(app, /NotificationPanel, prefetchPage, prefetchPagesWhenIdle, saveDataConnection \} from "\.\/lazyPages\.js"/);
  assert.match(app, /<React\.Suspense fallback=\{bellFallback\}>\s*<NotificationPanel fallback=\{bellFallback\}/, "loading or offline: the same alerts as a plain list (BellFallback), never nothing");
  assert.match(app, /function BellFallback\(\{ notifications, dismissed, onClose \}\)/);
  assert.match(read("src/shared/components/OfflineRetry.jsx"), /if \(quiet\) return props\.fallback \|\| null;/);
  const pages = read("src/app/lazyPages.js");
  assert.match(pages, /import\("\.\/layout\/NotificationPanel\.jsx"\)/);
  assert.match(pages, /loadBell\(\)\.catch/, "warmed when the app is idle, so the bell opens at once");
});

test("D — Ready worker: a Trial → Ready hand-over only an admin may accept is not 'to accept' (route step + header)", () => {
  assert.equal(isAdminOnlyAccept({ toDepartment: "Ready" }, false), true);
  assert.equal(isAdminOnlyAccept({ toDepartment: "Ready" }, true), false, "a login given acceptReady still accepts it");
  assert.equal(isAdminOnlyAccept({ toDepartment: "Trial" }, false), false);
  const rows = [{ toAccept: true, adminOnly: true }, { late: false }];
  const s = myWorkSummary(rows);
  assert.equal(s.toAccept, 0);
  assert.equal(summaryText(s), "2 machines", "no '1 to accept' in the header");
  assert.equal(myWorkSummary([{ toAccept: true }]).toAccept, 1, "a normal hand-over still counts");
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /\{ key: "accept", label: "Accept", n: toAccept\.filter\(\(h\) => !adminOnlyAccept\(h\)\)\.length, sec: "To accept" \}/);
  assert.match(mp, /const adminOnlyAccept = \(h\) => isAdminOnlyAccept\(h, canAcceptIntoReady\(canDo\)\);/);
  assert.match(mp, /toAccept: true, adminOnly, late/);
  assert.match(mp, /adminOnly \? `Waiting for admin to accept · from \$\{h\.fromDepartment\}`/);
});

test("E — Active Builds says what is inside it and the parts add up", () => {
  const act = [1, 2, 3, 4, 5, 6].map((id) => ({ id }));
  const b = activeBreakdown(act, { held: (m) => m.id === 1 || m.id === 2, release: (m) => m.id === 2 || m.id === 3, accept: (m) => m.id === 4 });
  assert.deepEqual({ w: b.working, a: b.accept, h: b.hold, r: b.release }, { w: 2, a: 1, h: 2, r: 1 }, "each machine counted once (hold first)");
  assert.equal(b.working + b.accept + b.hold + b.release, b.total);
  assert.equal(b.text, "6 = 2 working · 1 to accept · 2 on hold · 1 waiting release");
  assert.equal(activeBreakdown([]).text, "0 = 0 working · 0 to accept · 0 on hold · 0 waiting release");
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  // 2026-12-25 15:04 (owner "decision aap lo" on "every count in ONE place"): the summary boxes are the Factory line band's summary line.
  const fl = read("src/modules/machine-tracker/MtNavSummary.jsx");
  assert.match(mp, /return \{ total: b\.total, text: b\.text \};/);
  assert.match(mp, /activeBreakdown\(active, \{ held: \(m\) => hs\.has/);
  assert.match(mp, /breakdown: mtNavBreakdown/, "the breakdown reaches the band");
  // a VISIBLE line (not a tooltip) at every width, text ≥ 12 px, inside the band right under the summary boxes
  assert.match(fl, /<p className="mtl-nav-bd" data-active-breakdown=\{nav\.breakdown\.total\}>\s*<b>Active Builds<\/b> \{nav\.breakdown\.text\} <span data-active-once>\(each machine once — a held machine waiting release counts as on hold\)<\/span>/);
  assert.ok(!/title=\{[^}]*breakdown/.test(fl), "never tooltip-only");
  const css = read("src/modules/machine-tracker/mtLine2.css");
  assert.match(css, /\.mtl-nav-bd \{[^}]*font-size: 13px;/);
  assert.doesNotMatch(css.match(/\.mtl-nav-bd \{[^}]*\}/)[0], /display: none|visibility: hidden/);
});

test("F — Ready card: one Ready line, done steps one green, documents grouped; no button removed", () => {
  const cs = read("src/modules/machine-tracker/CardStepper.jsx");
  assert.match(cs, /export const DONE_GREEN = "#15803d";/);
  assert.match(cs, /finished && done \? DONE_GREEN : DISPLAY_STAGE_COLORS\[stage\]/);
  assert.match(cs, /finished \? DONE_GREEN : ASSEMBLY_COLOR/);
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /finished=\{!!isComplete\} \/>/);
  assert.match(mp, /\{!\(isComplete && machine\.completedDate\) && \(/, "the stage pill steps aside when the green Ready line shows");
  assert.match(mp, /data-ready-date>Ready · \{formatReadyDate\(machine\.completedDate\)\}/, "the one Ready line stays");
  assert.match(mp, /\{isComplete \? "Documents" : "Records"\}/);
  for (const hook of ["data-card-report=", "data-card-customer-report=", "data-card-history=", "setTrialCertViewModal(machine)} data-act=\"records\"", "<DispatchButton machine={machine} api={dispatchApi} />", "<MachineSerialsButton machine={machine}"]) assert.ok(mp.includes(hook), `still on the card: ${hook}`);
});

test("Rack View untouched (owner 2026-12-23 18:59)", () => {
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /Production Rack View<\/div>/);
});
