// Owner Brief card (2026-12-10). LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build).
// Super Admin and Admin see the card at the top of the Dashboard with its 5 lines; a worker login
// (Store Manager, Production) never does. Numbers match the seed; "vs yesterday" uses the seeded
// snapshot; a rejected PO is not money; each line opens its page; Hide is remembered per login.
// 390 (two tiles per row since 2027-01-02 owner 11:41, ≥ 44 px targets, no sideways scroll) and 1366 (one row of 5).
// OB_SHOTS=/dir  also saves screenshots (390 + 1366).
import fs from "fs";
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";

const seed = () => {
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  const IST = 330 * 60e3, DAY = 864e5;
  const key = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
  const now = Date.now(), today = key(now), yday = key(now - DAY);
  const istNoon = (k) => new Date(`${k}T12:00:00+05:30`).toISOString();
  // Monday of this IST week and last Monday.
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(), mon = Date.parse(`${today}T00:00:00Z`) - ((dow + 6) % 7) * DAY;
  const thisWk = new Date(mon).toISOString().slice(0, 10), lastWk = new Date(mon - 7 * DAY).toISOString().slice(0, 10);   // last Monday: inside "same days last week" on any weekday (2026-12-11)
  const h = (n) => new Date(now - n * 3600e3).toISOString();
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_office", username: "office", password: pwd("office123"), fullName: "Office Admin", role: "Admin", status: "active" },
    { id: "u_store", username: "store", password: pwd("store123"), fullName: "Store Keeper", role: "Store Manager", status: "active" },
    { id: "u_mech", username: "mech", password: pwd("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (code, name, stock, min, status) => ({ id: code, code, name, unit: "Nos", stock, min, max: 0, status, trend: [], history: [], location: "R1", vendor: "Acme Tools", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({
    Mechanical: [it("GBX", "Gearbox", 0, 10, "critical"), it("BRG", "Bearing", 1, 20, "critical"), it("BOLT", "Bolt M8", 100, 10, "safe")],
    Electrical: [it("WIRE", "Wire 2mm", 6, 8, "warning")],
  }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "BOLT", qty: 8 }] } }));
  const m = (id, stage, enteredH, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: `SN-${100 + id}`, stage, status: "active", currentDepartment: stage, departmentEnteredAt: h(enteredH), createdDate: "01 Dec 2026", history: [], ...extra });
  const rdy = (id, k) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: `SN-${100 + id}`, stage: "Ready", status: "completed", currentDepartment: "Ready", createdDate: "01 Dec 2026", completedDate: k, history: [{ stage: "Ready", at: istNoon(k) }] });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "Mechanical", 80), m(2, "Mechanical", 90), m(3, "Electrical", 80), m(4, "Assembly", 1),
    rdy(11, today), rdy(12, today), rdy(13, yday),
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_followups", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments"]) localStorage.setItem(k, "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.department_workflow = { dept_durations: { Assembly: { minutes: 1440 }, Mechanical: { minutes: 600 }, Electrical: { minutes: 600 }, Trial: { minutes: 1440 } }, accept_timeout_minutes: 120 };
  localStorage.setItem("erp_settings", JSON.stringify(s));
  localStorage.setItem("erp_pos", JSON.stringify([
    { id: "PO-1", vendor: "Acme Tools", status: "pending", date: "01 Dec 2026", amount: 50000, lineItems: [] },
    { id: "PO-2", vendor: "Acme Tools", status: "ordered", date: "02 Dec 2026", amount: 25000, lineItems: [] },
    { id: "PO-3", vendor: "Acme Tools", status: "rejected", date: "02 Dec 2026", amount: 999999, lineItems: [] },
    { id: "PO-4", vendor: "Acme Tools", status: "received", date: "02 Dec 2026", amount: 40000, receivedDate: thisWk, lineItems: [] },
    { id: "PO-5", vendor: "Acme Tools", status: "received", date: "25 Nov 2026", amount: 10000, receivedDate: lastWk, lineItems: [] },
    { id: "PO-6", vendor: "Acme Tools", status: "rejected", date: "02 Dec 2026", amount: 777777, receivedDate: thisWk, lineItems: [] },
  ]));
  // What Super Admin saw yesterday (late 1, stock 5, POs 2).
  localStorage.setItem("erp_owner_brief_snap_super_admin_001", JSON.stringify({ [yday]: { late: 1, stock: 5, pos: 2 } }));
  localStorage.setItem("erp_ready_seen_super_admin_001", String(now));
  localStorage.setItem("erp_ready_seen_u_office", String(now));
};

const SHOTS = process.env.OB_SHOTS || "";
const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed, { width: 1366, height: 900 });
const openDash = async () => { if (await p.locator("main[data-page='dashboard']").count()) return; const d = p.locator("button, a").filter({ hasText: /^Dashboard/ }).first(); if (await d.count()) { await d.click(); await settle(p, 1200); } };
const logout = async () => { await p.evaluate(() => { localStorage.removeItem("erp_session"); }); await p.reload({ waitUntil: "networkidle" }); await settle(p, 600); await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" }); };
const card = p.locator("[data-owner-brief]");
const row = (id) => p.locator(`[data-owner-brief] [data-brief="${id}"]`);
const txt = async (id) => (await row(id).innerText()).replace(/\s+/g, " ").trim();

// ── Super Admin, 1366 ──
await login(p, "admin", "admin123"); await openDash();
ok("super admin: Owner Brief card shows on the Dashboard", await card.isVisible());
ok("super admin: 5 lines", (await p.locator("[data-owner-brief] [data-brief]").count()) === 5);
const ready = await txt("ready"), late = await txt("late"), stock = await txt("stock"), pos = await txt("pos"), rec = await txt("received");
ok("1. Ready today 2, up 1 vs yesterday", /Ready today 2/.test(ready) && /↑ 1 vs yesterday/.test(ready), ready);
ok("2. Late now 3, worst Mechanical (2), up 2 vs yesterday", /Late now 3/.test(late) && /Worst: Mechanical \(2\)/.test(late) && /↑ 2 vs yesterday/.test(late), late);
ok("3. Critical / Low 3 (2 critical · 1 low), down 2", /stock 3/.test(stock) && /2 critical · 1 low/.test(stock) && /↓ 2 vs yesterday/.test(stock), stock);
ok("4. 2 open POs, ₹75.0K (rejected PO left out), same as yesterday", /Open POs 2/.test(pos) && /75\.0K to approve \/ receive/.test(pos) && /= vs yesterday/.test(pos), pos);
ok("5. ₹40.0K received this week vs ₹10.0K last week (rejected not money)", /Received this week ₹40\.0K/.test(rec) && /Last week ₹10\.0K/.test(rec) && /↑ ₹30\.0K vs last week/.test(rec), rec);
const firstInBody = await p.locator(".p-6 > *").first().getAttribute("data-production-line");
ok("Production line stays the first block of the page body", firstInBody !== null);
const desk = await p.evaluate(() => { const r = [...document.querySelectorAll("[data-owner-brief] [data-brief]")].map((e) => e.getBoundingClientRect()); return { oneRow: new Set(r.map((x) => Math.round(x.top))).size === 1, minH: Math.min(...r.map((x) => x.height)) }; });
ok("1366: one row of 5, each ≥ 44 px tall", desk.oneRow && desk.minH >= 44, JSON.stringify(desk));
const cardTop = await card.evaluate((e) => e.getBoundingClientRect().top), lineTop = await p.locator("[data-production-line]").first().evaluate((e) => e.getBoundingClientRect().top);
ok("card sits at the top, above the Production line", cardTop < lineTop);
if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/owner-brief-1366.png` }); await card.screenshot({ path: `${SHOTS}/owner-brief-1366-card.png` }); }

// Tap → page.
await row("late").click(); await settle(p, 1200);
ok("tap Late now → Machine Tracker", await p.locator("main[data-page='machines'], [data-page='machines']").count() > 0 || /Machine Tracker/.test(await p.locator("h1, .page-title, header").first().innerText().catch(() => "")));
await openDash(); await row("stock").click(); await settle(p, 1200);
ok("tap Critical / Low → Item Master", await p.locator("[data-page='inventory']").count() > 0);
await openDash();

// ── Phone 390 ──
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);
const phone = await p.evaluate(() => { const r = [...document.querySelectorAll("[data-owner-brief] [data-brief]")].map((e) => e.getBoundingClientRect());
  return { oneCol: new Set(r.map((x) => Math.round(x.left))).size === 2,   // 2027-01-02 (owner 11:41, admin phone): two tiles per row (the Owner Brief is admin-only); key name kept
    minH: Math.min(...r.map((x) => x.height)), maxRight: Math.max(...r.map((x) => x.right)),
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }; });
ok("390: two tiles per row (5 tiles), rows ≥ 44 px, inside the screen, no sideways scroll", phone.oneCol && phone.minH >= 44 && phone.maxRight <= 390 && !phone.overflow, JSON.stringify(phone));
if (SHOTS) { await p.evaluate(() => { const c = document.querySelector("[data-owner-brief]"); const sc = c.closest(".overflow-y-auto"); if (sc) sc.scrollTop = 0; }); await settle(p, 400); await p.screenshot({ path: `${SHOTS}/owner-brief-390.png` }); await card.screenshot({ path: `${SHOTS}/owner-brief-390-card.png` }); }

// Hide → remembered after reload, for this login only.
await p.locator("[data-owner-brief] .ob-head").click(); await settle(p, 400);
ok("Hide folds the card (no rows)", (await p.locator("[data-owner-brief] [data-brief]").count()) === 0);
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1200); await openDash();
ok("Hidden state is remembered after reload", (await card.count()) === 1 && (await p.locator("[data-owner-brief] [data-brief]").count()) === 0);
await p.locator("[data-owner-brief] .ob-head").click(); await settle(p, 400);
ok("Show opens it again", (await p.locator("[data-owner-brief] [data-brief]").count()) === 5);
await p.setViewportSize({ width: 1366, height: 900 });

// ── Admin sees it; worker roles never do ──
await logout(); await login(p, "office", "office123"); await openDash();
ok("Admin: Owner Brief card shows with 5 lines", await card.isVisible() && (await p.locator("[data-owner-brief] [data-brief]").count()) === 5);
ok("Admin: no snapshot of its own yet → late / stock / POs change shows —", /— vs yesterday/.test(await txt("late")));
for (const [who, u, pw] of [["Store Manager", "store", "store123"], ["Production", "mech", "mech123"]]) {
  await logout(); await login(p, u, pw); await openDash();
  ok(`${who}: no Owner Brief card`, (await card.count()) === 0);
}
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
