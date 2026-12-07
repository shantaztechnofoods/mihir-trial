// 2026-12-07 (owner yes, 17:29) — Machine Tracker features restored from history,
// checked in the real UI (localStorage mode, production build):
//   item 1  Trial → Ready is refused while a pending / owed job is open (lists the jobs)
//   item 7  department staff: "Full tracker" switch → machine History + Rack View;
//           Report Center → Machine journey tab for staff
// (item 6 — During Work in the BOM checklist builder — is a unit test in restoredMtFeatures.test.mjs;
//  items 2/3 — Finish & Transfer picker + signature — are covered in go-live-workflows,
//  item 4 in srm-trial-cert, item 14 in go-live-workflows / part-received-completes.)
// LOCAL TEST DATA ONLY.
import { launch, login, gotoMachineTracker, makeOk, ls, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", items: [{ code: "N-1", qty: 4 }] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 1, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-201", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(2), createdDate: "1 Dec 2026", history: [{ stage: "Assembly", date: "1 Dec 2026", note: "Started" }] },
    { id: 2, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-202", stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(2), createdDate: "1 Dec 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", "[]");
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 9, machineId: 2, description: "Cover plate", itemName: "Cover plate", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(5), receivedQty: 0, receipts: [] },
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "N-1", name: "Nut", unit: "Nos", stock: 50, min: 1, status: "safe", trend: [50, 50, 50, 50, 50], history: [] }] }));
};

// ── item 1 (admin): Trial → Ready with an open owed job ──
{
  const { b, p, errs } = await launch(seed);
  await login(p, "admin", "admin123"); await gotoMachineTracker(p);
  await p.locator('button[title="Finish Trial → Ready"]').first().click(); await settle(p, 700);
  ok("item 1: Trial → Ready with an open job does not open the certificate", await p.getByText("Machine Trial Certificate").count() === 0);
  const body = await p.locator("body").innerText();
  ok("item 1: 'Cannot be Ready' names the open job", /Cannot be Ready/.test(body) && /Cover plate × 2 \(Stores\)/.test(body));
  ok("item 1: the jobs drawer opens on that machine", await p.locator("[data-jobs-drawer]").count() === 1);
  ok("item 1: no hand-over was created", (await ls(p, "erp_handovers")).length === 0);
  ok("no page errors (admin)", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── item 7 (department staff) ──
{
  const { b, p, errs } = await launch(seed);
  await login(p, "mech", "mech123"); await gotoMachineTracker(p);
  const sw = p.locator("[data-staff-full-view]");
  ok("item 7: staff see the 'Full tracker' switch, dashboard stays the default", await sw.count() === 1 && (await sw.getAttribute("data-staff-full-view")) === "off" && await p.locator("[data-staff-dashboard]").count() >= 1);
  await sw.click(); await settle(p, 900);
  ok("item 7: Full tracker shows machine cards with History", await p.getByRole("button", { name: /^History$/ }).count() >= 1);
  ok("item 7: Full tracker shows the Production Rack View", await p.getByText("Production Rack View").count() >= 1);
  ok("item 7: no machine search box on the staff screen (owner)", await p.locator("[data-mt-search]").count() === 0);
  await p.getByRole("button", { name: /^History$/ }).first().click(); await settle(p, 500);
  ok("item 7: History opens the machine's production report section", await p.getByText("Production report").count() >= 1);
  await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
  if (await p.locator("#login-username").count()) await login(p, "mech", "mech123");
  await gotoMachineTracker(p);
  ok("item 7: the choice is remembered on this device", (await p.locator("[data-staff-full-view]").getAttribute("data-staff-full-view")) === "on");
  await p.locator("[data-staff-full-view]").click(); await settle(p, 600);
  ok("item 7: one tap goes back to My dashboard", (await p.locator("[data-staff-full-view]").getAttribute("data-staff-full-view")) === "off");
  ok("no page errors (staff)", errs.length === 0, errs.join(" | "));
  await b.close();
}

await done({ close: async () => {} });
