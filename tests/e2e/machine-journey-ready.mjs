// Owner flow (2026-12-07): ONE machine through the whole factory, on the real screens, in one run —
// Fill Rack (BOM issued, stock down) → Assemble → Mark Assembled (back on the rack) → the
// Mechanical head presses "Take from Rack" (release + Accept with a drawn signature) →
// Finish & Transfer → Electrical Accept → Finish & Transfer → Trial Accept → Finish Trial
// (Trial Certificate, signed) → Accept into Ready. Each step is covered alone by other suites;
// this one proves the steps still chain end to end. LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, login, gotoMachineTracker, makeOk, ls, settle, fillFinishTeam } from "./lib/helpers.mjs";

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    // Mechanical head: may take a machine off the rack (machines.release), as an admin would set in User Management.
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"],
      overrides: { actions: { machines: { release: true } } } },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 1, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", 5)] }));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 1 }] } }));
  for (const k of ["erp_machines", "erp_handovers", "erp_pending_handover_items", "erp_checklist_templates", "erp_outward", "erp_pending"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed, { width: 1440, height: 900 });
const SN = "SN-JOURNEY-1";
const mach = async () => ((await ls(p, "erp_machines")) || []).find((m) => m.serialNo === SN);
const handovers = async () => (await ls(p, "erp_handovers")) || [];
const pendingHo = async () => { const m = await mach(); return (await handovers()).find((h) => h.machineId === m?.id && h.status === "pending"); };
const stock = async (code) => Object.values(await ls(p, "erp_items")).flat().find((i) => i.code === code)?.stock;
const logout = async () => { await p.evaluate(() => { localStorage.removeItem("erp_session"); sessionStorage.clear(); }); await p.reload({ waitUntil: "networkidle" }); await settle(p, 600);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" }); };
const slot = async () => { await p.locator('[data-slot="M-10-1#1"]').first().click(); await settle(p, 600); };
// Draw on the last signature canvas and save it.
const sign = async (scope = "") => {
  const c = p.locator(`${scope} canvas`.trim()).last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up();
  await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 300);
};
// Accept modal: pick the main person when the department has employees, sign, confirm.
const acceptOpen = async () => {
  const main = p.locator("[data-accept-main]");
  if (await main.count() && !(await main.inputValue())) await main.selectOption({ index: 1 }).catch(() => {});
  await sign("[data-accept-signature]");
  await p.locator("[data-accept-confirm]").click(); await settle(p, 1200);
};
const acceptOnCard = async (dept) => {
  const h = await pendingHo();
  ok(`a hand-over to ${dept} is waiting`, h && h.toDepartment === dept, JSON.stringify(h && [h.fromDepartment, h.toDepartment, h.status]));
  if (!h) return;
  await p.locator(`[data-card-accept="${h.id}"]`).first().click(); await settle(p, 700);
  ok(`Accept into ${dept} opens with the signature pad`, await p.locator("[data-accept-signature] canvas").count() === 1);
  await acceptOpen();
  const m = await mach();
  ok(`machine accepted into ${dept}`, m.currentDepartment === dept && !m.pendingHandoverId && (await handovers()).find((x) => x.id === h.id)?.status === "accepted", JSON.stringify({ cd: m.currentDepartment, ph: m.pendingHandoverId }));
};
const finishOnCard = async (from, to) => {
  await p.locator(`button[title="Finish ${from} → ${to}"]`).first().click(); await settle(p, 700);
  await fillFinishTeam(p);   // 2026-12-07 (owner yes): Main Employee + signature
  await p.locator("button", { hasText: new RegExp(`^Finish & Transfer → ${to}`) }).click(); await settle(p, 1200);
  const h = await pendingHo();
  ok(`Finish & Transfer ${from} → ${to} creates the hand-over`, h && h.fromDepartment === from && h.toDepartment === to, JSON.stringify(h && [h.fromDepartment, h.toDepartment]));
};

// ── 1. Admin: Fill Rack → BOM issued, stock down ──
await login(p, "admin", "admin123"); await gotoMachineTracker(p);
await slot();
await p.locator('.rack-panel [data-action="fill"]').click(); await settle(p, 900);
await p.locator("input[placeholder^='e.g. SHT']").fill(SN); await p.getByRole("button", { name: /Proceed to Issue/ }).click(); await settle(p, 900);
await p.getByRole("button", { name: /Issue Stock/ }).first().click(); await settle(p, 1500);
const confirmIssue = p.getByRole("button", { name: /Confirm Issue/ });
if (await confirmIssue.count()) { await confirmIssue.click(); await settle(p, 1500); }
let m = await mach();
ok("Fill Rack creates the machine on the rack (BOM Issued, slot M-10-1#1)", m && m.stage === "BOM Issued" && m.rackSlot === "M-10-1#1", JSON.stringify(m && [m.stage, m.rackSlot]));
ok("BOM stock is issued: Bolt set 20 → 18, Frame 5 → 4", (await stock("BLT-1")) === 18 && (await stock("FRM-10")) === 4, `${await stock("BLT-1")} ${await stock("FRM-10")}`);

// ── 2. Assemble → Mark Assembled (back on the rack, waiting for Mechanical) ──
await slot();
await p.locator('.rack-panel [data-action="assemble"]').click(); await settle(p, 1000);
m = await mach();
ok("Assemble moves the machine into Assembly (still on its rack)", m.currentDepartment === "Assembly" && m.rackSlot === "M-10-1#1", JSON.stringify([m.currentDepartment, m.rackSlot]));
if (!(await p.locator(".rack-panel").count())) await slot();   // the rack panel stays open after Assemble
await p.locator('.rack-panel [data-action="assemble"]').click(); await settle(p, 800);
await fillFinishTeam(p);   // 2026-12-07 (owner yes): Main Employee + signature (Return to Rack is the same popup)
await p.getByRole("button", { name: /^✓ Assembled · Return to/ }).click(); await settle(p, 1200);
let h = await pendingHo();
ok("Mark Assembled parks it on the rack: hand-over to Mechanical waiting for release", h && h.toDepartment === "Mechanical" && h.fromDepartment === "Assembly" && !h.releasedAt, JSON.stringify(h && [h.fromDepartment, h.toDepartment, h.releasedAt]));
ok("history says assembly started from the rack", /Started assembly from rack/.test(JSON.stringify((await mach()).history || [])));

// ── 3. Mechanical head: Take from Rack → Accept (signature) ──
await logout(); await login(p, "mech", "mech123"); await gotoMachineTracker(p);
const take = p.locator(`[data-staff-take="${h.id}"]`);
ok("Mechanical head sees Take from Rack for the machine", await take.count() === 1);
await take.click(); await settle(p, 900);
ok("taking releases the machine from the rack", !!(await handovers()).find((x) => x.id === h.id)?.releasedAt);
ok("the Accept screen opens right away", await p.locator("text=Accept into Mechanical").count() > 0 && await p.locator("[data-accept-signature]").count() === 1);
await acceptOpen();
m = await mach();
const hAcc = (await handovers()).find((x) => x.id === h.id);
ok("accepted into Mechanical with the drawn signature, rack slot freed", m.currentDepartment === "Mechanical" && hAcc.status === "accepted" && /<svg/.test(hAcc.acceptedSignatureSvg || "") && !m.rackSlot, JSON.stringify({ cd: m.currentDepartment, st: hAcc.status, slot: m.rackSlot }));

// ── 4. Mechanical: Finish & Transfer → Electrical (staff screen) ──
await p.locator(`[data-staff-finish="${m.id}"]`).click(); await settle(p, 800);
await fillFinishTeam(p);   // 2026-12-07 (owner yes): Main Employee + signature
await p.locator("button", { hasText: /^Finish & Transfer → Electrical/ }).click(); await settle(p, 1200);
h = await pendingHo();
ok("Mechanical → Electrical hand-over sent from the staff screen", h && h.fromDepartment === "Mechanical" && h.toDepartment === "Electrical", JSON.stringify(h && [h.fromDepartment, h.toDepartment]));

// ── 5. Admin: Electrical → Trial → Ready ──
await logout(); await login(p, "admin", "admin123"); await gotoMachineTracker(p);
await acceptOnCard("Electrical");
await finishOnCard("Electrical", "Trial");
await acceptOnCard("Trial");

// Trial → Ready needs the signed Trial Certificate.
await p.locator('button[title="Finish Trial → Ready"]').first().click(); await settle(p, 600);
ok("Finish Trial opens the Machine Trial Certificate", await p.getByText("Machine Trial Certificate").count() >= 1);
await p.locator('input[placeholder="Name (required)"]').fill("Tina Trialhead");
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
await sign();
await p.getByRole("button", { name: /Preview Certificate/ }).click(); await settle(p, 400);
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1200);
m = await mach();
ok("certificate saved with the Trial signature", !!(m.trialCertificate && String(m.trialCertificate.trialBySignature).includes("<svg")));
await acceptOnCard("Ready");

// ── 6. The end state ──
m = await mach();
ok("machine is Ready and completed", m.stage === "Ready" && m.status === "completed" && m.currentDepartment === "Ready", JSON.stringify([m.stage, m.status, m.currentDepartment]));
const path = (await handovers()).filter((x) => x.machineId === m.id && x.status === "accepted").map((x) => x.toDepartment);
ok("accepted hand-overs follow the line: Mechanical, Electrical, Trial, Ready", JSON.stringify(path.sort()) === JSON.stringify(["Electrical", "Mechanical", "Ready", "Trial"]), JSON.stringify(path));
ok("no hand-over left pending for the machine", !(await pendingHo()));
ok("BOM stock untouched after the issue (no double issue on the way)", (await stock("BLT-1")) === 18 && (await stock("FRM-10")) === 4);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
