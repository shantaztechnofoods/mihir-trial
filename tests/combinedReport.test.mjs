// Combined report for joined machines (2027-01-02, owner 2027-01-01 09:59:
// "Combined report for 2–3 joined machines"). The pure data builder + static guards that the
// single-machine reports stay unchanged (groupPart defaults to null) and the entry point is wired.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { COMBINED_KINDS, joinedReportMembers, canOpenCombinedReport, combinedReportRef } from "../src/modules/reports/combinedReport.js";
import { combinedCertPlan, buildCombinedReport } from "../src/modules/reports/combinedReportBuild.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const gcert = (ids, o = {}) => ({ trialDate: "2026-12-30", trialGroup: { id: "g1", machines: ids.map((id) => ({ id, bomKey: "", serialNo: "" })) }, ...o });
const M = (id, o = {}) => ({ id, bomKey: `K-${id}`, serialNo: `SN-${id}`, status: "active", currentDepartment: "Trial", stage: "Trial", ...o });
const bomDefs = { "TM15": { label: "KHAKHRA MAKING", photoUrl: "data:image/png;base64,AAA" }, "TR15": { label: "KHAKHRA ROASTING" } };
const pair = () => [
  M(20, { bomKey: "TR15", serialNo: "SZR-1", trialGroupId: "g1" }),
  M(11, { bomKey: "TM15", serialNo: "SZM-1", trialGroupId: "g1" }),
  M(12, { bomKey: "X-1", serialNo: "SZX-1" }),
  M(13, { bomKey: "TM15", serialNo: "SZM-2", trialGroupId: "g2" }),
];

test("combined report: members of a joined set in one fixed order, whichever member opens it", () => {
  const log = pair();
  assert.deepEqual(joinedReportMembers(log, log[0]).map((m) => m.id), [11, 20]);
  assert.deepEqual(joinedReportMembers(log, log[1]).map((m) => m.id), [11, 20]);
  // string ids from local mode match numeric ids (sameId rule); no duplicates
  assert.deepEqual(joinedReportMembers([...log, { ...log[1], id: "11" }], log[1]).map((m) => String(m.id)), ["11", "20"]);
});

test("combined report: a single machine, or a group with only one visible member, has none", () => {
  const log = pair();
  assert.deepEqual(joinedReportMembers(log, log[2]), []);   // not joined
  assert.deepEqual(joinedReportMembers(log, log[3]), []);   // joined, partner not in this login's list
  assert.deepEqual(joinedReportMembers(log, null), []);
  assert.equal(buildCombinedReport({ machine: log[2], machineLog: log }), null);
});

test("combined report: three joined machines (the owner's 2–3 machines)", () => {
  const log = [...pair(), M(30, { bomKey: "DB-1", serialNo: "SZD-1", trialGroupId: "g1" })];
  const r = buildCombinedReport({ kind: "company", machine: log[1], machineLog: log, bomDefs });
  assert.equal(r.rows.length, 3);
  assert.equal(r.title, "TM15 + TR15 + DB-1");
  assert.match(r.kindLine, /Combined company report · 3 joined machines/);
});

test("combined report: only company and customer kinds; Report Master access is respected", () => {
  const log = pair();
  assert.deepEqual(COMBINED_KINDS, ["company", "customer"]);
  const args = { machine: log[0], machineLog: log, settings: {} };
  assert.equal(canOpenCombinedReport({ ...args, kind: "company", role: "Admin" }), true);
  assert.equal(canOpenCombinedReport({ ...args, kind: "customer", role: "Admin" }), true);
  assert.equal(canOpenCombinedReport({ ...args, kind: "hold", role: "super_admin" }), false);
  assert.equal(canOpenCombinedReport({ ...args, kind: "company", role: "dept_staff" }), false);   // default access: Admin only
  assert.equal(canOpenCombinedReport({ ...args, kind: "company", role: "super_admin" }), true);
  const open = { report: { master: { access: { customer: ["dept_head"] } } } };
  assert.equal(canOpenCombinedReport({ ...args, settings: open, kind: "customer", role: "dept_head" }), true);
  assert.equal(canOpenCombinedReport({ ...args, machine: log[2], kind: "company", role: "super_admin" }), false);
});

test("combined report: reference / PDF file name names every machine", () => {
  const members = joinedReportMembers(pair(), pair()[0]);
  assert.equal(combinedReportRef("company", members), "MR-TM15-SZM-1+TR15-SZR-1");
  assert.equal(combinedReportRef("customer", members), "CR-TM15-SZM-1+TR15-SZR-1");
  assert.equal(combinedReportRef("company", [{ id: 7, bomKey: "M-1" }, { id: 8, bomKey: "R-1" }]), "MR-M-1-7+R-1-8");
});

test("combined report: the joined trial certificate prints ONCE (newest copy), hidden in each part", () => {
  const log = pair();
  log[0].trialCertificate = gcert([11, 20], { updatedAt: "2026-12-31T10:00:00Z", note: "new" });
  log[1].trialCertificate = gcert([11, 20], { updatedAt: "2026-12-30T10:00:00Z", note: "old" });
  const plan = combinedCertPlan(joinedReportMembers(log, log[0]));
  assert.equal(plan.shared.cert.note, "new");
  assert.deepEqual(plan.shared.coveredIds, ["11", "20"]);
  assert.deepEqual([...plan.hideInPart].sort(), ["11", "20"]);
  const r = buildCombinedReport({ kind: "customer", machine: log[0], machineLog: log, bomDefs });
  assert.ok(r.sharedCert);
  assert.deepEqual(r.rows.map((x) => [x.hideTrial, x.cert]), [[true, "Joined certificate"], [true, "Joined certificate"]]);
});

test("combined report: an own (not joined) certificate stays inside its machine's part", () => {
  const log = pair();
  log[1].trialCertificate = { trialDate: "2026-12-29" };
  const r = buildCombinedReport({ kind: "company", machine: log[1], machineLog: log, bomDefs });
  assert.equal(r.sharedCert, null);
  assert.deepEqual(r.rows.map((x) => [x.hideTrial, x.cert]), [[false, "Own certificate"], [false, "Not yet issued"]]);
});

test("combined report: Report Master 'trial' off → no certificate anywhere on the cover", () => {
  const log = pair();
  log[0].trialCertificate = gcert([11, 20]); log[1].trialCertificate = gcert([11, 20]);
  const settings = { report: { master: { sections: { customer: { trial: false } } } } };
  const r = buildCombinedReport({ kind: "customer", machine: log[0], machineLog: log, bomDefs, settings });
  assert.equal(r.sharedCert, null);
  assert.ok(r.rows.every((x) => x.cert === ""));
});

test("combined report: cover facts — names from the BOM, first BOM photo, honest verdict", () => {
  const log = pair();
  let r = buildCombinedReport({ kind: "company", machine: log[0], machineLog: log, bomDefs });
  assert.deepEqual(r.names, ["KHAKHRA MAKING", "KHAKHRA ROASTING"]);
  assert.equal(r.photoUrl, bomDefs.TM15.photoUrl);
  assert.equal(r.verdict.tone, "warn");
  assert.equal(r.verdict.word, "In production");
  assert.match(r.rows[0].status, /In production · Trial/);
  log[0].status = "completed";
  r = buildCombinedReport({ kind: "company", machine: log[0], machineLog: log, bomDefs });
  assert.equal(r.verdict.word, "1 of 2 ready");
  log[1].status = "completed";
  r = buildCombinedReport({ kind: "company", machine: log[0], machineLog: log, bomDefs });
  assert.deepEqual([r.verdict.tone, r.verdict.word], ["ok", "All 2 machines ready"]);
  assert.ok(r.rows.every((x) => x.status === "Ready for dispatch"));
});

test("combined report: single-machine reports are unchanged (groupPart defaults to null) and parts reuse them", () => {
  const atoz = read("src/modules/reports/AtoZMachineReport.jsx");
  const cust = read("src/modules/reports/MachineReports.jsx");
  const sheet = read("src/modules/reports/reportParts.jsx");
  assert.match(atoz, /groupPart = null,/);
  assert.match(cust, /groupPart = null \}\) \{/);
  assert.match(sheet, /groupPart = null \}\) \{/);
  // the normal frame still prints for a single machine
  assert.match(atoz, /if \(groupPart\) return <section[\s\S]*?\n  return \(\n    <div className="mr-doc r4-doc r4-company" data-machine-report>/);
  const comb = read("src/modules/reports/CombinedMachineReport.jsx");
  assert.match(comb, /<AtoZMachineReport machineId=\{r\.id\} groupPart=\{part\}/);
  assert.match(comb, /<CustomerMachineReport machineId=\{r\.id\} groupPart=\{part\}/);
});

test("combined report: entry point in the Machine Tracker report viewers, as pure additions", () => {
  const rare = read("src/modules/machine-tracker/MtRareSheets.jsx");
  assert.match(rare, /import \{ JoinedReportButton \} from "\.\.\/reports\/index\.js";/);
  assert.equal((rare.match(/<JoinedReportButton /g) || []).length, 2);
  assert.match(read("src/modules/reports/index.js"), /export \{ JoinedReportButton \} from "\.\/JoinedReportButton\.jsx";/);
  // the report code is not in the button: it loads on demand
  assert.match(read("src/modules/reports/JoinedReportButton.jsx"), /lazy\(\(\) => importWithReload\(\(\) => import\("\.\/CombinedMachineReport\.jsx"\)\)/);
});
