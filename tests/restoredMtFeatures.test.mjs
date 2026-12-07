// Machine Tracker features restored on the owner's yes (2026-12-07 17:29:
// "the features that were removed to make it look nice should be brought back,
// in Trial and Live"; and "yes" to Ready being blocked while jobs are pending).
// One block per restored item. Every test here fails on main before the restore
// (the helpers / markup did not exist or said the opposite) and passes after it.
import test from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import * as R from "../src/modules/machine-tracker/restoredRules.js";
import * as TC from "../src/modules/trial-certificate/certRules.js";
import { CHECKLIST_STAGES } from "../src/modules/bom/bomDurations.js";
import * as RC from "../src/modules/reports/reportCenterLogic.js";

const page = readSrc("src/modules/machine-tracker/MachinePage.jsx");
const handlers = readSrc("src/modules/machine-tracker/handlers.js");
const picker = readSrc("src/modules/machine-tracker/FinishTeamPicker.jsx");

// ── Item 1 — c118611 / PR #43: no READY while a pending / owed job is open ──
test("item 1: an open pending or owed job blocks READY and the message lists every open job", () => {
  const jobs = [
    { id: 1, machineId: 7, status: "open", kind: "owed", itemName: "Cover plate", qty: 10, assignedDepartment: "Mechanical" },
    { id: 2, machineId: 7, status: "open", kind: "fault", description: "Belt guard rattles", assignedDepartment: "Trial" },
    { id: 3, machineId: 7, status: "resolved", kind: "owed", itemName: "Gearbox", assignedDepartment: "Stores" },
    { id: 4, machineId: 8, status: "open", kind: "owed", itemName: "Other machine part" },
  ];
  const msg = R.readyBlockedError(jobs, 7);
  assert.match(msg, /^Cannot be Ready — 2 pending jobs still open: /);
  assert.match(msg, /Cover plate × 10 \(Mechanical\)/);
  assert.match(msg, /Belt guard rattles \(Trial\)/);
  assert.doesNotMatch(msg, /Gearbox|Other machine part/, "closed jobs and other machines do not count");
  assert.equal(R.readyBlockedError(jobs.filter((j) => j.id !== 1 && j.id !== 2), 7), null);
  assert.equal(R.readyBlockedError([], "7"), null);
});
test("item 1: every path to Ready asks the gate (Finish → Ready, Accept into Ready, the card button)", () => {
  assert.match(handlers, /const blocked = readyBlockedError\(pendingHandoverItems, machineId\);\n\s*if \(blocked\) return \{ success: false, error: blocked \};/);
  assert.match(handlers, /readyBlockedError\(pendingHandoverItems, handover\.machineId\)/);
  assert.match(page, /const readyBlock = readyBlockedError\(pendingHandoverItems, machine\.id\);\n\s*if \(readyBlock\) \{ showToast\("Cannot be Ready", readyBlock, "urgent"\); setJobsDrawer\(machine\.id\); return; \}/);
});

// Watcher fix (2026-12-07): a part received in full by a Stores-only user keeps
// status "open" (the resolve step needs Finish & Transfer), but it is done —
// pendingItemIsOpen says so — and must never keep the machine from Ready.
test("item 1: a fully received part whose status is still 'open' does not block READY", () => {
  const received = { id: 5, machineId: 7, status: "open", kind: "owed", itemName: "Gearbox", qty: 2, receivedQty: 2, receivedAt: "2026-12-07T10:00:00Z", assignedDepartment: "Stores" };
  assert.equal(R.readyBlockedError([received], 7), null);
  assert.deepEqual(R.openJobsBlockingReady([received], 7), []);
  // a partly received part (no receivedAt yet) still blocks
  const partial = { ...received, id: 6, receivedQty: 1, receivedAt: null };
  assert.match(R.readyBlockedError([received, partial], 7), /^Cannot be Ready — 1 pending job still open: Gearbox × 2 \(Stores\)/);
  // a WORK job with status open still blocks even if it carries a receivedAt (only parts are done on receipt)
  const work = { id: 8, machineId: 7, status: "open", kind: "fault", description: "Fix guard", receivedAt: "2026-12-07T10:00:00Z", assignedDepartment: "Trial" };
  assert.match(R.readyBlockedError([work], 7), /Fix guard \(Trial\)/);
});

// ── Items 2 + 3 — 3ff54f7 / PR #58 and be7af20 / PR #52 ──────────────────────
test("items 2 + 3: Finish & Transfer needs workers, a Main Employee among them, and the Main Employee's signature", () => {
  const base = { workedBy: ["u1", "emp:e1"], mainEmployeeId: "u1", mainSigSvg: "<svg/>", fromDepartment: "Mechanical" };
  assert.equal(R.finishTeamProblem(base), null);
  assert.equal(R.finishTeamProblem({ ...base, workedBy: [] }).title, "Workers required");
  assert.equal(R.finishTeamProblem({ ...base, workedBy: [] }).message, "Pick at least one worker from Mechanical.");
  assert.equal(R.finishTeamProblem({ ...base, mainEmployeeId: null }).title, "Main Employee required");
  assert.equal(R.finishTeamProblem({ ...base, mainEmployeeId: "u9" }).title, "Main Employee required");
  const noSig = R.finishTeamProblem({ ...base, mainSigSvg: null });
  assert.equal(noSig.title, "Signature required");
  assert.equal(noSig.field, "[data-finish-sign]");
  assert.equal(R.finishTeamProblem({ ...base, mainSigSvg: "   " }).title, "Signature required");
  // a Settings employee without a login may be Main (2026-10-31)
  assert.equal(R.finishTeamProblem({ ...base, mainEmployeeId: "emp:e1" }), null);
});
test("item 3: Acting Main Employee — admin only, and must be the Main Employee who signs", () => {
  const base = { workedBy: ["u1", "u5"], mainEmployeeId: "u5", mainSigSvg: "<svg/>", actingMainId: "u5" };
  assert.equal(R.finishTeamProblem({ ...base, isAdmin: true }), null);
  assert.equal(R.finishTeamProblem({ ...base, isAdmin: false }).title, "Acting Main Employee");
  assert.equal(R.finishTeamProblem({ ...base, isAdmin: true, mainEmployeeId: "u1" }).title, "Acting Main Employee");
  assert.match(handlers, /Only an admin can assign an Acting Main Employee\./, "the handler still refuses it too");
  assert.match(handlers, /type: "acting_main_assigned"/, "and audits it");
});
test("item 3: the hand-over records only login ids in worked_by, every name in the snapshot, emp: Main as a ref", () => {
  const allUsers = [{ id: "u1", fullName: "Jayesh", username: "jayesh" }, { id: "u5", fullName: "Admin Five" }];
  const employeeMembers = [{ id: "e1", name: "Mitul" }];
  const p = R.finishTeamPayload({ workedBy: ["emp:e1", "u1"], mainEmployeeId: "emp:e1", allUsers, employeeMembers });
  assert.deepEqual(p.workedBy, ["u1"]);
  assert.equal(p.mainEmployeeId, null, "no uuid for a non-login Main Employee");
  assert.equal(p.mainEmployeeRef, "emp:e1");
  assert.equal(p.mainEmployeeName, "Mitul");
  assert.deepEqual(p.workedBySnapshot.map((w) => [w.id, w.type, w.main || false]), [["emp:e1", "emp", true], ["u1", "auth", false]]);
  const a = R.finishTeamPayload({ workedBy: ["u1", "u5"], mainEmployeeId: "u5", actingMainId: "u5", allUsers, currentUser: { id: "adm", fullName: "Boss" } });
  assert.equal(a.mainEmployeeId, "u5");
  assert.equal(a.mainEmployeeName, "Admin Five");
  assert.deepEqual(a.workedBySnapshot.find((w) => w.id === "u5"), { id: "u5", type: "auth", fullName: "Admin Five", username: null, main: true, acting: true, actingAssignedBy: "adm", actingAssignedByName: "Boss" });
  // DB check handover_main_in_worked: a login Main Employee is inside worked_by
  assert.ok(a.workedBy.includes(a.mainEmployeeId));
});
test("item 3: crew memory — remembered after a send, the acting Main Employee never is", () => {
  assert.deepEqual(R.finishCrewToRemember({ workedBy: ["u1", "u2"], mainEmployeeId: "u1" }), { members: ["u1", "u2"], mainId: "u1" });
  assert.deepEqual(R.finishCrewToRemember({ workedBy: ["u1", "u5"], mainEmployeeId: "u5", actingMainId: "u5" }), { members: ["u1"], mainId: null });
  assert.match(page, /const recalled = readTeamMemory\("finish", fromDepartment\);/);
  assert.match(page, /workedBy: recalledTeam, mainEmployeeId: pickRememberedMain\(recalledTeam, recalled\.mainId\), mainSigSvg: null/);
  assert.match(page, /const crew = finishCrewToRemember\(finishModal\); writeTeamMemory\("finish", fromDepartment, crew\.members, crew\.mainId\);/);
});
test("items 2 + 3: the Finish & Transfer popup renders the picker, the Acting Main block and the signature pad", () => {
  assert.match(page, /<FinishTeamPicker finishModal=\{finishModal\} setFinishModal=\{setFinishModal\} fromDepartment=\{fromDepartment\}/);
  assert.match(page, /if \(teamProblem\) \{ flagField\(teamProblem\.field\); return; \}/);
  assert.match(page, /mainEmployeeSignatureSvg: finishModal\.mainSigSvg,/);
  assert.match(page, /actingMainEmployeeId: finishModal\.actingMainId \|\| null,/);
  for (const s of ["data-team-picker", "data-main-select", "data-worker-chips", "Main / Responsible Employee", "Working employees",
    "Admin: assign an Acting Main Employee…", "Regular Main Employee unavailable?", "Main Employee signature", "<SignaturePad light", "data-finish-sign"]) {
    assert.ok(picker.includes(s), `picker has ${s}`);
  }
});

// ── Item 4 — f22a7f6 / PR #35: Trial By name + signature required ────────────
test("item 4: the Trial By name and signature are required again (Standard and SRM)", () => {
  assert.deepEqual(TC.tcSignOffMissing({}), ["Trial By name", "Trial By signature"]);
  assert.deepEqual(TC.tcSignOffMissing({ trialByName: "  ", trialBySignature: "<svg/>" }), ["Trial By name"]);
  assert.deepEqual(TC.tcSignOffMissing({ trialByName: "Nitin", trialBySignature: "" }), ["Trial By signature"]);
  assert.deepEqual(TC.tcSignOffMissing({ form: "srm", trialByName: "Nitin", trialBySignature: "<svg/>" }), []);
  const modal = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(modal, /const missing = tcSignOffMissing\(cert\);/, "one rule for both forms");
  assert.match(modal, /disabled=\{busy \|\| !confirmed \|\| !!reasonBlock \|\| missing\.length > 0\}/);
  assert.match(modal, /setFormError\(`Complete before confirming: \$\{missing\.join\(", "\)\}\.`\);/);
});

// ── Item 6 — 4c50208: "During Work" stage in the BOM checklist builder ───────
test("item 6: the BOM checklist builder offers During Work again", () => {
  assert.deepEqual(CHECKLIST_STAGES.map((s) => s.key), ["before_dispatch", "before_receive", "during_work"]);
  assert.equal(CHECKLIST_STAGES.find((s) => s.key === "during_work").short, "During Work");
  const panel = readSrc("src/modules/bom/BomChecklistsPanel.jsx");
  assert.match(panel, /\{ key: "during_work",\s+label: "During work",\s+where: "Workers see this list in During-Work Checks\." \}/);
  // the runtime that answers it was never removed
  assert.match(page, /pickTemplate\(checklistTemplates, machine\.bomKey, dept, "during_work"\)/);
});

// ── Item 7 — 1af05ee / PR #51: staff see history, reports and Rack View ──────
test("item 7: staff can open the full tracker (history, reports, Rack View) and the Machine journey report", () => {
  for (const role of ["Production", "Store Manager", "Production Head", "dept_staff"]) {
    assert.equal(RC.canOpenReportTab("machine", { role }), true, `${role} opens Machine journey`);
  }
  assert.equal(RC.canOpenReportTab("machine", { role: "no_access" }), false);
  assert.match(page, /const staffMode\s*=\s*!isAdminUser && !staffFullView;/);
  assert.match(page, /\{!isAdminUser && <StaffViewSwitch full=\{staffFullView\} onChange=\{setStaffFullView\} \/>\}/);
  const sw = readSrc("src/modules/machine-tracker/StaffViewSwitch.jsx");
  assert.match(sw, /Full tracker/);
  assert.match(sw, /My dashboard/);
  // the history button lives on the full-tracker cards
  assert.match(page, /\{isExpanded \? "Hide" : "History"\}/);
});

// ── Item 14 — be7af20 / 95abbc2: serial of a manual critical part required ───
test("item 14: a manually raised critical part needs its serial numbers at Part received again", () => {
  assert.equal(R.manualCriticalNeedsSerial({ critical: true, criticalChecks: { mode: "serial", points: [] } }, null), true);
  assert.equal(R.manualCriticalNeedsSerial({ critical: true, criticalChecks: { mode: "both", points: [] } }, null), true);
  assert.equal(R.manualCriticalNeedsSerial({ critical: true }, null), true, "no mode recorded = Both (the default)");
  assert.equal(R.manualCriticalNeedsSerial({ critical: true, criticalChecks: { mode: "checks", points: [] } }, null), false);
  assert.equal(R.manualCriticalNeedsSerial({ critical: false }, null), false);
  assert.equal(R.manualCriticalNeedsSerial({ critical: true, itemCode: "GBX" }, { isCritical: true, outwardInputType: "checkbox" }), false, "the Item Master rule wins");
  assert.match(page, /if \(\(critical && inputType === "serial"\) \|\| manualSerial\) \{/);
  assert.match(page, /data-receive-serials-manual=\{manualSerial \? "required" : "optional"\}/);
});
