// tests/e2e/mt-dispatch.mjs — Dispatch + gate pass after Ready (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-18 11:18 IST (item 11): "11 NUMBER WALA KAM KAR DO … PROFESSNOL KI TARAH OPRATE HO VESE BANA NA YE
// 11 NUMBER WALI SYSTUMMM". Fails on the old code (no Dispatch button, no Dispatched section, no gate pass).
// At 390, 1366 and 1920:
//   Super Admin: Ready card → Dispatch → empty confirm flags the vehicle box red (customer read-only from the certificate)
//     → fill → sign → confirm → GP-<year>-0001 → Print gate pass opens the print window → the machine leaves the list and
//     shows in Dispatched (collapsed; search) → reprint → Undo dispatch: empty reason refused, with reason → back in Ready.
//   Production Head: "Ready to dispatch" on the staff board → Dispatch → customer box flagged (not known) → fill → confirm;
//     sees Dispatched, never Undo dispatch.
//   Staff (Mechanical): no Dispatch button, no Ready to dispatch, no Dispatched section.
import { launch, login, makeOk, settle, stableBox, ls } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const YEAR = new Date().getFullYear();
const gotoMT = async (p) => {
  await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().waitFor({ state: "attached", timeout: 20000 }).catch(() => {});
  await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); });
  await p.locator(".mt-premium").first().waitFor({ timeout: 25000 }).catch(() => {}); await settle(p, 1500);
};

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 0, items: [] } }));
  const m = (id, sn, o) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, createdDate: "10 Dec 2026", history: [], departmentEnteredAt: h(3), ...o });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(11, "SN-711", { stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-17", trialCertificate: { customer: "ACME Foods", location: "Rajkot, Gujarat", trialDate: "2026-12-17" } }),
    m(12, "SN-712", { stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-17" }),
    m(13, "SN-713", { stage: "Mechanical", status: "active", currentDepartment: "Mechanical" }),
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_dept_ratings", "erp_attachments", "erp_audit"]) localStorage.setItem(k, "[]");
};

const sign = async (p) => {
  const canvas = p.locator("[data-dispatch-field='signature'] canvas").first();
  await canvas.scrollIntoViewIfNeeded().catch(() => {});
  const box = await stableBox(canvas);
  await p.mouse.move(box.x + 30, box.y + box.height / 2); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(box.x + 30 + i * (box.width - 60) / 8, box.y + box.height / 2 + (i % 2 ? -18 : 18));
  await p.mouse.up(); await p.waitForTimeout(250);
};
const flagged = (p, name) => p.waitForFunction((n) => !!document.querySelector(`[data-dispatch-field='${n}'].field-bad`), name, { timeout: 2500 }).then(() => true).catch(() => false);
const sheetFit = (p) => p.evaluate(() => {
  const s = document.querySelector("[data-dispatch-sheet] [role=dialog]"); if (!s) return { missing: true };
  const r = s.getBoundingClientRect(); const btn = document.querySelector("[data-dispatch-confirm]"); const b = btn.getBoundingClientRect();
  const small = [...s.querySelectorAll("label, button, input, h3, p, div")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent.trim().slice(0, 20));
  const taps = [...s.querySelectorAll("button, input:not([type=file]):not(.sr-only)")].filter((e) => { const q = e.getBoundingClientRect(); return q.width > 1 && q.height < 44 && !e.closest("[data-dispatch-field='signature']"); }).map((e) => (e.getAttribute("aria-label") || e.textContent || e.id).trim().slice(0, 20));
  return { inView: r.left >= 0 && r.right <= innerWidth + 1, btnInView: b.bottom <= innerHeight + 1 && b.top >= 0, noSide: document.documentElement.scrollWidth <= innerWidth + 1, small, taps };
});

for (const [W, H] of [[390, 844], [1366, 900], [1920, 1080]]) {
  // ── Super Admin ──
  {
    const tag = `[${W} admin] `;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, "admin", "admin123"); await gotoMT(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);
    const card = (id) => p.locator(`.mt-list-card[data-mt-mid="${id}"]`);
    const chip = p.locator("[data-mt-today-chip='completed']");
    await chip.waitFor({ timeout: 20000 }).catch(() => {});
    await chip.click().catch(() => {}); await settle(p, 900);   // the Ready list (Today: "N ready")
    await card(11).waitFor({ timeout: 15000 }).catch(() => {});
    const btn = p.locator("[data-dispatch-btn='11']");
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    ok(tag + "Ready card shows Dispatch", await btn.isVisible().catch(() => false));
    if (W < 768) ok(tag + "Dispatch button >= 44 px tall on a phone", ((await btn.boundingBox().catch(() => null)) || { height: 0 }).height >= 44);
    ok(tag + "active (not Ready) machine has no Dispatch", (await p.locator("[data-dispatch-btn='13']").count()) === 0);
    ok(tag + "Dispatched section is collapsed by default", (await p.locator("[data-dispatched-toggle]").getAttribute("aria-expanded").catch(() => null)) === "false");
    await btn.click(); await p.locator("[data-dispatch-sheet='11']").waitFor({ timeout: 5000 }).catch(() => {});
    ok(tag + "Dispatch sheet opens", await p.locator("[data-dispatch-sheet='11']").isVisible().catch(() => false));
    ok(tag + "customer prefilled read-only from the machine", (await p.locator("[data-dispatch-customer-ro]").innerText().catch(() => "")) === "ACME Foods");
    ok(tag + "delivery address prefilled", (await p.locator("#dsp-address").inputValue().catch(() => "")) === "Rajkot, Gujarat");
    ok(tag + "dispatch date defaults to today", /^\d{4}-\d{2}-\d{2}$/.test(await p.locator("#dsp-dispatchDate").inputValue().catch(() => "")));
    await stableBox(p.locator("[data-dispatch-confirm]"), 4000, 6);   // the sheet slides in (motion): measure once it is still
    const fit = await sheetFit(p);
    ok(tag + "sheet fits: on screen, confirm visible, no sideways scroll", fit.inView && fit.btnInView && fit.noSide, JSON.stringify(fit));
    ok(tag + "no text under 12 px in the sheet", fit.small && fit.small.length === 0, JSON.stringify(fit.small));
    if (W < 768) ok(tag + "every sheet control >= 44 px tall on a phone", fit.taps && fit.taps.length === 0, JSON.stringify(fit.taps));
    await p.locator("[data-dispatch-confirm]").click();
    ok(tag + "empty confirm: vehicle box turns red (validation)", await flagged(p, "vehicleNo"));
    await p.locator("#dsp-vehicleNo").click(); await p.keyboard.type("gj 05 ab 1234");
    ok(tag + "vehicle number: typed key by key, upper case with spaces", (await p.locator("#dsp-vehicleNo").inputValue()) === "GJ 05 AB 1234");
    await p.locator("#dsp-driverName").fill("Ravi"); await p.locator("#dsp-driverPhone").fill("9825012345");
    await p.locator("#dsp-transporter").fill("VRL Logistics"); await p.locator("#dsp-invoiceNo").fill("INV-77");
    await p.locator("[data-dispatch-confirm]").click();
    ok(tag + "no signature: the signature box turns red", await flagged(p, "signature"));
    await sign(p);
    await p.locator("[data-dispatch-confirm]").click();
    const doneBox = p.locator("[data-dispatch-done]");
    await doneBox.waitFor({ timeout: 5000 }).catch(() => {});
    ok(tag + `confirm → gate pass GP-${YEAR}-0001`, (await doneBox.getAttribute("data-dispatch-done").catch(() => "")) === `GP-${YEAR}-0001`);
    const [pop] = await Promise.all([p.waitForEvent("popup", { timeout: 5000 }).catch(() => null), p.locator(`[data-gate-pass-print]`).click()]);
    const popHtml = pop ? await pop.content().catch(() => "") : "";
    ok(tag + "Print gate pass opens the print window", !!pop && popHtml.includes("GATE PASS") && popHtml.includes(`GP-${YEAR}-0001`) && popHtml.includes("GJ 05 AB 1234") && popHtml.includes("ACME Foods") && popHtml.includes("SN-711") && popHtml.includes("VRL Logistics") && popHtml.includes("INV-77") && popHtml.includes("Prepared by"));
    if (pop) await pop.close().catch(() => {});
    await p.locator("[data-dispatch-done]").getByRole("button", { name: "Done" }).click(); await settle(p, 800);
    ok(tag + "dispatched machine leaves the Active / Ready list", (await card(11).count()) === 0);
    const machines = await ls(p, "erp_machines");
    const m11 = (machines || []).find((x) => x.id === 11) || {};
    ok(tag + "record: dispatchedAt, dispatchedBy, all fields; stage stays Ready", !!m11.dispatch && m11.dispatch.dispatchedAt && m11.dispatch.dispatchedBy === "super_admin_001" && m11.dispatch.driverName === "Ravi" && m11.dispatch.invoiceNo === "INV-77" && m11.stage === "Ready" && m11.status === "completed", JSON.stringify(m11.dispatch || {}).slice(0, 160));
    const audit = await ls(p, "erp_audit");
    ok(tag + "audit machine_dispatched written", (audit || []).some((a) => a.type === "machine_dispatched" && /GP-/.test(a.action || "")));
    const tog = p.locator("[data-dispatched-toggle]"); await tog.scrollIntoViewIfNeeded().catch(() => {});
    await tog.click(); await settle(p, 400);
    ok(tag + "Dispatched section lists the machine", await p.locator("[data-dispatched-row='11']").isVisible().catch(() => false));
    await p.locator("[data-dispatched-search]").fill("zzz"); await settle(p, 300);
    ok(tag + "search: no match → empty note", (await p.locator("[data-dispatched-row]").count()) === 0 && await p.locator("[data-dispatched-empty]").isVisible());
    await p.locator("[data-dispatched-search]").fill("gj05ab"); await settle(p, 300);
    ok(tag + "search by vehicle finds it", (await p.locator("[data-dispatched-row='11']").count()) === 1);
    const [pop2] = await Promise.all([p.waitForEvent("popup", { timeout: 5000 }).catch(() => null), p.locator("[data-gate-pass-reprint='11']").click()]);
    ok(tag + "reprint from the dispatched card", !!pop2 && (await pop2.content().catch(() => "")).includes(`GP-${YEAR}-0001`));
    if (pop2) await pop2.close().catch(() => {});
    await p.locator("[data-dispatch-undo='11']").click();
    await p.locator("[data-dispatch-undo-confirm]").click(); await settle(p, 300);
    ok(tag + "undo without a reason is refused", (await p.locator("[data-dispatch-undo-reason].field-bad").count()) === 1 && (await p.locator("[data-dispatched-row='11']").count()) === 1);
    await p.locator("[data-dispatch-undo-reason]").fill("Wrong truck loaded");
    await p.locator("[data-dispatch-undo-confirm]").click(); await settle(p, 900);
    ok(tag + "undo with a reason: back in Ready, gone from Dispatched", (await p.locator("[data-dispatched-row='11']").count()) === 0 && (await card(11).count()) === 1 && (await p.locator("[data-dispatch-btn='11']").count()) === 1);
    ok(tag + "audit machine_dispatch_undone written", ((await ls(p, "erp_audit")) || []).some((a) => a.type === "machine_dispatch_undone" && /Wrong truck/.test(a.action || "")));
    ok(tag + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── Production Head ──
  {
    const tag = `[${W} head] `;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, "head", "head123"); await gotoMT(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);
    const panel = p.locator("[data-ready-to-dispatch]");
    await panel.waitFor({ timeout: 20000 }).catch(() => {});
    await panel.scrollIntoViewIfNeeded().catch(() => {});
    ok(tag + "Ready to dispatch shows both Ready machines", (await p.locator("[data-ready-dispatch-row]").count()) === 2);
    await p.locator("[data-ready-dispatch-row='12'] [data-dispatch-btn='12']").click();
    await p.locator("[data-dispatch-sheet='12']").waitFor({ timeout: 5000 }).catch(() => {});
    await p.locator("[data-dispatch-confirm]").click();
    ok(tag + "customer unknown → customer box turns red first", await flagged(p, "customer"));
    await p.locator("#dsp-customer").fill("Bharat Snacks"); await p.locator("#dsp-vehicleNo").fill("MH 12 DE 4321");
    await sign(p); await p.locator("[data-dispatch-confirm]").click();
    await p.locator("[data-dispatch-done]").waitFor({ timeout: 5000 }).catch(() => {});
    ok(tag + `Production Head dispatches → GP-${YEAR}-0001`, (await p.locator("[data-dispatch-done]").getAttribute("data-dispatch-done").catch(() => "")) === `GP-${YEAR}-0001`);
    await p.locator("[data-dispatch-done]").getByRole("button", { name: "Done" }).click(); await settle(p, 600);
    ok(tag + "Ready to dispatch now lists one machine", (await p.locator("[data-ready-dispatch-row]").count()) === 1);
    await p.locator("[data-dispatched-toggle]").click(); await settle(p, 300);
    ok(tag + "Dispatched lists it; no Undo for Production Head", (await p.locator("[data-dispatched-row='12']").count()) === 1 && (await p.locator("[data-dispatch-undo]").count()) === 0);
    ok(tag + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── Staff (Mechanical) ──
  {
    const tag = `[${W} staff] `;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, "mech", "mech123"); await gotoMT(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);
    await p.locator("[data-staff-dashboard]").first().waitFor({ timeout: 20000 }).catch(() => {}); await settle(p, 900);
    ok(tag + "staff sees no Dispatch, no Ready to dispatch, no Dispatched", (await p.locator("[data-dispatch-btn], [data-ready-to-dispatch], [data-dispatch-panel]").count()) === 0);
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
