// 2026-12-23 (owner 18:22, MT end-to-end audit N1 / N2 / N5 / N12 / N13, fixes 2, 4, 5, 6, 7, 8):
// ONE Ready rule (finished and NOT dispatched) on the Dashboard, the bell, Reports and Machine Tracker, one Ready date
// format, the Ready popup title + its button, the Ready worker's "Waiting for admin to accept" row.
// Each test fails on main fdf5ba6 (the Dashboard counted a dispatched machine as Ready, the Ready column's big number
// was "today", the bell had no dispatch check, a department-head admin saw Ready 0, …).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isReadyNow, isMachineDispatched } from "../src/utils/readyRule.js";
import { formatReadyDate } from "../src/utils/readyDate.js";
import { isDispatched, canBeDispatched } from "../src/modules/machine-tracker/dispatch.js";
import { buildProductionLine, stageStatusLines } from "../src/modules/dashboard/productionLine.js";
import { dashboardCounts } from "../src/modules/dashboard/dashCounts.js";
import { machineCounts } from "../src/modules/dashboard/dashboardStats.js";
import { buildMyWorkToday } from "../src/modules/machine-tracker/mwtBuild.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-23T16:00:00+05:30").getTime();
const ready = (id, o = {}) => ({ id, serialNo: `SN-${id}`, stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-20", history: [{ stage: "Ready", at: "2026-12-20T10:00:00+05:30" }], ...o });
const GP = { gatePassNo: "GP-0001", at: "2026-12-21T10:00:00+05:30" };
// The audit's factory: 3 finished machines, one of them dispatched, one made Ready today.
const LOG = [
  ready(11),
  ready(14, { completedDate: "2026-12-23", history: [{ stage: "Ready", at: "2026-12-23T14:00:00+05:30" }] }),
  ready(15, { dispatch: GP }),
  { id: 2, serialNo: "SN-2", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: "2026-12-23T12:00:00+05:30" },
];

test("the ONE Ready rule: finished and not dispatched (undo brings it back); dispatch.js uses the same rule", () => {
  assert.equal(isReadyNow(ready(1)), true);
  assert.equal(isReadyNow(ready(1, { dispatch: GP })), false);
  assert.equal(isReadyNow(ready(1, { dispatch: { ...GP, undoneAt: "2026-12-22" } })), true);
  assert.equal(isReadyNow({ id: 2, status: "active", stage: "Trial" }), false);
  assert.equal(isReadyNow(null), false);
  assert.deepEqual(LOG.filter(isReadyNow).map((m) => m.id), [11, 14]);
  for (const m of [ready(1), ready(1, { dispatch: GP }), ready(1, { dispatch: { ...GP, undoneAt: "x" } }), {}]) assert.equal(isDispatched(m), isMachineDispatched(m));
  assert.deepEqual(LOG.filter(canBeDispatched).map((m) => m.id), LOG.filter(isReadyNow).map((m) => m.id), "Dispatch's own list = the Ready list");
});

test("Dashboard: Ready = 2 everywhere (KPI, stage chip, line column big number); today is the small line; In Production unchanged (dispatched stays out)", () => {
  const L = buildProductionLine({ machines: LOG, handovers: [], settings: {}, now: NOW });
  const col = L.stages.find((s) => s.key === "Ready");
  assert.equal(L.readyTotal, 2, "dispatched SN-15 is not Ready (main said 3)");
  assert.equal(col.count, 2, "the column's big number is all Ready (main showed Ready today = 1)");
  assert.equal(col.readyToday, 1);
  assert.equal(col.dispatched, 1);
  assert.deepEqual(stageStatusLines(col).map((l) => l.text), ["1 ready today"]);
  const C = dashboardCounts({ machineLog: LOG, now: NOW });
  assert.equal(C.readyTotal, 2);
  assert.equal(C.byStage.Ready, 2);
  assert.equal(C.dispatchedTotal, 1);
  assert.equal(C.inProgress, 1, "4 machines − 3 finished (dispatched is neither Ready nor in progress)");
  assert.equal(machineCounts(LOG).ready, 2);
  assert.equal(machineCounts(LOG).inProgress, 1);
  const page = read("src/modules/dashboard/DashboardPage.jsx");
  assert.doesNotMatch(page, /sub: "Ready or completed"/);
  assert.doesNotMatch(read("src/modules/dashboard/ProductionLinePanel.jsx"), /ready in total/, "the big number IS the total now");
});

test("bell, Ready popup and Reports use the same rule; one Ready word and one date format", async () => {
  const app = read("src/app/App.jsx");
  assert.match(app, /import \{ isReadyNow \} from "\.\.\/utils\/readyRule\.js";/);
  assert.match(app, /const bellReady = safeMachines\.filter\(\(m\) => m\?\.status === "completed" && isReadyNow\(m\)\);/, "both bell lists drop dispatched machines");
  assert.match(app, /const rows = bellReady\n/);
  assert.match(app, /\}\)\(\) : bellReady\.slice\(0, 3\)\.map/);
  assert.doesNotMatch(app, /· Completed \$\{m\.completedDate/, "the bell says Ready, not Completed");
  assert.equal((app.match(/· Ready \$\{m\.completedDate \|\| ""\}/g) || []).length, 2, "bell: one word, Ready");
  assert.match(app, /setMtFilterReq\(\{ filter: "completed", n: Date\.now\(\) \}\)/, "View in Machine Tracker opens the Ready list (an admin's is the whole factory, see the MT test below)");
  const popup = read("src/modules/machine-tracker/ReadyMachinesPopup.jsx");
  assert.match(popup, /\{n\} new Ready machine\{n === 1 \? "" : "s"\}/);
  const rep = read("src/modules/reports/ReportCenterPage.jsx");
  assert.match(rep, /<ReportKPI label=\{T\("Ready now"\)\} value=\{nowMachines\.filter\(isReadyNow\)\.length\}/);
  assert.equal(formatReadyDate("2026-12-20"), "20 Dec 2026");
  assert.equal(formatReadyDate("20 Dec 2026"), "20 Dec 2026");
  assert.equal(formatReadyDate("2026-12-20T20:30:00Z"), "21 Dec 2026", "IST calendar (owner rule 30)");
  assert.equal(formatReadyDate(""), "");
  assert.equal(formatReadyDate("someday"), "someday");
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /data-ready-date>Ready · \{formatReadyDate\(machine\.completedDate\)\}/, "admin card: Ready · 20 Dec 2026 (was the ISO date)");
});

test("Machine Tracker: Ready tile / list = the same rule, and an admin who is a department head still sees the factory's Ready", () => {
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /const completed = \(\(scopeMine && !isAdminUser\) \? started : startedAll\)\.filter\(\(m\) => m\.status === "completed" && isReadyNow\(m\)\);/);
  assert.doesNotMatch(mp, /const completed = started\.filter\(\(m\) => m\.status === "completed"\);/, "main: scope 'mine' left an admin head with Ready 0");
  assert.doesNotMatch(mp, /filterRequest\.scope/, "no dead scope branch: an admin's Ready list is already the whole factory");
});

test("Ready worker: a Trial → Ready hand-over only an admin may accept is NOT 'Waiting for you to accept'", () => {
  const can = (perm) => (mod, act) => perm.includes(`${mod}.${act}`);
  const ho = { id: 34, machineId: 16, toDepartment: "Ready", fromDepartment: "Trial", status: "pending" };
  const base = { staffMode: true, isProdHead: false, hasDepartments: true, isDeptHead: false, isAdminUser: false, canDo: can(["machines.accept"]),
    onFillRack: null, physicalFamilies: [], bomDefs: {}, itemByCode: {}, calledJobsFor: () => [], machineLog: [{ id: 16 }], myDepartments: ["Ready"],
    headDepartments: [], currentUser: { id: "u_ready" }, askableHandovers: [ho], handovers: [ho], isAwaitingRelease: () => false,
    machineHandover: () => null, startedAll: [], myWorking: [], deptTimerOf: () => ({ t: null }), stepForWorking: () => null, pendingHandoverItems: [] };
  const w = buildMyWorkToday(base);
  const rows = w.groups.flatMap((g) => g.rows);
  assert.equal(rows.find((r) => r.key === "accept"), undefined, "main showed 'Waiting for you to accept 1'");
  const info = rows.find((r) => r.key === "adminAccept");
  assert.equal(info.label, "Waiting for admin to accept");
  assert.equal(info.tone, "muted");
  assert.equal(w.total, 0, "an information row is not work for the worker");
  // A login given Accept into Ready (owner rule 15) still sees it as their own work.
  const w2 = buildMyWorkToday({ ...base, canDo: can(["machines.accept", "machines.acceptReady"]) });
  assert.equal(w2.groups.flatMap((g) => g.rows).find((r) => r.key === "accept").n, 1);
});
