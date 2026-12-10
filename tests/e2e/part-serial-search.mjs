// Global search — find a machine by a critical part serial (owner 2026-12-10 17:46 IST). LOCAL TEST DATA ONLY.
// Super Admin / Admin type a part serial (motor, PLC, AC drive …) — case, spaces and dashes ignored,
// prefix match — and see a "Part serial" group: the machine, item, date and source; a tap opens that
// machine's Machine journey report. Worker / staff roles never see the group (owner: no search on staff
// phones). Read-only: no record changes. Checked at 1366 and 390.
import { launch, login, settle, makeOk, ls } from "./lib/helpers.mjs";
const seedSrc = () => `(() => {
  const iso = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const S = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  localStorage.clear();
  S("erp_users", [{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_adm", username: "adm", password: pw("adm123"), fullName: "Office Admin", role: "Admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_store", username: "store", password: pw("store123"), fullName: "Sunil (Stores)", role: "Store Manager", status: "active" },
    { id: "u_prod", username: "prod", password: pw("prod123"), fullName: "Ramesh (Assembly)", role: "Production", status: "active", departments: ["Assembly"] }]);
  const it = (id, code, name, crit, type) => ({ id, code, name, unit: "Nos", stock: 9, min: 1, status: "safe", trend: [9, 9, 9, 9, 9], history: [], isCritical: crit, outwardInputType: type || "serial" });
  S("erp_items", { Electrical: [it(1, "MTR-3HP", "Main motor 3 HP", true), it(2, "PLC-S7", "PLC S7-1200", true), it(3, "VFD-2K", "AC drive 2.2 kW", true)], Mechanical: [it(4, "BLT-M10", "Bolt set M10", false, "checkbox")] });
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  S("erp_bomdefs", { "M-20": { label: "Kneading Machine 20kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "MTR-3HP", qty: 1 }, { code: "PLC-S7", qty: 1 }] } });
  S("erp_machines", [
    { id: 201, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0457", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: iso(20), issueId: 9101, createdDate: "09 Dec 2026", history: [] },
    { id: 204, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0444", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: iso(5), issueId: 9104, createdDate: "07 Dec 2026", history: [] },
  ]);
  S("erp_outward", [
    { id: 9101, date: iso(20).slice(0, 10), ref: "M-20", label: "Kneading Machine 20kg", serialNo: "SN-M20-0457", units: 1, items: [
      { code: "MTR-3HP", name: "Main motor 3 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-240917"] } },
      { code: "PLC-S7", name: "PLC S7-1200", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["S7 1200 AB 778"] } },
      { code: "BLT-M10", name: "Bolt set M10", unit: "Nos", issueQty: 24 } ] },
    { id: 9104, date: iso(80).slice(0, 10), ref: "M-20", label: "Kneading Machine 20kg", serialNo: "SN-M20-0444", units: 1, items: [
      { code: "MTR-3HP", name: "Main motor 3 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-250001"] } } ] },
  ]);
  S("erp_audit", [{ id: 8101, ts: iso(20), date: "09 Dec 2026", user: "Sunil (Stores)", type: "outward_bom", module: "Outward", action: "BOM Issued: M-20 × 1", ref: "M-20", serialNo: "SN-M20-0457", details: {} }]);
  S("erp_pending_handover_items", [
    { id: 61, machineId: 204, description: "AC drive replaced", itemCode: "VFD-2K", itemName: "AC drive 2.2 kW", qty: 1, critical: true, kind: "owed", source: "not_issued", assignedDepartment: "Stores", raisedInDepartment: "Mechanical", status: "resolved", raisedAt: iso(6), receivedAt: iso(3), resolvedAt: iso(3), receivedQty: 1,
      receipts: [{ id: 1, qtyReceived: 1, receivedAt: iso(3), receivedByName: "Mahesh (Stores)", verification: { kind: "serial", critical: true, serials: ["VFD-2K-0099"] } }] },
  ]);
  for (const k of ["erp_handovers", "erp_pending", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments"]) localStorage.setItem(k, "[]");
})()`;

const openSearch = async (p) => {
  await p.keyboard.press("Control+k"); await settle(p, 500);
  const box = p.locator("[data-global-search-input]");
  if (!(await box.count())) { await p.getByRole("button", { name: /^Search( ⌘K)?$/ }).first().click().catch(() => {}); await settle(p, 500); }
  return box;
};
const records = (p) => Promise.all(["erp_machines", "erp_outward", "erp_pending_handover_items", "erp_items"].map((k) => ls(p, k))).then(JSON.stringify);

const { ok, done } = makeOk();
for (const [user, pass, who] of [["admin", "admin123", "Super Admin"], ["adm", "adm123", "Admin"]]) for (const [w, h] of [[1366, 900], [390, 844]]) {
  const tag = `${who} ${w}`;
  const { b, p, errs } = await launch(seedSrc(), { width: 1200, height: 1000 });
  await login(p, user, pass);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 600);
  const before = await records(p);
  const box = await openSearch(p);
  ok(`${tag}: search opens`, await box.count() === 1);
  ok(`${tag}: the empty search lists Part serials`, /Part serials/.test(await p.locator("[role=dialog][aria-label=Search]").innerText()));
  await box.fill("km3 2409"); await settle(p, 600);
  const grp = p.locator("[data-part-serial-results]");
  ok(`${tag}: "km3 2409" (case, space, no dash) shows the Part serial group`, await grp.count() === 1 && /Part serial/i.test(await grp.innerText()));
  const row = grp.locator("[data-part-serial-row='KM3-240917']");
  const t = (await row.count()) ? await row.innerText() : "";
  ok(`${tag}: the row names serial, machine, item and source`, /KM3-240917/.test(t) && /SN-M20-0457/.test(t) && /Main motor 3 HP \(MTR-3HP\)/.test(t) && /Issued with BOM/.test(t), t.replace(/\s+/g, " "));
  ok(`${tag}: prefix match only — the other motor (KM3-250001) is not listed`, await grp.locator("[data-part-serial-row='KM3-250001']").count() === 0);
  await box.fill("vfd2k"); await settle(p, 500);
  const vfd = p.locator("[data-part-serial-row='VFD-2K-0099']");
  ok(`${tag}: a serial received on a pending job is found ("vfd2k")`, await vfd.count() === 1 && /SN-M20-0444/.test(await vfd.innerText()) && /Received on a pending job/.test(await vfd.innerText()));
  await box.fill("S7-1200-AB"); await settle(p, 500);
  ok(`${tag}: dashes typed, spaces stored — still found`, await p.locator("[data-part-serial-row='S7 1200 AB 778']").count() === 1);
  if (w >= 768) {
    const r = await p.locator("[data-part-serial-row='S7 1200 AB 778']").boundingBox();
    ok(`${tag}: the row is a comfortable tap target`, r && r.height >= 40, r && String(r.height));
  } else {
    ok(`${tag}: no horizontal scroll in the search`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  await box.fill("km3-2409"); await settle(p, 500);
  await p.locator("[data-part-serial-row='KM3-240917']").click(); await settle(p, 1500);
  ok(`${tag}: tap opens the Report Center`, await p.locator("main[data-page=reports]").count() === 1 && await p.locator("[data-global-search-input]").count() === 0);
  const sel = p.locator("select").filter({ has: p.locator("option[value='201']") }).first();
  ok(`${tag}: Machine journey of that machine is open`, (await sel.count()) === 1 && (await sel.inputValue()) === "201");
  ok(`${tag}: read-only — machines, outward, pending jobs and stock unchanged`, (await records(p)) === before);
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}

// Worker / staff roles: the group never shows (owner: no search on staff phones; admin-level only).
for (const [user, pass, who] of [["head", "head123", "Production Head"], ["store", "store123", "Store Manager"], ["prod", "prod123", "Production"]]) for (const [w, h] of [[1366, 900], [390, 844]]) {
  const tag = `${who} ${w}`;
  const { b, p, errs } = await launch(seedSrc(), { width: 1200, height: 1000 });
  await login(p, user, pass);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 600);
  const box = await openSearch(p);
  if (await box.count()) {
    ok(`${tag}: the empty search does not offer Part serials`, !/Part serials/.test(await p.locator("[role=dialog][aria-label=Search]").innerText()));
    for (const q of ["km3", "KM3-240917", "vfd2k"]) {
      await box.fill(q); await settle(p, 500);
      ok(`${tag}: "${q}" shows no Part serial group`, await p.locator("[data-part-serial-results], [data-part-serial-row]").count() === 0);
    }
  } else {
    ok(`${tag}: no search on this screen — nothing to show`, true);
  }
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}
await done({ close: async () => {} });   // every browser above is already closed
