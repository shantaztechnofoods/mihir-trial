// 2026-12-23 (MT audit M7) — a Ready department login landed on an empty
// Machine Tracker page ("No machine is in your department right now") while a
// machine sat in Ready: Ready machines are "completed", so they never counted
// as "In your department". Now the Ready login sees "Ready machines (n)" with
// the machines waiting in Ready — only those (not dispatched ones, not other
// departments' machines). Other department logins do not get the list.
// LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, login, gotoMachineTracker, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  const u = (id, username, pass, fullName, role, departments) => ({ id, username, password: pw(pass), fullName, role, status: "active", ...(departments ? { departments } : {}) });
  localStorage.setItem("erp_users", JSON.stringify([
    u("super_admin_001", "admin", "admin123", "Super Admin", "super_admin"),
    u("u_mech", "mech", "mech123", "Ramesh (Mechanical)", "Production", ["Mechanical"]),
    u("u_ready", "ready", "ready123", "Vijay (Ready)", "Production", ["Ready"]),
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "BLT-1", name: "Bolt set", unit: "Nos", stock: 80, min: 1, max: 0, status: "safe", trend: [80, 80, 80, 80, 80], history: [] }] }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 0, items: [{ code: "BLT-1", qty: 4 }] } }));
  const now = new Date(Date.now() - 2 * 3600e3).toISOString();
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 11, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-RD11", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-20", createdDate: "10 Dec 2026", history: [], trialCertificate: { customer: "ACME Foods", location: "Rajkot", trialDate: "2026-12-20" } },
    { id: 12, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-RD12-SENT", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-19", createdDate: "9 Dec 2026", history: [], dispatch: { gatePassNo: "GP-0001", vehicleNo: "GJ05AB1234", dispatchedAt: now } },
    { id: 13, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-MECH13", stage: "Mechanical", status: "in_progress", currentDepartment: "Mechanical", createdDate: "18 Dec 2026", startedAt: now, deptStartedAt: now, history: [] },
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_checklist_responses", "erp_audit"]) localStorage.setItem(k, "[]");
  localStorage.setItem("erp_arrival_alert", "0");
};
const { b, p, errs } = await launch(seed);
const logout = async () => { await p.evaluate(() => { localStorage.removeItem("erp_session"); sessionStorage.clear(); }); await p.reload({ waitUntil: "networkidle" }); await settle(p, 800); };
const list = () => p.locator("[data-staff-ready-list]");

for (const [w, h] of [[1366, 768], [390, 844]]) {
  await p.setViewportSize({ width: 1200, height: 1000 });
  await login(p, "ready", "ready123"); await gotoMachineTracker(p);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 900);
  ok(`${w}: Ready login sees "Ready machines"`, await list().count() === 1 && /Ready machines/.test(await list().innerText()));
  ok(`${w}: …with the machine waiting in Ready (SN-RD11)`, await p.locator('[data-staff-ready-row="11"]').count() === 1 && /SN-RD11/.test(await list().innerText()));
  ok(`${w}: …count is 1`, /1/.test(await list().locator(".wu-count").innerText()));
  ok(`${w}: a dispatched machine is not listed`, !/SN-RD12-SENT/.test(await list().innerText()));
  ok(`${w}: another department's machine is not listed`, !/SN-MECH13/.test(await list().innerText()));
  ok(`${w}: no Dispatch button without machines.dispatch (read-only)`, await list().locator("[data-dispatch-btn]").count() === 0);
  ok(`${w}: no sideways page scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await logout();
}

await p.setViewportSize({ width: 1200, height: 1000 });
await login(p, "mech", "mech123"); await gotoMachineTracker(p); await settle(p, 900);
ok("Mechanical login does not get the Ready list", await p.locator("[data-staff-dashboard]").count() === 1 && await list().count() === 0);
await logout();
await login(p, "admin", "admin123"); await gotoMachineTracker(p); await settle(p, 900);
ok("Admin board unchanged (no staff Ready list)", await list().count() === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
