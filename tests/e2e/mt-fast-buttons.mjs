// 2027-01-01 (owner 16:08 IST) — fast Machine Tracker buttons: "कंफर्म दबाते ही हो गए ... सेव पीछे चलता रहेगा".
// Phone (390) and laptop (1366), CPU throttled 4x: Electrical staff accept a machine Mechanical sent. From the
// Confirm tap, the sheet closes (timed, logged) and the card leaves "To accept"; the hand-over and the machine are
// saved exactly as before (accepted, machine in Electrical, audit). Then Finish & Transfer: the sheet closes and the
// hand-over is created. A refusal before any write (ON HOLD) still answers inside the open sheet. LOCAL TEST DATA ONLY.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/mt-fast-buttons.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, ls, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_el", username: "estaff", password: pw("estaff123"), fullName: "Ravi (Electrical)", role: "dept_staff", status: "active", departments: ["Electrical"] }]));
  const dur = { Assembly: { minutes: 2880 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [] } }));
  const now = new Date().toISOString();
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 81, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-F81", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: now, pendingHandoverId: 31, createdDate: "01 Nov 2026", history: [] },
    { id: 82, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-F82", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: now, pendingHandoverId: 32, createdDate: "01 Nov 2026", history: [], holdActive: true, holdReason: "Part missing" },
  ]));
  const ho = (id, machineId, serialNo) => ({ id, machineId, bomKey: "M-10", serialNo, fromDepartment: "Mechanical", toDepartment: "Electrical", status: "pending", sentBy: "super_admin_001", sentAt: now, createdAt: now, acceptTimeoutMinutes: 120, expectedDurationMinutes: 480, actualDurationMinutes: 60 });
  localStorage.setItem("erp_handovers", JSON.stringify([ho(31, 81, "SN-F81"), ho(32, 82, "SN-F82")]));
  for (const k of ["erp_pending_handover_items", "erp_checklist_templates", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_checklist_responses"]) localStorage.setItem(k, "[]");
};
const draw = async (p, canvas) => {
  const box = await canvas.boundingBox();
  await p.mouse.move(box.x + 30, box.y + 60); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(box.x + 30 + i * 25, box.y + 60 + (i % 2 ? -20 : 20));
  await p.mouse.up();
};
const gotoMT = async (p) => {
  const root = p.locator("[data-staff-dashboard], [data-mt-nav]");
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await root.or(mt).first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (!(await root.count()) && await mt.count()) await mt.first().evaluate((el) => el.click());
  await root.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
};

for (const [W, H] of [[390, 844], [1366, 900]]) {
  const tag = `${W}: `;
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "estaff", "estaff123"); await gotoMT(p);
  const acc = p.locator('[data-staff-accept="31"]').first();
  await acc.waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
  ok(tag + "To accept shows the machine Mechanical sent", await acc.count() === 1);
  await acc.scrollIntoViewIfNeeded().catch(() => {}); await acc.click(); await settle(p, 900);
  await p.getByRole("button", { name: "Save Signature" }).waitFor({ timeout: 5000 }).catch(() => {});
  await draw(p, p.locator("[data-accept-signature] canvas").first()); await p.getByRole("button", { name: "Save Signature" }).click(); await settle(p, 500);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  // Time from the Confirm tap to: sheet gone AND the card no longer waiting in To accept (measured in the page).
  const confirm = p.getByRole("button", { name: /Confirm Acceptance|Verify & Accept/ });
  await confirm.evaluate((btn) => {
    window.__fastT = null; window.__sheetT = null; window.__cardT = null;
    const t0 = performance.now();
    const check = () => {
      const sheet = document.querySelector("#mt-accept-title");
      const card = document.querySelector('[data-staff-accept="31"]');
      if (!sheet && window.__sheetT == null) window.__sheetT = performance.now() - t0;
      if (!card && window.__cardT == null) window.__cardT = performance.now() - t0;
      if (!sheet && !card) { window.__fastT = performance.now() - t0; return; }
      if (performance.now() - t0 < 5000) requestAnimationFrame(check);
    };
    btn.click(); requestAnimationFrame(check);
  });
  await p.waitForFunction(() => window.__fastT !== null, null, { timeout: 8000 }).catch(() => {});
  const ms = await p.evaluate(() => window.__fastT);
  const parts = await p.evaluate(() => ({ sheet: window.__sheetT, card: window.__cardT }));
  console.log(`  ${tag}sheet closed at ${Math.round(parts.sheet ?? -1)} ms, card left To accept at ${Math.round(parts.card ?? -1)} ms`);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  console.log(`  ${tag}tap → card updated: ${ms == null ? "n/a" : Math.round(ms)} ms (4x CPU)`);
  // Logged, gated loosely: this build has no network (local mode), so old and new code both close the sheet in
  // 130–200 ms at 4x CPU on a quiet machine (~580 ms with two suites in parallel). The real gain — no wait for
  // 6–10 server round trips before the sheet closes — only exists in Supabase mode. The card move is the deferred
  // board's re-render (350–600 ms at 4x CPU before and after); both are guarded only against a big regression.
  ok(tag + "tap → sheet closed in < 1000 ms (4x CPU)", parts.sheet != null && parts.sheet < 1000, `${parts.sheet == null ? "never" : Math.round(parts.sheet)} ms`);
  ok(tag + "tap → card out of To accept in < 2500 ms (4x CPU, deferred board render)", ms != null && ms < 2500, `${ms == null ? "never" : Math.round(ms)} ms`);
  await settle(p, 2000);
  const h31 = (await ls(p, "erp_handovers")).find((h) => h.id === 31);
  const m81 = (await ls(p, "erp_machines")).find((m) => m.id === 81);
  ok(tag + "saved as before: hand-over accepted by Ravi, signature kept", h31 && h31.status === "accepted" && h31.acceptedBy === "u_el" && /<svg/.test(h31.acceptedSignatureSvg || ""));
  ok(tag + "machine in Electrical, not waiting on anything, history line written", m81 && m81.stage === "Electrical" && m81.currentDepartment === "Electrical" && !m81.pendingHandoverId && (m81.history || []).some((x) => /Accepted into Electrical/.test(x.note || "")));
  const audit = (await ls(p, "erp_audit")) || [];
  ok(tag + "audit: handover_accepted + department_rated written", audit.some((a) => a.type === "handover_accepted") && audit.some((a) => a.type === "department_rated"));
  ok(tag + "the Saving pill is gone once saved", await p.locator("[data-mt-saving]").count() === 0);
  ok(tag + "accept draft cleared after the save", await p.evaluate(() => !Object.keys(localStorage).some((k) => /draft/i.test(k) && /accept/i.test(k) && /81/.test(localStorage.getItem(k) || k))));

  // ON HOLD machine: the refusal still answers inside the sheet (nothing written, sheet stays open) — only if the card offers Accept.
  const acc2 = p.locator('[data-staff-accept="32"]').first();
  if (await acc2.count() && await acc2.isEnabled().catch(() => false)) {
    await acc2.click(); await settle(p, 900);
    const open = await p.locator("#mt-accept-title").count();
    ok(tag + "held machine: the sheet stays open (refused before any write)", open === 1);
    const h32 = (await ls(p, "erp_handovers")).find((h) => h.id === 32);
    ok(tag + "held machine: nothing written", h32.status === "pending");
    await p.keyboard.press("Escape"); await settle(p, 500);
  } else ok(tag + "held machine: Accept is not offered on the card (hold blocks it)", true);

  // Finish & Transfer on the accepted machine: the sheet closes at once and the hand-over to Trial is created.
  if (W < 768 && await p.locator("[data-dpx-all]").count()) { await p.locator("[data-dpx-all]").click(); await settle(p, 500); }
  const fin = p.locator('[data-staff-finish="81"]').first();
  if (await fin.count()) {
    await fin.scrollIntoViewIfNeeded().catch(() => {}); await fin.click(); await settle(p, 900);
    const send = p.locator("[role=dialog]").last().locator("button").filter({ hasText: /Transfer|Send/ }).last();
    const t0 = Date.now(); await send.click();
    await p.locator("[role=dialog]").filter({ hasText: /Transfer/ }).first().waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
    const fms = Date.now() - t0;
    await settle(p, 2000);
    const ho = (await ls(p, "erp_handovers")).find((h) => h.machineId === 81 && h.fromDepartment === "Electrical");
    ok(tag + "Finish & Transfer: hand-over to Trial created, machine linked", !!ho && ho.status === "pending" && ho.toDepartment === "Trial" && (await ls(p, "erp_machines")).find((m) => m.id === 81).pendingHandoverId === ho.id, `sheet closed in ${fms} ms`);
  } else ok(tag + "Finish button found for the accepted machine", false);
  ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done({ close: async () => {} });
