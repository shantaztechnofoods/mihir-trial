// 2026-12-09 12:14 IST (owner's yes): open pending jobs block ONLY Trial → Ready.
// On the real Machine Tracker screen (localStorage-mode build): the card's "Finish Trial → Ready"
// button refuses with a message naming the open job, opens no certificate and sends nothing;
// "Finish Electrical → Trial" on a machine with an open job still opens the normal Finish popup;
// once the job is closed, Finish Trial opens the Trial Certificate again. 2026-12-09 14:08 (owner):
// Accept INTO Ready shows no "Anything still pending" box; Accept Electrical → Trial still does.
// LOCAL TEST DATA ONLY.
import { launch, login, gotoMachineTracker, makeOk, ls, settle } from "./lib/helpers.mjs";

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 7, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-107", stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(2), createdDate: "28 Oct 2026", history: [] },
    { id: 8, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-108", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: h(2), createdDate: "28 Oct 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", "[]");
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 1, machineId: 7, description: "Cover plate", itemName: "Cover plate", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(3), reason: "ordered", receivedQty: 0, receipts: [] },
    { id: 2, machineId: 8, description: "Wire the panel lamp", assignedDepartment: "Electrical", raisedInDepartment: "Assembly", kind: "owed", status: "open", raisedAt: h(2), receivedQty: 0, receipts: [] },
  ]));
  for (const k of ["erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_outward", "erp_pending"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed, { width: 1440, height: 900 });
await login(p, "admin", "admin123"); await gotoMachineTracker(p);
const CERT_TITLE = "Machine Trial Certificate";

// ── 1. Trial → Ready with an open job: refused, named, nothing sent ──
const trialBtn = p.locator('button[title="Finish Trial → Ready"]').first();
await trialBtn.waitFor({ timeout: 15000 }).catch(() => {});   // 2026-12-18: the board draws after the page (deferred board, first 8 cards) — on a slow CI runner the count ran before the card
ok("the Finish Trial → Ready button is shown (not hidden)", await trialBtn.count() === 1);
// 2026-12-23 (owner 11:26, MT audit C4): the button is shown DISABLED with the reason on the card and "Show job" —
// no green button that only answers with a toast. Same rule: refused, named, nothing sent.
ok("…and disabled while the job is open", await trialBtn.isDisabled().catch(() => false) && await trialBtn.getAttribute("data-ready-blocked") === "1");
await trialBtn.click({ force: true, timeout: 1500 }).catch(() => {}); await settle(p, 700);
const note1 = (await p.locator("[data-ready-block='7']").first().innerText().catch(() => "")).replace(/\s+/g, " ");
ok("refused with a clear English reason naming the open job", /Waiting for Stores: Cover plate × 2/.test(note1) && /Ready needs every job closed/.test(note1), note1);
await p.locator("[data-ready-block-open='7']").first().click().catch(() => {}); await settle(p, 900);
ok("Show job opens the machine's Pending jobs sheet", await p.locator("[data-machine-jobs-sheet='7']").count() === 1);
await p.keyboard.press("Escape"); await settle(p, 400);
ok("the Trial Certificate does not open", await p.getByText(CERT_TITLE).count() === 0);
ok("no hand-over is sent", ((await ls(p, "erp_handovers")) || []).length === 0);
ok("the machine stays in Trial", ((await ls(p, "erp_machines")) || []).find((m) => m.id === 7)?.currentDepartment === "Trial");

// ── 2. Another stage move with an open job: unchanged (normal Finish popup) ──
await p.keyboard.press("Escape"); await settle(p, 300);
await p.locator('button[title="Finish Electrical → Trial"]').first().click(); await settle(p, 700);
ok("Electrical → Trial with an open job still opens Finish & Transfer", await p.locator("button", { hasText: /^Finish & Transfer → Trial/ }).count() === 1);
ok("no Ready refusal for Electrical → Trial", !/Cannot move to Ready[^\n]*Wire the panel lamp/.test(await p.locator("body").innerText()));

// ── 3. Job closed → Trial → Ready opens the certificate again ──
await p.evaluate(() => {
  const pj = JSON.parse(localStorage.getItem("erp_pending_handover_items"));
  pj.find((x) => x.id === 1).status = "resolved";
  localStorage.setItem("erp_pending_handover_items", JSON.stringify(pj));
});
await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
if (await p.locator("#login-username").count()) await login(p, "admin", "admin123");
await gotoMachineTracker(p);
await p.locator('button[title="Finish Trial → Ready"]').first().click(); await settle(p, 700);
ok("with no open job, Finish Trial opens the Trial Certificate", await p.getByText(CERT_TITLE).count() >= 1);

// ── 4. (owner 2026-12-09 14:08) Accept INTO Ready: no "Anything still pending" box; other Accepts keep it ──
await p.evaluate(() => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const SIG = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0L9 9'/></svg>";
  const ms = JSON.parse(localStorage.getItem("erp_machines"));
  ms.push({ id: 9, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-109", stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(2), createdDate: "28 Oct 2026", history: [], pendingHandoverId: 31, trialCertificate: { trialByName: "Nitin", trialBySignature: SIG } },
           { id: 10, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-110", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: h(2), createdDate: "28 Oct 2026", history: [], pendingHandoverId: 32 });
  localStorage.setItem("erp_machines", JSON.stringify(ms));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 9, bomKey: "M-10", serialNo: "SN-109", fromDepartment: "Trial", toDepartment: "Ready", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 10, bomKey: "M-10", serialNo: "SN-110", fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120 },
  ]));
});
await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
if (await p.locator("#login-username").count()) await login(p, "admin", "admin123");
await gotoMachineTracker(p);
await p.locator('[data-card-accept="31"]').first().click(); await settle(p, 700);
ok("Accept into Ready opens with the signature pad", await p.locator("[data-accept-signature] canvas").count() === 1);
ok("Accept into Ready shows no 'Anything still pending from Trial?' box", await p.locator("[data-accept-pending]").count() === 0 && await p.getByText("Anything still pending from Trial?").count() === 0);
ok("…and no '+ Add Pending Item' button", await p.locator(".modal-backdrop button, [role=dialog] button", { hasText: "+ Add Pending Item" }).count() === 0 && await p.getByRole("button", { name: "+ Add Pending Item" }).count() === 0);
await p.keyboard.press("Escape"); await settle(p, 400);
if (await p.locator("[data-accept-confirm]").count()) { await p.reload({ waitUntil: "networkidle" }); await settle(p, 800); if (await p.locator("#login-username").count()) await login(p, "admin", "admin123"); await gotoMachineTracker(p); }
await p.locator('[data-card-accept="32"]').first().click(); await settle(p, 700);
ok("Accept Electrical → Trial still shows 'Anything still pending from Electrical?'", await p.locator("[data-accept-pending]").count() === 1 && await p.getByText("Anything still pending from Electrical?").count() === 1);
ok("…with its '+ Add Pending Item' button", await p.getByRole("button", { name: "+ Add Pending Item" }).count() >= 1);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
