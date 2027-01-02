// Dashboard v2 (owner 2026-12-17: "1000 times better, easy to read and operate, world class, not complicated").
// LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build). NEVER-AGAIN guard for the v2 Dashboard, admin (Super
// Admin) and staff (Store Manager: no Owner Brief, no Data health, no Production line, no PO cards), at 390,
// 1366 and 1920:
//   1. every section is present for the role (and the role-gated ones are absent);
//   2. counts are consistent — one selector feeds every number: the stage chips, the Production line columns,
//      Machines Ready / In Production, Delayed / On Hold vs the summary sentence and the Owner Brief, the PO tiles
//      vs the Owner Brief, Active Machines vs In Production − Rack;
//   3. no overlap between neighbouring tiles / rows, no clipped text, no sideways page scroll;
//   4. the Production line opens on Line (3D only when tapped);
//   5. motion: the load is over within 1.5 s; the line glow pauses while the tab is hidden; with
//      prefers-reduced-motion nothing animates.
// Fails on the old Dashboard: no summary sentence / overview / card hooks, and its "Machines by current stage ·
// Ready 0" contradicted "Machines Ready".
// Env: DV2_SHOTS=/dir  also write full-page screenshots (<tag>-<role>-<width>.png, tag = DV2_TAG or "after").
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle, waitSignedIn } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SHOTS = process.env.DV2_SHOTS || "", TAG = process.env.DV2_TAG || "after";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem(`erp_admin_fold:${k}`, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_store", username: "store", password: pw("store123"), fullName: "Store Keeper", role: "Store Manager", status: "active" },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (code, name, unit, stock, min, status) => ({ id: code, code, name, unit, stock, min, max: 0, status, trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 10, vendor: "Rajkot Gear Works", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({
    Mechanical: [it("WGB-40", "Worm Gearbox 1:40", "Nos", 1, 8, "critical"), it("TC-48", "Temperature Controller", "Nos", 0, 6, "critical"), it("BOLT-M8", "Bolt M8 x 25", "Nos", 500, 50, "safe")],
    Electrical: [it("PXS-18", "Proximity Sensor M18", "Nos", 2, 10, "warning"), it("CNT-32", "Contactor 32A", "Nos", 3, 4, "warning")],
  }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-15": { label: "M-15 Roti Machine", rackCapacity: 4, items: [{ code: "BOLT-M8", qty: 8 }] } }));
  const m = (id, stage, extra = {}) => ({ id, bomKey: "M-15", bomLabel: "M-15 Roti Machine", serialNo: `SN-24${10 + id}`, stage, status: "active", currentDepartment: stage, departmentEnteredAt: h(2), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "BOM Issued"), m(2, "Assembly", { pendingHandoverId: 22 }),                       // on the rack: issued + parked
    m(3, "Assembly", { departmentEnteredAt: h(1) }), m(4, "Assembly", { departmentEnteredAt: h(30) }),   // on time, late
    m(5, "Mechanical", { departmentEnteredAt: h(50) }), m(6, "Mechanical", { holdActive: true, holdReason: "Worm gearbox awaited from vendor", holdAt: h(1) }),
    m(7, "Electrical", { pendingHandoverId: 27 }), m(8, "Electrical", { departmentEnteredAt: h(3) }),     // waiting to be accepted into Trial
    m(9, "Trial", { departmentEnteredAt: h(1) }),
    m(10, "Ready", { status: "completed", completedDate: "17 Dec 2026", history: [{ stage: "Ready", at: h(0.5) }] }),
    m(11, "Ready", { status: "completed", completedDate: "17 Dec 2026", history: [{ stage: "Ready", at: h(1) }] }),
    m(12, "Ready", { status: "completed", completedDate: "16 Dec 2026", history: [{ stage: "Ready", at: h(30) }] }),
    m(13, "Ready", { status: "active" }),                                                  // at Ready, not marked completed
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 22, machineId: 2, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: null },
    { id: 27, machineId: 7, fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: h(0.3), acceptTimeoutMinutes: 120 },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([{ id: 1, machineId: 9, description: "Belt guard rattles", assignedDepartment: "Mechanical", raisedInDepartment: "Trial", kind: "fault", status: "open", raisedAt: h(2) }]));
  localStorage.setItem("erp_pending", JSON.stringify([{ code: "WGB-40", name: "Worm Gearbox 1:40", unit: "Nos", category: "Mechanical", pendingQty: 4, issueQty: 0, bomKey: "M-15", bomLabel: "M-15 Roti Machine", date: "15 Dec 2026", issueId: 9001, serialNo: "SN-2413" }]));
  const line = (code, qty, rate) => ({ code, name: code, unit: "Nos", category: "Mechanical", qty, rate, amount: qty * rate });
  localStorage.setItem("erp_pos", JSON.stringify([
    { id: "PO-1185", vendor: "Siemens Distributor", status: "pending", date: "16 Dec 2026", priority: "normal", amount: 112400, lineItems: [line("TC-48", 6, 1000)] },
    { id: "PO-1186", vendor: "Jyoti Steel", status: "review", date: "16 Dec 2026", priority: "normal", amount: 26350, lineItems: [line("BOLT-M8", 100, 5)] },
    { id: "PO-1180", vendor: "Rajkot Gear Works", status: "ordered", date: "12 Dec 2026", orderedDate: "12 Dec 2026", priority: "normal", amount: 48600, lineItems: [line("WGB-40", 4, 1200)] },
    { id: "PO-1170", vendor: "Polycab Dealer", status: "received", date: "10 Dec 2026", receivedDate: h(20), priority: "normal", amount: 30000, lineItems: [line("CNT-32", 10, 300)] },
    { id: "PO-1160", vendor: "Old Vendor", status: "rejected", date: "01 Dec 2026", priority: "normal", amount: 9000, lineItems: [] },
  ]));
  localStorage.setItem("erp_followups", JSON.stringify([{ id: "FU-1", poId: "PO-1180", vendor: "Rajkot Gear Works", nextFollowUp: new Date().toISOString().slice(0, 10), notes: [], status: "active" }]));
  for (const k of ["erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_inward", "erp_outward"]) localStorage.setItem(k, "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.department_workflow = { dept_durations: { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } }, accept_timeout_minutes: 120 };
  localStorage.setItem("erp_settings", JSON.stringify(s));
  localStorage.setItem("erp_ready_seen_super_admin_001", String(Date.now()));   // the Ready popup is a different feature
};

const ROLES = [["admin", "admin", "admin123"], ["staff", "store", "store123"]];
const WIDTHS = [[390, 844], [1366, 900], [1920, 1080]];
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));

const open = async (W, H, reduced = false) => {
  const mobile = W < 600;
  const ctx = await b.newContext({ viewport: { width: W, height: H }, isMobile: mobile, hasTouch: mobile, reducedMotion: reduced ? "reduce" : "no-preference" });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  return { ctx, p, errs };
};
const signIn = async (p, user, pass) => {
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await waitSignedIn(p);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await p.locator("main[data-page='dashboard']").waitFor({ timeout: 15000 }).catch(() => {});
};
const num = (s) => { const m = /-?\d[\d,]*/.exec(String(s || "")); return m ? Number(m[0].replace(/,/g, "")) : NaN; };

for (const [role, user, pass] of ROLES) for (const [W, H] of WIDTHS) {
  const tag = `${role} @${W}`;
  const { ctx, p, errs } = await open(W, H);
  const t0 = Date.now();
  await signIn(p, user, pass);
  // 5a. the orchestrated load is over within 1.5 s of the Dashboard showing (finite animations only)
  const loadEnd = await p.evaluate(() => {
    const main = document.querySelector("main[data-page='dashboard']"); if (!main) return null;
    let end = 0;
    for (const a of document.getAnimations()) {
      const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; const el = a.effect && a.effect.target;
      if (!t || !el || !main.contains(el) || !Number.isFinite(t.endTime)) continue;
      end = Math.max(end, t.endTime - (a.currentTime || 0));      // time still to run from now
    }
    return Math.round(end);
  });
  ok(`${tag}: load motion is over within 1.5 s`, loadEnd !== null && loadEnd <= 1500, `${loadEnd} ms left`);
  await settle(p, 1800, 300);

  // 1. sections
  const has = async (sel) => (await p.locator(sel).count()) > 0 && await p.locator(sel).first().isVisible();
  const admin = role === "admin";
  const want = { "[data-dash-summary]": true, "[data-dash-overview]": true, "[data-dash-card='stock']": true, "[data-dash-card='blocking']": true,
    "[data-dash-card='active']": true, "[data-dash-card='movements']": true, "[data-dash-card='approvals']": admin, "[data-owner-brief]": admin,
    "[data-production-line]": admin, "[data-health-card='card']": admin };
  const miss = [];
  for (const [sel, yes] of Object.entries(want)) if ((await has(sel)) !== yes) miss.push(`${sel} ${yes ? "missing" : "should be hidden"}`);
  ok(`${tag}: every section present for the role (and role-gated ones absent)`, miss.length === 0, miss.join(" | "));
  const btn = async (rx) => p.locator("main button").filter({ hasText: rx }).first().isVisible().catch(() => false);
  const tiles = admin ? ["Total SKUs", "Critical Stock", "Pending POs", "Open PO Value", "In Production", "Machines Ready", "Pending Materials", "Pending Approvals", "In Follow Up"]
    : ["Total SKUs", "Critical Stock", "In Production", "Machines Ready", "Pending Materials"];
  const noTile = []; for (const t of tiles) if (!(await btn(new RegExp(t)))) noTile.push(t);
  ok(`${tag}: all ${tiles.length} KPI tiles visible`, noTile.length === 0, noTile.join(", "));
  const acts = ["Delayed machines", "On Hold", "Awaiting acceptance", "Open pending jobs"]; if (admin) acts.push("Update →", "+ New PO", "Review →", "Order →");
  const noAct = []; for (const t of acts) if (!(await btn(new RegExp(t.replace(/[+]/g, "\\+"))))) noAct.push(t);
  ok(`${tag}: action buttons visible (Delayed / On Hold / Awaiting / Open jobs${admin ? " / Update / New PO / Review / Order" : ""})`, noAct.length === 0, noAct.join(", "));

  // 2. counts
  const C = await p.evaluate(() => {
    const t = (sel) => (document.querySelector(sel)?.innerText || "").replace(/\s+/g, " ").trim();
    const kpi = (l) => t(`[data-kpi="${l}"] .dv2-kpi-v`);
    const chips = {}; document.querySelectorAll("[data-chip-stage]").forEach((e) => { chips[e.getAttribute("data-chip-stage")] = (e.innerText || "").replace(/\s+/g, " ").trim(); });
    const health = {}; document.querySelectorAll("[data-health]").forEach((e) => { health[e.getAttribute("data-health")] = t(`[data-health="${e.getAttribute("data-health")}"] .dv2-ht-n`); });
    const cols = {}; document.querySelectorAll("[data-production-line] [data-stage]").forEach((e) => { cols[e.getAttribute("data-stage")] = e.querySelector(".dash-line-num")?.textContent || ""; });
    const brief = {}; document.querySelectorAll("[data-owner-brief] [data-brief]").forEach((e) => { brief[e.getAttribute("data-brief")] = e.querySelector(".ob-value")?.textContent || ""; });
    return { summary: t("[data-dash-summary]"), overview: t("[data-dash-overview] .dv2-card-q"), ready: kpi("Machines Ready"), inProd: kpi("In Production"), crit: kpi("Critical Stock"),
      critSub: t('[data-kpi="Critical Stock"] .dv2-kpi-h'), appr: kpi("Pending Approvals"), ppo: kpi("Pending POs"), chips, health, cols, brief,
      readyToday: document.querySelector("[data-ready-today]")?.getAttribute("data-ready-today") ?? null,
      active: t("[data-dash-card='active'] .dv2-count"), stockBadge: t("[data-dash-card='stock'] .dv2-count") };
  });
  const chip = (k) => num(C.chips[k]);
  ok(`${tag}: Ready chip = Machines Ready tile = overview "N ready" (one Ready number)`, chip("Ready") === num(C.ready) && new RegExp(`· ${num(C.ready)} ready$`).test(C.overview) && num(C.ready) === 4, JSON.stringify([C.chips.Ready, C.ready, C.overview]));
  const chipSum = ["Rack", "Assembly", "Mechanical", "Electrical", "Trial"].reduce((n, k) => n + chip(k), 0) + (C.chips.toReady ? chip("toReady") : 0);
  ok(`${tag}: stage chips add up to In Production`, chipSum === num(C.inProd) && num(C.inProd) === 9, `${chipSum} vs ${C.inProd}`);
  ok(`${tag}: Active Machines = In Production − Rack`, num(C.active) === num(C.inProd) - chip("Rack"), `${C.active} vs ${C.inProd} − ${chip("Rack")}`);
  const sent = (rx) => { const m = rx.exec(C.summary); return m ? Number(m[1]) : 0; };
  ok(`${tag}: Delayed tile = summary "N late"`, num(C.health["Delayed machines"]) === sent(/(\d+) (?:is|are) late/) && num(C.health["Delayed machines"]) === 2, `${C.health["Delayed machines"]} · ${C.summary}`);
  ok(`${tag}: On Hold tile = summary "N on hold"`, num(C.health["On Hold"]) === sent(/(\d+) (?:is|are) on hold/) && num(C.health["On Hold"]) === 1, `${C.health["On Hold"]} · ${C.summary}`);
  ok(`${tag}: Ready today in the sentence`, sent(/^(\d+) machines? made Ready today/) === 2, C.summary);
  ok(`${tag}: Critical Stock badge = tile; "N items low" = critical + warning`, num(C.stockBadge) === num(C.crit) && sent(/(\d+) items? (?:is|are) low/) === num(C.crit) + num(C.critSub), `${C.stockBadge} ${C.crit} ${C.critSub} · ${C.summary}`);
  if (admin) {
    const opened = await p.locator("[data-line-body]").count();
    if (!opened) { await p.locator("[data-line-toggle]").click(); await settle(p, 800); }
    const cols = await p.evaluate(() => { const o = {}; document.querySelectorAll("[data-production-line] [data-stage]").forEach((e) => { o[e.getAttribute("data-stage")] = Number(e.querySelector(".dash-line-num")?.textContent); }); return o; });
    const bad = ["Rack", "Assembly", "Mechanical", "Electrical", "Trial"].filter((k) => cols[k] !== chip(k));
    ok(`${tag}: Production line columns = stage chips`, bad.length === 0, JSON.stringify([cols, C.chips]));
    ok(`${tag}: line Ready today = Owner Brief Ready today = sentence`, Number(C.readyToday) === num(C.brief.ready) && num(C.brief.ready) === 2, JSON.stringify([C.readyToday, C.brief.ready]));
    ok(`${tag}: Owner Brief Late now = Delayed tile`, num(C.brief.late) === num(C.health["Delayed machines"]), JSON.stringify([C.brief.late, C.health]));
    ok(`${tag}: Owner Brief Critical / Low = Critical Stock + warning`, num(C.brief.stock) === num(C.crit) + num(C.critSub), JSON.stringify([C.brief.stock, C.crit, C.critSub]));
    ok(`${tag}: Owner Brief Open POs = Pending Approvals + Pending POs; summary "N POs wait"`, num(C.brief.pos) === num(C.appr) + num(C.ppo) && sent(/(\d+) POs? waits?/) === num(C.appr), JSON.stringify([C.brief.pos, C.appr, C.ppo]));
    // 4. Line first
    ok(`${tag}: the Production line opens on Line (3D only when tapped)`, await p.locator('[data-line-views] [data-view="line"]').getAttribute("aria-pressed") === "true" && await p.locator("[data-floor-3d]").count() === 0);
    // 5b. the line glow: present on a laptop, paused while the tab is hidden
    if (W >= 1024) {
      const glow = await p.evaluate(async () => {
        const g = document.querySelector("[data-line-rail] .dash-line-rail-glow"); if (!g) return { has: false };
        // a headless browser counts as a cheap device (html.wu-lite: no glow at all); look at a normal one
        const lite = document.documentElement.classList.contains("wu-lite"), liteHidden = getComputedStyle(g).display === "none";
        document.documentElement.classList.remove("wu-lite"); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const st = () => (g.getAnimations()[0] || {}).playState || "none";
        const before = st();
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        document.dispatchEvent(new Event("visibilitychange")); await new Promise((r) => setTimeout(r, 120));
        const hidden = st(), flag = document.querySelector("[data-line-rail]").hasAttribute("data-paused");
        Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
        document.dispatchEvent(new Event("visibilitychange")); await new Promise((r) => setTimeout(r, 120));
        const out = { has: true, before, hidden, flag, after: st(), op: getComputedStyle(g).opacity, lite, liteHidden };
        if (lite) document.documentElement.classList.add("wu-lite");
        return out;
      });
      ok(`${tag}: line glow runs, subtle (opacity ≤ .5), and pauses while the tab is hidden`, glow.has && (!glow.lite || glow.liteHidden) && glow.before === "running" && glow.hidden === "paused" && glow.flag && glow.after === "running" && Number(glow.op) <= 0.5, JSON.stringify(glow));
    }
  }

  // 3. layout: no sideways scroll, no overlap between neighbours, no clipped text
  const L = await p.evaluate(() => {
    const main = document.querySelector("main[data-page='dashboard']");
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none"; };
    const over = [];
    const groups = ".dv2-kn, .dv2-health, .dv2-stagebar, .dv2-stagerow, .dv2-card-h, .dv2-two, .dv2-rows, .dv2-it, .dv2-po, .dv2-mv-r, .ob-rows, .ob-row, .dv2-body, .dash-line-cols, .dash-line-meta-row, .page-header";
    main.querySelectorAll(groups).forEach((g) => {
      const kids = [...g.children].filter(vis).filter((k) => getComputedStyle(k).position !== "absolute" && !k.classList.contains("sr-only"));
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].getBoundingClientRect(), b2 = kids[j].getBoundingClientRect();
        const x = Math.min(a.right, b2.right) - Math.max(a.left, b2.left), y = Math.min(a.bottom, b2.bottom) - Math.max(a.top, b2.top);
        if (x > 1.5 && y > 1.5) over.push(`${g.className.split(" ")[0]}: ${(kids[i].innerText || kids[i].className).slice(0, 24)} × ${(kids[j].innerText || kids[j].className).slice(0, 24)}`);
      }
    });
    const clipped = [];
    main.querySelectorAll(".dv2 :is(h1, h2, p, button, span, b, div)").forEach((e) => {
      if (!vis(e) || e.closest(".sr-only, [data-floor-3d], .dash-line-cards") || e.classList.contains("dv2-trunc") || !e.childNodes.length) return;
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (!own) return;
      const s = getComputedStyle(e);
      const clipsX = s.overflowX !== "visible" || s.textOverflow === "ellipsis", clipsY = s.overflowY !== "visible" || (s.webkitLineClamp && s.webkitLineClamp !== "none");
      if ((clipsX && e.scrollWidth > e.clientWidth + 1) || (clipsY && e.scrollHeight > e.clientHeight + 2)) clipped.push(`${e.className || e.tagName}: ${(e.innerText || "").slice(0, 30)}`);
    });
    const root = document.documentElement;
    return { over: over.slice(0, 8), clipped: clipped.slice(0, 8), sideways: root.scrollWidth > root.clientWidth + 1 || main.scrollWidth > main.clientWidth + 1 };
  });
  ok(`${tag}: no sideways page scroll`, !L.sideways);
  ok(`${tag}: no overlapping tiles / rows / cards`, L.over.length === 0, L.over.join(" | "));
  ok(`${tag}: no clipped text`, L.clipped.length === 0, L.clipped.join(" | "));
  if (W < 600) {
    const nav = await p.evaluate(() => { const n = document.querySelector("nav.mobile-tabbar"); if (!n) return null; const r = n.getBoundingClientRect(); return { fixed: getComputedStyle(n).position === "fixed", bottom: Math.round(innerHeight - r.bottom), w: Math.round(r.width), links: n.querySelectorAll("button, a").length }; });
    ok(`${tag}: bottom nav untouched (fixed at the bottom, full width)`, nav && nav.fixed && nav.bottom === 0 && nav.w === W && nav.links >= 2, JSON.stringify(nav));
    const ob = admin ? await p.evaluate(() => { const r = [...document.querySelectorAll("[data-owner-brief] [data-brief]")].map((e) => e.getBoundingClientRect()); return new Set(r.map((x) => Math.round(x.left))).size === 2 && r.every((x) => x.height >= 44 && x.right <= innerWidth); }) : true;   // 2027-01-02 (owner 11:41, admin phone): Owner Brief count tiles two per row (was one column)
    ok(`${tag}: phone stack — Owner Brief two per row, cards full width`, ob && await p.evaluate(() => { const cs = [...document.querySelectorAll(".dv2-card")].map((e) => e.getBoundingClientRect()); return cs.length > 0 && cs.every((r) => r.left >= 0 && r.right <= innerWidth + 0.5) && new Set(cs.map((r) => Math.round(r.left))).size === 1; }));
  }
  // 12 px text floor (§0, 2026-12-10; 2026-12-18: v2 hints / codes / tags / counts were 11.5 px).
  const tiny = await p.evaluate(() => { const root = document.querySelector("#dv2"); if (!root) return ["no #dv2"]; const out = []; const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) { const n = tw.currentNode; if (!n.textContent.trim()) continue; const e = n.parentElement; if (e.closest("[aria-hidden='true'], .dash-line-delta")) continue; const s = getComputedStyle(e), r = e.getBoundingClientRect();
      if (s.display === "none" || s.visibility === "hidden" || !r.width || !r.height) continue; if (parseFloat(s.fontSize) < 12) out.push(`${s.fontSize} "${n.textContent.trim().slice(0, 24)}"`); }
    return out; });
  ok(`${tag}: no Dashboard text under 12 px`, tiny.length === 0, tiny.slice(0, 6).join(" | "));
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  if (SHOTS) {
    const fullH = await p.evaluate(() => { const sc = document.querySelector("main[data-page='dashboard'] .overflow-y-auto"); return sc ? sc.scrollHeight + (sc.getBoundingClientRect().top || 0) + 40 : 0; });
    if (fullH) { await p.setViewportSize({ width: W, height: Math.min(Math.max(H, Math.ceil(fullH)), 7000) }); await settle(p, 900, 200); await p.evaluate(() => document.querySelectorAll("main [class*='wu-reveal'], main .section-card").forEach((e) => e.scrollIntoView({ block: 'center' }))); await p.evaluate(() => { const sc = document.querySelector("main[data-page='dashboard'] .overflow-y-auto"); if (sc) sc.scrollTop = 0; }); await p.waitForTimeout(1200); }
    await p.screenshot({ path: `${SHOTS}/${TAG}-${role}-${W}.png` });
  }
  await ctx.close();
  void t0;
}

// 5c. reduced motion: nothing animates on the Dashboard
{
  const { ctx, p, errs } = await open(1366, 900, true);
  await signIn(p, "admin", "admin123"); await p.waitForTimeout(200);
  const rm = await p.evaluate(() => {
    const main = document.querySelector("main[data-page='dashboard']");
    const running = document.getAnimations().filter((a) => a.playState === "running" && a.effect && a.effect.target && main && main.contains(a.effect.target));
    const g = document.querySelector(".dash-line-rail-glow");
    return { running: running.length, names: running.slice(0, 4).map((a) => a.animationName || a.effect.target.className), rv: document.querySelectorAll("[data-rv]").length, glow: g ? getComputedStyle(g).display : "absent" };
  });
  ok("reduced motion: no animation runs on the Dashboard (no rise, no line fill, no glow, no count-up)", rm.running === 0 && rm.rv === 0 && rm.glow !== "block", JSON.stringify(rm));
  ok("reduced motion: summary sentence and Production line still shown", await p.locator("[data-dash-summary]").isVisible() && await p.locator("[data-production-line]").isVisible());
  ok("reduced motion: no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}

done(b);
