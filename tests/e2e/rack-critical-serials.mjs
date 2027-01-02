// Rack — critical part serials (2026-12-10; owner 11:04 IST, preview yes 14:23 IST). LOCAL TEST DATA ONLY.
// A machine sitting on the rack shows its critical parts and their serial numbers in one tap:
// the "Serials (N)" chip on the rack card opens the Rack Details panel on its "Critical Serials"
// tab — item name + code, qty, every serial (numbered), Confirmed for a part without a serial,
// who issued it and when, and a serial received later on a pending job joined to the same part.
// Read-only for everyone except the Super Admin, who may correct a wrong serial (owner 14:35 IST):
// pencil on a serial → right serial + reason → "Are you sure?" old → new → saved in the record it came
// from (BOM issue row / pending-part receipt), audit row written, the machine report shows the new serial,
// a duplicate is refused naming the machine, stock unchanged; Production Head sees no pencil.
// 2026-12-14 11:49 IST (owner): Admin gets the pencil too, "+ Add serial" for a missing serial and
// "Change" for the machine's MAIN serial — on a READY machine as well (checked at 1366 and 390).
// Checked at 1366 and 390, light and dark.
import { launch, login, settle, makeOk, ls, revealInMore } from "./lib/helpers.mjs";
const seedSrc = (dark, long = false) => `(() => {
  const iso = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const S = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  localStorage.clear();
  ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"].forEach((k) => localStorage.setItem("erp_admin_fold:" + k, "1"));   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  ${dark ? 'localStorage.setItem("erp_theme_mode", "dark");' : ""}
  S("erp_users", [{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_adm", username: "adm", password: pw("adm123"), fullName: "Office Admin", role: "Admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] }]);
  const it = (id, code, name, stock, crit, type) => ({ id, code, name, unit: "Nos", stock, min: 1, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], isCritical: crit, outwardInputType: type || "checkbox" });
  S("erp_items", {
    Electrical: [it(1, "CTL-24V", "Controller card 24V", 60, true, "serial"), it(2, "MTR-05", "Motor 0.5 HP", 8, true, "serial"), it(3, "MTR-3HP", "Main motor 3 HP", 6, true, "serial")],
    Mechanical: [it(8, "PRX-30", "Proximity sensor M30", 20, true, "serial"), it(4, "GBX-140", "Gearbox 1:40", 9, true, "serial"), it(5, "BRG-6205", "Bearing 6205", 80, true, "checkbox"), it(6, "SEAL-45", "Oil seal 45 mm", 30, true, "checkbox"), it(7, "BLT-M10", "Bolt set M10", 400, false)],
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
    { id: 204, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0444", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: iso(5), issueId: 9104, createdDate: "07 Dec 2026", history: [] },
    { id: 205, bomKey: "R-20", bomLabel: "Rack set 20kg", serialNo: "SN-R20-0441", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: iso(6), issueId: 9105, holdActive: true, holdReason: "Waiting for customer drawing", holdAt: iso(2), createdDate: "06 Dec 2026", history: [] },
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
    { id: 9104, date: iso(80).slice(0, 10), ref: "M-20", label: "Kneading Machine 20kg", serialNo: "SN-M20-0444", units: 1, items: [
      { code: "GBX-140", name: "Gearbox 1:40", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["GB140-90001"] } },
      { code: "MTR-3HP", name: "Main motor 3 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-250001"] } } ] },
    { id: 9105, date: iso(90).slice(0, 10), ref: "R-20", label: "Rack set 20kg", serialNo: "SN-R20-0441", units: 1, items: [
      { code: "CTL-24V", name: "Controller card 24V", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["CTL24-2612-901"] } } ] },
    { id: 9102, date: iso(19).slice(0, 10), ref: "R-20", label: "Rack set 20kg", serialNo: "SN-R20-0458", units: 1, items: [
      { code: "MTR-05", name: "Motor 0.5 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["CG05-771203"] } },
      { code: "CTL-24V", name: "Controller card 24V", unit: "Nos", issueQty: 32, criticalInput: { type: "serial", serials: ctl } },
      { code: "BRG-6205", name: "Bearing 6205", unit: "Nos", issueQty: 4, criticalInput: { type: "checkbox", confirmed: true } },
      ${long ? '{ code: "PRX-30", name: "Proximity sensor M30", unit: "Nos", issueQty: 7, criticalInput: { type: "serial", serials: ["PRX30-0001", "PRX30-0002", "PRX30-0003", "PRX30-0004", "PRX30-0005", "PRX30-0006", "PRX30-LONG-SERIAL-2612-000000001A"] } },' : ""}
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
for (const [user, pass, who] of [["head", "head123", "Production Head"]]) {
  const { b, p, errs } = await launch(seedSrc(false), { width: 1366, height: 900 });
  await login(p, user, pass);
  const dlg = await openRack(p, "M-20-1#1");
  ok(`${who}: sees the serials but no pencil, no + Add serial, no Change (read-only)`, await dlg.locator("[data-serial-no]").count() === 4 && await dlg.locator("[data-serial-fix], [data-serial-add], [data-machine-serial-change]").count() === 0);
  ok(`${who}: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Serials are never cut (watcher 2026-12-10): 40 serials incl. a 33-char one, real layout ──
for (const [user, pass, who] of [["admin", "admin123", "Super Admin"], ["adm", "adm123", "Admin"]]) for (const [w, h] of [[1366, 900], [390, 844]]) {
  const tag = `${who} ${w}`;
  const { b, p, errs } = await launch(seedSrc(false, true), { width: 1200, height: 1000 });
  await login(p, user, pass);
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 800);
  const chip = p.locator("[data-rack-serials-chip='R-20-1#1']"); await chip.waitFor({ timeout: 15000 });
  ok(`${tag}: the Serials chip is a real button`, await chip.evaluate((el) => el.tagName === "BUTTON"));
  await chip.evaluate((el) => el.scrollIntoView({ block: "center" })); await chip.focus(); await p.keyboard.press("Enter"); await settle(p, 900);
  const dlg = p.locator("[role=dialog]").first();
  ok(`${tag}: keyboard Enter on the chip opens Critical Serials`, await dlg.locator("[role=tab][aria-selected=true]:has([data-rack-tab-label=serials])").count() === 1);
  const cut = await dlg.locator("[data-serial-no]").evaluateAll((els) => els.map((li) => { const t = li.querySelector(".rcs-sn-text"); const cs = getComputedStyle(t); const r = t.getBoundingClientRect(), q = li.getBoundingClientRect();
    return { s: li.getAttribute("data-serial-no"), ok: t.scrollWidth <= t.clientWidth + 1 && cs.textOverflow !== "ellipsis" && t.innerText.trim() === li.getAttribute("data-serial-no") && r.right <= q.right + 0.5 }; }));
  ok(`${tag}: all 40 serials shown in full — none cut, none overflowing (incl. the 33-char one)`, cut.length === 40 && cut.every((x) => x.ok) && cut.some((x) => x.s.length === 33), JSON.stringify(cut.filter((x) => !x.ok).slice(0, 3)));
  if (who === "Super Admin") {
    const sizes = await dlg.locator("[data-serial-fix]").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }));
    ok(`${tag}: pencil on all 40 serials, tap target ${w < 768 ? "≥ 44" : "≥ 36"} px`, sizes.length === 40 && sizes.every((x) => x >= (w < 768 ? 44 : 36) - 0.5), String(Math.min(...sizes)));
  }
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Any stage, on hold too (owner 2026-12-10 15:09 IST): Serials button on every Machine Tracker card ──
const openCardSerials = async (p, id) => {
  let btn = p.locator(`[data-machine-serials-btn='${id}']`);
  if (!(await btn.count())) { await p.locator("[data-mt-filter='hold'], [data-filter='hold']").first().click().catch(() => {}); await settle(p, 800); btn = p.locator(`[data-machine-serials-btn='${id}']`); }
  await revealInMore(p, btn.first());   // 2026-12-15 (MT-03): Serials lives in the card's ⋯ More
  await btn.first().evaluate((el) => el.scrollIntoView({ block: "center" })); openCardSerials.h = await btn.first().evaluate((el) => el.getBoundingClientRect().height); await btn.first().click(); await settle(p, 700);
  return p.locator(`[data-machine-serials-sheet='${id}']`);
};
{
  const { b, p, errs } = await launch(seedSrc(false), { width: 1366, height: 900 });
  await login(p, "admin", "admin123");
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200);
  const sh204 = await openCardSerials(p, 204);
  ok("Mechanical-stage machine: card button opens its critical serials", await sh204.count() === 1 && /SN-M20-0444 · Mechanical/.test(await sh204.innerText()) && await sh204.locator("[data-serial-no='KM3-250001']").count() === 1);
  await sh204.locator("[data-serial-fix='KM3-250001']").click(); await settle(p, 400);
  const sheet = p.locator("[data-serial-fix-sheet]");
  await sheet.locator("#rcs-fix-serial").fill("KM3-250777");
  await sheet.locator("[data-fix-reason-kind='replaced']").click();
  await sheet.locator("#rcs-fix-reason").fill("Old motor burnt in Mechanical, new one fitted");
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300);
  ok("quick reason + own words shown before saving", (await sheet.locator("[data-fix-reason-shown]").innerText()) === "Part replaced (new part fitted) — Old motor burnt in Mechanical, new one fitted");
  await sheet.locator("[data-fix-save]").click(); await settle(p, 900);
  const o204 = (await ls(p, "erp_outward")).find((e) => e.id === 9104);
  ok("Mechanical machine: serial corrected in its BOM issue row", JSON.stringify(o204.items.find((x) => x.code === "MTR-3HP").criticalInput.serials) === '["KM3-250777"]' && await sh204.locator("[data-serial-no='KM3-250777']").count() === 1);
  await sh204.locator("button[aria-label=Close]").first().click(); await settle(p, 400);
  const sh205 = await openCardSerials(p, 205);
  ok("held machine: its card still opens the serials", await sh205.count() === 1 && /ON HOLD/.test(await sh205.innerText()));
  await sh205.locator("[data-serial-fix='CTL24-2612-901']").click(); await settle(p, 400);
  await sheet.locator("#rcs-fix-serial").fill("CTL24-2612-910");
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300);
  ok("no reason picked and none written: the reason box turns red", await sheet.locator("#rcs-fix-reason[aria-invalid=true]").count() === 1);
  await sheet.locator("[data-fix-reason-kind='typo']").click();
  await sheet.locator("[data-fix-review]").click(); await settle(p, 300);
  await sheet.locator("[data-fix-save]").click(); await settle(p, 900);
  const o205 = (await ls(p, "erp_outward")).find((e) => e.id === 9105);
  ok("held machine: serial corrected (a quick reason alone is enough)", JSON.stringify(o205.items[0].criticalInput.serials) === '["CTL24-2612-910"]');
  const au = (await ls(p, "erp_audit")).filter((a) => a.type === "critical_serial_corrected");
  const a204 = au.find((a) => a.serialNo === "SN-M20-0444"), a205 = au.find((a) => a.serialNo === "SN-R20-0441");
  ok("audit: stage, old/new and reason (quick + own words) for both", a204 && a204.details.stage === "Mechanical" && a204.details.reasonKind === "replaced" && a204.oldValue.serial === "KM3-250001" && a204.newValue.serial === "KM3-250777" && /^Part replaced \(new part fitted\) — Old motor burnt/.test(a204.details.reason)
    && a205 && a205.details.stage === "Electrical" && a205.details.reason === "Typing mistake" && a205.details.reasonKind === "typo");
  ok("held machine stays on hold", (await ls(p, "erp_machines")).find((m) => m.id === 205).holdActive === true);
  ok("any stage: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
// Phone: the correct-serial sheet opened from a card's serials sheet sits ON TOP (tappable), not trapped under it.
{
  const { b, p, errs } = await launch(seedSrc(false), { width: 1200, height: 1000 });
  await login(p, "admin", "admin123");
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200);
  await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);
  const sh = await openCardSerials(p, 204);
  const topIs = (sel) => p.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (t === el || el.contains(t)) && r.bottom <= innerHeight && r.top >= 0; }, sel);
  ok("390: the card's Serials button is ≥ 44 px", (openCardSerials.h || 0) >= 43.5, `${openCardSerials.h}`);   // measured when tapped (the ⋯ More panel closes on tap)
  ok("390: card serials sheet — Close is on top and inside the screen", await topIs("[data-machine-serials-sheet='204'] button[aria-label=Close]"));
  await sh.locator("[data-serial-fix='KM3-250001']").click(); await settle(p, 500);
  ok("390: correct-serial sheet over the card sheet — Review, a quick reason and Close are on top and tappable",
    await topIs("[data-serial-fix-sheet] [data-fix-review]") && await topIs("[data-serial-fix-sheet] [data-fix-reason-kind='replaced']") && await topIs("[data-serial-fix-sheet] button[aria-label=Close]"));
  await p.keyboard.press("Escape"); await settle(p, 300);
  ok("390: Escape closes only the correct-serial sheet; the card sheet stays", await p.locator("[data-serial-fix-sheet]").count() === 0 && await sh.count() === 1);
  ok("390 phone sheets: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
{
  const { b, p, errs } = await launch(seedSrc(false), { width: 1366, height: 900 });
  await login(p, "adm", "adm123");
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200);
  const sh = await openCardSerials(p, 204);
  ok("Admin: card sheet titled Edit serial numbers, with a pencil on every serial (2026-12-14)", await sh.count() === 1 && /Edit serial numbers/.test(await sh.innerText()) && await sh.locator("[data-serial-no]").count() === 2 && await sh.locator("[data-serial-fix]").count() === 2);
  ok("Admin: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
// ── Admin on a READY machine (owner 2026-12-14 11:49 IST): add a missing serial, change the MAIN serial ──
const seedReady = (dark) => seedSrc(dark).replace("for (const k of [", `
  const ms = JSON.parse(localStorage.getItem("erp_machines"));
  ms.push({ id: 206, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0401", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "05 Dec 2026", issueId: 9106, createdDate: "01 Dec 2026", history: [] });
  localStorage.setItem("erp_machines", JSON.stringify(ms));
  const ow = JSON.parse(localStorage.getItem("erp_outward"));
  ow.push({ id: 9106, date: iso(300).slice(0, 10), ref: "M-20", label: "Kneading Machine 20kg", serialNo: "SN-M20-0401", units: 1, items: [
    { code: "GBX-140", name: "Gearbox 1:40", unit: "Nos", issueQty: 2, criticalInput: { type: "serial", serials: ["GB140-40001"] } },
    { code: "SEAL-45", name: "Oil seal 45 mm", unit: "Nos", issueQty: 2, criticalInput: { type: "checkbox", confirmed: true } } ] });
  localStorage.setItem("erp_outward", JSON.stringify(ow));
  for (const k of [`);
const openReadySerials = async (p) => {
  let btn = p.locator("[data-machine-serials-btn='206']");
  if (!(await btn.count())) { for (const sel of ["[data-summary-card='completed']", "[data-filter='ready']"]) { const t = p.locator(sel).first(); if (await t.count()) { await t.click().catch(() => {}); await settle(p, 800); if (await btn.count()) break; } } }
  await revealInMore(p, btn.first());
  await btn.first().evaluate((el) => el.scrollIntoView({ block: "center" })); await btn.first().click(); await settle(p, 700);
  return p.locator("[data-machine-serials-sheet='206']");
};
for (const [w, h] of [[1366, 900], [390, 844]]) {
  const tag = `Admin Ready ${w}`;
  const { b, p, errs } = await launch(seedReady(false), { width: 1200, height: 1000 });
  await login(p, "adm", "adm123");
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 800);
  const stockBefore = JSON.stringify(await ls(p, "erp_items"));
  const sh = await openReadySerials(p);
  ok(`${tag}: the READY machine's sheet shows its main serial with Change`, await sh.count() === 1 && (await sh.locator("[data-machine-serial-now]").innerText()) === "SN-M20-0401" && await sh.locator("[data-machine-serial-change]").count() === 1);
  ok(`${tag}: + Add serial on the gearbox (1 of 2), none on the Confirmed seal`, await sh.locator("[data-serial-add='GBX-140']").count() === 1 && await sh.locator("[data-serial-add='SEAL-45']").count() === 0);
  const tap = await sh.locator("[data-serial-add='GBX-140'], [data-machine-serial-change]").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  ok(`${tag}: Add / Change tap targets ${w < 768 ? "≥ 44" : "≥ 36"} px`, tap.every((x) => x >= (w < 768 ? 44 : 36) - 0.5), String(tap));
  await sh.locator("[data-serial-add='GBX-140']").click(); await settle(p, 400);
  const fx = p.locator("[data-serial-fix-sheet]");
  ok(`${tag}: Add serial number sheet opens`, /Add serial number/.test(await fx.innerText()));
  await fx.locator("#rcs-fix-serial").fill("GB140-77777"); await fx.locator("#rcs-fix-reason").fill("Missed at BOM issue");
  await fx.locator("[data-fix-review]").click(); await settle(p, 300);
  ok(`${tag}: a duplicate serial is refused naming the machine`, /SN-M20-0450/.test(await fx.locator("[data-fix-error]").innerText()));
  await fx.locator("#rcs-fix-serial").fill("GB140-40002");
  await fx.locator("[data-fix-review]").click(); await settle(p, 300);
  await fx.locator("[data-fix-save]").click(); await settle(p, 900);
  const o = (await ls(p, "erp_outward")).find((e) => e.id === 9106);
  ok(`${tag}: serial added to the BOM issue row; + Add serial gone (2 of 2)`, JSON.stringify(o.items[0].criticalInput.serials) === '["GB140-40001","GB140-40002"]' && await sh.locator("[data-serial-add='GBX-140']").count() === 0 && await sh.locator("[data-serial-no='GB140-40002']").count() === 1);
  await sh.locator("[data-machine-serial-change]").click(); await settle(p, 400);
  ok(`${tag}: Change machine serial number sheet shows the current serial`, /Change machine serial number/.test(await fx.innerText()) && (await fx.locator("[data-fix-old]").innerText()) === "SN-M20-0401");
  await fx.locator("#rcs-fix-serial").fill("SN-M20-0444"); await fx.locator("[data-fix-reason-kind='typo']").click();
  await fx.locator("[data-fix-review]").click(); await settle(p, 300);
  ok(`${tag}: a main serial used by another M-20 is refused`, /another M-20 machine/.test(await fx.locator("[data-fix-error]").innerText()));
  ok(`${tag}: the sheet's buttons stay inside the screen`, await fx.locator("[data-fix-review]").evaluate((el) => { const r = el.getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight; }));
  await fx.locator("#rcs-fix-serial").fill("SN-M20-0411");
  await fx.locator("[data-fix-review]").click(); await settle(p, 300);
  ok(`${tag}: Are you sure? shows old → new`, /SN-M20-0401\s*→\s*SN-M20-0411/.test(await fx.locator("[data-fix-compare]").innerText()));
  await fx.locator("[data-fix-save]").click(); await settle(p, 900);
  const m = (await ls(p, "erp_machines")).find((x) => x.id === 206);
  const o2 = (await ls(p, "erp_outward")).find((e) => e.id === 9106);
  ok(`${tag}: main serial changed; stage stays Ready; its BOM issue row follows`, m.serialNo === "SN-M20-0411" && m.stage === "Ready" && m.status === "completed" && o2.serialNo === "SN-M20-0411");
  const au = await ls(p, "erp_audit");
  ok(`${tag}: audit — critical_serial_added and machine_serial_changed (old → new, reason)`, au.some((a) => a.type === "critical_serial_added" && a.newValue.serial === "GB140-40002")
    && au.some((a) => a.type === "machine_serial_changed" && a.oldValue.serialNo === "SN-M20-0401" && a.newValue.serialNo === "SN-M20-0411" && a.details.reason === "Typing mistake"));
  ok(`${tag}: stock unchanged`, JSON.stringify(await ls(p, "erp_items")) === stockBefore);
  ok(`${tag}: no horizontal page scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  if (w === 390) await done(b); else await b.close();
}
