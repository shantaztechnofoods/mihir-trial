// tests/mtAuditBatchA.test.mjs — Machine Tracker audit 2026-12-23, batch A (owner 11:26: "aapke hisab se best
// decision le lo aap ohkey is me"). NEVER-AGAIN guards; each one FAILS on origin/main fe14364 (before the fix):
//  C1  ONE "on hold" rule: the On HOLD tile counts machines put on hold by hand only; an accept-overdue hand-over is
//      in Late (named "Accept overdue"), never in On HOLD as well.
//  C2  a department login sees ONE late number (header = Today line = My work chip); accept overdue is "+N accept overdue".
//  C3  a head (Settings → Department heads) with no department of his own gets Late / Waiting to accept / On hold
//      per department he heads, and never "0 machines" while his departments hold machines.
//  C4  Trial → Ready blocked by an open job: the finish step is disabled with the reason + "Show job" (no green
//      button that only answers with a toast); the Ready rule itself is unchanged.
//  M2  an empty search says "No machines match '<text>'" with Clear search, never "No machines yet / Go to Outward".
//  M8  no window.confirm / alert() in Machine Tracker or the Trial Certificate print.
//  M12 the Accept sheet calls an overdue hand-over "Accept overdue".
//  m1  no text under 12 px in the Accept / Finish boarding pass or the Pending jobs sheet CSS.
//  m3  the stage chip words and the checklist ✕ meet WCAG AA (4.5:1), same colour family.
// Browser guard: tests/e2e/mt-audit-counts.mjs (C1/C2/C3 counts at 390 and 1366).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { lateMachines, splitAcceptOverdue } from "../src/modules/machine-tracker/lateMachines.js";
import { myWorkToday, rowAria, HEAD_SECTION } from "../src/modules/machine-tracker/myWorkToday.js";
import { summaryText, todayParts, todayText } from "../src/modules/machine-tracker/mtUx.js";
import { headWatch, headWatchSummary } from "../src/modules/machine-tracker/headWatch.js";
import { readyBlockNote } from "../src/modules/machine-tracker/readyBlockView.js";
import { topActionsFor } from "../src/modules/machine-tracker/mtTopActions.js";
import { STAGE_CHIP_TEXT } from "../src/modules/machine-tracker/stageChipText.js";
import { heldList } from "../src/modules/machine-tracker/mwtBuild.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");

// The audit seed in small: Mechanical has one machine over target (1), one ON HOLD (2), one hand-over from
// Electrical past its accept deadline (3 → Mechanical), one fresh hand-over (4 → Mechanical); Electrical one (6).
const H = { 3: { id: 31, toDepartment: "Mechanical", status: "pending" }, 4: { id: 32, toDepartment: "Mechanical", status: "pending" } };
const machines = [
  { id: 1, stage: "Mechanical", currentDepartment: "Mechanical" },
  { id: 2, stage: "Mechanical", currentDepartment: "Mechanical", holdActive: true },
  { id: 3, stage: "Electrical", currentDepartment: "Electrical" },
  { id: 4, stage: "Electrical", currentDepartment: "Electrical" },
  { id: 6, stage: "Electrical", currentDepartment: "Electrical" },
];
const handoverOf = (m) => H[m.id] || null;
const isLate = (m) => m.id === 1 || m.id === 3;   // the page's todayLate: 1 over target, 3 accept overdue

test("C1: On HOLD = machines put on hold by hand; an accept-overdue hand-over is in Late, never in both", () => {
  const held = heldList(machines);
  const late = lateMachines({ machines, isLate, handoverOf });
  assert.deepEqual(held.map((m) => m.id), [2]);
  assert.deepEqual(late.map((m) => m.id), [1, 3], "accept overdue (3) is late");
  assert.equal(held.filter((m) => late.includes(m)).length, 0, "no machine is counted as on hold AND late");
  // the page: the tile, the "hold" list and the My work chip use the same held list
  assert.match(MP, /const onHold {10}= heldList\(started\);/);
  assert.match(MP, /value: onHold\.length, {10}sub: "put on hold",/);
  assert.doesNotMatch(MP, /overdue or put on hold/, "the tile no longer says it counts overdue hand-overs");
  assert.doesNotMatch(MP, /if \(m\.holdActive\) return true;\n\s+const h = machineHandover\(m\);\n\s+return h && !isAwaitingRelease\(h\) && acceptLateNow\(h\);/);
});

test("C1/M12: the overdue case is named \"Accept overdue\" on the card, list, staff card and Accept sheet", () => {
  for (const s of ['<LeadIcon e="🚦" />Accept overdue — accept deadline passed', '"🚦 Accept overdue"', "{overdueHandovers.length} accept overdue",
                   '<LeadIcon e="🚦" />Accept overdue{h ? ` · waiting for ${h.toDepartment} to accept` : ""}',
                   '<LeadIcon e="🚦" />Accept overdue · {formatDuration(acceptHeldNow(handover))} past the acceptance window']) assert.ok(MP.includes(s), s);
  for (const s of ["ON HOLD — accept deadline passed", '"🚦 ON HOLD"', "{overdueHandovers.length} ON HOLD", "On hold · {formatDuration(acceptHeldNow(handover))}"]) assert.ok(!MP.includes(s), s);
  assert.match(read("src/modules/machine-tracker/BoardingPass.jsx"), /\{late \? "Accept overdue" : "On time"\}/);
});

test("C2: a department login — one late number, accept overdue apart (header, Today line, chip agree)", () => {
  const scoped = lateMachines({ machines, depts: ["Mechanical"], isLate, handoverOf });
  const { late, acceptOverdue } = splitAcceptOverdue(scoped, handoverOf);
  assert.deepEqual(late.map((m) => m.id), [1]);
  assert.deepEqual(acceptOverdue.map((m) => m.id), [3]);
  // header
  assert.equal(summaryText({ total: 4, late: late.length, acceptOverdue: acceptOverdue.length, toAccept: 2 }), "4 machines · 1 late · +1 accept overdue · 2 to accept");
  assert.equal(summaryText({ total: 3, late: 1, toAccept: 1 }), "3 machines · 1 late · 1 to accept", "no '+0 accept overdue'");
  // Today line
  assert.equal(todayText({ accepted: 0, sent: 0, late: 1, acceptOverdue: 1, held: 1 }), "Today · 0 accepted · 0 sent forward · 1 late · +1 accept overdue · 1 on hold");
  assert.deepEqual(todayParts({ late: 2, held: 1 }).map((p) => p.key), ["accepted", "sent", "late", "held"], "the admin line is unchanged");
  // My work chips: the in-department late = 1, the accept chip names the overdue one
  const d = myWorkToday({ mode: "staff", departments: ["Mechanical"],
    toAccept: [{ mid: 3, dept: "Mechanical", overdue: true }, { mid: 4, dept: "Mechanical" }],
    working: [{ mid: 1, dept: "Mechanical", late: true }, { mid: 2, dept: "Mechanical" }] });
  const rows = Object.fromEntries(d.groups[0].rows.map((r) => [r.key, r]));
  assert.equal(rows.working.late, late.length, "chip late = header late = Today late");
  assert.equal(rows.accept.overdue, acceptOverdue.length);
  assert.equal(rows.accept.tone, "bad");
  assert.match(rowAria(rows.accept), /Waiting for you to accept: 2, 1 accept overdue/);
  // the page wires one split for all three
  assert.match(MP, /const lateSplit = splitAcceptOverdue\(lateNow, machineHandover, isAwaitingRelease\);/);
  assert.match(MP, /const ownSummaryOne = headW \? headWatchSummary\(headW\) : ownRows\.length \? \{ \.\.\.ownSummary, late: ownLate\.late\.length, acceptOverdue: ownLate\.acceptOverdue\.length \} : ownSummary;/);
  assert.match(MP, /acceptOverdueIds, headWatch: headW \}\)/);
  assert.match(read("src/modules/machine-tracker/MyWorkToday.jsx"), /\+\{r\.overdue\} accept overdue/);
});

test("C2: buildMyWorkToday marks the accept-overdue hand-overs from the page's own list", async () => {
  const { buildMyWorkToday } = await import("../src/modules/machine-tracker/mwtBuild.js");
  const ho = (id, machineId) => ({ id, machineId, toDepartment: "Mechanical", fromDepartment: "Electrical", status: "pending" });
  const w = buildMyWorkToday({ staffMode: true, isProdHead: false, hasDepartments: true, isDeptHead: false, canDo: () => false, physicalFamilies: [],
    calledJobsFor: () => [], machineLog: machines, myDepartments: ["Mechanical"], headDepartments: [], currentUser: { id: "u" },
    askableHandovers: [ho(31, 3), ho(32, 4)], handovers: [], isAwaitingRelease: () => false, machineHandover: () => null, startedAll: machines,
    myWorking: [machines[0]], deptTimerOf: () => ({ t: { isOverrun: true } }), stepForWorking: () => null, acceptOverdueIds: new Set(["3"]) });
  const acc = w.groups[0].rows.find((r) => r.key === "accept");
  assert.equal(acc.n, 2);
  assert.equal(acc.overdue, 1);
});

test("C3: a head without a department of his own — Late / Waiting to accept / On hold per department, never 0 machines", async () => {
  const w = headWatch({ machines, depts: ["Mechanical", "Electrical"], isLate, handoverOf });
  assert.deepEqual(w.late.map((x) => `${x.dept}:${x.mid}`), ["Mechanical:1"]);
  assert.deepEqual(w.toAccept.map((x) => `${x.dept}:${x.mid}:${x.overdue}`), ["Mechanical:3:true", "Mechanical:4:false"], "a hand-over belongs to the department that must accept");
  assert.deepEqual(w.held.map((x) => x.mid), [2]);
  assert.deepEqual(headWatchSummary(w), { total: 5, late: 1, acceptOverdue: 1, toAccept: 2 });
  assert.equal(summaryText(headWatchSummary(w)), "5 machines · 1 late · +1 accept overdue · 2 to accept");
  assert.equal(headWatch({ machines, depts: [] }).total, 0, "no headed department → nothing");
  assert.equal(headWatch({ machines: [{ id: 9, stage: "Mechanical", currentDepartment: "Mechanical" }], depts: ["Mechanical"], handoverOf: () => ({ toDepartment: "Mechanical", releaseRequired: true }), isParked: (h) => !!h.releaseRequired }).total, 0, "parked on the rack → in 'send from rack', not here");
  const { buildMyWorkToday } = await import("../src/modules/machine-tracker/mwtBuild.js");
  const d = buildMyWorkToday({ staffMode: true, isProdHead: true, isDeptHead: true, hasDepartments: false, canDo: () => false, physicalFamilies: [],
    calledJobsFor: () => [], machineLog: machines, myDepartments: [], headDepartments: ["Mechanical", "Electrical"], currentUser: { id: "u_ph" },
    pendingHandoverItems: [], startedAll: machines, machineHandover: () => null, isAwaitingRelease: () => false, canReleaseFromRack: false, headWatch: w });
  assert.equal(d.groups.length, 1);
  assert.equal(d.groups[0].dept, "Mechanical");
  assert.deepEqual(d.groups[0].rows.map((r) => `${r.key}:${r.n}`), ["headLate:1", "headAccept:2", "headHeld:1"]);
  assert.equal(d.groups[0].rows.find((r) => r.key === "headAccept").overdue, 1);
  assert.ok(d.groups[0].rows.every((r) => r.target.includes(`[data-staff-section='${HEAD_SECTION}']`)), "each row lands on a card in his section");
  assert.match(MP, /depts=\{headW \? headDepartments : myDepartments\} summary=\{ownSummaryOne\}/, "his panel names his departments, not '0 machines'");
  assert.match(MP, /<Section title=\{HEAD_SECTION\} count=\{list\.length\}/);
});

test("C4: Trial → Ready blocked by an open job — disabled finish, the reason and Show job; the rule is unchanged", () => {
  const trial = { id: 10, stage: "Trial", currentDepartment: "Trial" };
  const items = [{ id: 1, machineId: 10, status: "open", kind: "fault", assignedDepartment: "Mechanical", description: "Belt guard rattles" }];
  assert.deepEqual(readyBlockNote({ machine: trial, nextDept: "Ready", pendingItems: items }), { text: "Waiting for Mechanical: Belt guard rattles", n: 1 });
  assert.equal(readyBlockNote({ machine: trial, nextDept: "Ready", pendingItems: [] }), null);
  assert.equal(readyBlockNote({ machine: { ...trial, stage: "Electrical", currentDepartment: "Electrical" }, nextDept: "Trial", pendingItems: items }), null, "only Trial → Ready is gated (jobs never gate other moves)");
  assert.match(readyBlockNote({ machine: trial, nextDept: "Ready", pendingItems: [...items, { ...items[0], id: 2 }] }).text, /\(\+1 more\)$/);
  // the top card's secondary Finish → Ready is disabled with the reason
  const ctx = { canFinish: true, next: () => "Ready", readyBlock: () => "Waiting for Mechanical: Belt guard rattles", jobsOf: () => [] };
  const fin = topActionsFor({ m: trial, step: { kind: "checklist" }, ctx }).find((a) => a.key === "finish");
  assert.equal(fin.blocked, "Waiting for Mechanical: Belt guard rattles");
  assert.equal(topActionsFor({ m: trial, step: null, ctx: { ...ctx, readyBlock: () => null } }).find((a) => a.key === "finish").blocked, undefined);
  // the page and the primary button
  assert.match(MP, /const stepForWorking = \(m\) => withReadyBlock\(nextStepFor\(/);
  assert.match(MP, /openJobs: \(\) => setJobsSheet\(m\.id\)/, "Show job opens the existing Pending jobs sheet");
  const mw = read("src/modules/machine-tracker/MyWork.jsx");
  assert.match(mw, /if \(step\.blocked\) return \(/);
  assert.match(mw, /data-ready-blocked="1" disabled/);
  const rb = read("src/modules/machine-tracker/ReadyBlocked.jsx");
  assert.match(rb, /data-ready-block-open=\{mid\}/);
  assert.match(rb, /minHeight: 44/);
  assert.doesNotMatch(read("src/modules/machine-tracker/readyBlockView.js") + rb, /resolvePending|onResolve|status: "resolved"/, "never closes a job");
});

test("M2: an empty search says what was searched, with Clear search", () => {
  assert.match(MP, /\{`No machines match '\$\{searchQ\.trim\(\)\}'`\}/);
  assert.match(MP, /data-mt-search-clear onClick=\{\(\) => setSearchQ\(""\)\}/);
  assert.match(MP, /tabList\.length === 0 && !searchText && \(/, "'No machines yet / Go to Outward' only when nothing is searched");
});

test("M8: no window.confirm / alert() — in-page confirm and messages", () => {
  for (const f of ["src/modules/machine-tracker/TrialGroupControls.jsx", "src/modules/machine-tracker/parts.jsx", "src/modules/trial-certificate/TrialCertificateSheet.jsx"]) {
    const s = read(f).replace(/\/\/[^\n]*/g, "");
    assert.doesNotMatch(s, /window\.confirm|\bconfirm\(|\balert\(/, f);
  }
  const tg = read("src/modules/machine-tracker/TrialGroupControls.jsx");
  assert.match(tg, /data-unjoin-ask/);
  assert.match(tg, />Keep joined</);
  assert.match(tg, /data-trial-unjoin=\{machine\.id\} disabled=\{busy\} onClick=\{askLeave\}/);
});

test("m1: no text under 12 px in the boarding pass and Pending jobs sheet CSS", () => {
  for (const f of ["src/modules/machine-tracker/boardingPass.css", "src/modules/pending-jobs/jobChecklist.css"]) {
    const small = [...read(f).matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1])).filter((n) => n < 12);
    assert.deepEqual(small, [], f);
  }
});

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const a = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
const ratio = (f, b) => { const [x, y] = [lum(f), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tint = (h, a) => hex(h).map((v) => Math.round(v * a + 255 * (1 - a)));

test("m3: stage chip words and the checklist ✕ meet WCAG AA, same colour family", async () => {
  const { STAGE_COLORS } = await import("../src/shared/machineStages.js");
  for (const [stage, base] of Object.entries(STAGE_COLORS)) {
    const fg = STAGE_CHIP_TEXT[stage];
    assert.ok(fg, stage);
    const r = ratio(hex(fg), tint(base, 0x18 / 255));   // the chip background: stage colour + "18" over white
    assert.ok(r >= 4.5, `${stage} ${fg} on its tint: ${r.toFixed(2)}:1`);
  }
  assert.ok(ratio(hex(STAGE_CHIP_TEXT.Ready), tint(STAGE_COLORS.Ready, 0x18 / 255)) >= 4.5, "Ready chip (was 2.10:1)");
  assert.match(MP, /color: stageChipText\(dispStage, stageColor\)/);
  const ck = /\.ck-no\{[^}]*color:(#[0-9a-f]{6});/.exec(read("src/index.css"));
  assert.ok(ck && ratio(hex(ck[1]), [255, 255, 255]) >= 4.5, `checklist ✕ ${ck && ck[1]} (was #94a3b8, 2.56:1)`);
});
