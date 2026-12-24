// tests/e2e/mt-pending-sheet.mjs — owner 2026-12-14 11:54 / 11:57 (LOCAL TEST DATA ONLY):
//  1. "Pending jobs (N)" replaces the 3D button on the Active Builds card (Dashboard untouched).
//  2. One sheet: LEFT parts with status + Part received, RIGHT department-wise remarks / issues / owed / hold.
//     The admin detail (History) shows the same; its "Pending jobs · history" shows before any hand-over (bug).
//  3. Checklist remarks travel: on the card and on the Accept screen.
//  4. ON HOLD: red banner with department + reason, stage circle marked.
//  5. Part received: critical → serial per unit; normal → OK; always Received by + signature.
// At 1366 and 390, light and dark.
import { launch, login, makeOk, ls, settle, signReceipt } from "./lib/helpers.mjs";
// phone width: the sidebar is off-canvas, so open Machine Tracker with a DOM click (as part-received-completes)
const gotoMachineTracker = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };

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
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 1, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-201", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: h(6), createdDate: "01 Dec 2026",
      holdActive: true, holdReason: "Customer to confirm voltage", holdBy: "u_mech", holdAt: h(2), history: [{ stage: "Electrical", date: "14 Dec 2026", note: "Put ON HOLD by Ramesh (Mechanical): Customer to confirm voltage", at: h(2), kind: "hold" }] },
    { id: 2, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-202", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(3), createdDate: "13 Dec 2026", history: [] },
    { id: 3, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-203", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(9), pendingHandoverId: 31, createdDate: "10 Dec 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Mechanical", toDepartment: "Electrical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 1, machineId: 1, description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(30), reason: "short in store", receivedQty: 0, receipts: [] },
    { id: 2, machineId: 1, description: "Checklist not completed (Before Transfer): Tighten frame bolts · Must do", assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(8), reason: "need longer bolts", receivedQty: 0, receipts: [] },
    { id: 3, machineId: 1, description: "Belt guard rattles", assignedDepartment: "Mechanical", raisedInDepartment: "Trial", kind: "fault", status: "open", raisedAt: h(1), receivedQty: 0, receipts: [] },
    { id: 4, machineId: 1, description: "Safety relay", itemName: "Safety relay", qty: 2, critical: true, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(29), receivedQty: 0, receipts: [] },
    { id: 5, machineId: 2, description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 1, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(3), reason: "short in store", receivedQty: 0, receipts: [] },
  ]));
  localStorage.setItem("erp_checklist_responses", JSON.stringify([
    { id: 70, machineId: 3, handoverId: 31, department: "Mechanical", stage: "before_dispatch", bomKey: "M-10", submittedAt: h(0.5), templateName: "Before Transfer",
      answers: [{ label: "Paint touch-up", checked: false, remark: "paint short, do in Electrical" }, { label: "Oil level", checked: true }] },
  ]));
  // 2026-12-24 (fix/mt-bugs-a-1224): stock 0 — the Gearbox is a real new arrival. With the store already holding it, Part received now issues it from stock (Issue now) instead of booking it in twice (tests/mtBugsA1224.test.mjs).
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 0, min: 1, status: "critical", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.employeeMembers = [{ id: "r1", name: "Ramesh Patel", active: true, departments: ["Mechanical", "Electrical"] }];
  localStorage.setItem("erp_settings", JSON.stringify(s));
};

for (const [W, H] of [[1366, 900], [390, 844]]) {
  const tag = `[${W}] `;
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "admin", "admin123"); await gotoMachineTracker(p);
  await p.locator('[data-mt-mid="1"]').first().waitFor({ timeout: 15000 }).catch(() => {});
  const card = (id) => p.locator(`.mt-list-card[data-mt-mid="${id}"]`);
  await card(1).scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(200);   // 2026-12-18: at 390 the card sits below the fold (My work today + parts panel above); cards use content-visibility, so off-screen text reads ""

  // 1. the button replaces 3D on the Active Builds card
  const btn = card(1).locator('[data-card-pending-view="1"]');
  ok(tag + "Active Builds card has View pending (N) with the open count (owner 2026-12-17 10:56: was Pending jobs (N))", await btn.count() === 1 && /View pending \(4\)/.test(await btn.textContent()), await btn.textContent().catch(() => ""));   // textContent: at 390 the card can sit off-screen under My work today (#702), where innerText is ""
  ok(tag + "no 3D button left on the Active Builds cards", await p.locator(".mt-list-card [data-m3d-open]").count() === 0);

  // 4. ON HOLD is obvious: banner with department + reason, current stage marked
  const banner = card(1).locator("[data-hold-banner]");
  const bt = (await banner.innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(tag + "red ON HOLD banner names the department, the reason and who", /ON HOLD in Electrical/.test(bt) && /Customer to confirm voltage/.test(bt) && /by Ramesh \(Mechanical\)/.test(bt), bt);
  ok(tag + "the timeline's current stage shows ON HOLD", await card(1).locator("[data-stage-held]").count() === 1 || W < 400);
  ok(tag + "the banner is red", await banner.evaluate((el) => { const c = getComputedStyle(el).color.match(/\d+/g).map(Number); return c[0] > c[1] + 60 && c[0] > c[2] + 60; }).catch(() => false));

  // 3. remarks travel: on the card
  ok(tag + "checklist remark shows on the card", /Tighten frame bolts/.test(await card(1).locator("[data-card-remarks]").innerText().catch(() => "")) && /need longer bolts/.test(await card(1).locator("[data-card-remarks]").innerText().catch(() => "")));

  // 2. the sheet
  await btn.click(); await settle(p, 800);
  const sheet = p.locator('[data-machine-jobs-sheet="1"]');
  ok(tag + "sheet opens with two sides", await sheet.count() === 1 && await sheet.locator('[data-sheet-side="parts"]').count() === 1 && await sheet.locator('[data-sheet-side="departments"]').count() === 1);
  ok(tag + "parts side: Gearbox owed, Safety relay critical", await sheet.locator('[data-sheet-part="1"] [data-part-status="owed"]').count() === 1 && /CRITICAL/.test(await sheet.locator('[data-sheet-part="4"]').innerText().catch(() => "")));
  const mech = (await sheet.locator('[data-sheet-dept="Mechanical"]').innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(tag + "Mechanical: the checklist remark and the Report Issue call", /Tighten frame bolts/.test(mech) && /need longer bolts/.test(mech) && /Belt guard rattles/.test(mech) && /called by Trial/.test(mech), mech);
  ok(tag + "Electrical: ON HOLD with the reason", /ON HOLD/.test(await sheet.locator('[data-sheet-dept="Electrical"]').innerText().catch(() => "")));
  const fits = await p.evaluate(() => { const s = document.querySelector(".mjs-sheet"); const r = s && s.getBoundingClientRect(); return !!r && r.left >= -1 && r.right <= window.innerWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1; });
  ok(tag + "sheet fits the screen, no sideways scroll", fits);
  if (W < 400) ok(tag + "phone: the sides stack (one column)", await p.evaluate(() => getComputedStyle(document.querySelector(".mjs-cols")).gridTemplateColumns.split(" ").length === 1));
  // dark mode: the sheet follows the theme
  await p.evaluate(() => { document.documentElement.setAttribute("data-theme", "dark"); }); await p.waitForTimeout(150);
  const darkBg = await p.evaluate(() => { const c = getComputedStyle(document.querySelector(".mjs-sheet")).backgroundColor.match(/\d+/g).map(Number); return (c[0] + c[1] + c[2]) / 3; });
  ok(tag + "dark mode: the sheet turns dark", darkBg < 80, String(darkBg));
  await p.evaluate(() => { document.documentElement.setAttribute("data-theme", "light"); }); await p.waitForTimeout(100);

  // 5. Part received from the sheet — normal item: OK + who + signature
  await sheet.locator('[data-sheet-receive="1"]').click(); await settle(p, 600);
  ok(tag + "Part received opens on top of the sheet", await p.locator("[data-job-submit]").isVisible());
  await p.locator("[data-receive-qty]").fill("2");
  ok(tag + "normal item: an OK tick, no serial boxes", await p.locator('[data-receive-verify="normal"]').count() === 1 && /OK/.test(await p.locator('[data-receive-verify="normal"]').innerText()) && await p.locator("[data-receive-serial]").count() === 0);
  await p.locator("[data-receive-check]").check();
  ok(tag + "Received by is pre-filled; Save grey until signed", (await p.locator("[data-receive-by]").inputValue()) === "Super Admin" && await p.locator("[data-job-submit]").isDisabled());
  await p.locator("[data-receive-by]").fill("Store boy Raju");
  ok(tag + "signature saved", await signReceipt(p));
  await p.locator("[data-job-submit]").click(); await settle(p, 1200);
  const j1 = ((await ls(p, "erp_pending_handover_items")) || []).find((j) => j.id === 1);
  const v1 = j1 && j1.receipts && j1.receipts[0] && j1.receipts[0].verification;
  ok(tag + "receipt saved with who received it and the signature (existing verification field)", !!v1 && v1.receivedByPerson === "Store boy Raju" && /^<svg/.test(v1.signatureSvg || "") && Number(j1.receivedQty) === 2, JSON.stringify(v1 && { ...v1, signatureSvg: (v1.signatureSvg || "").slice(0, 12) }));
  const aud = ((await ls(p, "erp_audit")) || []).find((a) => a.type === "pending_item_received");
  ok(tag + "audit keeps 'signed', not the drawing", !!aud && aud.details?.verification?.signed === true && !aud.details?.verification?.signatureSvg);
  ok(tag + "the sheet shows the part as received · fitted with the receiver", await p.locator('[data-machine-jobs-sheet="1"] [data-sheet-part="1"] [data-part-status="fitted"]').count() === 1 && /Store boy Raju/.test(await p.locator('[data-machine-jobs-sheet="1"] [data-sheet-part="1"]').innerText().catch(() => "")));

  // 5. critical item: serial per unit is required
  await p.locator('[data-machine-jobs-sheet="1"] [data-sheet-receive="4"]').click(); await settle(p, 600);
  ok(tag + "critical item asks for a serial per unit (no OK tick)", await p.locator('[data-receive-verify="serial"]').count() === 1 && await p.locator("[data-receive-serial]").count() === 2 && await p.locator("[data-receive-check]").count() === 0);
  await signReceipt(p); await p.locator('[data-receive-serial="0"]').fill("SR-1");
  ok(tag + "critical: Save grey with one serial missing", await p.locator("[data-job-submit]").isDisabled());
  await p.locator('[data-receive-serial="1"]').fill("SR-2");
  ok(tag + "critical: all serials + signature → Save enabled", await p.locator("[data-job-submit]").isEnabled());
  await p.getByRole("button", { name: "Cancel" }).last().click(); await settle(p, 400);
  await p.keyboard.press("Escape"); await settle(p, 400);
  ok(tag + "Escape closes the sheet", await p.locator("[data-machine-jobs-sheet]").count() === 0);

  // 2 (bug). detail shows the jobs history before the first hand-over + the same overview
  await card(2).getByRole("button", { name: /^History$/ }).click(); await settle(p, 800);
  ok(tag + "detail with no hand-over still lists Pending jobs · history", await p.locator('[data-detail-jobs-history="2"]').count() === 1 && await p.locator("text=No department has handed this machine on yet.").count() >= 1);
  ok(tag + "detail shows the parts | departments overview", await p.locator('[data-detail-jobs-overview="2"] [data-sheet-side="parts"]').count() === 1);
  await card(2).getByRole("button", { name: /^Hide$/ }).click().catch(() => {}); await settle(p, 400);

  // 3. remarks on the Accept screen (from the saved Before Transfer checklist)
  await card(3).locator("[data-card-accept]").click(); await settle(p, 900);
  const rem = (await p.locator("[data-accept-remarks]").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(tag + "Accept shows the sender's remark", /Remarks from Mechanical/.test(rem) && /Paint touch-up/.test(rem) && /paint short, do in Electrical/.test(rem), rem);
  await p.keyboard.press("Escape"); await settle(p, 400);

  ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
  if (W === 390) await done(b); else await b.close();
}
