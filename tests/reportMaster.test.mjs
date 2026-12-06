// Report Master (2026-11-24): what each machine report prints, who may open it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  REPORT_KINDS, REPORT_SECTIONS, resolveReportMaster, reportShows, canOpenReport, canEditReportMaster, serializeReportMaster,
} from "../src/modules/reports/reportMaster.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("report master: defaults keep today's reports exactly", () => {
  const m = resolveReportMaster({});
  for (const s of REPORT_SECTIONS) {
    if (s.in.includes("company")) assert.equal(reportShows(m, "company", s.key), true, `company ${s.key}`);
    if (s.in.includes("customer") && !s.customerLock) assert.equal(reportShows(m, "customer", s.key), true, `customer ${s.key}`);
  }
  assert.deepEqual(m.access, { company: ["Admin"], customer: ["Admin"], hold: null, pending: null });
});

test("report master: the old Report Settings toggles are its defaults (company report only)", () => {
  const m = resolveReportMaster({ showEmployees: false, showChecklists: false, showRatings: false, showPendingJobs: false });
  for (const k of ["people", "checklists", "ratings", "pending"]) assert.equal(reportShows(m, "company", k), false, k);
  assert.equal(reportShows(m, "customer", "people"), true, "customer not affected by the old toggles");
  // once the master is saved, it wins over the old toggles
  const m2 = resolveReportMaster({ showEmployees: false, master: { sections: { company: { people: true } } } });
  assert.equal(reportShows(m2, "company", "people"), true);
});

test("report master: internal facts can never print on the customer report", () => {
  const locked = REPORT_SECTIONS.filter((s) => s.customerLock).map((s) => s.key);
  assert.deepEqual(locked.sort(), ["findings", "holds", "notes", "pending", "ratings", "times"]);
  const forced = resolveReportMaster({ master: { sections: { customer: Object.fromEntries(locked.map((k) => [k, true])) } } });
  for (const k of locked) assert.equal(reportShows(forced, "customer", k), false, k);
  const saved = serializeReportMaster(forced);
  for (const k of locked) assert.ok(!(k in saved.sections.customer), `${k} not stored for customer`);
});

test("report master: sections can be switched off per report", () => {
  const m = resolveReportMaster({ master: { sections: { company: { trial: false }, customer: { people: false, warranty: false } } } });
  assert.equal(reportShows(m, "company", "trial"), false);
  assert.equal(reportShows(m, "customer", "trial"), true);
  assert.equal(reportShows(m, "customer", "people"), false);
  assert.equal(reportShows(m, "customer", "warranty"), false);
  assert.equal(reportShows(m, "company", "warranty"), false, "warranty is not part of the company report");
});

test("report master: who can open each report", () => {
  const m = resolveReportMaster({ master: { access: { company: ["Admin", "Production Head"], customer: [], hold: null, pending: ["dept_staff"] } } });
  assert.equal(canOpenReport(m, "company", "Production Head"), true);
  assert.equal(canOpenReport(m, "company", "Production"), false);
  assert.equal(canOpenReport(m, "customer", "Admin"), false, "empty list = nobody but Super Admin");
  assert.equal(canOpenReport(m, "customer", "super_admin"), true, "Super Admin always");
  assert.equal(canOpenReport(m, "hold", "Store Manager"), true, "null = every role");
  assert.equal(canOpenReport(m, "hold", "no_access"), false);
  assert.equal(canOpenReport(m, "pending", "Admin"), false);
  assert.equal(REPORT_KINDS.length, 4);
  assert.equal(canEditReportMaster("super_admin"), true);
  assert.equal(canEditReportMaster("Admin"), true);
  assert.equal(canEditReportMaster("Production Head"), false);
  assert.deepEqual(serializeReportMaster({ ...m, access: { ...m.access, company: ["Admin", "Admin", "super_admin"] } }).access.company, ["Admin"]);
});

test("report master: wired into the reports, the Machine Tracker and Settings", () => {
  const co = read("src/modules/reports/AtoZMachineReport.jsx");
  assert.ok(co.includes('const on = (key) => reportShows(master, "company", key);'));
  for (const k of ["summary", "times", "findings", "journey", "critical", "trial", "attachments", "signatures"]) assert.ok(co.includes(`on("${k}")`), k);
  const cu = read("src/modules/reports/MachineReports.jsx");
  assert.ok(cu.includes('const on = (key) => reportShows(master, "customer", key);'));
  for (const k of ["summary", "journey", "critical", "trial", "attachments", "warranty", "signatures", "people", "checklists", "finishing"]) assert.ok(cu.includes(`on("${k}")`), k);
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /\]\.filter\(\(x\) => canOpenRep\(x\.kind\)\);/);
  assert.match(mp, /\{canOpenRep\("customer"\) && \(\s*<button type="button" data-card-customer-report/);
  const sp = read("src/modules/settings/SettingsPage.jsx");
  assert.match(sp, /\{ id: "reportMaster",\s+label: "📑 Report Master"/);
  assert.match(sp, /canEdit=\{canEditReportMaster\(currentUser\?\.role\)\}/);
});

// ── Report Center gating, date range and counts (2026-12-06) ──
const RC = await import("../src/modules/reports/reportCenterLogic.js");

test("report center: every tab is guarded by its Report Master kind", () => {
  const m = resolveReportMaster({});
  const staff = { role: "Production", departments: ["Assembly"] };
  for (const t of ["factory", "owner", "department", "monthly", "machine", "customer"]) {
    assert.equal(RC.canOpenReportTab(m, t, staff), false, `staff may not open ${t} by default`);
    assert.equal(RC.canOpenReportTab(m, t, { role: "Admin" }), true, `admin opens ${t}`);
  }
  assert.equal(RC.canOpenReportTab(m, "stuck", staff), true);
  assert.equal(RC.canOpenReportTab(m, "comments", staff), true);
  const closed = resolveReportMaster({ master: { access: { hold: ["Admin"], pending: ["Admin"] } } });
  assert.equal(RC.canOpenReportTab(closed, "stuck", staff), false);
  assert.equal(RC.canOpenReportTab(closed, "comments", staff), false);
  assert.equal(RC.canOpenReportTab(closed, "stuck", { role: "super_admin" }), true);
  assert.equal(RC.canOpenReportTab(m, "nope", { role: "super_admin" }), false);
  const src = read("src/modules/reports/ReportCenterPage.jsx");
  assert.match(src, /canOpenReportTab\(reportMaster, t\.id, currentUser\)/);
});

test("report center: non-admins only see their own departments' handovers, jobs and ratings", () => {
  assert.equal(RC.viewerDepartments({ role: "Admin" }), null);
  const mine = RC.viewerDepartments({ role: "Production", departments: ["Assembly"] });
  assert.equal(RC.handoverVisibleTo(mine, { fromDepartment: "Assembly", toDepartment: "Wiring" }), true);
  assert.equal(RC.handoverVisibleTo(mine, { fromDepartment: "Fabrication", toDepartment: "Wiring" }), false);
  assert.equal(RC.ratingVisibleTo(mine, { department: "Wiring" }), false);
  assert.equal(RC.ratingVisibleTo(mine, { department: "Assembly" }), true);
  assert.equal(RC.pendingVisibleTo(mine, { raisedInDepartment: "Wiring", assignedDepartment: "Assembly" }), true);
  const none = RC.viewerDepartments({ role: "Production" });
  assert.equal(RC.handoverVisibleTo(none, { fromDepartment: "Assembly" }), false);
  assert.equal(RC.handoverVisibleTo(null, { fromDepartment: "X" }), true);
});

test("report center: date range uses real dates; undated rows drop out once a range is set", () => {
  assert.equal(RC.inDateRange(null, "", ""), true);
  assert.equal(RC.inDateRange(null, "2026-12-01", ""), false);
  assert.equal(RC.inDateRange("5 Dec 2026", "2026-12-05", "2026-12-05"), true);
  assert.equal(RC.inDateRange("5 Sept 2026", "2026-12-01", ""), false);
  assert.equal(RC.inDateRange(new Date(2026, 11, 5, 23, 30).toISOString(), "2026-12-05", "2026-12-05"), true);
  // in-production machine (completedDate null) created before the range: out
  assert.equal(RC.machineInDateRange({ createdDate: "1 Oct 2026", completedDate: null }, "2026-12-01", "2026-12-31"), false);
  assert.equal(RC.machineInDateRange({ createdDate: "3 Dec 2026", completedDate: null }, "2026-12-01", "2026-12-31"), true);
  assert.equal(RC.machineInDateRange({ createdDate: "1 Oct 2026", completedDate: "4 Dec 2026" }, "2026-12-01", "2026-12-31"), true);
});

test("report center: machines sort by parsed date, not by display text", () => {
  const ms = [{ id: 1, createdDate: "9 Nov 2026" }, { id: 2, createdDate: "10 Dec 2026" }, { id: 3, createdDate: "5 Sept 2026", status: "completed" }, { id: 4, createdDate: "2 Dec 2026" }];
  assert.deepEqual(ms.slice().sort(RC.compareMachinesForPicker).map((m) => m.id), [2, 4, 1, 3]);
  assert.equal(RC.parseReportDate("2026-12-05"), new Date(2026, 11, 5).getTime());
});

test("report center: open pending items exclude parts already fully received", () => {
  assert.equal(RC.isOpenPendingItem({ status: "open" }), true);
  assert.equal(RC.isOpenPendingItem({ status: "open", qty: 4, receivedQty: 2 }), true);
  assert.equal(RC.isOpenPendingItem({ status: "open", qty: 4, receivedQty: 4 }), false);
  assert.equal(RC.isOpenPendingItem({ status: "open", receivedAt: "2026-12-01T10:00:00Z" }), false);
  assert.equal(RC.isOpenPendingItem({ status: "resolved" }), false);
});

test("report center: Monthly jobs use raisedAt; Auto Monthly Report reads createdDate", () => {
  const rc = read("src/modules/reports/ReportCenterPage.jsx");
  assert.match(rc, /bump\(monthKey\(p\.raisedAt\), "jobsRaised"\)/);
  assert.doesNotMatch(rc, /p\.createdAt/);
  const hp = read("src/modules/reports/HistoryPage.jsx");
  assert.doesNotMatch(hp, /m\.createdAt \|\| m\.issuedAt/);
  assert.match(hp, /parseReportDate\(m\.createdDate\)/);
});

test("report center: non-admins only count machines their departments hold or handled", () => {
  const mine = RC.viewerDepartments({ role: "Production", departments: ["Assembly"] });
  const hos = [{ machineId: 2, fromDepartment: "Assembly", toDepartment: "Wiring" }, { machineId: 3, fromDepartment: "Fabrication", toDepartment: "Wiring" }];
  assert.equal(RC.machineVisibleTo(mine, { id: 1, currentDepartment: "Assembly" }, hos), true);
  assert.equal(RC.machineVisibleTo(mine, { id: 2, currentDepartment: "Testing" }, hos), true);
  assert.equal(RC.machineVisibleTo(mine, { id: 3, currentDepartment: "Testing" }, hos), false);
  assert.equal(RC.machineVisibleTo(null, { id: 3 }, hos), true);
  assert.match(read("src/modules/reports/ReportCenterPage.jsx"), /scopedMachineLog\.filter\(\(m\) => machineVisibleTo\(myDepts, m, handovers\)\)/);
});
