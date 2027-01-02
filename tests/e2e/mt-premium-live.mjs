// 2026-12-17 (owner 16:26 IST, MT premium, UI only) — NEVER-AGAIN guards. LOCAL TEST DATA ONLY (localStorage build).
// 1. LIVE PILL: the Machine Tracker header pill reads exactly the simulated status (Live / Reconnecting… /
//    Offline — showing saved data); the local build says "Offline mode" and NEVER "Live"; it fits the header
//    without covering a button at 390 / 1366 / 1920 (admin + staff).
// 2. PULL TO REFRESH (phone): one pull at the top runs exactly ONE refresh (data saved by another tab shows up),
//    a pull while scrolled down or a sideways swipe runs none, no sideways scroll, laptop has none, reduced motion
//    stops the spinner.
// 3. PART HAS ARRIVED: a machine ON HOLD for "Material not arrived" whose owed part is in stock shows the green
//    line + Release hold, which opens the EXISTING Release ON HOLD sheet (reason still required); a held machine
//    whose part is still short, or held for another reason, never shows it; nothing auto-releases.
//    Admin and staff, 390 and 1366 (+1920 admin).
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, login, makeOk, settle, track, ls } from "./lib/helpers.mjs";

const seed = () => {
  const iso = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  const S = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem("erp_admin_fold:" + k, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  S("erp_users", [{ id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pwd("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] }]);
  localStorage.removeItem("erp_roles");
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], isCritical: false });
  S("erp_items", { Mechanical: [it(1, "GBX-140", "Gearbox 1:40", 3), it(2, "BRG-6205", "Bearing 6205", 1), it(3, "SPR-1", "Spare kit", 9)] });
  S("erp_bomdefs", { "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "BRG-6205", qty: 1 }] } });
  const m = (id, sn, extra) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: iso(6), createdDate: "08 Dec 2026", history: [], ...extra });
  const held = (reason) => ({ holdActive: true, holdReason: reason, holdBy: "super_admin_001", holdAt: iso(5) });
  S("erp_machines", [
    m(301, "SN-0301", held("Material not arrived — gearbox from vendor")),   // owed GBX × 2, 3 in stock → line shows
    m(302, "SN-0302", held("Material not arrived")),                          // owed BRG × 4, 1 in stock → no line
    m(303, "SN-0303", held("Part defective — bearing noise")),                // owed GBX × 1 (in stock) but other reason → no line
    m(304, "SN-0304", {}),                                                    // not held
    m(305, "SN-0305", held("Part defective — replacement part not arrived yet")),   // watcher #700: other chip + not-arrived note, part in stock → no line
    m(306, "SN-0306", held("Waiting for QC — parts not arrived for QC")),            // same
  ]);
  const job = (id, machineId, code, name, qty, h) => ({ id, machineId, description: "Part not issued at BOM Outward", itemCode: code, itemName: name, qty, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: iso(h), source: "not_issued", receivedQty: 0, receipts: [] });
  S("erp_pending_handover_items", [job(61, 301, "GBX-140", "Gearbox 1:40", 2, 30), job(62, 302, "BRG-6205", "Bearing 6205", 4, 30), job(63, 303, "GBX-140", "Gearbox 1:40", 1, 20), job(64, 305, "SPR-1", "Spare kit", 1, 20), job(65, 306, "SPR-1", "Spare kit", 1, 20)]);
  for (const k of ["erp_handovers", "erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_outward", "erp_pending"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const SHOT = process.env.SHOT_DIR || "";
async function open({ user = "admin", pass = "admin123", viewport, mobile = false, sim = null, reducedMotion = "no-preference" }) {
  const ctx = await b.newContext({ viewport, reducedMotion, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  if (sim) await ctx.addInitScript((s) => { window.__erpLiveSim = s; }, sim);
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await login(p, user, pass);
  for (let k = 0; k < 3; k++) { await p.keyboard.press("Escape"); await settle(p, 300, 100); }
  await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim())); if (x) x.click(); });
  await p.locator(".mt-premium > .page-header").first().waitFor({ timeout: 15000 });
  await settle(p, 1500);
  return { ctx, p, errs };
}
const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector(".mt-premium").scrollWidth <= document.querySelector(".mt-premium").clientWidth + 1);
const pillState = (p) => p.evaluate(() => {
  const el = document.querySelector("[data-mt-live]"); if (!el) return null;
  const r = el.getBoundingClientRect(); const h = document.querySelector(".mt-premium > .page-header").getBoundingClientRect();
  const hits = [...document.querySelectorAll(".mt-premium > .page-header button")].filter((x) => x.getClientRects().length && getComputedStyle(x).visibility !== "hidden").some((x) => {
    const q = x.getBoundingClientRect(); return q.width > 0 && !(q.right <= r.left + 0.5 || q.left >= r.right - 0.5 || q.bottom <= r.top + 0.5 || q.top >= r.bottom - 0.5); });
  const t = el.querySelector(".mtl-pill-text");
  return { key: el.getAttribute("data-mt-live"), text: (el.innerText || "").trim(), visible: r.width > 0 && r.height > 0,
    inHeader: r.top >= h.top - 0.5 && r.bottom <= h.bottom + 0.5 && r.left >= h.left - 0.5 && r.right <= h.right + 0.5,
    overlapsButton: hits, clipped: t ? t.scrollWidth > t.clientWidth + 1 : true };
});

// ── 1. Live pill ─────────────────────────────────────────────────────────
for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
  for (const vp of [{ width: 390, height: 844 }, { width: 1366, height: 900 }, { width: 1920, height: 1080 }]) {
    const tag = `${user} ${vp.width}`;
    const { ctx, p, errs } = await open({ user, pass, viewport: vp, mobile: vp.width < 768 });
    const s = await pillState(p);
    ok(`${tag} local build: pill says "Offline mode", never Live`, s && s.key === "local" && s.text === "Offline mode", JSON.stringify(s));
    ok(`${tag} local build: no "Live" text anywhere in the header`, !/(^|\s)Live(\s|$)/.test(await p.locator(".mt-premium > .page-header").innerText()));
    ok(`${tag} pill visible inside the header, not over a button, text not clipped`, s && s.visible && s.inHeader && !s.overlapsButton && !s.clipped, JSON.stringify(s));
    ok(`${tag} no sideways scroll`, await noSideways(p));
    if (SHOT) await p.screenshot({ path: `${SHOT}/pill-local-${user}-${vp.width}.png` });
    ok(`${tag} no page errors`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
for (const [status, want, key] of [["live", "Live", "live"], ["reconnecting", "Reconnecting…", "reconnecting"], ["connecting", "Connecting…", "connecting"]]) {
  for (const vp of [{ width: 390, height: 844 }, { width: 1366, height: 900 }, { width: 1920, height: 1080 }]) {
    const { ctx, p } = await open({ viewport: vp, mobile: vp.width < 768, sim: { status } });
    const s = await pillState(p);
    ok(`simulated ${status} @${vp.width}: pill reads "${want}"`, s && s.key === key && s.text === want, JSON.stringify(s));
    ok(`simulated ${status} @${vp.width}: fits the header, no overlap, no clipping, no sideways scroll`, s && s.inHeader && !s.overlapsButton && !s.clipped && await noSideways(p), JSON.stringify(s));
    const dot = await p.locator("[data-mt-live] .mtl-pill-dot").evaluate((el) => getComputedStyle(el).backgroundColor);
    ok(`simulated ${status} @${vp.width}: dot colour (green live, amber otherwise)`, status === "live" ? dot === "rgb(22, 163, 74)" : dot === "rgb(217, 119, 6)", dot);
    if (status === "live") {
      await ctx.setOffline(true); await settle(p, 500);
      const o = await pillState(p);
      ok(`simulated live + browser offline @${vp.width}: "Offline — showing saved data", not Live`, o && o.key === "offline" && o.text === "Offline — showing saved data" && !o.clipped, JSON.stringify(o));
      if (SHOT) await p.screenshot({ path: `${SHOT}/pill-offline-${vp.width}.png` });
      await ctx.setOffline(false); await settle(p, 500);
      ok(`back online @${vp.width}: Live again`, (await pillState(p)).text === "Live");
      if (SHOT) await p.screenshot({ path: `${SHOT}/pill-live-${vp.width}.png` });
    }
    await ctx.close();
  }
}

// ── 2. Pull to refresh ───────────────────────────────────────────────────
const drag = async (ctx, p, from, to, steps = 14) => {
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from[0], y: from[1] }] });
  for (let k = 1; k <= steps; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from[0] + ((to[0] - from[0]) * k) / steps, y: from[1] + ((to[1] - from[1]) * k) / steps }] }); await p.waitForTimeout(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
const ptr = (p) => p.evaluate(() => { const el = document.querySelector("[data-mt-ptr]"); return el ? { count: +el.getAttribute("data-ptr-count"), state: el.getAttribute("data-ptr-state") } : null; });
for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
  const { ctx, p, errs } = await open({ user, pass, viewport: { width: 390, height: 844 }, mobile: true });
  ok(`${user} 390: indicator present and idle`, JSON.stringify(await ptr(p)) === JSON.stringify({ count: 0, state: "idle" }));
  // another tab changes a serial: only a refresh can bring it in (no storage event inside the same tab)
  await p.evaluate(() => { const ms = JSON.parse(localStorage.getItem("erp_machines")); ms.find((x) => x.id === 304).serialNo = "SN-PULLED"; localStorage.setItem("erp_machines", JSON.stringify(ms)); });
  ok(`${user} 390: the changed serial is not on screen before the pull`, !(await p.evaluate(() => document.querySelector(".mt-premium").textContent)).includes("SN-PULLED"));
  await p.evaluate(() => { document.querySelector(".mt-premium").scrollTop = 0; }); await p.waitForTimeout(200);
  let maxW = 0;
  const watch = setInterval(() => { p.evaluate(() => document.documentElement.scrollWidth - innerWidth).then((d) => { maxW = Math.max(maxW, d); }).catch(() => {}); }, 40);
  await drag(ctx, p, [200, 260], [200, 560]);
  await p.waitForTimeout(120);
  const mid = await ptr(p);
  ok(`${user} 390: one pull → exactly one refresh, spinner showing`, mid && mid.count === 1 && mid.state === "refreshing", JSON.stringify(mid));
  if (SHOT) await p.screenshot({ path: `${SHOT}/ptr-${user}-390.png` });
  await p.waitForTimeout(1300); clearInterval(watch);
  ok(`${user} 390: no sideways scroll during the pull`, maxW <= 1 && await noSideways(p), `max ${maxW}`);
  ok(`${user} 390: refresh brought the other tab's change in`, (await p.evaluate(() => document.querySelector(".mt-premium").textContent)).includes("SN-PULLED"));
  const after = await ptr(p);
  ok(`${user} 390: back to idle, still exactly one refresh`, after.count === 1 && after.state === "idle", JSON.stringify(after));
  // watcher on PR #700: a pull far past the threshold that the browser CANCELS never refreshes
  { const cdp = await ctx.newCDPSession(p);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 260 }] });
    for (let k = 1; k <= 14; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 260 + (300 * k) / 14 }] }); await p.waitForTimeout(16); }
    const armed = (await ptr(p)).state;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] }); await p.waitForTimeout(400);
    const c = await ptr(p);
    ok(`${user} 390: a cancelled pull (was ${armed}) runs no refresh and the indicator goes away`, armed === "armed" && c.count === 1 && c.state === "idle", JSON.stringify(c)); }
  // sideways swipe at the top: no refresh
  await drag(ctx, p, [60, 300], [330, 360]); await p.waitForTimeout(400);
  ok(`${user} 390: a sideways swipe runs no refresh`, (await ptr(p)).count === 1);
  // scrolled down: a finger pull scrolls the page natively, no refresh
  await drag(ctx, p, [200, 700], [200, 150]); await p.waitForTimeout(700);
  const y = await p.evaluate(() => document.querySelector(".mt-premium").scrollTop);
  await drag(ctx, p, [200, 300], [200, 420], 6); await p.waitForTimeout(700);
  const y2 = await p.evaluate(() => document.querySelector(".mt-premium").scrollTop);
  ok(`${user} 390: pulling while scrolled down scrolls natively and runs no refresh`, y > 50 && y2 < y && (await ptr(p)).count === 1, `y ${y} → ${y2}`);
  ok(`${user} 390: no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
{
  const { ctx, p } = await open({ viewport: { width: 390, height: 844 }, mobile: true, reducedMotion: "reduce" });
  await drag(ctx, p, [200, 260], [200, 560]); await p.waitForTimeout(120);
  const st = await p.evaluate(() => { const s = document.querySelector(".mtl-ptr-spin"); return { anim: getComputedStyle(s).animationName, count: +document.querySelector("[data-mt-ptr]").getAttribute("data-ptr-count") }; });
  ok("390 reduced motion: pull still refreshes once, spinner does not spin", st.count === 1 && st.anim === "none", JSON.stringify(st));
  await ctx.close();
}
{
  const { ctx, p } = await open({ viewport: { width: 1366, height: 900 }, mobile: false });
  ok("1366: no pull-to-refresh indicator on a laptop", await p.locator("[data-mt-ptr]").evaluate((el) => getComputedStyle(el).display) === "none");
  await ctx.close();
}

// ── 2b. The taller phone header (pill row) never hides what the page scrolls to ─────────────
// Watcher on PR #700 (CI shard 7/7, mt-phone-taps-keyboard #9 at 360): after the Pending Jobs tile jump, the
// "Completed jobs" disclosure scrolled into view sat under the sticky header (the fixed 140 px scroll margin
// was sized for a header without the pill row).
for (const w of [360, 390]) {
  const { ctx, p } = await open({ viewport: { width: w, height: w === 360 ? 780 : 844 }, mobile: true });
  await p.locator('[data-summary-card="jobs"]').first().click(); await p.waitForTimeout(1400);
  const j = await p.evaluate(() => {
    const hb = document.querySelector(".mt-premium > .page-header").getBoundingClientRect().bottom;
    const board = (document.querySelector("[data-pending-view]") || document.querySelector("[data-view-header]") || document.querySelector("[data-jobs-board]")).getBoundingClientRect();   // the jump's own target (mtPolish.js jumpToList; MT bugs B fix 3: the board first)
    const s = document.querySelector("[data-jobs-board] > details > summary");
    s.scrollIntoView({ block: "nearest" });
    const r = s.getBoundingClientRect(); const h2 = document.querySelector(".mt-premium > .page-header").getBoundingClientRect().bottom;
    const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { boardTop: Math.round(board.top), headBottom: Math.round(hb), sumTop: Math.round(r.top), head2: Math.round(h2), hit: !!e && (e === s || s.contains(e)) };
  });
  ok(`${w}: the Pending Jobs jump lands its target below the header`, j.boardTop >= j.headBottom - 1, JSON.stringify(j));
  ok(`${w}: "Completed jobs" scrolled into view is below the header and a tap lands on it`, j.hit && j.sumTop >= j.head2 - 1, JSON.stringify(j));
  await ctx.close();
}

// ── 3. Part has arrived — release hold? ──────────────────────────────────
for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
  for (const vp of [{ width: 390, height: 844 }, { width: 1366, height: 900 }, ...(user === "admin" ? [{ width: 1920, height: 1080 }] : [])]) {
    const tag = `${user} ${vp.width}`;
    const { ctx, p, errs } = await open({ user, pass, viewport: vp, mobile: vp.width < 768 });
    const line = p.locator('[data-hold-part-arrived="301"]');
    await line.first().scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(200);   // 2026-12-18: the parts panel above the list can push SN-0301 below a phone fold (cards use content-visibility, so off-screen text reads "")
    ok(`${tag}: held for material + part in stock → the green line shows`, (await line.count()) === 1 && /Part has arrived — you can release the hold/.test(await line.innerText()), await line.count() ? await line.innerText() : "missing");
    ok(`${tag}: …it names the part`, /Gearbox 1:40/.test(await line.innerText().catch(() => "")));
    ok(`${tag}: part still short (302) → no line`, (await p.locator('[data-hold-part-arrived="302"]').count()) === 0);
    ok(`${tag}: other hold reason (303, part in stock) → no line`, (await p.locator('[data-hold-part-arrived="303"]').count()) === 0);
    ok(`${tag}: machine not on hold (304) → no line`, (await p.locator('[data-hold-part-arrived="304"]').count()) === 0);
    ok(`${tag}: "Part defective — replacement part not arrived yet" / "Waiting for QC — parts not arrived for QC", part in stock → no line`,
      (await p.locator('[data-hold-part-arrived="305"], [data-hold-part-arrived="306"]').count()) === 0 && (await p.locator('[data-hold-banner="305"], [data-staff-hold-badge="305"]').count()) >= 1);
    await line.scrollIntoViewIfNeeded().catch(() => {});
    const fit = await line.evaluate((el) => { const r = el.getBoundingClientRect(); const btn = el.querySelector("button").getBoundingClientRect(); const card = (el.closest("[data-mt-card], [data-staff-card], .wu-card, article, .mt-card") || el.parentElement).getBoundingClientRect();
      return { inside: r.left >= card.left - 0.5 && r.right <= card.right + 0.5, btnH: btn.height, btnIn: btn.right <= r.right + 0.5 && btn.left >= r.left - 0.5 }; });
    ok(`${tag}: line fits its card, button inside it and at least 40 px tall`, fit.inside && fit.btnIn && fit.btnH >= 40, JSON.stringify(fit));
    ok(`${tag}: no sideways scroll`, await noSideways(p));
    if (SHOT) await line.screenshot({ path: `${SHOT}/arrived-${user}-${vp.width}.png` }).catch(() => {});
    await p.waitForTimeout(1500);
    ok(`${tag}: nothing auto-releases`, (await ls(p, "erp_machines")).find((x) => x.id === 301).holdActive === true);
    await line.locator("[data-hold-part-arrived-release]").click(); await settle(p, 500);
    const modal = p.locator("[data-hold-modal]");
    ok(`${tag}: Release hold opens the existing Release ON HOLD sheet for SN-0301`, (await modal.count()) === 1 && /Release ON HOLD/.test(await modal.innerText()) && /Material not arrived — gearbox from vendor/.test(await modal.innerText()));
    await p.locator("[data-hold-confirm]").click(); await settle(p, 400);
    ok(`${tag}: the written-reason rule still applies (empty reason refused)`, (await ls(p, "erp_machines")).find((x) => x.id === 301).holdActive === true && /Write why the hold is being released/.test(await modal.innerText()));
    if (vp.width === 1366) {
      await p.locator("[data-hold-reason]").fill("Gearbox collected from Store");
      await p.locator("[data-hold-confirm]").click(); await settle(p, 900);
      const m = (await ls(p, "erp_machines")).find((x) => x.id === 301);
      ok(`${tag}: releasing through the sheet works as before (reason saved)`, m.holdActive === false && (m.history || []).some((h) => /Gearbox collected from Store/.test(h.note || "")));
      ok(`${tag}: after release the line is gone`, (await p.locator('[data-hold-part-arrived="301"]').count()) === 0);
    }
    ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}

await done(b);
