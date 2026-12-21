// tests/e2e/mt-phone-cards.mjs — Machine Tracker Active Build cards on a phone (LOCAL TEST DATA ONLY).
// Owner 2026-12-21 18:21 IST: "active build overlap bahot zyada karte he phone me or pura mobile 1 hi active build
// rok leta he thoda professionally organise kar lo". NEVER-AGAIN guards (390 x 844 and 360 x 780, admin):
//  1. No two Active Build cards overlap; no sideways scroll.
//  2. At least 2 cards start inside the first screen.
//  3. A card is compact by default on a phone: the stepper's circles / words and the journey line wait behind the
//     card's own "Details" toggle (44 px tall, text >= 12 px). EVERY card button stays visible (owner 12-17), the
//     ON HOLD banner and remarks stay (nothing removed).
//  4. Details shows the stepper words on that card only and makes it taller; Less closes it again.
//  5. Laptop (1366): no Details toggle, the stepper shows as before.
// FAILS on the old code (a3a1bde): no toggle, and the stepper always shows (first card 484 px at 390).
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SHOT = process.env.SHOT_DIR || "";
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_ph", username: "ph", password: pw("ph123"), fullName: "Prakash (Production Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_ready", username: "ready", password: pw("ready123"), fullName: "Vijay (Ready)", role: "Production", status: "active", departments: ["Ready"] },
    { id: "u_store", username: "store", password: pw("store123"), fullName: "Suresh (Stores)", role: "Production", status: "active", departments: ["Stores"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_settings", JSON.stringify({ departmentHeads: { Mechanical: { userId: "u_ph", name: "Prakash (Production Head)" }, Electrical: { userId: "u_ph", name: "Prakash (Production Head)" } } }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "HAND MADE ROTI MAKER", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, label, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(3), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-001", "Mechanical", { departmentEnteredAt: h(240), deptDurations: { Mechanical: { minutes: 1440 } } }),   // late
    m(2, "M-10", "Kneading Machine 10kg", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),   // on hold
    m(3, "M-10", "Kneading Machine 10kg", "SN-203", "Electrical", { pendingHandoverId: 31 }),   // to accept into Mechanical
    m(4, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-004", "Trial"),
    m(5, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-005", "Mechanical", { departmentEnteredAt: h(30), deptDurations: { Mechanical: { minutes: 1440 } } }),   // late too
    m(6, "M-10", "Kneading Machine 10kg", "SN-206", "Electrical"),
    m(7, "M-10", "Kneading Machine 10kg", "SN-207", "Assembly", { pendingHandoverId: 32 }),   // assembled, on the rack for Mechanical
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 7, bomKey: "M-10", serialNo: "SN-207", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(2), acceptTimeoutMinutes: 120, releaseRequired: true },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, { description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued" }),
    j(2, 1, { description: "Belt guard rattles", kind: "fault", raisedInDepartment: "Trial" }),
    j(3, 2, { description: "Fit the side cover" }),
    j(4, 6, { description: "Re-route the panel wiring", assignedDepartment: "Electrical", raisedInDepartment: "Electrical" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]"); localStorage.setItem("erp_checklist_responses", "[]");
  localStorage.setItem("erp_checklist_templates", JSON.stringify([{ id: 901, name: "Mechanical checks", department: "Mechanical", stage: "during_work", bomKey: null, active: true, version: 1,
    items: [{ id: "a", text: "Belt tension" }, { id: "b", text: "Bolts tight" }] }]));
  localStorage.setItem("erp_arrival_alert", "0");
};

// Open Machine Tracker; retry while the Dashboard is still busy loading (the first click can land before the menu is live).
const gotoMT = async (p) => {
  for (let i = 0; i < 4; i++) {
    await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); });
    await settle(p, 1500);
    if (await p.locator(".mt-premium").count()) return;
    await p.waitForTimeout(800);
  }
};
const closeBanner = (p) => p.locator("[data-arrival-banner] .arrival-banner-close").click({ timeout: 800 }).catch(() => {});
const cardBoxes = (p) => p.evaluate(() => [...document.querySelectorAll(".mt-list-card")].filter((c) => !c.closest(".mjg-member")).map((c) => {
  const r = c.getBoundingClientRect(); return { id: c.getAttribute("data-mt-mid"), top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: Math.round(r.height) }; }));
const overlaps = (cs) => { let n = 0; for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) { const a = cs[i], b = cs[j];
  if (a.top < b.bottom - 1 && b.top < a.bottom - 1 && a.left < b.right - 1 && b.left < a.right - 1) n++; } return n; };

for (const [W, H] of [[390, 844], [360, 780]]) {
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "admin", "admin123"); await gotoMT(p); await closeBanner(p);
  await p.waitForSelector(".mt-list-card", { timeout: 8000 }).catch(() => {});
  await settle(p, 600, 150);
  await p.evaluate(() => document.querySelector(".mt-list-card")?.scrollIntoView({ block: "start" }));
  await settle(p, 400, 100);
  const cs = await cardBoxes(p);
  ok(`[${W}] Active Build cards are listed`, cs.length >= 3, `cards: ${cs.length}`);
  ok(`[${W}] no two cards overlap`, overlaps(cs) === 0);
  ok(`[${W}] at least 2 cards start in the first screen`, cs.filter((c) => c.top >= 0 && c.top < H).length >= 2, JSON.stringify(cs.map((c) => Math.round(c.top))));
  ok(`[${W}] no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const first = cs[0] && cs[0].id;
  const st = await p.evaluate((id) => {
    const c = document.querySelector(`.mt-list-card[data-mt-mid="${id}"]`); const t = c.querySelector("[data-card-details]");
    const vis = (e) => !!e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== "none";
    const r = t && t.getBoundingClientRect();
    const name = c.querySelector(".mt-card-name"), sn = c.querySelector(".mt-card-sn");
    const hit = (a, b) => !!a && !!b && (() => { const x = a.getBoundingClientRect(); const rg = document.createRange(); rg.selectNodeContents(b); const y = rg.getBoundingClientRect(); return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom; })();
    return { toggle: r ? { h: Math.round(r.height), w: Math.round(r.width), fs: parseFloat(getComputedStyle(t).fontSize), exp: t.getAttribute("aria-expanded") } : null,
      stepper: [...c.querySelectorAll(".mt-step-label")].some(vis), actions: [...c.querySelectorAll("button")].filter(vis).length,
      hidOnly: [...c.querySelectorAll("button")].filter((e) => !vis(e) && !e.closest("[hidden], .sr-only, details:not([open])")).length,
      toggleHitsText: hit(t, name) || hit(t, sn), h: Math.round(c.getBoundingClientRect().height) };
  }, first);
  ok(`[${W}] Details toggle: 44 px tall, text >= 12 px, closed`, !!st.toggle && st.toggle.h >= 44 && st.toggle.w >= 44 && st.toggle.fs >= 12 && st.toggle.exp === "false", JSON.stringify(st.toggle));
  ok(`[${W}] the toggle never covers the model name or S/N`, !st.toggleHitsText);
  ok(`[${W}] compact by default: the stepper words wait behind Details`, st.stepper === false);
  ok(`[${W}] every card button stays visible on the compact card`, st.hidOnly === 0 && st.actions > 0, JSON.stringify(st));
  if (SHOT) await p.screenshot({ path: `${SHOT}/mt-cards-compact-${W}.png` }).catch(() => {});
  await p.locator(`.mt-list-card[data-mt-mid="${first}"] [data-card-details]`).click();
  await settle(p, 400, 100);
  const op = await p.evaluate((id) => { const c = document.querySelector(`.mt-list-card[data-mt-mid="${id}"]`); const lab = (x) => [...x.querySelectorAll(".mt-step-label")].some((e) => e.getBoundingClientRect().height > 0);
    const other = [...document.querySelectorAll(".mt-list-card")].find((x) => x !== c && !x.closest(".mjg-member"));
    return { stepper: lab(c), h: Math.round(c.getBoundingClientRect().height), exp: c.querySelector("[data-card-details]").getAttribute("aria-expanded"),
      otherStepper: !!other && lab(other) }; }, first);
  ok(`[${W}] Details shows the stepper words on that card only`, op.stepper && op.exp === "true" && !op.otherStepper, JSON.stringify(op));
  ok(`[${W}] the opened card is taller than the compact one`, op.h > st.h, `${st.h} -> ${op.h}`);
  ok(`[${W}] cards still never overlap when one is open`, overlaps(await cardBoxes(p)) === 0);
  if (SHOT) await p.screenshot({ path: `${SHOT}/mt-cards-open-${W}.png` }).catch(() => {});
  await p.locator(`.mt-list-card[data-mt-mid="${first}"] [data-card-details]`).click();
  await settle(p, 300, 100);
  ok(`[${W}] Less closes it again`, await p.evaluate((id) => ![...document.querySelectorAll(`.mt-list-card[data-mt-mid="${id}"] .mt-step-label`)].some((e) => e.getBoundingClientRect().height > 0), first));
  ok(`[${W}] no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}
{ // laptop: unchanged
  const { b, p, errs } = await launch(seed, { width: 1366, height: 768 });
  await login(p, "admin", "admin123"); await gotoMT(p); await closeBanner(p);
  await p.waitForSelector(".mt-list-card", { timeout: 8000 }).catch(() => {});
  await settle(p, 600, 150);
  const lt = await p.evaluate(() => { const c = document.querySelector(".mt-list-card"); const s = c && c.querySelector(".mt-step-label");
    return { toggle: document.querySelectorAll("[data-card-details]").length > 0, stepper: !!s && s.getBoundingClientRect().height > 0 }; });
  ok("[1366] laptop: no Details toggle in the page, the stepper shows as before", !lt.toggle && lt.stepper, JSON.stringify(lt));
  ok("[1366] no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done({ close: async () => {} });
