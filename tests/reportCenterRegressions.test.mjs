// Report Center regressions found after 950a982 (regression hunt 12-reports.md
// items 1-3 and 06-timers.md C1), fixed 2026-12-07.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { resolveReportMaster } from "../src/modules/reports/reportMaster.js";

const RC = await import("../src/modules/reports/reportCenterLogic.js");
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const page = () => read("src/modules/reports/ReportCenterPage.jsx");
const ist = (s) => new Date(Date.parse(s + "+05:30")).toISOString();
const TABS = ["factory", "owner", "department", "stuck", "comments", "monthly", "customer"];

test("1 — Production Head, Purchase Manager and Store Manager see all 7 Report Center tabs (Report Master does not hide them)", () => {
  // Report Master defaults (company/customer = Admin only) must NOT hide tabs.
  assert.deepEqual(resolveReportMaster({}).access.company, ["Admin"]);
  for (const role of ["Production Head", "Purchase Manager", "Store Manager", "Production"]) {
    for (const t of TABS) assert.equal(RC.canOpenReportTab(t, { role }), true, `${role} opens ${t}`);
    assert.equal(RC.canOpenReportTab("machine", { role }), false, `${role}: Machine journey stays admin-only`);
  }
  for (const role of ["Admin", "super_admin"]) for (const t of [...TABS, "machine"]) assert.equal(RC.canOpenReportTab(t, { role }), true);
  assert.equal(RC.canOpenReportTab("factory", { role: "no_access" }), false);
  assert.equal(RC.canOpenReportTab("factory", null), false);
  assert.equal(RC.canOpenReportTab("nope", { role: "super_admin" }), false);
  const src = page();
  assert.match(src, /tabsAll\.filter\(\(t\) => canOpenReportTab\(t\.id, currentUser\)\)/);
  assert.doesNotMatch(src, /resolveReportMaster/);
  // non-admin landing tab is Production again (first tab)
  assert.match(src, /useState\(isAdminUser \? "machine" : "factory"\)/);
});

test("2 — users with no department see every row; Production Head always does; department logins stay scoped", () => {
  for (const u of [{ role: "Purchase Manager" }, { role: "Store Manager", departments: [] }, { role: "Production Head" },
    { role: "Production Head", departments: ["Assembly"] }, { role: "Production", departments: [null, ""] }]) {
    const set = RC.viewerDepartments(u);
    assert.equal(set, null, `${u.role} sees all`);
    assert.equal(RC.handoverVisibleTo(set, { fromDepartment: "Fabrication", toDepartment: "Wiring" }), true);
    assert.equal(RC.pendingVisibleTo(set, { raisedInDepartment: "Wiring" }), true);
    assert.equal(RC.ratingVisibleTo(set, { department: "Testing" }), true);
    assert.equal(RC.machineVisibleTo(set, { id: 9, currentDepartment: "Testing" }, []), true);
  }
  const mine = RC.viewerDepartments({ role: "Production", departments: ["Assembly"] });
  assert.equal(RC.handoverVisibleTo(mine, { fromDepartment: "Fabrication", toDepartment: "Wiring" }), false);
});

test("3 — one 'open pending' rule (status open, the old definition) in Production summary, Department-wise and Where it sticks", () => {
  assert.equal(RC.isOpenPendingItem({ status: "open" }), true);
  assert.equal(RC.isOpenPendingItem({ status: "open", qty: 4, receivedQty: 4 }), true, "old rule: still open until resolved");
  assert.equal(RC.isOpenPendingItem({ status: "open", receivedAt: "2026-12-01T10:00:00Z" }), true);
  assert.equal(RC.isOpenPendingItem({ status: "resolved" }), false);
  const src = page();
  // 2026-12-11 (owner 11:47, numbers audit #10): the Owner-summary count is a NOW number (not cut by
  // the date range) but still uses the same isOpenPendingItem rule.
  assert.match(src, /const openPending = nowCounts\.openPending;/);
  assert.equal(RC.reportNowCounts([], [{ status: "open", qty: 4, receivedQty: 4 }, { status: "resolved" }]).openPending, 1);
  assert.match(src, /const openJobs = jobs\.filter\(isOpenPendingItem\);/);
  assert.match(src, /openIssues=\{filteredPending\.filter\(isOpenPendingItem\)\}/);
});

test("4 — 'Accepted late' and the scoreboard use the Held handovers clock (acceptTiming: working minutes from release)", () => {
  // Rack hop: parked 3 h on the rack, accepted 30 min after release, window 60 min → NOT late.
  const hop = { fromDepartment: "Fabrication", toDepartment: "Mechanical", sentAt: ist("2026-12-07T08:00:00"),
    releaseRequired: true, releasedAt: ist("2026-12-07T11:00:00"), acceptedAt: ist("2026-12-07T11:30:00"), acceptTimeoutMinutes: 60, status: "accepted" };
  // Plain hand-over accepted 90 min after sending, window 60 → late by 30.
  const late = { fromDepartment: "Mechanical", toDepartment: "Wiring", sentAt: ist("2026-12-07T09:00:00"),
    acceptedAt: ist("2026-12-07T10:30:00"), acceptTimeoutMinutes: 60, status: "accepted" };
  assert.equal(RC.acceptedLate(hop), false);
  assert.equal(RC.acceptedLate(late), true);
  assert.equal(RC.acceptedLate({ ...late, acceptedAt: null, status: "pending" }), false, "not accepted yet is not 'accepted late'");
  const rows = RC.reportScoreboard([hop, late], []);
  const mech = rows.find((r) => r.department === "Mechanical");
  const wir = rows.find((r) => r.department === "Wiring");
  assert.equal(mech.heldCount, 0); assert.equal(mech.heldMinutes, 0); assert.equal(mech.avgHeld, 0);
  assert.equal(wir.heldCount, 1); assert.equal(wir.heldMinutes, 30); assert.equal(wir.avgHeld, 30);
  const src = page();
  assert.match(src, /const late = received\.filter\(\(h\) => acceptedLate\(h\)\);/);
  assert.match(src, /rows=\{reportScoreboard\(filteredHandovers, filteredRatings\)\}/);
  assert.doesNotMatch(src, /minutesBetween\(h\.sentAt, h\.acceptedAt\)/);
});

test("4b — the Company machine report's 'Accepted late' uses the same acceptance clock (acceptTiming)", () => {
  const src = read("src/modules/reports/AtoZMachineReport.jsx");
  assert.match(src, /const clock = inHop\.acceptedAt \? acceptTiming\(inHop\) : null;/);
  assert.doesNotMatch(src, /rptMs\(inHop\.acceptedAt\) \|\| 0\) - \(rptMs\(inHop\.sentAt\)/);
});
