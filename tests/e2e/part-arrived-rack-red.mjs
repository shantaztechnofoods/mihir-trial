// Part arrived bell + Fill Rack red after 2 days (owner 2026-12-14 17:56 / 17:58 IST). LOCAL TEST DATA ONLY.
// 1. A part owed to a machine that is now in stock shows in the main bell for the department holding the
//    machine and for Admin / Super Admin: "Part arrived for <BOM> <serial>: <item> × qty — collect from Store";
//    another department does not see it; a part still short never shows; dismiss hides that alert only.
// 2. An empty rack unit emptied more than 48 h ago is red with "Not filled for N days"; one emptied 10 h ago
//    and one with no record stay normal. Rack checked at 1366 and 390 (the bell sits in the sidebar, checked at 1366).
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";
const seed = `(() => {
  const iso = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const S = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem("erp_admin_fold:" + k, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  S("erp_users", [{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_elec", username: "elec", password: pw("elec123"), fullName: "Suresh (Electrical)", role: "Production", status: "active", departments: ["Electrical"] }]);
  localStorage.removeItem("erp_roles");
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], isCritical: false });
  S("erp_items", { Mechanical: [it(1, "GBX-140", "Gearbox 1:40", 3), it(2, "BRG-6205", "Bearing 6205", 1)] });
  S("erp_bomdefs", { "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "BRG-6205", qty: 1 }] }, "R-10": { label: "Rack set 10kg", rackCapacity: 2, items: [{ code: "BRG-6205", qty: 1 }] } });
  S("erp_machines", [
    { id: 301, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-M10-0301", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: iso(6), createdDate: "08 Dec 2026", history: [], rackLeftSlot: "M-10-1#1", rackLeftAt: iso(10) },
    { id: 302, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-M10-0302", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: iso(6), createdDate: "05 Dec 2026", history: [], rackLeftSlot: "M-10-1#2", rackLeftAt: iso(24 * 3 + 2) },
  ]);
  S("erp_handovers", []);
  S("erp_pending_handover_items", [
    { id: 61, machineId: 301, description: "Part not issued at BOM Outward", itemCode: "GBX-140", itemName: "Gearbox 1:40", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: iso(30), source: "not_issued", receivedQty: 0, receipts: [] },
    { id: 62, machineId: 301, description: "Part not issued at BOM Outward", itemCode: "BRG-6205", itemName: "Bearing 6205", qty: 4, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: iso(30), source: "not_issued", receivedQty: 0, receipts: [] },
  ]);
  S("erp_checklist_responses", []); S("erp_dept_ratings", []); S("erp_attachments", []);
})()`;
const { ok, done } = makeOk();
const TITLE = "Part arrived for M-10 SN-M10-0301: Gearbox 1:40 × 2 — collect from Store";
const bellBtn = (p) => p.locator("button:has(svg.lucide-bell):visible").first();   // 390: the sidebar bell is off-canvas
const panelText = async (p) => { await bellBtn(p).click(); await settle(p, 500); const t = await p.locator("[role=dialog][aria-label=Notifications]").innerText(); return t; };

// ── 1. Bell ──
const r1 = await launch(seed, { width: 1366, height: 900 });
await login(r1.p, "mech", "mech123"); await settle(r1.p, 1200);
let t = await panelText(r1.p);
ok("mechanical (holding dept) sees the Part arrived group", /Part arrived \(1\)/i.test(t), t.slice(0, 300));
ok("…with the owner's exact wording", t.includes(TITLE));
ok("…and the store qty", t.includes("Mechanical · 3 Nos in store · GBX-140"));
ok("a part still short (bearing 1 of 4) is not announced", !t.includes("Bearing 6205 × 4"));
await r1.p.getByRole("button", { name: `Dismiss: ${TITLE}` }).click(); await settle(r1.p, 300);
ok("dismiss hides that alert", !(await r1.p.locator("[role=dialog][aria-label=Notifications]").innerText()).includes(TITLE));
await r1.p.mouse.click(5, 895); await settle(r1.p, 300);
t = await panelText(r1.p);
ok("…and it stays dismissed when the bell is opened again", !t.includes(TITLE));
ok("no page errors (mechanical)", r1.errs.length === 0, r1.errs.join(" | "));
await r1.b.close();

const r2 = await launch(seed, { width: 1366, height: 900 });
await login(r2.p, "elec", "elec123"); await settle(r2.p, 1200);
t = await panelText(r2.p);
ok("another department (Electrical) does not see it", !t.includes("Part arrived"));
ok("no page errors (electrical)", r2.errs.length === 0, r2.errs.join(" | "));
await r2.b.close();

// ── 2. Admin: bell + rack, 1366 then 390 ──
const { b, p, errs } = await launch(seed, { width: 1366, height: 900 });
await login(p, "admin", "admin123"); await settle(p, 1200);
t = await panelText(p);
ok("super admin sees the Part arrived alert", t.includes(TITLE));
await p.mouse.click(5, 895); await settle(p, 300);
await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1500);
for (const vp of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = String(vp.width);
  await p.setViewportSize(vp); await settle(p, 600);
  const red = p.locator("[data-slot='M-10-1#2'] [data-rack-empty-overdue]");
  await red.scrollIntoViewIfNeeded().catch(() => {});
  ok(`${tag}: unit emptied 3 days ago shows "Not filled for 3 days"`, (await red.count()) === 1 && (await red.innerText()).trim() === "Not filled for 3 days", await red.count() ? await red.innerText() : "missing");
  ok(`${tag}: …visible on screen`, await red.isVisible().catch(() => false));
  const shadow = await p.locator("[data-slot='M-10-1#2']").evaluate((el) => getComputedStyle(el).boxShadow);
  ok(`${tag}: …and the crate turns red`, /220, 38, 38/.test(shadow), shadow);
  ok(`${tag}: …tooltip says since when (IST)`, /^Empty since .+ IST$/.test(await red.getAttribute("title") || ""));
  ok(`${tag}: unit emptied 10 h ago is not red`, (await p.locator("[data-slot='M-10-1#1'] [data-rack-empty-overdue]").count()) === 0 && (await p.locator("[data-slot='M-10-1#1'] [data-rack-fill]").count()) === 1);
  ok(`${tag}: unit with no record is not red`, (await p.locator("[data-slot='R-10-1#1']").count()) === 1 && (await p.locator("[data-slot='R-10-1#1'] [data-rack-empty-overdue]").count()) === 0);
  const fits = await red.evaluate((el) => { const r = el.getBoundingClientRect(); const c = el.closest("[data-slot]").getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && document.documentElement.scrollWidth <= window.innerWidth + 1; }).catch(() => false);
  ok(`${tag}: red label fits inside the crate, no sideways scroll`, fits);
}
ok("no page errors (admin)", errs.length === 0, errs.join(" | "));
await done(b);
