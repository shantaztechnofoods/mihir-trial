// 2027-01-01 (owner 18:39, migration 124) — the Production Head has FULL Machine Tracker authority, from one organised place.
//   "ये सब तो वही करेंगे कंप्लीट और इश्यू डिपार्टमेंट में जो काम करते हैं, बट एक अथॉरिटी भी होनी चाहिए ... प्रोडक्शन हेड के पास सारी अथॉरिटी
//    रहनी चाहिए मशीन ट्रैकर की ... अच्छे से ऑर्गेनाइज हो वो उसको इंटरफेस के समझ ही आ जाना चाहिए कि इधर से ऐसे ऑपरेट करना"
// At 1366 and 390, as the Production Head (no department of his own), from "Operate any department": Accept into Mechanical
// (the same Accept popup, signature required) → accepted_by = the head; Finish & send an Electrical machine to Trial → sent_by
// = the head; Work completed on a job Assembly owes → resolved_by = the head, and the jobs list then says "Completed by Prakash
// (Head)"; Dispatch a Ready machine opens the Dispatch sheet; Fill Rack is on for him like Admin ("1 part short · will go to
// Pending"); Accept into Ready stays admin-only (rule 15). The page still shows the whole factory (not locked to departments).
// LOCAL TEST DATA ONLY.  Run: E2E_BASE=http://localhost:5183/ node tests/e2e/prodhead-authority.mjs
import { launch, login, settle, ls, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_sonu", username: "sonu", password: pw("sonu123"), fullName: "Sonu (Assembly)", role: "dept_staff", status: "active", departments: ["Assembly"] },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", 0)] }));
  const bom = (label) => ({ label, rackCapacity: 2, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 1 }] });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": bom("Kneading Machine 10kg"), "R-10": bom("Roller 10kg") }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 21, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-201", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(6), pendingHandoverId: 210, createdDate: "30 Oct 2026", history: [] },
    { id: 7, bomKey: "R-10", bomLabel: "Roller 10kg", serialNo: "SN-107", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: h(5), createdDate: "30 Oct 2026", history: [] },
    { id: 30, bomKey: "R-10", bomLabel: "Roller 10kg", serialNo: "SN-301", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "31 Dec 2026", createdDate: "30 Oct 2026", history: [] },
    { id: 31, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-311", stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(3), pendingHandoverId: 310, createdDate: "30 Oct 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 210, machineId: 21, bomKey: "M-10", serialNo: "SN-201", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentBy: "u_sonu", sentAt: h(0.5), acceptTimeoutMinutes: 120, releaseRequired: false },
    { id: 310, machineId: 31, bomKey: "M-10", serialNo: "SN-311", fromDepartment: "Trial", toDepartment: "Ready", status: "pending", sentBy: "u_sonu", sentAt: h(0.5), acceptTimeoutMinutes: 120, releaseRequired: false },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 5, machineId: 7, description: "Belt loose", assignedDepartment: "Assembly", raisedInDepartment: "Electrical", raisedBy: "u_mech", kind: "fault", status: "open", raisedAt: h(1), receivedQty: 0, receipts: [] },
    { id: 6, machineId: 7, description: "Bolt set", itemCode: "BLT-1", itemName: "Bolt set", qty: 2, assignedDepartment: "Assembly", raisedInDepartment: "Electrical", raisedBy: "u_mech", kind: "owed", status: "open", raisedAt: h(1), receivedQty: 0, receipts: [] },
  ]));
  for (const k of ["erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_pending", "erp_outward", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.employeeMembers = [{ id: "r1", name: "Ramesh Patel", active: true, departments: ["Mechanical", "Electrical"] }];
  localStorage.setItem("erp_settings", JSON.stringify(s));
};
const draw = async (p, canvas) => {
  const box = await canvas.boundingBox();
  await p.mouse.move(box.x + 30, box.y + 40); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(box.x + 30 + i * 20, box.y + 40 + (i % 2 ? -15 : 15));
  await p.mouse.up();
};
const gotoMT = async (p) => {
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await mt.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (await mt.count()) await mt.first().evaluate((el) => el.click());
  await p.locator('[data-dsk="ph"]').waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
};
const openDept = async (p, d) => {
  if (!(await p.locator("[data-dsk-card='dept']").count())) await p.locator('[data-dsk-tab="dept"]').click();
  await settle(p, 300); await p.locator(`[data-dsk-dept="${d}"]`).click(); await settle(p, 300);
};
let lastB = null;
for (const [W, H] of [[1366, 900], [390, 844]]) {
  const tag = `${W}: `;
  const { b, p, errs } = await launch(seed, { width: W, height: H }); lastB = b;
  await login(p, "head", "head123"); await gotoMT(p);
  ok(tag + "the head's page says All departments (not Rack release)", /All departments/.test(await p.locator("[data-staff-hero]").innerText().catch(() => "")));
  // ── Accept into Mechanical for Mechanical ──
  await openDept(p, "Mechanical");
  const acc = p.locator('[data-dsk-mid="21"] [data-dsk-act="accept"]');
  ok(tag + "Mechanical: SN-201 waiting to be accepted, Accept into Mechanical is ON for the head", await acc.count() === 1 && await acc.isEnabled());
  await acc.click(); await settle(p, 900);
  ok(tag + "the SAME Accept popup opens", await p.locator("text=Accept into Mechanical").count() > 0 && await p.locator("[data-accept-signature] canvas").count() === 1);
  if (await p.locator("[data-accept-main]").count()) await p.locator("[data-accept-main]").selectOption({ index: 1 }).catch(() => {});
  await draw(p, p.locator("[data-accept-signature] canvas").first()); await p.getByRole("button", { name: "Save Signature" }).click(); await settle(p, 400);
  await p.getByRole("button", { name: /Confirm Acceptance|Verify & Accept/ }).click(); await settle(p, 2500);
  const h210 = (await ls(p, "erp_handovers")).find((h) => h.id === 210);
  ok(tag + "accepted into Mechanical, recorded as the Production Head", !!h210 && h210.status === "accepted" && h210.acceptedBy === "u_head", JSON.stringify(h210 && { s: h210.status, by: h210.acceptedBy }));
  // ── Finish & send an Electrical machine to Trial ──
  await openDept(p, "Electrical");
  const fin = p.locator('[data-dsk-mid="7"] [data-dsk-act="finish"]');
  ok(tag + "Electrical: SN-107 working, Finish & send to Trial is ON for the head", await fin.count() === 1 && await fin.isEnabled() && /Finish & send to Trial/.test(await fin.innerText()));
  await fin.click(); await settle(p, 900);
  const send = p.locator("button").filter({ hasText: /^Finish & Transfer → Trial/ });
  ok(tag + "the SAME Finish & Transfer popup opens", await send.count() >= 1);
  await send.first().click(); await settle(p, 2500);
  const hNew = (await ls(p, "erp_handovers")).find((h) => String(h.machineId) === "7" && h.toDepartment === "Trial");
  ok(tag + "hand-over Electrical → Trial sent by the Production Head", !!hNew && hNew.fromDepartment === "Electrical" && hNew.sentBy === "u_head", JSON.stringify(hNew && { f: hNew.fromDepartment, by: hNew.sentBy }));
  // ── Work completed on a job Assembly owes ──
  await p.locator('[data-dsk-tab="jobs"]').click(); await settle(p, 400);
  await p.locator('[data-dsk-job="5"] [data-dsk-job-machine]').click(); await settle(p, 1200);
  await p.locator("[data-sheet-open-drawer]").click(); await settle(p, 1200);
  const done5 = p.locator("[data-jobs-drawer] button").filter({ hasText: /^Work completed$/ });
  ok(tag + "Assembly's job: Work completed is ON for the head", await done5.count() >= 1);
  await done5.first().click(); await settle(p, 800);
  const sheet = p.locator("[data-job-action-sheet]");
  await sheet.locator("[data-job-remark]").fill("Fixed by the production head"); await settle(p, 200);
  await sheet.locator("[data-job-submit]").click(); await settle(p, 1800);
  const j5 = (await ls(p, "erp_pending_handover_items")).find((j) => j.id === 5);
  ok(tag + "job completed, recorded as the Production Head", !!j5 && j5.status === "resolved" && j5.resolvedBy === "u_head", JSON.stringify(j5 && { s: j5.status, by: j5.resolvedBy }));
  await p.keyboard.press("Escape"); await settle(p, 400); await p.keyboard.press("Escape"); await settle(p, 400);
  await p.locator('[data-dsk-job-filter="done"]').click().catch(() => {}); await settle(p, 300);
  ok(tag + "the jobs list says Completed by Prakash (Head)", /^Completed by Prakash \(Head\)/.test(await p.locator('[data-dsk-done="5"]').innerText().catch(() => "")), await p.locator('[data-dsk-done="5"]').innerText().catch(() => "none"));
  // ── Review B1: Part received by the head = in then out (fitted to the machine), stock net 0 ──
  const stock0 = (await ls(p, "erp_items")).Mechanical.find((i) => i.code === "BLT-1").stock;
  if (!(await p.locator("[data-dsk-card='jobs']").count())) { await p.locator('[data-dsk-tab="jobs"]').click(); await settle(p, 300); }
  await p.locator('[data-dsk-job-filter="open"]').click(); await settle(p, 300);
  await p.locator('[data-dsk-job="6"] [data-dsk-job-machine]').click(); await settle(p, 1200);
  const recv = p.locator('[data-sheet-receive="6"]');
  ok(tag + "B1: Part received is ON for the head on Assembly's part", await recv.count() === 1);
  await recv.click(); await settle(p, 900);
  const rs = p.locator("[data-job-action-sheet]");
  if (await rs.locator("[data-receive-from-supplier]").count()) { await rs.locator("[data-receive-from-supplier]").check(); await settle(p, 300); }
  if (await rs.locator("[data-receive-by]").count() && !(await rs.locator("[data-receive-by]").inputValue())) await rs.locator("[data-receive-by]").fill("Prakash");
  const rc = rs.locator("[data-receive-signature] canvas").first();
  if (await rc.count()) { await rc.scrollIntoViewIfNeeded(); await draw(p, rc); await rs.getByRole("button", { name: "Save Signature" }).click(); await settle(p, 300); }
  for (const cb of await rs.locator('input[type="checkbox"]:not([data-receive-from-supplier])').all()) { if (!(await cb.isChecked())) await cb.check().catch(() => {}); }
  await rs.locator("[data-job-submit]").click(); await settle(p, 2000);
  const j6 = (await ls(p, "erp_pending_handover_items")).find((j) => j.id === 6);
  const stock1 = (await ls(p, "erp_items")).Mechanical.find((i) => i.code === "BLT-1").stock;
  const out = (await ls(p, "erp_outward")).filter((o) => (o.items || []).some((x) => x.code === "BLT-1"));
  ok(tag + "B1: the part is received (by the head) and fitted to the machine — stock net 0, one outward row", !!j6 && !!j6.receivedAt && stock1 === stock0 && out.length >= 1, JSON.stringify({ rec: j6 && j6.receivedAt, stock0, stock1, out: out.length }));
  await p.keyboard.press("Escape"); await settle(p, 400); await p.keyboard.press("Escape"); await settle(p, 400);
  // ── Ready: Dispatch for the head; Accept into Ready stays admin-only ──
  await openDept(p, "Ready");
  const dsp = p.locator('[data-dsk-mid="30"] [data-dsk-act="dispatch"]');
  ok(tag + "Ready: Dispatch is ON for the head", await dsp.count() === 1 && await dsp.isEnabled());
  await openDept(p, "Trial");
  const rdy = p.locator('[data-dsk-mid="31"] [data-dsk-act="accept"]');
  ok(tag + "Accept into Ready stays admin-only (greyed with the reason)", (await rdy.count()) === 0 || (await rdy.isDisabled()), "");
  // ── Rack parity: Fill Rack is on for the head, like Admin ──
  const fill = p.locator('[data-slot="R-10-1#1"] [data-rack-fill]');
  ok(tag + "rack: Fill Rack is ON for the head and says what Admin says", await fill.count() >= 1 && await fill.first().isEnabled() && await p.locator('[data-slot="R-10-1#1"] [data-rack-fill-short]').count() === 1);
  ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done(lastB);
