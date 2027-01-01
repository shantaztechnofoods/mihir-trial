// tests/mtDesk.test.mjs — Production Head "Operate any department" desk + who called / completed each job + Dispatched at the top
// (owner 2027-01-01 18:37 "production head me rack view sab me he vesa hi hona chahie or jo bhi jaga missing he kuch info ya kuch
// bhi vo correct karo", 18:39 who called / who completed each job + full Machine Tracker authority for the Production Head,
// 18:41 "dispatch hue machine kaha show honge", 18:54 "dispatched k button ki placement upar rakhho jisme me dekh saku ki kitne
// machine dispatched hua he"). Guards: the desk lists come only from the page's own lists (same counts); every job row names the
// person + department + time who called it and who completed it; the Machine Tracker page only ADDS props and loads the desk,
// the Issue Detail popup and the Dispatched button through their own on-demand chunks (size budget); the bottom Dispatched
// section stays and opens on the event.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deskRows, deskCounts, deskJobs, deskDispatched, DESK_DEPTS } from "../src/modules/machine-tracker/mtDesk.js";
import { jobRaisedLine, jobDoneLine, jobWhoLines } from "../src/modules/machine-tracker/jobWho.js";

const users = [{ id: "u1", fullName: "Ravi Kumar" }, { id: "u2", username: "suresh" }];
const T = "2027-01-01T05:10:00Z";   // 10:40 IST
const m1 = { id: 1, bomKey: "M-10", serialNo: "S1", currentDepartment: "Mechanical", status: "active", departmentEnteredAt: T };
const m2 = { id: 2, bomKey: "R-10", serialNo: "S2", currentDepartment: "Mechanical", status: "active", pendingHandoverId: 9 };
const m3 = { id: 3, bomKey: "M-20", serialNo: "S3", currentDepartment: "Assembly", status: "active", holdActive: true, holdReason: "No motor" };
const m4 = { id: 4, bomKey: "M-10", serialNo: "S4", currentDepartment: "Assembly", status: "active", pendingHandoverId: 11 };
const m5 = { id: 5, bomKey: "R-20", serialNo: "S5", currentDepartment: "Ready", status: "completed" };
const m6 = { id: 6, bomKey: "R-20", serialNo: "S6", currentDepartment: "Ready", status: "completed", dispatch: { gatePassNo: "GP-7", customer: "Shree Foods", vehicleNo: "GJ01AB1234", dispatchedAt: T } };
const hos = { 2: { id: 9, machineId: 2, status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical" }, 4: { id: 11, machineId: 4, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", releaseRequired: true } };
const machineHandover = (m) => hos[m.id] || null;
const deptOf = (m) => (m.id === 2 ? "Electrical" : m.currentDepartment);   // rule 53: the receiver owns a sent machine
const isDispatched = (m) => !!(m.dispatch && m.dispatch.gatePassNo);
const input = { active: [m1, m2, m3, m4], completed: [m5, m6], onRackMachines: [m4], machineHandover, deptOf, isDispatched,
  pendingItems: [{ id: 50, machineId: 1, status: "open", kind: "fault", description: "Belt loose", raisedBy: "u1", raisedInDepartment: "Assembly", assignedDepartment: "Mechanical", raisedAt: T }] };

test("desk: every department from the page's own lists — owner department, rack, Ready without dispatched", () => {
  assert.deepEqual(DESK_DEPTS, ["Rack", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"]);
  const c = deskCounts(input);
  assert.deepEqual(c, { Rack: 1, Assembly: 1, Mechanical: 1, Electrical: 1, Trial: 0, Ready: 1 });
  assert.equal(deskRows({ ...input, dept: "Electrical" })[0].state, "accept", "a machine sent to Electrical waits in Electrical's To accept");
  assert.equal(deskRows({ ...input, dept: "Electrical" })[0].from, "Mechanical");
  assert.equal(deskRows({ ...input, dept: "Assembly" })[0].state, "hold");
  assert.equal(deskRows({ ...input, dept: "Mechanical" })[0].state, "work");
  assert.equal(deskRows({ ...input, dept: "Mechanical" })[0].jobs, 1, "open jobs counted per machine");
  assert.equal(deskRows({ ...input, dept: "Rack" })[0].state, "rack");
  assert.deepEqual(deskRows({ ...input, dept: "Ready" }).map((r) => r.m.id), [5], "a dispatched machine is not in Ready");
});

test("who called a job and who completed it: person · department · IST time; unknown parts left out", () => {
  const open = input.pendingItems[0];
  assert.equal(jobRaisedLine(open, users), "Called by Ravi Kumar · Assembly · 1 Jan 10:40");
  assert.equal(jobDoneLine(open, users), "");
  const done = { ...open, kind: "owed", status: "resolved", resolvedBy: "u2", resolvedInDepartment: "Mechanical", resolvedAt: "2027-01-01T06:00:00Z" };
  assert.equal(jobRaisedLine(done, users), "Raised by Ravi Kumar · Assembly · 1 Jan 10:40");
  assert.equal(jobDoneLine(done, users), "Completed by suresh · Mechanical · 1 Jan 11:30");
  assert.equal(jobRaisedLine({ raisedInDepartment: "Stores" }, users), "Raised by Stores", "no name known: the department only, nothing invented");
  const part = { ...open, itemCode: "X", status: "open", receivedAt: T, receipts: [{ receivedBy: "u2", receivedAt: T, verification: { receivedByPerson: "Mohan" }, receivedInDepartment: "Mechanical" }] };
  assert.equal(jobDoneLine(part, users), "Part received by Mohan · Mechanical · 1 Jan 10:40");
  assert.equal(jobWhoLines(open, users).open, true);
});

test("desk jobs: open / completed / all, by department, searchable by the person's name; open first", () => {
  const items = [input.pendingItems[0], { id: 51, machineId: 2, status: "resolved", kind: "fault", description: "Paint", raisedBy: "u2", raisedInDepartment: "Mechanical", assignedDepartment: "Assembly", raisedAt: T, resolvedBy: "u1", resolvedAt: T }];
  const args = { pendingItems: items, machines: [m1, m2], users };
  assert.deepEqual(deskJobs({ ...args, filter: "open" }).map((r) => r.p.id), [50]);
  assert.deepEqual(deskJobs({ ...args, filter: "done" }).map((r) => r.p.id), [51]);
  assert.deepEqual(deskJobs({ ...args, filter: "all" }).map((r) => r.p.id), [50, 51]);
  assert.deepEqual(deskJobs({ ...args, filter: "all", dept: "Assembly" }).map((r) => r.p.id), [50, 51], "assigned OR raised in the department");
  assert.deepEqual(deskJobs({ ...args, filter: "all", q: "ravi" }).map((r) => r.p.id), [50, 51], "found by who called or who completed");
  assert.equal(deskJobs({ ...args, filter: "all" })[1].who.done.startsWith("Completed by Ravi Kumar"), true);
  assert.equal(deskJobs({ ...args, filter: "all" })[0].name, "M-10 · S1");
});

test("dispatched: searchable by customer / vehicle / gate pass", () => {
  assert.deepEqual(deskDispatched([m5, m6]).map((m) => m.id), [6]);
  assert.deepEqual(deskDispatched([m5, m6], "shree").map((m) => m.id), [6]);
  assert.deepEqual(deskDispatched([m5, m6], "gj01ab").map((m) => m.id), [6]);
  assert.deepEqual(deskDispatched([m5, m6], "nobody").map((m) => m.id), []);
});

const src = (p) => readFileSync(new URL(`../src/modules/machine-tracker/${p}`, import.meta.url), "utf8");
test("wiring: on-demand chunks, props only added, bottom Dispatched section kept and opened by the event", () => {
  const page = src("MachinePage.jsx");
  assert.match(page, /\}\} ph=\{isProdHead\} all=\{machineLog\} \/>/);
  assert.match(page, /breakdown: mtNavBreakdown, all: machineLog \}/);
  assert.match(page, /<IssueDetail issue=\{issuePopup\}/);
  assert.match(page, /!staffMode && mtTab === "production" && <DispatchPanel/, "the bottom Dispatched section stays");
  assert.match(src("mtFlowLazy.jsx"), /import\("\.\/MtDesk\.jsx"\)/);
  assert.match(src("AdminPreview.jsx"), /style=\{\{ height: 60 \}\}/, "the desk bar's 60 px is held while it loads (no layout shift)");
  assert.match(src("mtFlowLazy.jsx"), /className="adp adp-wait"[^>]*style=\{\{ marginBottom: 60 \}\}/, "the page placeholder holds the same 60 px");
  assert.match(readFileSync(new URL("../src/modules/machine-tracker/mtDesk.css", import.meta.url), "utf8"), /\.dsk-bar \{[^}]*height: 48px; margin-top: 12px;/);
  assert.match(src("MtNavSummary.jsx"), /import\("\.\/NavDispatched\.jsx"\)/);
  assert.match(src("NavDispatched.jsx"), /data-summary-card="dispatched"/);
  assert.match(src("mtFlowLazy.jsx"), /import\("\.\/IssueDetailPopup\.jsx"\)/);
  assert.match(src("IssueDetailPopup.jsx"), /Issue Detail/);
  assert.match(src("IssueDetailPopup.jsx"), /Raised by:/);
  assert.match(src("DispatchControls.jsx"), /addEventListener\("mt-open-dispatched"/);
  assert.match(src("MachineJobsSheet.jsx"), /data-sheet-who/);
  assert.match(src("CalledInSheet.jsx"), /data-sheet-called-who/);
});
