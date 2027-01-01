// 2026-11-01 — department-wise staff experience on the Machine Tracker.
// Source-level assertions (same style as rackSlots.test.mjs): every non-admin
// works from the compact department dashboard, machine history and the full
// report stay admin-only, and rack release stays with Admin / Production Head.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { appSource, readSrc } from "./helpers/source.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const app  = appSource();
const mp   = app.slice(app.indexOf("function MachinePage("), app.indexOf("function MachinePage(") + 420000);

test("staffMode is derived from isAdminUser, and admins keep the full tracker", () => {
  assert.match(mp, /const isAdminUser = currentUser\?\.role === "super_admin" \|\| currentUser\?\.role === "Admin";/);
  assert.match(mp, /const staffMode\s*=\s*!isAdminUser;/);
  // the staff dashboard renders only in staffMode; the admin blocks only outside it
  // 2026-11-05 (fast tap): the board is the same block, now rendered through DeferredBoard
  assert.match(mp, /\{staffMode && <DeferredBoard stamp=\{boardStamp\} render=\{\(\) => \{/);
  assert.match(mp, /data-staff-dashboard/);
  // 2026-12-25 15:04 (owner "decision aap lo" on "every count in ONE place"): the summary boxes are the Factory line band's summary line.
  assert.match(mp, /const mtNavCards = staffMode \? \[\] : \[/, "summary-box nav is admin only");
  assert.match(mp, /nav=\{staffMode \? null : \{ cards: mtNavCards/, "summary-box nav is admin only");
  assert.match(mp, /\{!staffMode && mtTab === "pending" && \(\(\) => \{/, "factory Pending Jobs tab is admin only");
  // 2026-11-04 (fix/harden-2): each card renders inside its own SafeBoundary.
  // 2026-11-27 (perf/machine-tracker): the list is computed once (tabList, empty in staffMode) and drawn in slices.
  assert.match(mp, /const tabList = staffMode \? \[\] : listForTab\(\);/, "card list is empty for staff");
  assert.match(mp, /\{!staffMode && <DeferredBoard stamp=\{boardStamp\} urgent=\{\[stageMap, expanded, stageEditFor, cardRows\.shown, cardDetails, phoneWidth\]\} render=\{\(\) => \(\s*<div className="space-y-4">\s*\{tabList\.slice\(0, cardRows\.shown\)\.map\(\(machine\) => <MtCardTick key=\{machine\.id\} machineLog=\{machineLog\} pageNow=\{nowTick\} render=\{\(nowTick, acceptLateNow\) => \{/, "All Machines cards are admin only");
  // 2026-12-18 (MT phone speed, owner 11:04): each card's own minute tick; the same SafeBoundary is inside MtCardTick.
  assert.match(readSrc("src/modules/machine-tracker/MtCardTick.jsx"), /<SafeBoundary name="machine-card" label="this machine card" render=/, "every admin card still has its own error boundary");
  assert.match(mp, /\{!staffMode && \(\(\) => \{\s*const view = mtTab === "transfer"/, "screen header is admin only");
});

test("staff dashboard: department header, the four sections, and no-department message", () => {
  assert.match(mp, /Your department\$\{myDepartments\.length === 1 \? "" : "s"\}:/);
  for (const t of ["To accept", "In your department", "Pending jobs for your department", "Awaiting release from rack"]) {
    assert.ok(mp.includes(`title="${t}"`), `section ${t}`);
  }
  assert.ok(mp.includes("No department assigned yet — ask your admin"), "no-department message");
  assert.match(mp, /if \(!isProdHead && !hasDepartments\) \{/, "nothing else is shown without a department");
  // strict filter: my departments only; a rack-parked hand-over is not mine to accept
  assert.match(mp, /const toAccept\s*=\s*askableHandovers\.filter\(\(h\) => myDepartments\.includes\(h\.toDepartment\)\);/);
  assert.match(mp, /const askableHandovers\s*=\s*pendingHandovers\.filter\(\(h\) => !isAwaitingRelease\(h\)\);/);
  assert.match(mp, /const myWorking = startedAll\.filter\(\(m\) => m\.status !== "completed" && !m\.pendingHandoverId && inMyDept\(m\)\n    && !isSentAhead\(pendingHandoverOf\(m, handovers\), isAwaitingRelease\)\);/);
  // 2026-12-14 (owner 11:57): the same open-job + my-department rule, now shared (calledJobs.js), plus headed departments.
  assert.match(mp, /const myJobs\s*=\s*calledJobsFor\(\{ items: pendingHandoverItems, user: currentUser, departments: \[\.\.\.myDepartments, \.\.\.headDepartments\] \}\);/);
});

test("staff actions reuse the existing modals and are permission-gated; buttons are touch sized", () => {
  const sd = mp.slice(mp.indexOf("{staffMode && <DeferredBoard stamp={boardStamp} render={() => {"), mp.indexOf("data-staff-dashboard") + 27200);   // 2026-12-31 (owner 16:53 / 16:56): +1400 for the Sonu rack cards + rack badges + one card per joined set; 2026-12-31: +1400 for the department phone pieces (owner 11:32: tiles, card state, Remarks / Problems); 2026-12-23: +2600 for the Ready login's "Ready machines" list (MT audit M7); 2026-12-15: +500 for the "Only an admin can accept into Ready" note; 2026-12-17: +500 for the one Jobs row (owner 10:56, item 4); +800 for the department icons in the staff header / card lines (owner 16:26, premium item 1)
  assert.match(sd, /const canAccept\s*=\s*canAcceptHandover\(canDo\) && !!onAcceptHandover;/);
  assert.match(sd, /const canFinish\s*=\s*canFinishTransfer\(canDo\) && !!onFinishTransfer;/);
  assert.match(sd, /const canReport\s*=\s*!!onRaisePendingItem && canDo\("machines", "accept"\);/);
  assert.match(sd, /data-staff-accept=\{h\.id\}[\s\S]*?openAcceptModal\(h\)/);
  assert.match(sd, /data-staff-finish=\{m\.id\}[\s\S]*?openFinishModal\(m\)/);
  assert.match(sd, /data-staff-during=\{m\.id\}[\s\S]*?openDuringWorkModal\(m\)/);
  assert.match(sd, /data-staff-issue=\{m\.id\}[\s\S]*?setRaiseModal\(\{ machine: m \}\)/);
  assert.match(sd, /data-staff-jobs=\{m\.id\} onClick=\{\(\) => setJobsDrawer\(m\.id\)\}/);
  assert.match(sd, /setJobAction\(\{ item: p, action: "receive"/);
  assert.match(sd, /setJobAction\(\{ item: p, action: "complete"/);
  assert.match(sd, /const btn = "min-h-\[48px\][^"]*text-\[15px\]/, "action buttons ≥ 44px tall, ≥ 14px label");
  // nothing admin-only leaks into the staff layout
  for (const s of ["setPullBack(", "setReportMachineId(", "handleStageUpdate(", "summarizeMachineRatings(", "deptRatings"]) {
    assert.ok(!sd.includes(s), `${s} must not be in the staff dashboard`);
  }
});

test("machine history and the full report are admin-only (by default — Report Master decides since 2026-11-24)", async () => {
  assert.match(mp, /\{isComplete && canOpenRep\("company"\) && \(\s*<button type="button" data-card-report=\{machine\.id\} onClick=\{\(\) => setReportMachineId\(machine\.id\)\}/);
  assert.match(mp, /\{canOpenRep\("company"\) && <button type="button" data-history-report=\{machine\.id\} onClick=\{\(\) => setReportMachineId\(machine\.id\)\}/);
  const { canOpenReport, resolveReportMaster } = await import("../src/modules/reports/reportMaster.js");
  const m = resolveReportMaster({});
  assert.equal(canOpenReport(m, "company", "super_admin"), true);
  assert.equal(canOpenReport(m, "company", "Admin"), true);
  for (const r of ["dept_staff", "Production", "Store Manager", "no_access", undefined]) assert.equal(canOpenReport(m, "company", r), false, String(r));
});

test("Report Center: Machine journey tab is admin-gated", () => {
  const rc = app.slice(app.indexOf("function ReportCenterPage("), app.indexOf("function ReportCenterPage(") + 60000);
  assert.match(rc, /currentUser = null,/);
  assert.match(rc, /const isAdminUser = currentUser\?\.role === "super_admin" \|\| currentUser\?\.role === "Admin";/);
  assert.match(rc, /useState\(isAdminUser \? "machine" : "factory"\)/);
  assert.match(rc, /\]\.filter\(\(t\) => t\.id !== "machine" \|\| isAdminUser\);/);
  assert.match(rc, /\{tab === "machine" && isAdminUser && \(\(\) => \{/);
  assert.match(app, /<ReportCenterPage[\s\S]*?currentUser=\{currentUser\} \/>,/);
});

test("rack release stays gated by canDo('machines','release') || isAdminUser", () => {
  assert.match(mp, /const canReleaseFromRack = canDo\("machines", "release"\) \|\| isAdminUser;/);
  assert.match(mp, /const faceCanSend\s*=\s*!!faceHo && \(canDo\("machines", "release"\) \|\| isAdminUser\) && !!onReleaseHandover;/);
  assert.match(mp, /const canSendFromRack = canDo\("machines", "release"\) \|\| isAdminUser;/);
  assert.match(mp, /\{canReleaseFromRack && onReleaseHandover && \(\s*<button type="button" data-staff-release=\{h\.id\}/);
  // the staff card opens the rack panel; the release call itself stays in the Rack View only
  assert.match(mp, /data-staff-release=\{h\.id\}[\s\S]*?if \(m\.rackSlot\) \{ setRackPanel\(m\.rackSlot\); return; \}/);
  // the rack view in staffMode: Production Head + (2026-11-04, owner) the Assembly
  // floor login, who starts assembly there; Pull Back stays admin
  // 2026-12-31 (owner 10:16 + 10:25, rule 44): + the store desk (may issue a BOM, no department, no accept / finish): Fill Rack there; Send / Remove keep their own gates
  // 2026-11-27 (perf): the rack view joins on the first idle moment (idleReady), same gate otherwise
  assert.match(mp, /\{idleReady && \(staffMode \? \(isProdHead \|\| isAssemblyFloor \|\| isStoreDesk \|\| rackOnlyView\) : mtTab === "production"\) && \(/);
  assert.match(mp, /const canStartAsm = canStartAssembly\(canDo, myDepartments\);/);
  assert.match(mp, /const isAssemblyFloor = staffMode && !isProdHead && canStartAsm;/);
  // Assemble on a set rack unit uses the same gate; Fill / Send / Remove keep their own
  assert.match(mp, /const assembleOk = \(sl\.status === "set" && pend\.length === 0 && crate\.state !== "pending" && canStartAsm\)/);
  assert.match(mp, /const perm = canDo\("outward", "bom"\) && !!onFillRack;/);
  assert.match(mp, /const canRemove = sl\.status === "set" && !!m && canDo\("outward", "delete"\) && !!onRemoveRackMachine;/);
  assert.match(mp, /\{isAdminUser && onPullBackHandover && \(/);
});

test("staff My Dashboard (2026-11-03): button in the staff layout, read-only panel scoped to my departments", () => {
  const sd = mp.slice(mp.indexOf("{staffMode && <DeferredBoard stamp={boardStamp} render={() => {"), mp.indexOf("data-staff-dashboard") + 20000);
  assert.match(sd, /\{!isProdHead && hasDepartments && \(\s*<button type="button" data-my-dashboard-open onClick=\{\(\) => setMyDashOpen\(true\)\}/);
  assert.match(mp, /\{staffMode && !isProdHead && hasDepartments && myDashOpen && \(\s*<StaffMyDashboard departments=\{myDepartments\}/);
  const dash = readSrc("src/modules/machine-tracker/StaffMyDashboard.jsx");
  assert.ok(dash.length > 0, "StaffMyDashboard is defined");
  assert.match(dash, /mine\.has\(r\.department\)/, "stars: my departments only");
  assert.match(dash, /mine\.has\(h\.fromDepartment\)/, "finished machines: my departments only");
  assert.match(dash, /h\.status !== "cancelled"/, "a pulled-back hand-over is not a finish");
  // read-only: no handler, store call or audit write in the panel
  for (const s of ["onAcceptHandover", "onFinishTransfer", "logAudit(", "createRating(", "overrideRating(", "setDeptRatings", "localStorage"]) {
    assert.ok(!dash.includes(s), `${s} must not be in My Dashboard`);
  }
  assert.match(dash, /data-my-dashboard-close[\s\S]{0,200}min-w-\[52px\] min-h-\[52px\]/, "big close button");
});
