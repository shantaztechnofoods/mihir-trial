// tests/e2e/dept-phone-simple.mjs — department phone: less scroll, full information, easy (LOCAL TEST DATA ONLY,
// localStorage-mode build). Owner 2027-01-01 ~11:00–12:00, repeated 2027-01-02 14:42: "मेरा खाली कंसर्न ये है कि ज़्यादा
// स्क्रॉल नहीं करना पड़े ... जो इन्फॉर्मेशन देना चाह रहे हैं वो भी हमारी आ जानी चाहिए ... यूजर्स के लिए क्रिटिकल नहीं करना है".
// NEVER-AGAIN guards for an Assembly worker, a Mechanical head and a Trial worker at 390 / 360:
//   * Machine Tracker home is short: page height at 390 ≤ the pinned ceiling (before: 3747 / 6025 / 1906 px on main e2463caf).
//   * "Pending jobs for your department" is not on the home page; the left menu has "Pending jobs" with the count
//     badge; tapping it opens the SAME list (every row + its Work completed button) as a drawer; Close / Escape closes.
//     The "Pending jobs" chip of My work today opens it too.
//   * compact work card: name + serial on one line, a state chip, exactly ONE big main action visible, the first
//     Remarks line, and a "More (N)" row; one tap shows every other action (Report Issue, Put on hold, Mark jobs
//     done, View pending) — nothing removed; every visible button ≥ 44 px tall; no sideways scroll; no page error.
//   * 1366 and the Admin / Production Head phone views are unchanged: no More row, no drawer, no menu entry,
//     the Pending jobs section stays on the page.
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, track } from "./lib/helpers.mjs";

const NOW = new Date("2026-12-31T06:00:00Z");   // Thursday 11:30 IST — a working day
const { ok, done } = makeOk();
const shots = process.env.SHOT_DIR || "";
const seed = `(() => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_asm", username: "asm", password: pw("asm123"), fullName: "Sonu (Assembly)", role: "Production", status: "active", departments: ["Assembly"] },
    { id: "u_mhead", username: "mhead", password: pw("mhead123"), fullName: "Suresh (Mech Head)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_trial", username: "trial", password: pw("trial123"), fullName: "Mahesh (Trial)", role: "Production", status: "active", departments: ["Trial"] },
    { id: "u_ph", username: "phead", password: pw("phead123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_settings", JSON.stringify({ departmentHeads: { Mechanical: { userId: "u_mhead", name: "Suresh (Mech Head)" } } }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "Hand Made Roti Maker", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, label, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(3), createdDate: "20 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "Hand Made Roti Maker", "HKM15-001", "Mechanical", { departmentEnteredAt: h(5) }),
    m(2, "M-10", "Kneading Machine 10kg", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mhead", holdAt: h(1) }),
    m(3, "M-10", "Kneading Machine 10kg", "SN-203", "Assembly", { pendingHandoverId: 31 }),
    m(5, "M-10", "Kneading Machine 10kg", "SN-205", "Mechanical", { departmentEnteredAt: h(2) }),
    m(7, "HKM-15", "Hand Made Roti Maker", "HKM15-007", "Assembly", { departmentEnteredAt: h(4) }),
    m(8, "M-10", "Kneading Machine 10kg", "SN-208", "Assembly", { departmentEnteredAt: h(1) }),
    m(9, "M-10", "Kneading Machine 10kg", "SN-209", "Trial", { departmentEnteredAt: h(6) }),
    m(10, "HKM-15", "Hand Made Roti Maker", "HKM15-010", "Electrical", { pendingHandoverId: 51 }),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 51, machineId: 10, bomKey: "HKM-15", serialNo: "HKM15-010", fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: h(0.4), acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, dept, o) => ({ id, machineId, assignedDepartment: dept, raisedInDepartment: dept, kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, "Mechanical", { description: "Belt guard rattles", kind: "fault", raisedInDepartment: "Trial", raisedByName: "Mahesh (Trial)" }),
    j(2, 2, "Mechanical", { description: "Fit the side cover", raisedByName: "Suresh (Mech Head)" }),
    j(3, 7, "Assembly", { description: "Tighten base bolts", raisedByName: "Sonu (Assembly)" }),
    j(4, 8, "Assembly", { description: "Paint touch-up", raisedByName: "Sonu (Assembly)" }),
    j(5, 9, "Trial", { description: "Noise at high speed", kind: "fault", raisedByName: "Mahesh (Trial)" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0,0,0,0,0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]"); localStorage.setItem("erp_checklist_responses", "[]");
  for (const u of ["super_admin_001", "u_asm", "u_mhead", "u_trial", "u_ph"]) localStorage.setItem("erp_ready_seen_" + u, String(Date.now() + 3600e3));
})()`;
// before (main e2463caf): asm 3747, mhead 6025, trial 1906 px at 390 × 844 (after: 2598 / 4651 / 1268) → ceilings with a small margin for fonts
const CEIL = { asm: 2700, mhead: 4800, trial: 1350 };

const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
async function openAs(user, pass, vp, phone) {
  const ctx = await b.newContext({ viewport: vp, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.clock.install({ time: NOW });
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
  await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim()) && e.offsetParent); if (x) x.click(); });
  await p.waitForSelector("[data-staff-dashboard], .mt-card", { timeout: 15000 }).catch(() => {});
  await settle(p, 1500, 300); await p.waitForTimeout(800);
  return { ctx, p, errs };
}
const pageH = (p) => p.evaluate(() => { let best = document.documentElement.scrollHeight; for (const e of document.querySelectorAll("*")) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 5 && e.clientHeight > 300) best = Math.max(best, e.scrollHeight); } return best; });
const vis = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; }).length, sel);
const noSide = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const openMenu = async (p) => { await p.evaluate(() => { const x = [...document.querySelectorAll("button")].find((e) => /^Open navigation$/.test(e.getAttribute("aria-label") || "") && e.getBoundingClientRect().width > 0); if (x) x.click(); }); await p.waitForTimeout(500); };

const USERS = [["asm", "asm123", "Assembly worker", "7"], ["mhead", "mhead123", "Mechanical head", "1"], ["trial", "trial123", "Trial worker", "9"]];
const JOBS = { asm: 2, mhead: 2, trial: 1 };
for (const [user, pass, who, workMid] of USERS) {
  for (const W of [390, 360]) {
    const t = `${who} ${W}: `;
    const { ctx, p, errs } = await openAs(user, pass, { width: W, height: 844 }, true);
    const h = await pageH(p);
    if (W === 390) { ok(t + `home page height ${h} ≤ ${CEIL[user]} px (less scroll)`, h <= CEIL[user], String(h)); console.log(`HEIGHT ${user} ${W} ${h}`); }
    if (shots && W === 390) { await p.setViewportSize({ width: W, height: Math.min(h + 40, 9000) }); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/dept-simple-${user}-${W}.png` }); await p.setViewportSize({ width: W, height: 844 }); await p.waitForTimeout(300); }
    ok(t + "Pending jobs list is not on the home page", await vis(p, "[data-staff-section='Pending jobs for your department']") === 0);
    ok(t + "no sideways scroll", await noSide(p));
    // compact work card
    const card = `[data-staff-section='In your department'] .wu-card[data-mt-mid='${workMid}']`;
    const c = await p.evaluate((card) => { const el = document.querySelector(card); if (!el) return null;
      const shown = (s) => [...el.querySelectorAll(s)].filter((e) => e.getBoundingClientRect().height > 0);
      const btns = shown("button").filter((b) => !b.closest(".dpx-more") && !b.closest("[data-m3d]") && b.getBoundingClientRect().height >= 44 && /mtx-next|wu-next|next/i.test(b.className + " " + (b.getAttribute("data-staff-finish") != null ? "next" : "") + (b.getAttribute("data-staff-release-hold") != null ? "next" : "")));
      const title = el.querySelector(".wu-title");
      return { compact: el.hasAttribute("data-dpx-compact"), main: btns.map((b) => b.textContent.trim()), sec: shown(".mtx-sec-row button, .mt-jobs-row button").length,
        more: shown(".dpx-more").map((b) => b.textContent.trim()), chip: shown(".dpx-state").length, rem: shown(".dpx-rem-row").length,
        titleOneLine: title ? title.getBoundingClientRect().height < 30 : false, small: shown("button").filter((b) => b.getBoundingClientRect().height < 44 && !b.closest("[data-m3d]") && !b.closest(".wu-photo") && !b.closest(".wu-card-top")).map((b) => (b.textContent || b.getAttribute("aria-label") || "").trim().slice(0, 30)) }; }, card);
    ok(t + "work card is compact: name + serial on one line, state chip, ONE main action, first Remarks line, More row", c && c.compact && c.titleOneLine && c.main.length === 1 && c.sec === 0 && c.more.length === 1 && c.rem === 1, JSON.stringify(c));
    ok(t + "every visible card button ≥ 44 px tall", c && c.small.length === 0, JSON.stringify(c && c.small));
    await p.locator(`${card} .dpx-more`).tap();
    await p.waitForTimeout(300);
    const open = await p.evaluate((card) => { const el = document.querySelector(card); const shown = (s) => [...el.querySelectorAll(s)].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.textContent.trim());
      return { sec: shown(".mtx-sec-row button, .mt-jobs-row button"), rem: shown(".dpx-rem-all").length, line: shown(".wu-line").length }; }, card);
    ok(t + "More → Report Issue, Put on hold, Mark jobs done, View pending and Open details all show (one extra tap)", open.sec.some((x) => /Report Issue/.test(x)) && open.sec.some((x) => /Put on hold/.test(x)) && open.sec.some((x) => /Mark jobs done/.test(x)) && open.sec.some((x) => /View pending/.test(x)) && open.rem === 1 && open.line === 1, JSON.stringify(open));
    await p.locator(`${card} .dpx-more`).tap(); await p.waitForTimeout(200);
    ok(t + "Less → back to the compact card", await p.evaluate((card) => [...document.querySelector(card).querySelectorAll(".mtx-sec-row button")].every((e) => e.getBoundingClientRect().height === 0), card));
    // left menu entry → drawer
    await openMenu(p);
    const entry = p.locator("[data-dept-jobs-entry]").first();
    const eOk = await entry.isVisible().catch(() => false);
    ok(t + `left menu has "Pending jobs" with the count badge ${JOBS[user]}`, eOk && (await entry.getAttribute("data-n")) === String(JOBS[user]) && new RegExp(`Pending jobs\\s*${JOBS[user]}`).test((await entry.innerText()).replace(/\n/g, " ")), eOk ? await entry.innerText() : "no entry");
    const eh = eOk ? await entry.evaluate((e) => e.getBoundingClientRect().height) : 0;
    ok(t + "menu entry ≥ 44 px tall", eh >= 44, String(eh));
    if (eOk) await entry.tap();
    await p.waitForTimeout(600);
    const d = await p.evaluate(() => { const s = document.querySelector("[data-staff-section='Pending jobs for your department']"); if (!s) return null; const r = s.getBoundingClientRect();
      const x = document.querySelector("[data-dpx-jobs-close]"); const xr = x && x.getBoundingClientRect();
      const btn = [...s.querySelectorAll("[data-staff-job] button")].filter((b) => b.getBoundingClientRect().height > 0);
      return { open: s.getAttribute("data-dpx-jobs"), w: Math.round(r.width), left: Math.round(r.left), rows: s.querySelectorAll("[data-staff-job]").length, btns: btn.map((b) => b.textContent.trim()), close: xr ? [Math.round(xr.width), Math.round(xr.height), Math.round(xr.right)] : null, hit: xr ? document.elementFromPoint(xr.left + xr.width / 2, xr.top + xr.height / 2)?.closest("[data-dpx-jobs-close]") != null : false }; });
    ok(t + `menu → the Pending jobs drawer opens from the left with all ${JOBS[user]} rows and their Work completed buttons`, d && d.open === "open" && d.left === 0 && d.rows === JOBS[user] && d.btns.filter((x) => /Work completed/.test(x)).length === JOBS[user], JSON.stringify(d));
    ok(t + "drawer Close is a 44 × 44 button inside the screen and on top", d && d.close && d.close[0] >= 44 && d.close[1] >= 44 && d.close[2] <= W && d.hit, JSON.stringify(d && d.close));
    ok(t + "drawer: no sideways scroll", await noSide(p));
    if (shots && W === 390) await p.screenshot({ path: `${shots}/dept-simple-${user}-drawer-${W}.png` });
    await p.keyboard.press("Escape"); await p.waitForTimeout(300);
    ok(t + "Escape closes the drawer", await vis(p, "[data-staff-section='Pending jobs for your department']") === 0);
    // My work today chip opens it too
    const chip = p.locator('[data-mwt-row="jobs"]').first();
    if (await chip.count()) {
      await chip.scrollIntoViewIfNeeded().catch(() => {}); await chip.tap().catch(async () => { await chip.click({ force: true }); });
      await p.waitForTimeout(700);
      ok(t + "My work today \"Pending jobs\" chip opens the drawer", await p.evaluate(() => document.querySelector("[data-staff-section='Pending jobs for your department']")?.getAttribute("data-dpx-jobs") === "open"));
      await p.locator("[data-dpx-jobs-close]").tap(); await p.waitForTimeout(300);
      ok(t + "Close closes the drawer", await vis(p, "[data-staff-section='Pending jobs for your department']") === 0);
    }
    ok(t + "no page error", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
// laptop unchanged for the department login; phone unchanged for Admin and Production Head
for (const [user, pass, W, label] of [["mhead", "mhead123", 1366, "Mechanical head 1366"], ["asm", "asm123", 1366, "Assembly worker 1366"], ["admin", "admin123", 390, "Admin 390"], ["phead", "phead123", 390, "Production Head 390"]]) {
  const { ctx, p, errs } = await openAs(user, pass, { width: W, height: 900 }, W < 800);
  const r = await p.evaluate(() => ({
    more: [...document.querySelectorAll(".dpx-more")].filter((e) => e.getBoundingClientRect().height > 0).length,
    compact: document.querySelectorAll("[data-dpx-compact]").length,
    drawer: document.querySelectorAll("[data-dpx-jobs]").length,
    secRow: [...document.querySelectorAll(".mtx-sec-row button, .mt-jobs-row button")].filter((e) => e.getBoundingClientRect().height > 0).length,
    jobsSec: [...document.querySelectorAll("[data-staff-section='Pending jobs for your department']")].filter((e) => e.getBoundingClientRect().height > 0).length,
  }));
  await openMenu(p);
  const entry = await p.locator("[data-dept-jobs-entry]").count();
  const dept = user === "mhead" || user === "asm";
  ok(`${label}: unchanged — no More row, no compact card, no drawer, no Pending jobs menu entry${dept ? "; the Pending jobs list stays on the page and every card action shows" : ""}`,
    r.more === 0 && r.compact === 0 && r.drawer === 0 && entry === 0 && (!dept || (r.jobsSec === 1 && r.secRow > 0)), JSON.stringify({ ...r, entry }));
  ok(`${label}: no page error`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
