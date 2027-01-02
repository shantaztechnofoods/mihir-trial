// tests/e2e/dept-phone.mjs — department phone screens (LOCAL TEST DATA ONLY, localStorage-mode build).
// Owner 2026-12-31 11:31: "किधर भी ग्लिच या फिर रेंडर नहीं होना चाहिए कोई भी यूजर में, स्मूथली ऑपरेट होना चाहिए"; 11:32: "उसको उसके
// डिपार्टमेंट का ही दिखेगा कि मेरे में कितने ऑन होल्ड है, मैंने कितने ट्रांसफर किए हैं और मेरे कितने पर काम चल रहा है। जिस पे क्लिक करेगा
// उसका वो देख पाएगा ... कमेंट देखना है ... अच्छे से देख रखना चाहिए"; 11:41: "JISKO JO KAM HE VO AASANI SE KAR PANA CHAHIE".
// Mechanical seed: SN-202 on hold (Waiting for motor), HKM15-001 + SN-205 working, SN-203 coming from Assembly (to accept),
// HKM15-004 sent by Mechanical to Electrical (rule 53: Electrical's now), SN-206 in Electrical (never Mechanical's).
// NEVER-AGAIN guards, worker AND department head, at 360 / 390 / 412:
//   * tiles On hold 1 · Working 2 · Sent by me 1 · To accept 1; each tap shows exactly those machines (count = cards);
//     another department's machine never shows; "Show all" brings every card back.
//   * every working / to-accept card shows its state word and a "Remarks / Problems" block with who + when;
//     "Open details" opens the machine's Pending jobs sheet.
//   * no glitch: layout shift (CLS, no recent input) ≤ 0.02 on open, on each tile tap, on the sheet open/close and
//     on refresh; no frame longer than 300 ms after the page is open; no page error; no sideways scroll; tiles ≥ 44 px.
//   * 1366: the tiles and card pieces are not drawn and the Rack · Accept · Work · Send strip is (laptop unchanged).
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, track } from "./lib/helpers.mjs";

const NOW = new Date("2026-12-31T06:00:00Z");   // Thursday 11:30 IST — a working day
const { ok, done } = makeOk();
const seed = `(() => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_mhead", username: "mhead", password: pw("mhead123"), fullName: "Suresh (Mech Head)", role: "Production", status: "active", departments: ["Mechanical"] },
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
    m(2, "M-10", "Kneading Machine 10kg", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),
    m(3, "M-10", "Kneading Machine 10kg", "SN-203", "Assembly", { pendingHandoverId: 31 }),
    m(4, "HKM-15", "Hand Made Roti Maker", "HKM15-004", "Mechanical", { pendingHandoverId: 41 }),
    m(5, "M-10", "Kneading Machine 10kg", "SN-205", "Mechanical", { departmentEnteredAt: h(2) }),
    m(6, "M-10", "Kneading Machine 10kg", "SN-206", "Electrical"),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 41, machineId: 4, bomKey: "HKM-15", serialNo: "HKM15-004", fromDepartment: "Mechanical", toDepartment: "Electrical", status: "pending", sentAt: h(0.7), acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, { description: "Belt guard rattles", kind: "fault", raisedInDepartment: "Trial", raisedByName: "Mahesh (Trial)" }),
    j(2, 2, { description: "Fit the side cover", raisedByName: "Ramesh (Mechanical)" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0,0,0,0,0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  for (const u of ["super_admin_001", "u_mech", "u_mhead"]) localStorage.setItem("erp_ready_seen_" + u, String(Date.now() + 3600e3));
})()`;

// Layout shifts (no recent input) and long frames, recorded from the first paint of every document.
const watch = () => {
  window.__cls = 0; window.__shifts = []; window.__long = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      window.__cls += e.value;
      window.__shifts.push(e.value.toFixed(3) + " " + (e.sources || []).map((s) => { const n = s.node; return n && n.getAttribute ? `${n.tagName}.${String(typeof n.className === "string" ? n.className : "").slice(0, 30)} y${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)}` : "?"; }).join(" | "));
    } }).observe({ type: "layout-shift", buffered: true });
  } catch { /* old browser */ }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: "long-animation-frame" }); }
  catch { try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: "longtask" }); } catch { /* none */ } }
};
const reset = (p) => p.evaluate(() => { window.__cls = 0; window.__shifts = []; window.__long = []; });
const read = (p) => p.evaluate(() => ({ cls: +window.__cls.toFixed(3), shifts: window.__shifts.slice(0, 3), longMax: Math.max(0, ...window.__long) }));
const waitIdle = (p) => settle(p, 1500, 300).then(() => p.waitForTimeout(500));

const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
async function openAs(user, pass, vp, phone) {
  const ctx = await b.newContext({ viewport: vp, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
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
  await p.waitForSelector("[data-staff-dashboard]", { timeout: 15000 }).catch(() => {});
  return { ctx, p, errs };
}
const visibleMids = (p) => p.evaluate(() => [...new Set([...document.querySelectorAll("[data-staff-section] .wu-card, [data-staff-section] .wu-sent")]
  .filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.getAttribute("data-mt-mid")))].sort());
const tileN = (p, k) => p.evaluate((k) => { const e = document.querySelector(`[data-dpx-tile="${k}"]`); return e && e.getBoundingClientRect().height > 0 ? Number(e.getAttribute("data-n")) : null; }, k);
const tap = async (p, sel) => { const l = p.locator(sel).first(); await l.scrollIntoViewIfNeeded(); await l.tap(); };

const EXPECT = { hold: ["2"], work: ["1", "5"], sent: ["4"], accept: ["3"] };
const phoneMax = {};
for (const [user, pass, who] of [["mech", "mech123", "worker"], ["mhead", "mhead123", "dept head"]]) {
  for (const W of [360, 390, 412]) {
    const t = `${who} ${W}: `;
    const { ctx, p, errs } = await openAs(user, pass, { width: W, height: 800 }, true);
    await waitIdle(p);
    const open = await read(p);
    ok(t + "open — layout shift ≤ 0.02 (no blank-then-pop)", open.cls <= 0.02, JSON.stringify(open));
    // tiles
    const n = {}; for (const k of ["hold", "work", "sent", "accept"]) n[k] = await tileN(p, k);
    ok(t + "tiles: On hold 1 · Working 2 · Sent by me 1 · To accept 1", n.hold === 1 && n.work === 2 && n.sent === 1 && n.accept === 1, JSON.stringify(n));
    ok(t + "the Rack · Accept · Work · Send strip rests on the phone (its numbers are tiles)", await p.evaluate(() => { const r = document.querySelector("[data-staff-route]"); return !r || r.getBoundingClientRect().height === 0; }));
    const sizes = await p.evaluate(() => [...document.querySelectorAll("[data-dpx-tile]")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    ok(t + "every tile is a big target (≥ 44 × 44)", sizes.length >= 4 && sizes.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes));
    const tilesTop = await p.evaluate(() => Math.round(document.querySelector("[data-dpx-tiles]")?.getBoundingClientRect().top ?? 9999));
    // a worker lands on them; a department head keeps his "My work today" list first (owner order, dept-heads suite)
    if (who === "worker") ok(t + "tiles are on the first screen", tilesTop < 520, String(tilesTop));
    ok(t + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    // each tile shows exactly its machines
    for (const k of ["hold", "work", "sent", "accept"]) {
      await reset(p); await tap(p, `[data-dpx-tile="${k}"]`); await waitIdle(p);
      const mids = await visibleMids(p); const after = await read(p);
      ok(t + `tap ${k} → shows exactly ${EXPECT[k].join(",")} (count = cards)`, JSON.stringify(mids) === JSON.stringify(EXPECT[k]) && mids.length === n[k], JSON.stringify(mids));
      ok(t + `tap ${k} → "Showing" bar names it`, await p.locator(`[data-dpx-showing="${k}"]`).isVisible());
      ok(t + `tap ${k} — no shift once it has settled, no long frame > 300 ms`, after.cls <= 0.02 && after.longMax <= 300, JSON.stringify(after));
      phoneMax.long = Math.max(phoneMax.long || 0, after.longMax);
      await tap(p, "[data-dpx-all]"); await waitIdle(p);
    }
    const all = await visibleMids(p);
    ok(t + "Show all → every card is back; SN-206 (Electrical) never shows", ["1", "2", "3", "4", "5"].every((x) => all.includes(x)) && !all.includes("6"), JSON.stringify(all));
    // card pieces
    const pieces = await p.evaluate(() => ({
      state: [...document.querySelectorAll("[data-dpx-state]")].filter((e) => e.getBoundingClientRect().height > 0).map((e) => `${e.getAttribute("data-dpx-mid")}:${e.textContent.trim()}`),
      held: (document.querySelector('[data-dpx-remarks="2"]')?.textContent || ""),
      fault: (document.querySelector('[data-dpx-remarks="1"]')?.textContent || ""),
    }));
    ok(t + "card state words: SN-202 On hold, HKM15-001 Working", pieces.state.includes("2:On hold") && pieces.state.includes("1:Working"), JSON.stringify(pieces.state));
    ok(t + "Remarks / Problems on the held card: the hold with who + when, and the work owed", /On hold: Waiting for motor/.test(pieces.held) && /Ramesh \(Mechanical\)/.test(pieces.held) && /1h ago/.test(pieces.held) && /Fit the side cover/.test(pieces.held), pieces.held);
    ok(t + "Remarks / Problems on HKM15-001: the problem Trial raised, who + when", /Problem: Belt guard rattles/.test(pieces.fault) && /Mahesh \(Trial\)/.test(pieces.fault) && /from Trial/.test(pieces.fault) && /3h ago/.test(pieces.fault), pieces.fault);
    // the sheet opens from the remarks, without hunting
    // 2027-01-02 (owner 14:42, compact card): "Open details" now sits behind the card's More row — one extra tap
    if (await p.locator('[data-dpx-more="2"]').isVisible().catch(() => false)) { await tap(p, '[data-dpx-more="2"]'); await waitIdle(p); }
    await reset(p); await tap(p, '[data-dpx-remarks-open="2"]');
    const sheet = await p.locator(".modal-backdrop").first().waitFor({ state: "visible", timeout: 4000 }).then(() => true).catch(() => false);
    ok(t + "Open details → the machine's Pending jobs sheet", sheet && /Waiting for motor/.test(await p.locator(".modal-backdrop").first().innerText().catch(() => "")));
    await p.keyboard.press("Escape"); await waitIdle(p);
    const sh = await read(p);
    ok(t + "sheet open / close — no shift behind it", sh.cls <= 0.02, JSON.stringify(sh));
    // refresh: the page comes back without a jump
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForSelector("[data-staff-dashboard]", { timeout: 15000 }).catch(() => {});
    await waitIdle(p);
    const rf = await read(p);
    ok(t + "refresh — layout shift ≤ 0.02", rf.cls <= 0.02, JSON.stringify(rf));
    ok(t + "no page error", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
// laptop unchanged
{
  const { ctx, p, errs } = await openAs("mech", "mech123", { width: 1366, height: 800 }, false);
  await waitIdle(p);
  const d = await p.evaluate(() => ({
    tiles: !!document.querySelector("[data-dpx-tiles]") && document.querySelector("[data-dpx-tiles]").getBoundingClientRect().height > 0,
    pieces: [...document.querySelectorAll(".dpx-state, .dpx-rem")].some((e) => e.getBoundingClientRect().height > 0),
    route: (document.querySelector("[data-staff-route]")?.getBoundingClientRect().height || 0) > 0,
  }));
  ok("1366: tiles and card pieces are not drawn; the Rack · Accept · Work · Send strip is", !d.tiles && !d.pieces && d.route, JSON.stringify(d));
  ok("1366: no page error", errs.length === 0, errs.join(" | "));
  await ctx.close();
}
console.log(`longest frame during tile taps (phone): ${phoneMax.long || 0} ms`);
await done(b);
