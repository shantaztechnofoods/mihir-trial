// tests/e2e/mt-factory-line.mjs — Machine Tracker world-class P1 (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-24 16:30 IST: "पूरा मशीन ट्रैकर मुझे ए टू जेड बना के दो, इसमें बहुत ज़्यादा इम्प्रोवाइज़ कर दो,
// ऑपरेशन स्मूथ से लेके सब कुछ" (UI only — no counting / workflow / permission rule changed).
// NEVER-AGAIN guards:
//  1. Factory line: for EVERY stage box, the number on the box == the machines in the list its tap opens
//     (single cards + members of joined cards), at 1366 and 390. (Old page: tile numbers and lists disagreed.)
//  2. Page order (admin, owner 2026-12-25 10:37): Issue a BOM → Production Rack View → Factory line + Needs action → machines list.
//  3. Needs action: each kind's ONE button opens the right existing sheet (Release hold → the Release ON HOLD
//     sheet, Accept → the Accept sheet, Send → the Finish sheet, Show jobs → the Pending jobs sheet).
//  4. Worker phone 390×844: the first main button (Accept / Finish) of a Mechanical, Assembly and Trial worker
//     is inside the first screen (top ≤ 700 px) with no scroll. (Old: 868–1107 px.)
//  5. Each card has one status band; red for late / ON HOLD, amber for waiting.
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
export const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem(`erp_admin_fold:${k}`, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_asm", username: "asm", password: pw("asm123"), fullName: "Suresh (Assembly)", role: "Production", status: "active", departments: ["Assembly"] },
    { id: "u_trial", username: "trial", password: pw("trial123"), fullName: "Mahesh (Trial)", role: "Production", status: "active", departments: ["Trial"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "HAND MADE ROTI MAKER", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: key === "M-10" ? "Kneading Machine 10kg" : "HAND MADE ROTI MAKER", serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(2), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "HKM15-001", "Mechanical", { departmentEnteredAt: h(240), deptDurations: { Mechanical: { minutes: 1440 } } }),   // late
    m(2, "M-10", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),     // on hold
    m(3, "M-10", "SN-203", "Electrical", { pendingHandoverId: 31 }),                                                                  // waiting for Mechanical? (sent back)
    m(4, "HKM-15", "HKM15-004", "Trial"),                                                                                              // open job → blocked from Ready
    m(5, "HKM-15", "HKM15-005", "Assembly"),
    m(6, "M-10", "SN-206", "Electrical"),
    m(7, "M-10", "SN-207", "Assembly", { pendingHandoverId: 32 }),                                                                     // → Mechanical, to accept
    m(8, "HKM-15", "HKM15-008", "Mechanical", { pendingHandoverId: 33 }),                                                              // → Electrical
    m(9, "HKM-15", "HKM15-009", "Electrical", { pendingHandoverId: 34 }),                                                              // → Trial
    m(10, "M-10", "SN-210", "Trial", { status: "completed", stage: "Ready", currentDepartment: "Ready", completedDate: h(20) }),       // Ready
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 7, bomKey: "M-10", serialNo: "SN-207", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(0.3), acceptTimeoutMinutes: 120 },
    { id: 33, machineId: 8, bomKey: "HKM-15", serialNo: "HKM15-008", fromDepartment: "Mechanical", toDepartment: "Electrical", status: "pending", sentAt: h(0.2), acceptTimeoutMinutes: 120 },
    { id: 34, machineId: 9, bomKey: "HKM-15", serialNo: "HKM15-009", fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: h(0.4), acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "fault", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 4, { description: "Belt guard rattles", raisedInDepartment: "Trial" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  for (const u of ["super_admin_001", "u_mech", "u_asm", "u_trial"]) localStorage.setItem(`erp_ready_seen_${u}`, String(Date.now() + 3600e3));   // the Ready popup was seen
};
const innerWidthOf = (W) => W + 1;
const gotoMT = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };
// machines drawn in the list: single cards + members of joined cards
const listCount = (p) => p.evaluate(() => {
  const vis = (e) => e.getBoundingClientRect().height > 0;
  const singles = [...document.querySelectorAll(".mt-list-card")].filter((e) => vis(e) && !e.closest("[data-mt-group]")).length;
  const groups = [...document.querySelectorAll("[data-mt-group]")].filter(vis).reduce((a, g) => a + Number(g.getAttribute("data-mt-group-size") || 0), 0);
  return singles + groups;
});

if (process.argv[1] && process.argv[1].endsWith("mt-factory-line.mjs")) {
  // ── 1 + 2 + 3 + 5: admin at 1366 and 390 ──
  for (const [W, H] of [[1366, 768], [390, 844]]) {
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "admin", "admin123"); await gotoMT(p);
    await p.waitForSelector("[data-mtf-line]", { timeout: 8000 }).catch(() => {});
    await p.waitForSelector("[data-mt-rack-section]", { timeout: 6000 }).catch(() => {});
    const keys = await p.evaluate(() => [...document.querySelectorAll("[data-mtf-stage]")].map((e) => [e.getAttribute("data-mtf-stage"), Number(e.getAttribute("data-mtf-n"))]));
    ok(`${W} admin: Factory line shows 6 stages (On rack, Assembly, Mechanical, Electrical, Trial, Ready)`, keys.length === 6, JSON.stringify(keys));
    // 2026-12-25 14:48 (owner: "the factory line looks bad" / "next level" / "don't change the logic"; 14:49 "easier to use"):
    // one solid track, equal stations, status rows on one line, every non-zero problem shown, 44 px taps, no overflow.
    {
      const g = await p.evaluate(() => {
        const st = [...document.querySelectorAll("[data-mtf-stage]")];
        const r = (e) => e.getBoundingClientRect();
        const rows = {};
        for (const e of st) { const top = Math.round(r(e).top); (rows[top] = rows[top] || []).push(Math.round(r(e.querySelector(".mtl-st-s")).top - r(e).top)); }
        const mech = document.querySelector('[data-mtf-stage="dept:Mechanical"]');
        const line = document.querySelector("[data-mtf-line]");
        return {
          track: !!document.querySelector(".mtl-track"), widths: st.map((e) => Math.round(r(e).width)), minH: Math.min(...st.map((e) => r(e).height)),
          rows: Object.values(rows), mechChips: [...mech.querySelectorAll(".mtl-chip")].map((c) => c.textContent.trim()),
          ready: getComputedStyle(document.querySelector('[data-mtf-stage="completed"]')).backgroundColor, other: getComputedStyle(document.querySelector('[data-mtf-stage="dept:Assembly"]')).backgroundColor,
          small: [...line.querySelectorAll("*")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent.trim()),
          over: [...line.querySelectorAll(".mtl-st *")].filter((e) => { const a = r(e); const s = r(e.closest(".mtl-st")); return e.closest(".mtl-arrow") == null && (a.right > s.right + 1 || a.left < s.left - 1); }).length,
        };
      });
      await p.locator("[data-mtf-line]").evaluate((e) => e.scrollIntoView({ block: "center" })); await p.waitForTimeout(400);
      g.moving = await p.evaluate(() => document.querySelector(".mtl-track").classList.contains("is-moving"));
      ok(`${W} admin: Factory line is one solid track of equal stations`, g.track && Math.max(...g.widths) - Math.min(...g.widths) <= 1, JSON.stringify(g.widths));
      ok(`${W} admin: every station is a 44 px+ tap target`, g.minH >= 44, String(g.minH));
      ok(`${W} admin: status rows start on one line in each row of stations`, g.rows.every((a) => Math.max(...a) - Math.min(...a) <= 1), JSON.stringify(g.rows));
      ok(`${W} admin: Mechanical shows BOTH "1 on hold" and "1 late" (old circle showed only one) and "2 to accept" (2026-12-31 rule 53: incoming is inside the count, was "+2 coming")`, ["1 on hold", "1 late", "2 to accept"].every((t) => g.mechChips.includes(t)), JSON.stringify(g.mechChips));
      ok(`${W} admin: Ready station is distinct (green)`, g.ready !== g.other, `${g.ready} vs ${g.other}`);
      ok(`${W} admin: Factory line text is 12 px or more`, g.small.length === 0, JSON.stringify(g.small));
      ok(`${W} admin: nothing spills out of a station`, g.over === 0, String(g.over));
      // owner leftover E (2026-12-24 10:07): the Active Builds breakdown is a VISIBLE line in the band at every width
      const bd = await p.evaluate(() => { const e = document.querySelector("[data-mtf-line] [data-active-breakdown]"); if (!e) return null; const r = e.getBoundingClientRect(); return { h: r.height, w: r.width, right: r.right, fs: parseFloat(getComputedStyle(e).fontSize), text: e.textContent.trim(), vis: getComputedStyle(e).visibility }; });
      ok(`${W} admin: the Active Builds breakdown line is visible in the band (≥ 12 px, inside the screen)`, !!bd && bd.h > 0 && bd.w > 0 && bd.vis === "visible" && bd.fs >= 12 && bd.right <= innerWidthOf(W) && /^Active Builds \d+ = .*working.*to accept.*on hold.*waiting release/.test(bd.text), JSON.stringify(bd));
      ok(`${W} admin: the track flow runs while machines are in production and the line is on screen`, g.moving);
      // off screen → the flow pauses (IntersectionObserver)
      await p.locator(".mt-premium:not(#mt-ghost-host)").first().evaluate((e) => e.scrollTo({ top: e.scrollHeight }));
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(400);
      const off = await p.evaluate(() => { const t = document.querySelector(".mtl-track"); const r = t.getBoundingClientRect(); return { vis: r.bottom > 0 && r.top < innerHeight, moving: t.classList.contains("is-moving") }; });
      ok(`${W} admin: the track flow pauses when the line is off screen`, off.vis || !off.moving, JSON.stringify(off));
      await p.locator(".mt-premium:not(#mt-ghost-host)").first().evaluate((e) => e.scrollTo({ top: 0 })); await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(200);
    }
    let tapped = 0;
    for (const [k, n] of keys) {
      if (!n) continue;
      await p.locator(`[data-mtf-stage="${k}"]`).click(); await settle(p, 1500); await p.waitForTimeout(250);
      const got = await listCount(p);
      ok(`${W} admin: "${k}" box says ${n} and its list shows ${got}`, got === n);
      const pressed = await p.locator(`[data-mtf-stage="${k}"]`).getAttribute("aria-pressed");
      ok(`${W} admin: "${k}" box is marked selected after the tap`, pressed === "true");
      // 2026-12-25 11:52 (owner: "whatever happens must happen well"): the filter bar above the cards says what the list shows
      const bar = await p.evaluate(() => { const e = document.querySelector("[data-mtf-filter-bar]"); return e ? { on: e.getAttribute("data-mtf-filter-bar"), label: e.getAttribute("data-mtf-filter-label"), n: Number(e.getAttribute("data-mtf-filter-n")), clear: !!e.querySelector("[data-mtf-filter-clear]"), text: e.textContent.trim() } : null; });
      const want = k.startsWith("dept:") ? k.slice(5) : k === "onRack" ? "On rack" : "Ready";
      ok(`${W} admin: "${k}" filter bar reads "Showing ${want} · ${n} machines" with Show all`, !!bar && bar.on === "on" && bar.label === want && bar.n === n && bar.clear && /^Showing/.test(bar.text), JSON.stringify(bar));
      if (k.startsWith("dept:")) {
        const chip = await p.evaluate((d) => { const c = document.querySelector(`[data-dept-chip="${d}"]`); return c ? c.getAttribute("aria-pressed") : "none"; }, want);
        ok(`${W} admin: "${k}" station tap selects the same Active Builds department button`, chip === "true", chip);
      }
      tapped += 1;
    }
    ok(`${W} admin: at least 4 stages were tapped and checked`, tapped >= 4, String(tapped));
    // back to every machine: tap the selected box again
    const last = keys.filter(([, n]) => n).pop();
    if (last) { await p.locator(`[data-mtf-stage="${last[0]}"]`).click(); await settle(p, 1200); }
    // filter bar: "Show all" clears the station; a department button selects its station (sync both ways); same bar height
    {
      const barH = () => p.evaluate(() => Math.round(document.querySelector("[data-mtf-filter-bar]")?.getBoundingClientRect().height || 0));
      const off = await p.evaluate(() => document.querySelector("[data-mtf-filter-bar]")?.getAttribute("data-mtf-filter-bar"));
      ok(`${W} admin: tapping the selected station again clears the filter bar`, off === "off", String(off));
      const h0 = await barH();
      await p.locator('[data-dept-chip="Mechanical"]').click(); await settle(p, 1200); await p.waitForTimeout(250);
      const st = await p.locator('[data-mtf-stage="dept:Mechanical"]').getAttribute("aria-pressed");
      ok(`${W} admin: the Mechanical department button selects the Mechanical station`, st === "true", String(st));
      const h1 = await barH();
      ok(`${W} admin: the filter bar keeps its height when a filter is on (no layout jump)`, h0 > 0 && h0 === h1, `${h0} → ${h1}`);
      const nMech = await listCount(p);
      const nBar = await p.evaluate(() => Number(document.querySelector("[data-mtf-filter-bar]")?.getAttribute("data-mtf-filter-n")));
      ok(`${W} admin: filter bar count equals the cards shown`, nMech === nBar, `${nBar} vs ${nMech}`);
      await p.locator("[data-mtf-filter-clear]").click(); await settle(p, 1200); await p.waitForTimeout(250);
      const after = await p.evaluate(() => ({ bar: document.querySelector("[data-mtf-filter-bar]")?.getAttribute("data-mtf-filter-bar"), st: document.querySelector('[data-mtf-stage="dept:Mechanical"]')?.getAttribute("aria-pressed"), chip: document.querySelector(`[data-dept-chip="all"], [data-dept-chip="All"]`)?.getAttribute("aria-pressed") }));
      ok(`${W} admin: "Show all" clears the station and the bar`, after.bar === "off" && after.st === "false", JSON.stringify(after));
    }
    // 2. page order
    await p.locator(".mt-premium:not(#mt-ghost-host)").first().evaluate((e) => e.scrollTo({ top: 0 })); await p.waitForTimeout(200);
    // 2026-12-25 10:37 (owner: "BOM मुझे ऊपर से ही बनाना है, रैक मुझे इसके नीचे ही देखना है, वैसे ही करना है"): the ORIGINAL order —
    // Issue a BOM on top, Production Rack View below it; the Factory line + Needs action are one block directly above the list.
    const order = await p.evaluate(() => ["#mt-bom-section", "[data-mt-rack-section]", "[data-mtf-line]", "[data-mtf-needs]", "[data-view-header]"].map((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }));
    ok(`${W} admin: order Issue a BOM → Production Rack → Factory line → Needs action → machines`, order.every((y) => y != null) && order.every((y, i) => i === 0 || y > order[i - 1]), JSON.stringify(order));
    const css = await p.evaluate(() => [...document.querySelectorAll("[data-mtf-flow] > *")].map((e) => getComputedStyle(e).order).filter((o) => o !== "0"));
    ok(`${W} admin: no CSS re-ordering of the page sections`, css.length === 0, JSON.stringify(css));
    // 5. bands
    const bands = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll(".mt-list-card")].map((c) => [c.getAttribute("data-mt-mid"), c.querySelectorAll("[data-mtf-band]").length === 1 ? c.querySelector("[data-mtf-band]").getAttribute("data-mtf-band") : "n" + c.querySelectorAll("[data-mtf-band]").length])));
    ok(`${W} admin: every card has exactly one status band`, Object.values(bands).length > 0 && Object.values(bands).every((v) => ["go", "wait", "stop"].includes(v)), JSON.stringify(bands));
    ok(`${W} admin: late machine (1) and held machine (2) have a red band; waiting machine (7) amber`, bands["1"] === "stop" && bands["2"] === "stop" && bands["7"] === "wait", JSON.stringify(bands));
    // 3. Needs action buttons open the right sheet
    if (await p.locator(".mtf-more").count()) { await p.locator(".mtf-more").evaluate((e) => e.scrollIntoView({ block: "center" })); await p.locator(".mtf-more").click(); await settle(p, 600); }   // "+N more" (centred: the sticky page header must not cover it)
    const kinds = await p.evaluate(() => [...document.querySelectorAll("[data-mtf-row]")].map((r) => r.getAttribute("data-mtf-row")));
    ok(`${W} admin: Needs action lists hold, late, block, accept and ready rows`, ["hold", "late", "block", "accept", "ready"].every((k) => kinds.includes(k)), JSON.stringify(kinds));
    const sheets = [
      ["release", "Release", /Release/i],
      ["finish", "Finish", /Finish|Send|Transfer/i],
      ["accept", "Accept", /Accept/i],
      ["jobs", "jobs", /Called|job|pending/i],   // the machine's Pending jobs sheet is titled "Called for this machine"
    ];
    for (const [act, name, re] of sheets) {
      const btn = p.locator(`[data-mtf-act="${act}"]:not([disabled])`).first();
      if (!(await btn.count())) { ok(`${W} admin: Needs action has an enabled ${name} button`, false); continue; }
      await btn.evaluate((e) => e.scrollIntoView({ block: "center" })); await btn.click(); await settle(p, 1200); await p.waitForTimeout(300);
      const dlg = await p.evaluate(() => { const d = [...document.querySelectorAll(".modal-backdrop, [role=dialog]")].filter((e) => !e.closest("#mt-ghost-host") && e.getBoundingClientRect().height > 0); return d.map((e) => (e.querySelector("h1,h2,h3,[id$='title']") || e).textContent.trim().slice(0, 80)); });
      ok(`${W} admin: Needs action "${name}" opens its sheet`, dlg.length > 0 && dlg.some((t) => re.test(t)), JSON.stringify(dlg));
      await p.keyboard.press("Escape"); await settle(p, 800); await p.waitForTimeout(300);
      if (await p.locator(".modal-backdrop").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); }
    }
    ok(`${W} admin: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    ok(`${W} admin: no page errors`, errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── reduced motion: the station tap still filters, with no cross-fade and an instant (not smooth) scroll ──
  {
    const { b, p, errs } = await launch(seed, { width: 390, height: 844 });
    await p.emulateMedia({ reducedMotion: "reduce" });
    await login(p, "admin", "admin123"); await gotoMT(p);
    await p.waitForSelector('[data-mtf-stage="dept:Mechanical"]', { timeout: 8000 }).catch(() => {});
    await p.evaluate(() => { window.__mtfAnims = 0; const orig = Element.prototype.animate; Element.prototype.animate = function (...a) { if (this.querySelector && this.querySelector(".mt-list-card")) window.__mtfAnims += 1; return orig.apply(this, a); };
      window.__mtfSmooth = 0; const si = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (o) { if (o && o.behavior === "smooth") window.__mtfSmooth += 1; return si.call(this, o); }; });
    await p.locator('[data-mtf-stage="dept:Mechanical"]').click(); await settle(p, 1500); await p.waitForTimeout(300);
    const r = await p.evaluate(() => ({ anims: window.__mtfAnims, smooth: window.__mtfSmooth, bar: document.querySelector("[data-mtf-filter-bar]")?.getAttribute("data-mtf-filter-label"), top: Math.round(document.querySelector("[data-view-header]")?.getBoundingClientRect().top ?? -1) }));
    ok("390 admin reduced motion: Mechanical tap filters (bar says Mechanical)", r.bar === "Mechanical", JSON.stringify(r));
    ok("390 admin reduced motion: no list cross-fade and no smooth scroll", r.anims === 0 && r.smooth === 0, JSON.stringify(r));
    ok("390 admin reduced motion: the list heading is scrolled into the first screen", r.top >= 0 && r.top < 500, JSON.stringify(r));
    const still = await p.evaluate(() => { const f = document.querySelector(".mtl-rail-flow"); const s = f ? getComputedStyle(f) : null; return s ? { name: s.animationName, op: s.opacity } : null; });
    ok("390 admin reduced motion: the Factory line track light does not move", !still || (still.name === "none" && Number(still.op) === 0), JSON.stringify(still));
    ok("390 admin reduced motion: no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── 4: worker phone, first main button inside the first screen ──
  for (const [u, pass, dept] of [["mech", "mech123", "Mechanical"], ["asm", "asm123", "Assembly"], ["trial", "trial123", "Trial"]]) {
    const { b, p, errs } = await launch(seed, { width: 390, height: 844 });
    await login(p, u, pass); await gotoMT(p);
    await p.waitForSelector(".wu-card", { timeout: 8000 }).catch(() => {});
    await settle(p, 1200);
    const top = await p.evaluate(() => {
      const main = [...document.querySelectorAll(".wu-card button")].filter((x) => x.getBoundingClientRect().height > 0 && !x.disabled && /^(Accept|Finish|Send|Start)/.test((x.textContent || "").trim()));
      const first = main.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
      return first ? { top: Math.round(first.getBoundingClientRect().top), text: first.textContent.trim().slice(0, 40), h: Math.round(first.getBoundingClientRect().height) } : null;
    });
    ok(`390 ${dept} worker: first main button is inside the first screen (top ≤ 700)`, !!top && top.top <= 700 && top.top >= 0, JSON.stringify(top));
    ok(`390 ${dept} worker: that button is at least 44 px tall`, !!top && top.h >= 44, JSON.stringify(top));
    const route = await p.locator("[data-staff-route]").count();
    ok(`390 ${dept} worker: the route counter (one summary) is shown`, route === 1);
    ok(`390 ${dept} worker: no page errors`, errs.length === 0, errs.join(" | "));
    await b.close();
  }
  const { b } = await launch(null, { width: 400, height: 300 });
  await done(b);
}
