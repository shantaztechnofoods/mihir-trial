// 2026-12-15 — owner approved item 4 (23:20 IST; Machine Tracker is LOCKED, UI only):
// on a phone (390) the Machine Tracker top bar collapses to a slim "Machine Tracker" + ⋯ strip while a
// finger scrolls the list DOWN, and comes back on scroll UP, at the top, or on ⋯. Every top button stays
// reachable (one tap on ⋯), nothing below the header moves, reduced motion switches instantly, and the
// laptop (1366) header is unchanged. Real Machine Tracker screen, localStorage-mode build. LOCAL TEST DATA ONLY.
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, login, makeOk, settle, track } from "./lib/helpers.mjs";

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
  const st = ["Mechanical", "Electrical", "Trial", "Mechanical", "Electrical", "Trial"];
  localStorage.setItem("erp_machines", JSON.stringify(st.map((s, i) => ({ ...base, id: i + 1, serialNo: `SN-40${i}`, stage: s, currentDepartment: s, departmentEnteredAt: ago(60 + i * 40), history: [] }))));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_outward", "erp_pending"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const errs = [];
async function open(viewport, mobile, reducedMotion = "no-preference") {
  const ctx = await b.newContext({ viewport, reducedMotion, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await login(p, "admin", "admin123");
  for (let k = 0; k < 3; k++) { await p.keyboard.press("Escape"); await settle(p, 300, 100); }   // the Ready popup an admin gets on sign-in
  await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim())); if (x) x.click(); });
  await p.locator(".mt-premium > .page-header").first().waitFor({ timeout: 15000 });
  await settle(p, 1500);
  return { ctx, p };
}
// a real finger drag on the list (touch events → the browser scrolls the Machine Tracker box)
const drag = async (ctx, p, y0, y1) => {
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: y0 }] });
  for (let k = 1; k <= 12; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: y0 + ((y1 - y0) * k) / 12 }] }); await p.waitForTimeout(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await p.waitForTimeout(450);
};
// Wait until the list has stopped gliding (scrollTop unchanged for 300 ms, max 4 s). Chromium uses a tap made
// during a fling to stop the fling and fires no click for it, as a phone does (CI 2026-12-16: the ⋯ tap at
// scroll 749 → 780 was swallowed). A worker's tap after the list stops is what we check.
const still = (p) => p.evaluate(() => new Promise((res) => {
  const m = document.querySelector(".mt-premium"); let last = m.scrollTop, since = performance.now(); const t0 = since;
  const tick = () => { const n = performance.now(); if (m.scrollTop !== last) { last = m.scrollTop; since = n; }
    if (n - since >= 300 || n - t0 >= 4000) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));
const state = (p) => p.evaluate(() => {
  const h = document.querySelector(".mt-premium > .page-header"); const r = h.getBoundingClientRect();
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && +getComputedStyle(el).opacity > 0.5;
  const top = (sel) => { const el = h.querySelector(sel); if (!el) return null; const q = el.getBoundingClientRect(); const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return { vis: vis(el), hit: !!hit && (hit === el || el.contains(hit)) }; };
  const title = h.querySelector("h1").getBoundingClientRect();
  return { attr: h.getAttribute("data-mt-hd"), bottom: Math.round(r.bottom), scroll: Math.round(document.querySelector(".mt-premium").scrollTop),
    titleTop: Math.round(title.top), titleVisible: title.bottom > 0 && vis(h.querySelector("h1")),
    reports: top("[data-reports-menu]"), settings: top("[data-mt-settings]"), more: top("[data-mt-hd-more]"), menu: top(".nav-menu-btn"),
    overflow: document.documentElement.scrollWidth > innerWidth + 1 };
});

// ── phone 390 ───────────────────────────────────────────────────────────────
{
  const { ctx, p } = await open({ width: 390, height: 844 }, true);
  const s0 = await state(p);
  ok("390 at the top: full header (Reports + Settings visible and tappable, ⋯ hidden)", s0.attr === "open" && s0.reports.vis && s0.reports.hit && s0.settings.vis && s0.settings.hit && !s0.more.vis, JSON.stringify(s0));
  // a programmatic scroll (what scrollIntoView / a test does) never collapses the header
  await p.evaluate(() => { document.querySelector(".mt-premium").scrollTop = 600; }); await p.waitForTimeout(400);
  const sP = await state(p);
  ok("390 programmatic scroll down: header stays full", sP.attr === "open" && sP.reports.vis, JSON.stringify(sP));
  await p.evaluate(() => { document.querySelector(".mt-premium").scrollTop = 0; }); await p.waitForTimeout(300);
  // finger drag down the list
  const before = s0.bottom;
  await drag(ctx, p, 700, 200);
  const s1 = await state(p);
  ok("390 finger scroll down: header collapses", s1.attr === "collapsed" && s1.scroll > 100, JSON.stringify(s1));
  ok("390 collapsed: slim bar is at most 64 px tall (was ~123)", s1.bottom <= 64 && before >= 100, `before ${before}, collapsed ${s1.bottom}`);
  ok("390 collapsed: title still shows and ☰ menu + ⋯ are tappable", s1.titleVisible && s1.titleTop >= 0 && s1.menu.hit && s1.more.vis && s1.more.hit, JSON.stringify(s1));
  ok("390 collapsed: Reports / Settings are hidden (not removed) and cannot be hit by mistake", !s1.reports.vis && !s1.settings.vis && await p.locator("[data-reports-menu]").count() === 1 && await p.locator("[data-mt-settings]").count() === 1);
  ok("390 no sideways scroll", !s1.overflow);
  // ⋯ brings every top button back, then Reports opens as before
  const themeBefore = await p.evaluate(() => document.documentElement.getAttribute("data-theme") || "");
  await p.evaluate(() => { window.__mtMoreClicks = 0; document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("[data-mt-hd-more]")) window.__mtMoreClicks++; }, true); });
  await still(p);
  ok("390 still collapsed once the list has stopped", (await state(p)).attr === "collapsed");
  await p.locator("[data-mt-hd-more]").tap(); await p.waitForTimeout(400);
  ok("390 the ⋯ tap's click lands on ⋯ itself (nothing under it is tapped, theme unchanged)",
    await p.evaluate(() => window.__mtMoreClicks) === 1 && await p.evaluate(() => document.documentElement.getAttribute("data-theme") || "") === themeBefore);
  const s2 = await state(p);
  ok("390 ⋯ tap: full header back, Reports + Settings tappable", s2.attr === "open" && s2.reports.vis && s2.reports.hit && s2.settings.hit, JSON.stringify(s2));
  // the glide still running right after ⋯ (Guardian, PR #660) must not collapse the bar again
  await p.evaluate(() => { const m = document.querySelector(".mt-premium"); m.scrollTop += 120; }); await p.waitForTimeout(150);
  await p.evaluate(() => { const m = document.querySelector(".mt-premium"); m.scrollTop += 120; }); await p.waitForTimeout(300);
  const s2b = await state(p);
  ok("390 after ⋯ a continuing glide keeps the full header", s2b.attr === "open" && s2b.reports.vis && s2b.reports.hit, JSON.stringify(s2b));
  await p.locator("[data-reports-menu]").tap(); await settle(p, 700);
  ok("390 Reports still opens its menu", await p.locator(".modal-backdrop, [role=dialog]").filter({ hasText: /Report/ }).count() > 0);
  await p.keyboard.press("Escape"); await settle(p, 500);
  // collapse again, then a finger scroll UP brings it back
  await drag(ctx, p, 700, 300);
  ok("390 second finger scroll down: collapsed again", (await state(p)).attr === "collapsed");
  await drag(ctx, p, 300, 420);
  const s3 = await state(p);
  ok("390 finger scroll up: full header back", s3.attr === "open" && s3.reports.vis && s3.scroll > 72, JSON.stringify(s3));
  // nothing below the header moves when it collapses (transform only)
  const y = await p.evaluate(() => { const m = document.querySelector(".mt-premium"); const h = m.querySelector(":scope > .page-header"); const n = h.nextElementSibling; const a = n.getBoundingClientRect().top; h.setAttribute("data-mt-hd", "collapsed"); const c = n.getBoundingClientRect().top; h.setAttribute("data-mt-hd", "open"); return [a, c]; });
  ok("390 the content under the header does not jump on collapse", Math.abs(y[0] - y[1]) < 1, JSON.stringify(y));
  await p.screenshot({ path: "/tmp/mt-compact-header-390.png" }).catch(() => {});
  await ctx.close();
}

// ── phone 390, reduced motion: same states, no transition (the app's global reduced-motion rule leaves 0.00001s) ──
{
  const { ctx, p } = await open({ width: 390, height: 844 }, true, "reduce");
  await drag(ctx, p, 700, 200);
  const s = await state(p);
  const tr = await p.evaluate(() => { const h = document.querySelector(".mt-premium > .page-header"); return [h, h.querySelector(":scope > .page-header-actions"), h.querySelector("[data-mt-hd-more]")].map((e) => getComputedStyle(e).transitionDuration); });
  ok("390 reduced motion: collapses, with no transition", s.attr === "collapsed" && tr.every((d) => d.split(",").every((x) => parseFloat(x) <= 0.001)), JSON.stringify(tr));
  await ctx.close();
}

// ── laptop 1366: unchanged ──────────────────────────────────────────────────
{
  const { p } = await open({ width: 1366, height: 900 }, false);
  await p.mouse.move(800, 600);
  for (let k = 0; k < 8; k++) { await p.mouse.wheel(0, 200); await p.waitForTimeout(60); }
  await p.waitForTimeout(400);
  const s = await state(p);
  const tf = await p.evaluate(() => getComputedStyle(document.querySelector(".mt-premium > .page-header")).transform);
  ok("1366 wheel scroll: header never collapses, no transform, ⋯ never shows", s.attr === "open" && tf === "none" && !s.more.vis && s.reports.vis && s.reports.hit, JSON.stringify({ ...s, tf }));
}

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
