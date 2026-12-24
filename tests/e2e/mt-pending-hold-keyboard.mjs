// 2026-12-11 — owner approval 10:36 IST (Machine Tracker / Pending Jobs LOCKED):
//   E1 a part job with qty 0 can be closed (Close job), E3 Part received sends one key per dialog,
//   J3 the accept clock stops while the machine is ON HOLD (no forced late reason), release still asks its reason,
//   K2 on a 390 / 360 px phone the Report Issue boxes come up above the keyboard.
// Real Machine Tracker screen, localStorage-mode build. LOCAL TEST DATA ONLY.
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, login, makeOk, ls, settle, track, signReceipt, revealInMore } from "./lib/helpers.mjs";
import { FIXED_WORKING_NOW } from "./lib/clock.mjs";

const MIN = 60e3;
const seed = () => {
  const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }] } }));
  const base = { bomKey: "M-10", bomLabel: "Kneading Machine 10kg", status: "active", createdDate: "28 Oct 2026" };
  localStorage.setItem("erp_machines", JSON.stringify([
    { ...base, id: 1, serialNo: "SN-201", stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: ago(60), history: [] },
    // J3: sent 4 h ago; ON HOLD from 3h30 ago to 1 h ago (released) → only 90 counted minutes, window 120 → NOT late
    { ...base, id: 2, serialNo: "SN-202", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: ago(600), pendingHandoverId: 31,
      history: [{ kind: "hold", at: ago(210), note: "Put ON HOLD — waiting for motor" }, { kind: "hold_released", at: ago(60), note: "Released from ON HOLD — motor came" }] },
    // control: sent 4 h ago, never on hold → late, the reason box shows
    { ...base, id: 3, serialNo: "SN-203", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: ago(600), pendingHandoverId: 32, history: [] },
    // on hold right now (release asks its reason)
    { ...base, id: 4, serialNo: "SN-204", stage: "Electrical", currentDepartment: "Electrical", departmentEnteredAt: ago(120), history: [{ kind: "hold", at: ago(30), note: "Put ON HOLD — waiting for wire" }],
      holdActive: true, holdReason: "Waiting for wire", holdBy: "super_admin_001", holdAt: ago(30) },
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 2, bomKey: "M-10", serialNo: "SN-202", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: ago(240), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: ago(240), acceptTimeoutMinutes: 120 },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 51, machineId: 1, description: "Missing part: Washer", itemName: "Washer", itemCode: "", qty: 0, assignedDepartment: "Mechanical", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: ago(90), receivedQty: 0, receipts: [] },
    { id: 52, machineId: 1, description: "Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 5, assignedDepartment: "Mechanical", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: ago(90), receivedQty: 0, receipts: [] },
  ]));
  // 2026-12-24 (fix/mt-bugs-a-1224): stock 0 — the Gearbox is a real new arrival. With the store already holding it, Part received now issues it from stock (Issue now) instead of booking it in twice (tests/mtBugsA1224.test.mjs).
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 0, min: 1, status: "critical", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  for (const k of ["erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_outward", "erp_pending"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
// 2026-12-16 — the browser clock is pinned to a fixed Thursday working time (FIXED_WORKING_NOW, 16:00 IST)
// before seeding: "sent 4 h ago" used to cross midnight into the Tuesday weekly off after 00:00 IST on a
// Wednesday, so the control machine had only ~30 working minutes and J3 control failed every night.
// Today a closed day (Tuesday / holiday) in IST? Then no working minute passes and the control machine cannot be late.
const istDay = new Date(FIXED_WORKING_NOW.getTime() + 5.5 * 3600e3).getUTCDay();
const workingDay = istDay !== 2;

const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const errs = [];
async function page(viewport, mobile) {
  const ctx = await b.newContext({ viewport, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.clock.install({ time: FIXED_WORKING_NOW });
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await login(p, "admin", "admin123");
  await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim())); if (x) x.click(); });
  await settle(p, 1500);
  return p;
}
const job = async (p, id) => (await ls(p, "erp_pending_handover_items")).find((i) => i.id === id);

// ── desktop 1440: E1, E3, J3 ────────────────────────────────────────────────
{
  const p = await page({ width: 1440, height: 900 }, false);
  // E1 — qty 0 part job: Close job is offered and closes it the existing way
  await (await revealInMore(p, '[data-card-jobs="1"]')).click(); await settle(p, 800);
  const row = (id) => p.locator(`[data-jobs-drawer] [data-job-row="${id}"]`);
  ok("E1: the qty-0 part job shows Close job", await row(51).locator("[data-job-close]").count() === 1);
  if (await row(51).locator("[data-job-close]").count()) {
    await row(51).locator("[data-job-close]").click(); await settle(p, 600);
    await p.locator("[data-job-submit]").click(); await settle(p, 900);
  }
  ok("E1: Close job completes it (status resolved, same 'done' path)", (await job(p, 51)).status === "resolved");

  // E3 — Part received: the receipt carries the dialog key; one save = one receipt
  await row(52).locator("button", { hasText: /Part received/ }).click(); await settle(p, 600);
  await p.locator("[data-receive-qty]").fill("2"); await p.locator("[data-receive-check]").check(); await signReceipt(p);
  await p.locator("[data-job-submit]").click(); await settle(p, 1000);
  const j52 = await job(p, 52);
  ok("E3: 2 of 5 received → one receipt, 3 still pending", j52.receipts.length === 1 && j52.receivedQty === 2 && j52.status === "open", JSON.stringify({ n: j52.receipts.length, q: j52.receivedQty }));
  ok("E3: the receipt carries the dialog's retry key", /^rcv-/.test(j52.receipts[0].clientRef || ""), j52.receipts[0].clientRef || "(none)");
  const k1 = j52.receipts[0].clientRef;
  await row(52).locator("button", { hasText: /Part received/ }).click(); await settle(p, 600);
  await p.locator("[data-receive-qty]").fill("1"); await p.locator("[data-receive-check]").check(); await signReceipt(p);
  await p.locator("[data-job-submit]").click(); await settle(p, 1000);
  const j52b = await job(p, 52);
  ok("E3: a NEW dialog is a new receipt with a new key (real partial receipts are both kept)", j52b.receipts.length === 2 && j52b.receivedQty === 3 && j52b.receipts[1].clientRef !== k1);
  await p.locator("[data-jobs-drawer] button[aria-label='Close']").click(); await settle(p, 400);

  // J3 — accept clock leaves out ON HOLD time
  await p.locator('[data-card-accept="31"]').first().click(); await settle(p, 800);
  ok("J3: SN-202 (3h30 of its 4h wait ON HOLD) opens Accept WITHOUT the late-acceptance reason", await p.locator("[data-accept-signature]").count() === 1 && await p.locator("[data-late-reasons]").count() === 0 && await p.getByText("Reason for late acceptance").count() === 0);
  await p.keyboard.press("Escape"); await settle(p, 400);
  if (await p.locator("[data-accept-signature]").count()) { await p.locator(".modal-backdrop button", { hasText: /^Cancel$/ }).last().click(); await settle(p, 300); }
  if (workingDay) {
    await p.locator('[data-card-accept="32"]').first().click(); await settle(p, 800);
    ok("J3 control: SN-203 (never on hold, 4h wait) still asks the late-acceptance reason", await p.locator("[data-late-reasons]").count() === 1);
    await p.keyboard.press("Escape"); await settle(p, 400);
  } else ok("J3 control skipped: today is a closed day (Tuesday) in IST", true);
  // release from hold still asks its reason (owner rule 49) — unchanged
  await p.locator('[data-card-release-hold="4"]').first().click(); await settle(p, 600);
  const relText = await p.locator("body").innerText();
  ok("J3: Release ON HOLD still asks for a reason", /reason/i.test(relText) && await p.locator(".modal-backdrop textarea, .modal-backdrop input[type=text], .modal-backdrop input:not([type])").count() >= 1);
  await p.context().close();
}

// ── phones 390 and 360: K2 keyboard lift on Report Issue ─────────────────────
for (const [w, h] of [[390, 844], [360, 780]]) {
  const p = await page({ width: w, height: h }, true);
  const rep = await revealInMore(p, p.locator("button", { hasText: /^Report Issue$/ }).first());
  await rep.scrollIntoViewIfNeeded(); await rep.click(); await settle(p, 700);
  ok(`K2 ${w}: Report Issue sheet is open`, await p.getByText("Report an issue").count() >= 1);
  // The soft keyboard: Chrome resizes the page (interactive-widget=resizes-content) to what is left above it.
  const kb = Math.round(h * 0.42);
  for (const [sel, label] of [["#raise-dept", "department box"], ['input[placeholder^="Reason"]', "reason box"], ["#raise-desc", "issue text"]]) {
    const el = p.locator(`.modal-backdrop ${sel}`).first();
    await p.setViewportSize({ width: w, height: h }); await settle(p, 300);
    await el.focus(); await p.waitForTimeout(80);
    await p.setViewportSize({ width: w, height: h - kb }); await p.waitForTimeout(800);
    const r = await el.evaluate((x) => { const b = x.getBoundingClientRect(); const vv = window.visualViewport; return { top: b.top, bottom: b.bottom, vh: vv ? vv.offsetTop + vv.height : innerHeight, focused: document.activeElement === x }; });
    const sticky = await p.evaluate(() => { const panel = document.querySelector(".modal-backdrop > div"); const last = panel && panel.lastElementChild; return last && getComputedStyle(last).position === "sticky" ? last.getBoundingClientRect().top : Infinity; });
    const visBottom = Math.min(r.vh, sticky);
    ok(`K2 ${w}: ${label} is above the keyboard (and the action row) while typing`, r.focused && r.top >= 0 && Math.min(r.bottom, r.top + 40) <= visBottom + 1, JSON.stringify({ top: Math.round(r.top), bottom: Math.round(r.bottom), visBottom: Math.round(visBottom) }));
  }
  await p.setViewportSize({ width: w, height: h }); await settle(p, 300);
  const send = p.locator("[data-raise-send]");
  const sendOk = await send.evaluate((x) => { const r = x.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.bottom <= innerHeight && (e === x || x.contains(e)); });
  ok(`K2 ${w}: keyboard closed → the Send button is back on screen and tappable`, sendOk);
  ok(`K2 ${w}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await p.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/mt-keyboard-${w}.png` });
  await p.context().close();
}

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
