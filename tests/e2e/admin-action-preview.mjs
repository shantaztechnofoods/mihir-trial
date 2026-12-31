// tests/e2e/admin-action-preview.mjs — "What to do now" for Admin / Production Head (LOCAL TEST DATA ONLY, localStorage-mode build).
// Owner 2026-12-31 15:08: "थोड़ा एडमिन के लिए भी थोड़ा अच्छा कर दो। अगर कोई होल्ड में है तो ... कहाँ पे मुझे कौन सी मशीन पे एक्शन लेना है,
// क्या करना है, थोड़ा मुझे अच्छे से प्रीव्यू मिल जाए ना, तो मैं हर बटन पे दबा के अच्छे से ऑपरेट कर पाऊँ".
// Seed: SN-101 ON HOLD in Electrical (Waiting for motor, by Ramesh) · SN-102 sent Electrical → Trial 4 h ago (accept past its
// 2 h window = ON HOLD, rule 33, Trial's — rule 53) · SN-103 assembled, parked on the rack for Mechanical · SN-104 late in
// Mechanical + a missing Bearing owed by Stores · SN-105 in Trial with an open problem · SN-106 working on time.
// NEVER-AGAIN guards, Admin AND Production Head, at 1366 and 390:
//   * six boxes On hold 1 · Accept late 1 · On rack 1 · Problems 1 · Parts missing 1 · Late 1; header 5 (each machine once);
//     every box number = the rows its tap lists; admin: On hold + Accept late = the Factory line "N on hold", Late = "N late".
//   * every row names the machine, what, who / where, since when and what to do; the main button opens the EXISTING sheet
//     (Release ON HOLD, Accept, Pending jobs) behind the same gate; the machine name jumps to its card (or its jobs sheet).
//   * no glitch: layout shift (no recent input) ≤ 0.02 on open, after each box tap and after a refresh; no page error;
//     no sideways scroll at 390; boxes ≥ 44 × 44; no text under 12 px; the preview sits on the first screens (above Issue a BOM).
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, track } from "./lib/helpers.mjs";

const NOW = new Date("2026-12-31T09:38:00Z");   // Thursday 15:08 IST — a working day
const SHOTS = process.env.ADP_SHOTS || "";      // optional: folder for screenshots + a 390 video (owner report)
const { ok, done } = makeOk();
const seed = `(() => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Electrical)", role: "Production", status: "active", departments: ["Electrical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "Hand Made Roti Maker", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, label, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(1), createdDate: "20 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "M-10", "Kneading Machine 10kg", "SN-101", "Electrical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(3) }),
    m(2, "HKM-15", "Hand Made Roti Maker", "SN-102", "Electrical", { pendingHandoverId: 21 }),
    m(3, "M-10", "Kneading Machine 10kg", "SN-103", "Assembly", { pendingHandoverId: 31 }),
    m(4, "HKM-15", "Hand Made Roti Maker", "SN-104", "Mechanical", { departmentEnteredAt: h(30), deptDurations: { Mechanical: { minutes: 120 } } }),
    m(5, "M-10", "Kneading Machine 10kg", "SN-105", "Trial"),
    m(6, "M-10", "Kneading Machine 10kg", "SN-106", "Assembly"),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 21, machineId: 2, bomKey: "HKM-15", serialNo: "SN-102", fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: h(4), sentBy: "u_mech", acceptTimeoutMinutes: 120 },
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-103", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(6), releaseRequired: true, acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, kind: "owed", status: "open", raisedAt: h(2), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 5, { kind: "fault", description: "Motor noise at full load", raisedInDepartment: "Trial", assignedDepartment: "Electrical", raisedByName: "Mahesh (Trial)" }),
    j(2, 4, { itemCode: "BRG-6205", itemName: "Bearing 6205", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Mechanical", raisedAt: h(5) }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0,0,0,0,0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  for (const u of ["super_admin_001", "u_head", "u_mech"]) localStorage.setItem("erp_ready_seen_" + u, String(Date.now() + 3600e3));
})()`;

// Layout shifts (no recent input) recorded from the first paint of every document.
const watch = () => {
  window.__cls = 0; window.__shifts = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      window.__cls += e.value;
      window.__shifts.push(e.value.toFixed(3) + " " + (e.sources || []).map((s) => { const n = s.node; return n && n.getAttribute ? `${n.tagName}.${String(typeof n.className === "string" ? n.className : "").slice(0, 30)} y${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)}` : "?"; }).join(" | "));
    } }).observe({ type: "layout-shift", buffered: true });
  } catch { /* old browser */ }
};
const reset = (p) => p.evaluate(() => { window.__cls = 0; window.__shifts = []; });
const read = (p) => p.evaluate(() => ({ cls: +window.__cls.toFixed(3), shifts: window.__shifts.slice(0, 3) }));
const waitIdle = (p) => settle(p, 1500, 300).then(() => p.waitForTimeout(500));

const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
async function openAs(user, pass, vp, phone, video = "") {
  const ctx = await b.newContext({ viewport: vp, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}), ...(video ? { recordVideo: { dir: video, size: vp } } : {}) });
  await ctx.addInitScript(watch);
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.clock.install({ time: NOW });
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
  await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim()) && e.offsetParent); if (x) x.click(); });
  await p.waitForSelector("[data-adp] [data-adp-tile]:not([disabled])", { timeout: 20000 }).catch(() => {});
  return { ctx, p, errs };
}
const tileN = (p, k) => p.evaluate((k) => { const e = document.querySelector(`[data-adp-tile="${k}"]`); return e && e.getBoundingClientRect().height > 0 ? Number(e.getAttribute("data-n")) : null; }, k);
const tap = async (p, sel, phone) => { const l = p.locator(sel).first(); await l.scrollIntoViewIfNeeded(); if (phone) await l.tap(); else await l.click(); };
const sheetText = async (p) => {
  const ok1 = await p.locator(".modal-backdrop").first().waitFor({ state: "visible", timeout: 4000 }).then(() => true).catch(() => false);
  return ok1 ? await p.locator(".modal-backdrop").first().innerText().catch(() => "") : "";
};
const closeSheet = async (p) => { await p.keyboard.press("Escape"); await p.locator(".modal-backdrop").first().waitFor({ state: "hidden", timeout: 4000 }).catch(() => {}); await waitIdle(p); };

const EXPECT = { hold: ["1"], accept: ["2"], rack: ["3"], problem: ["5"], parts: ["4"], late: ["4"] };
for (const [user, pass, who] of [["admin", "admin123", "admin"], ["head", "head123", "production head"]]) {
  for (const [W, H, phone] of [[1366, 800, false], [390, 844, true]]) {
    const t = `${who} ${W}: `;
    const vid = SHOTS && phone && who === "admin" ? `${SHOTS}/video` : "";
    const { ctx, p, errs } = await openAs(user, pass, { width: W, height: H }, phone, vid);
    await waitIdle(p);
    const open = await read(p);
    ok(t + "open — layout shift ≤ 0.02 (the loading box has the real box's size)", open.cls <= 0.02, JSON.stringify(open));
    ok(t + "\"What to do now\" is drawn", await p.locator("[data-adp]").first().isVisible().catch(() => false));
    const n = {}; for (const k of Object.keys(EXPECT)) n[k] = await tileN(p, k);
    ok(t + "boxes: On hold 1 · Accept late 1 · On rack 1 · Problems 1 · Parts missing 1 · Late 1", Object.keys(EXPECT).every((k) => n[k] === EXPECT[k].length), JSON.stringify(n));
    ok(t + "header counts each machine once (5)", (await p.getAttribute("[data-adp-total]", "data-adp-total")) === "5");
    const geo = await p.evaluate(() => {
      const tiles = [...document.querySelectorAll("[data-adp-tile]")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
      const small = [...document.querySelectorAll("[data-adp] *")].filter((e) => e.childNodes.length && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.className);
      const adp = document.querySelector("[data-adp]").getBoundingClientRect(); const bom = document.querySelector("#mt-bom-section");
      return { tiles, small, top: Math.round(adp.top + window.scrollY), aboveBom: !bom || adp.top < bom.getBoundingClientRect().top, wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 };
    });
    ok(t + "six boxes, each a big target (≥ 44 × 44)", geo.tiles.length === 6 && geo.tiles.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(geo.tiles));
    ok(t + "no text under 12 px", geo.small.length === 0, JSON.stringify(geo.small.slice(0, 4)));
    ok(t + "sits above Issue a BOM (first screens)", geo.aboveBom, JSON.stringify(geo));
    ok(t + "no sideways scroll", geo.wide);
    if (who === "admin") {
      // the same numbers the page already shows: the band's "On HOLD" / "Waiting release" and the Factory line stations' "N late"
      const pg = await p.evaluate(() => ({
        nav: document.querySelector("[data-mtf-line]")?.innerText || "",
        late: [...document.querySelectorAll("[data-mtf-stage] .mtl-chip.is-late")].reduce((a, e) => a + (parseInt(e.textContent, 10) || 0), 0),
      }));
      const hold = /On HOLD\s*(\d+)/.exec(pg.nav); const rack = /Waiting release\s*(\d+)/.exec(pg.nav);
      ok(t + "On hold + Accept late = the page's On HOLD; On rack = Waiting release; Late = the stations' late", !!hold && !!rack && Number(hold[1]) === n.hold + n.accept && Number(rack[1]) === n.rack && pg.late === n.late, JSON.stringify({ ...pg, nav: pg.nav.slice(0, 160) }));
    }
    if (SHOTS) { await p.locator("[data-adp]").first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/after-${who.replace(/ /g, "-")}-${W}.png` }); }
    // each box lists exactly its machines, with what / who / since / what to do
    for (const k of Object.keys(EXPECT)) {
      await reset(p); await tap(p, `[data-adp-tile="${k}"]`, phone); await waitIdle(p);
      const rows = await p.evaluate(() => [...document.querySelectorAll("[data-adp-panel] [data-adp-row]")].map((r) => ({ mid: r.getAttribute("data-adp-mid"), text: r.innerText })));
      ok(t + `tap ${k} → lists exactly ${EXPECT[k].join(",")} (box number = rows)`, JSON.stringify(rows.map((r) => r.mid)) === JSON.stringify(EXPECT[k]) && rows.length === n[k], JSON.stringify(rows.map((r) => r.mid)));
      ok(t + `tap ${k} → each row names the machine, says what, since when and what to do`, rows.every((r) => /SN-10\d/.test(r.text) && /since \d{1,2} Dec 2026/.test(r.text) && r.text.split("\n").length >= 4), JSON.stringify(rows.map((r) => r.text.slice(0, 160))));
      const after = await read(p);
      ok(t + `tap ${k} — no shift once it has settled`, after.cls <= 0.02, JSON.stringify(after));
      if (SHOTS && k === "hold") await p.screenshot({ path: `${SHOTS}/after-${who.replace(/ /g, "-")}-${W}-hold-open.png` });
    }
    // the hold row: who, where, the reason, and Release hold opens the existing Release ON HOLD sheet
    await tap(p, '[data-adp-tile="hold"]', phone); await waitIdle(p);
    const holdRow = await p.locator('[data-adp-row="hold"]').first().innerText();
    ok(t + "hold row: reason, who, department and what to do", /On hold: Waiting for motor/.test(holdRow) && /by Ramesh \(Electrical\)/.test(holdRow) && /in Electrical/.test(holdRow) && /release the hold/.test(holdRow), holdRow);
    await tap(p, '[data-adp-row="hold"] [data-adp-act="release"]', phone);
    const rel = await sheetText(p);
    ok(t + "Release hold → the existing Release ON HOLD sheet for SN-101", /release/i.test(rel) && /SN-101|M-10/.test(rel), rel.slice(0, 160));
    await closeSheet(p);
    // the machine name jumps to its card (or its jobs sheet when the page has no card for it)
    await reset(p);
    await tap(p, '[data-adp-row="hold"] [data-adp-go]', phone);
    await p.waitForTimeout(700);
    const jumped = await p.evaluate(() => !!document.querySelector('.mt-arrive[data-mt-mid="1"], [data-mt-mid="1"] .mt-arrive') || !!document.querySelector(".modal-backdrop"));
    ok(t + "machine name → its card flashes (or its Pending jobs sheet opens)", jumped);
    if (await p.locator(".modal-backdrop").first().isVisible().catch(() => false)) await closeSheet(p); else await waitIdle(p);
    // the late accept row keeps the ON HOLD wording (rule 33) and its Accept goes through the same gate
    await tap(p, '[data-adp-tile="accept"]', phone); await waitIdle(p);
    const accRow = await p.locator('[data-adp-row="accept"]').first().innerText();
    ok(t + "accept row: ON HOLD · not accepted in time by Trial, sent from Electrical", /ON HOLD · not accepted in time by Trial/.test(accRow) && /sent from Electrical/.test(accRow), accRow);
    const accBtn = p.locator('[data-adp-row="accept"] [data-adp-act="accept"]').first();
    if (await accBtn.isEnabled()) {
      await tap(p, '[data-adp-row="accept"] [data-adp-act="accept"]', phone);
      const acc = await sheetText(p);
      ok(t + "Accept → the existing Accept sheet", /accept/i.test(acc) && /Trial/.test(acc), acc.slice(0, 160));
      await closeSheet(p);
    } else {
      ok(t + "Accept greyed for this login, with its reason in words", /Only Trial or an admin can accept|release it first/.test(await p.locator('[data-adp-row="accept"] .adp-why').first().innerText().catch(() => "")));
    }
    // the parts row opens the machine's Pending jobs sheet
    await tap(p, '[data-adp-tile="parts"]', phone); await waitIdle(p);
    const partRow = await p.locator('[data-adp-row="parts"]').first().innerText();
    ok(t + "parts row: Part missing: Bearing 6205 × 2, owed by Stores", /Part missing: Bearing 6205 × 2/.test(partRow) && /owed by Stores/.test(partRow), partRow);
    await tap(p, '[data-adp-row="parts"] [data-adp-act="jobs"]', phone);
    const jobs = await sheetText(p);
    ok(t + "Show jobs → the machine's Pending jobs sheet", /Bearing 6205/.test(jobs), jobs.slice(0, 160));
    await closeSheet(p);
    if (SHOTS && phone && who === "admin") { await tap(p, '[data-adp-tile="problem"]', phone); await waitIdle(p); await tap(p, '[data-adp-tile="rack"]', phone); await waitIdle(p); }
    await tap(p, "[data-adp-close]", phone).catch(() => {}); await waitIdle(p);
    // refresh: the page comes back without a jump
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForSelector("[data-adp] [data-adp-tile]:not([disabled])", { timeout: 20000 }).catch(() => {});
    await waitIdle(p);
    const rf = await read(p);
    ok(t + "refresh — layout shift ≤ 0.02", rf.cls <= 0.02, JSON.stringify(rf));
    ok(t + "no page error", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
// a department worker never gets the admin preview (they have their own tiles)
{
  const { ctx, p, errs } = await openAs("mech", "mech123", { width: 390, height: 844 }, true);
  await p.waitForSelector("[data-staff-dashboard]", { timeout: 15000 }).catch(() => {});
  await waitIdle(p);
  ok("department worker 390: no \"What to do now\" (their own department tiles stay)", (await p.locator("[data-adp]").count()) === 0);
  ok("department worker 390: no page error", errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
