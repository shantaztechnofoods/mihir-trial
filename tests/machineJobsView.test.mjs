// tests/machineJobsView.test.mjs — the machine's Pending jobs sheet, the ON HOLD
// banner, the checklist remarks that travel with a machine and the Part received
// rules (owner 2026-12-14 11:54 / 11:57). Pure helpers + source guards.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  machineJobsView, machineRemarks, holdInfo, holdText, partStatus, isChecklistJob, checklistJobLabel,
  receiveRequirement, receiveMissing,
} from "../src/modules/machine-tracker/machineJobsView.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const machine = { id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Electrical", currentDepartment: "Electrical", history: [] };
const users = [{ id: "u1", fullName: "Ravi Kumar" }];
const items = [
  { id: 1, machineId: 7, description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, receivedQty: 0, status: "open", kind: "owed", assignedDepartment: "Stores", raisedInDepartment: "Stores", raisedAt: "2026-12-10T10:00:00Z", receipts: [] },
  { id: 2, machineId: 7, description: "Cover plate", itemName: "Cover plate", qty: 10, receivedQty: 4, status: "open", kind: "owed", critical: true, assignedDepartment: "Stores", raisedAt: "2026-12-11T10:00:00Z", receipts: [{ id: 9, qtyReceived: 4, verification: { serials: ["CP-1"] } }] },
  { id: 3, machineId: 7, description: "Bolt", itemName: "Bolt", qty: 5, receivedQty: 5, receivedAt: "2026-12-12T10:00:00Z", status: "resolved", kind: "owed", assignedDepartment: "Stores", raisedAt: "2026-12-09T10:00:00Z", receipts: [] },
  { id: 4, machineId: 7, description: "Checklist not completed (Before Transfer): Tighten frame bolts · Must do", reason: "need longer bolts", status: "open", kind: "owed", assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", raisedInHandoverId: 50, raisedAt: "2026-12-12T11:00:00Z" },
  { id: 5, machineId: 7, description: "Belt guard rattles", status: "open", kind: "fault", assignedDepartment: "Mechanical", raisedInDepartment: "Trial", raisedAt: "2026-12-13T09:00:00Z" },
  { id: 6, machineId: 7, description: "Wire the panel lamp", reason: "lamp not available", status: "open", kind: "owed", assignedDepartment: "Electrical", raisedInDepartment: "Electrical", raisedAt: "2026-12-13T10:00:00Z" },
  { id: 8, machineId: 99, description: "other machine", itemName: "X", qty: 1, status: "open", kind: "owed" },
];
const responses = [
  { id: 70, machineId: 7, handoverId: 50, department: "Mechanical", stage: "before_dispatch", submittedAt: "2026-12-12T11:00:00Z",
    answers: [{ label: "Tighten frame bolts", checked: false, remark: "need longer bolts", required: true }, { label: "Paint touch-up", checked: false, remark: "paint short" }, { label: "Oil level", checked: true }] },
];

test("parts side: every part job of THIS machine with owed / partly received / received · fitted", () => {
  const v = machineJobsView({ machine, items, checklistResponses: responses, users });
  assert.deepEqual(v.parts.map((x) => x.job.id).sort(), [1, 2, 3]);
  const st = Object.fromEntries(v.parts.map((x) => [x.job.id, x.status.key]));
  assert.deepEqual(st, { 1: "owed", 2: "partial", 3: "fitted" });
  assert.equal(partStatus(items[1]).label, "Partly received · 4 of 10");
  assert.equal(partStatus(items[2]).label, "Received · fitted");
  assert.equal(v.openParts, 2);
  assert.equal(v.parts[v.parts.length - 1].job.id, 3, "done parts sort after open ones");
});

test("department side: remarks under the sender, issues under the called department, owed work, hold on the current department", () => {
  const held = { ...machine, holdActive: true, holdReason: "Customer to confirm voltage", holdBy: "u1", holdAt: "2026-12-14T06:00:00Z" };
  const v = machineJobsView({ machine: held, items, checklistResponses: responses, users });
  const by = Object.fromEntries(v.departments.map((g) => [g.department, g]));
  assert.deepEqual(v.departments.map((g) => g.department), ["Mechanical", "Electrical"], "line order");
  assert.deepEqual(by.Mechanical.remarks.map((r) => `${r.label}|${r.remark}`).sort(), ["Paint touch-up|paint short", "Tighten frame bolts|need longer bolts"]);
  assert.equal(by.Mechanical.remarks.length, 2, "the job and the saved checklist are one remark, the other unticked point is the second");
  assert.deepEqual(by.Mechanical.issues.map((r) => r.job.id), [5]);
  assert.deepEqual(by.Electrical.owed.map((r) => r.job.id), [6]);
  assert.equal(by.Electrical.hold.department, "Electrical");
  assert.equal(by.Electrical.hold.byName, "Ravi Kumar");
  assert.equal(holdText(v.hold), "ON HOLD · Electrical · Customer to confirm voltage · by Ravi Kumar");
});

test("checklist jobs are recognised and labelled without the prefix or 'Must do'", () => {
  assert.equal(isChecklistJob(items[3]), true);
  assert.equal(isChecklistJob(items[4]), false);
  assert.equal(checklistJobLabel(items[3]), "Tighten frame bolts");
});

test("remarks travel: the Accept screen reads them from the saved checklist even when the jobs are not visible", () => {
  const onlyChecklist = machineRemarks({ machine, items: [], checklistResponses: responses, handoverId: 50 });
  assert.deepEqual(onlyChecklist.map((r) => r.label).sort(), ["Paint touch-up", "Tighten frame bolts"]);
  assert.ok(onlyChecklist.every((r) => r.open && r.department === "Mechanical"));
  assert.deepEqual(machineRemarks({ machine, items: [], checklistResponses: responses, handoverId: 51 }), [], "another hand-over: nothing");
});

test("hold: department falls back to stage (BOM Issued = Assembly); name falls back to the history line", () => {
  assert.equal(holdInfo({ ...machine, holdActive: false }), null);
  const h = holdInfo({ id: 1, stage: "BOM Issued", holdActive: true, holdReason: "x", holdBy: "zz", history: [{ kind: "hold", note: "Put ON HOLD by Asha: x" }] }, users);
  assert.equal(h.department, "Assembly");
  assert.equal(h.byName, "Asha");
});

test("Part received: critical needs a serial (even a checkbox-type item), normal needs OK; both need who + signature", () => {
  const crit = receiveRequirement({ inv: { isCritical: true, outwardInputType: "checkbox" }, job: {} });
  assert.deepEqual([crit.critical, crit.needsSerial, crit.needsOk], [true, true, false]);
  assert.equal(receiveRequirement({ inv: null, job: { critical: true } }).needsSerial, true, "a job marked critical by hand");
  const norm = receiveRequirement({ inv: { isCritical: false }, job: {} });
  assert.deepEqual([norm.critical, norm.needsSerial, norm.needsOk], [false, false, true]);
  assert.equal(receiveMissing({ req: crit, serialsFilled: 1, serialsNeeded: 2, receiverName: "A", signatureSvg: "<svg/>" }), "serial");
  assert.equal(receiveMissing({ req: crit, serialsFilled: 2, serialsNeeded: 2, receiverName: "A", signatureSvg: "" }), "signature");
  assert.equal(receiveMissing({ req: norm, okTicked: false, receiverName: "A", signatureSvg: "<svg/>" }), "ok");
  assert.equal(receiveMissing({ req: norm, okTicked: true, receiverName: " ", signatureSvg: "<svg/>" }), "receiver");
  assert.equal(receiveMissing({ req: norm, okTicked: true, receiverName: "A", signatureSvg: "<svg/>" }), "");
});

test("the card: Pending jobs (N) replaces the 3D button; 3D stays on the staff photo badge; Dashboard untouched", () => {
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /<PendingJobsButton machine=\{machine\} count=\{machineOpenAll\.length\}/);
  assert.doesNotMatch(page, /<Machine3DButton machine=\{machine\} photoUrl=/, "no 3D text button on the production card");
  assert.match(page, /<Machine3DButton machine=\{m \|\| h\} photoUrl=\{url\}>/, "staff photo badge keeps 3D");
  assert.match(read("src/modules/machine-tracker/MachineJobsSheet.jsx"), /data-card-pending-view=\{machine\.id\}/);
});

test("bug: the detail's Pending jobs · history shows even before the first hand-over", () => {
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /if \(!hs\.length\) \{\s*return <><div[^>]*>No department has handed this machine on yet\.<\/div>\{jobsHistory\}<\/>;/);
});

test("Part received stores who received it and the signature in the existing verification field (no DB change)", () => {
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /const signed = \{ receivedByPerson: String\(receiverName \|\| ""\)\.trim\(\), signatureSvg: sigSvg/);
  assert.match(page, /const inputType = critical \? "serial" : "checkbox";/);
  assert.match(page, /<ReceiveSignBlock receiverName=\{receiverName\} sigSvg=\{sigSvg\}/);
  assert.match(read("src/modules/machine-tracker/MachineJobsSheet.jsx"), /data-receive-signature[\s\S]*<SignaturePad onSave=/);
  assert.doesNotMatch(read("src/modules/pending-jobs/handlers.js"), /verification: verification \|\| undefined/, "the audit row does not carry the signature drawing");
});
