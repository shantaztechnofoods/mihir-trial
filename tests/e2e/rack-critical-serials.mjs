// Rack — critical part serials (2026-12-10; owner 11:04 IST, preview yes 14:23 IST). LOCAL TEST DATA ONLY.
// A machine sitting on the rack shows its critical parts and their serial numbers in one tap:
// the "Serials (N)" chip on the rack card opens the Rack Details panel on its "Critical Serials"
// tab — item name + code, qty, every serial (numbered), Confirmed for a part without a serial,
// who issued it and when, and a serial received later on a pending job joined to the same part.
// Read-only for everyone except the Super Admin, who may correct a wrong serial (owner 14:35 IST):
// pencil on a serial → right serial + reason → "Are you sure?" old → new → saved in the record it came
// from (BOM issue row / pending-part receipt), audit row written, the machine report shows the new serial,
// a duplicate is refused naming the machine, stock unchanged; Admin and Production Head see no pencil.
// Checked at 1366 and 390, light and dark.
import { launch, login, settle, makeOk, ls } from "./lib/helpers.mjs";
const seedSrc = (dark) => `(() => {
  const iso = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const S = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  localStorage.clear();
  ${dark ? 'localStorage.setItem("erp_theme_mode", "dark");' : ""}
  S("erp_users", [{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_adm", username: "adm", password: pw("adm123"), fullName: "Office Admin", role: "Admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] }]);
  const it = (id, code, name, stock, crit, type) => ({ id, code, name, unit: "Nos", stock, min: 1, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], isCritical: crit, outwardInputType: type || "checkbox" });
  S("erp_items", {
    Electrical: [it(1, "CTL-24V", "Controller card 24V", 60, true, "serial"), it(2, "MTR-05", "Motor 0.5 HP", 8, true, "serial"), it(3, "MTR-3HP", "Main motor 3 HP", 6, true, "serial")],
    Mechanical: [it(4, "GBX-140", "Gearbox 1:40", 9, true, "serial"), it(5, "BRG-6205", "Bearing 6205", 80, true, "checkbox"), it(6, "SEAL-45", "Oil seal 45 mm", 30, true, "checkbox"), it(7, "BLT-M10", "Bolt set M10", 400, false)],
  });
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  S("erp_bomdefs", {
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "BLT-M10", qty: 12 }] },
    "M-20": { label: "Kneading Machine 20kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "GBX-140", qty: 2 }, { code: "MTR-3HP", qty: 2 }, { code: "SEAL-45", qty: 2 }, { code: "BLT-M10", qty: 24 }] },
    "R-20": { label: "Rack set 20kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "MTR-05", qty: 1 }, { code: "CTL-24V", qty: 32 }, { code: "BRG-6205", qty: 4 }, { code: "BLT-M10", qty: 12 }] },
  });
  const ctl = Array.from({ length: 32 }, (_, i) => "CTL24-2612-" + String(i + 1).padStart(3, "0"));
  S("erp_machines", [
    { id: 200, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-M10-0451", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: iso(22), rackSlot: "M-10-1#1", issueId: 9100, createdDate: "09 Dec 2026", history: [] },
    { id: 201, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0457", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: iso(20), rackSlot: "M-20-1#1", issueId: 9101, createdDate: "09 Dec 2026", history: [] },
    { id: 203, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0450", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: iso(30), issueId: 9103, createdDate: "08 Dec 2026", history: [] },
    { id: 202, bomKey: "R-20", bomLabel: "Rack set 20kg", serialNo: "SN-R20-0458", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: iso(19), rackSlot: "R-20-1#1", issueId: 9102, createdDate: "09 Dec 2026", history: [] },
  ]);
  S("erp_outward", [
    { id: 9100, date: iso(22).slice(0, 10), ref: "M-10", label: "Kneading Machine 10kg", serialNo: "SN-M10-0451", units: 1, items: [{ code: "BLT-M10", name: "Bolt set M10", unit: "Nos", issueQty: 12 }] },
    { id: 9101, date: iso(20).slice(0, 10), ref: "M-20", label: "Kneading Machine 20kg", serialNo: "SN-M20-0457", units: 1, items: [
      { code: "GBX-140", name: "Gearbox 1:40", unit: "Nos", issueQty: 2, criticalInput: { type: "serial", serials: ["GB140-88213", "GB140-88214"] } },
      { code: "MTR-3HP", name: "Main motor 3 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-240917"] } },
      { code: "SEAL-45", name: "Oil seal 45 mm", unit: "Nos", issueQty: 2, criticalInput: { type: "checkbox", confirmed: true } },
      { code: "BLT-M10", name: "Bolt set M10", unit: "Nos", issueQty: 24 } ] },
    { id: 9103, date: iso(30).slice(0, 10), ref: "M-20", label: "Kneading Machine 20kg", serialNo: "SN-M20-0450", units: 1, items: [
      { code: "GBX-140", name: "Gearbox 1:40", unit: "Nos", issueQty: 2, criticalInput: { type: "serial", serials: ["GB140-77776", "GB140-77777"] } } ] },
    { id: 9102, date: iso(19).slice(0, 10), ref: "R-20", label: "Rack set 20kg", serialNo: "SN-R20-0458", units: 1, items: [
      { code: "MTR-05", name: "Motor 0.5 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["CG05-771203"] } },
      { code: "CTL-24V", name: "Controller card 24V", unit: "Nos", issueQty: 32, criticalInput: { type: "serial", serials: ctl } },
      { code: "BRG-6205", name: "Bearing 6205", unit: "Nos", issueQty: 4, criticalInput: { type: "checkbox", confirmed: true } },
      { code: "BLT-M10", name: "Bolt set M10", unit: "Nos", issueQty: 12 } ] },
  ]);
  S("erp_audit", [
    { id: 8102, ts: iso(19), date: "09 Dec 2026", user: "Sunil (Stores)", type: "outward_bom", module: "Outward", action: "BOM Issued: R-20 × 1", ref: "R-20", serialNo: "SN-R20-0458", details: {} },
    { id: 8101, ts: iso(20), date: "09 Dec 2026", user: "Sunil (Stores)", type: "outward_bom", module: "Outward", action: "BOM Issued: M-20 × 1", ref: "M-20", serialNo: "SN-M20-0457", details: {} },
  ]);
  S("erp_pending_handover_items", [
    { id: 61, machineId: 201, description: "Part not issued at BOM Outward: Main motor 3 HP", itemCode: "MTR-3HP", itemName: "Main motor 3 HP", qty: 1, critical: true, source: "not_issued", assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "resolved", raisedAt: iso(20), receivedAt: iso(3), resolvedAt: iso(3), receivedQty: 1,
      receipts: [{ id: 1, qtyReceived: 1, receivedAt: iso(3), receivedByName: "Mahesh (Stores)", verification: { kind: "serial", critical: true, serials: ["KM3-240988"] } }] },
  ]);
  for (const k of ["erp_handovers", "erp_pending", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments"]) localStorage.setItem(k, "[]");
})()`;

const { ok, done } = makeOk();
for (const [dark, w, h, tag] of [[false, 1366, 768, "1366"], [false, 390, 844, "390"], [true, 390, 844, "390 dark"]]) {
  const { b, p, errs } = await launch(seedSrc(dark), { width: 1200, height: 1000 });
  await login(p, "admin", "admin123");
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 800);
  await p.locator("[data-set='M-20-1#1']").waitFor({ timeout: 15000 });
  const before = JSON.stringify([await ls(p, "erp_machines"), await ls(p, "erp_outward"), await ls(p, "erp_pending_handover_items")]);
  const chipR = p.locator("[data-rack-serials-chip='R-20-1#1']");
  const chipM = p.locator("[data-rack-serials-chip='M-20-1#1']");
  ok(`${tag}: rack cards show the chip with the serial count`, (await chipR.innerText()).includes("Serials (33)") && (await chipM.innerText()).includes("Serials (4)"));
  ok(`${tag}: no chip on a machine without critical parts`, await p.locator("[data-rack-serials-chip='M-10-1#1']").count() === 0);
  await chipR.evaluate((el) => el.scrollIntoView({ block: "center" })); await chipR.click(); await settle(p, 900);
  const dlg = p.locator("[role=dialog]");
  ok(`${tag}: one tap opens the panel on the Critical Serials tab`, await dlg.locator("[role=tab][aria-selected=true]:has([data-rack-tab-label=serials])").count() === 1 && await dlg.locator("[data-rack-serials='SN-R20-0458']").count() === 1);
  ok(`${tag}: summary — 3 critical parts, 33 serials, 3/3 recorded`, (await dlg.locator("[data-rcs-parts]").innerText()) === "3" && (await dlg.locator("[data-rcs-serials]").innerText()) === "33" && (await dlg.locator("[data-rcs-done]").innerText()).replace(/\s/g, "") === "3/3");
  const ctlSerials = await dlg.locator("[data-rack-serial-item='CTL-24V'] [data-serial-no]").evaluateAll((els) => els.map((e) => e.getAttribute("data-serial-no")));
  ok(`${tag}: all 32 controller serials listed in order`, ctlSerials.length === 32 && ctlSerials[0] === "CTL24-2612-001" && ctlSerials[31] === "CTL24-2612-032");
  ok(`${tag}: name, code, qty and issuer shown`, /Controller card 24V/.test(await dlg.locator("[data-rack-serial-item='CTL-24V']").innerText()) && /CTL-24V/.test(await dlg.locator("[data-rack-serial-item='CTL-24V']").innerText()) && /Qty 32/.test(await dlg.locator("[data-rack-serial-item='CTL-24V']").innerText()) && /Issued with BOM · by Sunil \(Stores\)/.test(await dlg.locator("[data-rack-serial-item='CTL-24V'] [data-rack-serial-source]").innerText()));
  ok(`${tag}: a part without a serial reads Confirmed`, /Confirmed/.test(await dlg.locator("[data-rack-serial-item='BRG-6205']").innerText()));
  ok(`${tag}: bolt set (not critical) is not listed`, await dlg.locator("[data-rack-serial-item='BLT-M10']").count() === 0);
  // the serial grid never overflows its card (long lists stay readable)
  const fit = await dlg.locator("[data-rack-serial-item='CTL-24V']").evaluate((li) => { const r = li.getBoundingClientRect(); return [...li.querySelectorAll("[data-serial-no]")].every((s) => { const q = s.getBoundingClientRect(); return q.left >= r.left - 0.5 && q.right <= r.right + 0.5; }); });
  ok(`${tag}: serial grid stays inside its card`, fit);
  const tabsFit = await dlg.locator("[role=tablist]").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  ok(`${tag}: the four tabs fit the panel`, tabsFit);
  await dlg.locator("[data-rack-serial-find]").fill("017"); await settle(p, 300);
  const shown = await dlg.locator("[data-serial-no]").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
  ok(`${tag}: Find serial "017" shows only serial no. 17`, shown.length === 1 && shown[0] === "17 CTL24-2612-017", JSON.stringify(shown));
  await dlg.locator("button[aria-label=Close]").click(); await settle(p, 500);
  await chipM.evaluate((el) => el.scrollIntoView({ block: "center" })); await chipM.click(); await settle(p, 900);
  const motor = dlg.locator("[data-rack-serial-item='MTR-3HP']");
  const ms = await motor.locator("[data-serial-no]").evaluateAll((els) => els.map((e) => e.getAttribute("data-serial-no")));
  const src = await motor.locator("[data-rack-serial-source]").allInnerTexts();
  ok(`${tag}: M-20 motor — BOM serial + serial received later on ONE card, qty 2`, ms.join() === "KM3-240917,KM3-240988" && /Qty 2/.test(await motor.innerText()));
  ok(`${tag}: each motor serial says how / who`, src.length === 2 && /^Serial 1 · Issued with BOM · by Sunil/.test(src[0]) && /^Serial 2 · Received on a pending job · by Mahesh \(Stores\)/.test(src[1]), JSON.stringify(src));
  ok(`${tag}: M-20 gearboxes — 2 serials`, (await dlg.locator("[data-rack-serial-item='GBX-140'] [data-serial-no]").count()) === 2);
  await dlg.locator("button[aria-label=Close]").click(); await settle(p, 500);
  await p.locator("[data-slot='M-10-1#1']").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.locator("[data-slot='M-10-1#1']").click(); await settle(p, 700);
  await dlg.locator("[role=tab]:has([data-rack-tab-label=serials])").click(); await settle(p, 300);
  ok(`${tag}: machine without critical parts — clear empty state`, /No critical parts on this machine/.test(await dlg.locator("[data-rack-serials=none]").innerText()));
  await dlg.locator("button[aria-label=Close]").click(); await settle(p, 400);
  const after = JSON.stringify([await ls(p, "erp_machines"), await ls(p, "erp_outward"), await ls(p, "erp_pending_handover_items")]);
  ok(`${tag}: read-only — machines, outward and pending jobs unchanged`, before === after);
  ok(`${tag}: no horizontal page scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Super Admin corrects a serial (owner 2026-12-10 14:35 IST) ────────────────
const openRack = async (p, slot) => {
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200);
  const chip = p.locator(`[data-rack-serials-chip='${slot}']`); await chip.waitFor({ timeout: 15000 });
  await chip.evaluate((el) => el.scrollIntoView({ block: "center" })); await chip.click(); await settle(p, 900);
  return p.locator("[role=dialog]").first();
};
{
  const { b, p, errs } = await launch(seedSrc(false), { width: 1366, height: 900 });
  await login(p, "admin", "admin123");
  const stockBefore = JSON.stringify(await ls(p, "erp_items"));
  const dlg = await openRack(p, "M-20-1#1");
  ok("super admin: a pencil on every correctable serial (2 gearboxes + 2 motors), none on the oil seal", await dlg.locator("[data-serial-fix]").count() === 4 && await dlg.locator("[data-rack-serial-item='SEAL-45'] [data-serial-fix]").count() === 0);
  await dlg.locator("[data-serial-fix='GB140-88214']").click(); await settle(p, 400);
  const sheet = p.locator("[data-serial-fix-sheet]");
  ok("the correct-serial sheet opens over the panel with the current serial", await sheet.count() === 1 && (await sheet.locator("[data-fix-old]").innerText()) === "GB140-88214");
  await sheet.locator("#rcs-fix-serial").fill("GB140-77777"); await sheet.locator("#rcs-fix-reason").fill("Staff typed it wrong");
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300);
  ok("duplicate on another machine refused, naming that machine", /SN-M20-0450/.test(await sheet.locator("[data-fix-error]").innerText()) && await sheet.locator("#rcs-fix-serial[aria-invalid=true]").count() === 1);
  await sheet.locator("#rcs-fix-serial").fill("GB140-88213");
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300);
  ok("duplicate on the same machine refused", /SN-M20-0457/.test(await sheet.locator("[data-fix-error]").innerText()));
  await sheet.locator("#rcs-fix-serial").fill("GB140-88241"); await sheet.locator("#rcs-fix-reason").fill("");
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300);
  ok("reason is required (the reason box turns red)", await sheet.locator("#rcs-fix-reason[aria-invalid=true]").count() === 1);
  await sheet.locator("#rcs-fix-reason").fill("Staff swapped two digits");
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300);
  ok("Are you sure? shows old → new", /GB140-88214\s*→\s*GB140-88241/.test(await sheet.locator("[data-fix-compare]").innerText()));
  await sheet.locator("[data-fix-save]").click(); await settle(p, 900);
  ok("saved: the sheet closes and the grid shows the new serial", await p.locator("[data-serial-fix-sheet]").count() === 0
    && (await dlg.locator("[data-rack-serial-item='GBX-140'] [data-serial-no]").evaluateAll((els) => els.map((e) => e.getAttribute("data-serial-no")))).join() === "GB140-88213,GB140-88241");
  const ow = (await ls(p, "erp_outward")).find((e) => e.id === 9101);
  ok("saved in the BOM issue row only: that one serial changed, qty and other lines kept",
    JSON.stringify(ow.items.find((x) => x.code === "GBX-140").criticalInput.serials) === '["GB140-88213","GB140-88241"]' && ow.items.find((x) => x.code === "GBX-140").issueQty === 2
    && JSON.stringify(ow.items.find((x) => x.code === "MTR-3HP").criticalInput.serials) === '["KM3-240917"]');
  // the motor received later on a pending job: corrected in its receipt
  await dlg.locator("[data-serial-fix='KM3-240988']").click(); await settle(p, 400);
  await sheet.locator("#rcs-fix-serial").fill("KM3-240989"); await sheet.locator("#rcs-fix-reason").fill("Label read wrong at receiving");
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300); await sheet.locator("[data-fix-save]").click(); await settle(p, 900);
  const rc = (await ls(p, "erp_pending_handover_items")).find((x) => x.id === 61).receipts[0];
  ok("a serial received later is corrected in its pending-part receipt (qty and receiver kept)", JSON.stringify(rc.verification.serials) === '["KM3-240989"]' && rc.qtyReceived === 1 && rc.receivedByName === "Mahesh (Stores)");
  const au = (await ls(p, "erp_audit")).filter((a) => a.type === "critical_serial_corrected");
  const g = au.find((a) => a.itemCode === "GBX-140");
  ok("audit: one critical_serial_corrected row per correction with old → new, machine, item and reason",
    au.length === 2 && g && g.oldValue.serial === "GB140-88214" && g.newValue.serial === "GB140-88241" && g.serialNo === "SN-M20-0457" && g.details.reason === "Staff swapped two digits" && g.details.source === "outward" && g.user === "Super Admin");
  ok("stock is unchanged", JSON.stringify(await ls(p, "erp_items")) === stockBefore);
  await dlg.locator("button[aria-label=Close]").first().click(); await settle(p, 500);
  // the machine report shows the corrected serials
  await p.locator("[data-reports-menu]").click(); await settle(p, 300);
  await p.locator(`[data-report-option="company"] [data-report-machine-pick]`).selectOption("201");
  await p.locator(`[data-report-open="company"]`).click(); await settle(p, 1200);
  const crit = await p.locator("[data-report-critical]").first().innerText();
  ok("machine report shows the corrected serials, not the old ones", crit.includes("GB140-88241") && crit.includes("KM3-240989") && !crit.includes("GB140-88214") && !crit.includes("KM3-240988"));
  ok("super admin: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
for (const [user, pass, who] of [["adm", "adm123", "Admin"], ["head", "head123", "Production Head"]]) {
  const { b, p, errs } = await launch(seedSrc(false), { width: 1366, height: 900 });
  await login(p, user, pass);
  const dlg = await openRack(p, "M-20-1#1");
  ok(`${who}: sees the serials but no pencil (read-only)`, await dlg.locator("[data-serial-no]").count() === 4 && await dlg.locator("[data-serial-fix]").count() === 0);
  ok(`${who}: no page errors`, errs.length === 0, errs.join(" | "));
  if (who === "Production Head") await done(b); else await b.close();
}
