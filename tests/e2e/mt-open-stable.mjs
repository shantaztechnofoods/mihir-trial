// Machine Tracker open: no layout jump + the view is remembered in the session
// (owner 2026-12-25 16:49: "ऐप वर्क करता है वैसे वर्क करना चाहिए, फटाफट एकदम प्रोफेशनली होना चाहिए").
// LOCAL TEST DATA ONLY (localStorage-mode build).
// Before (origin/main e42618f, measured 26 Dec): opening Machine Tracker at 390 px shifted the page
// by CLS 0.52 for the Production Head (header pill added after paint, "Parts machines are waiting
// for" and "My work today" joining above the board a beat later), 0.075 admin, 0.048 worker.
// After: every open ≤ 0.007. This suite fails if any open goes back to ≥ 0.1.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const { ok, done } = makeOk();
const b = await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });

// Layout shifts are recorded only while Machine Tracker is the page on screen (no input in the last 500 ms).
const watchShifts = () => {
  window.__mtCls = 0; window.__mtShifts = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) {
      if (e.hadRecentInput || !document.querySelector('main[data-page="machines"]')) continue;
      window.__mtCls += e.value;
      window.__mtShifts.push(e.value.toFixed(3) + " " + (e.sources || []).map((s) => { const n = s.node; return n && n.getAttribute ? `${n.tagName}.${String(n.className && n.className.baseVal === undefined ? n.className : "").slice(0, 40)} y${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)}` : "?"; }).join(" | "));
    } }).observe({ type: "layout-shift" });
  } catch { /* old browser */ }
};

async function open(user, pass, vp, touch) {
  const ctx = await b.newContext({ viewport: vp, hasTouch: touch });
  await ctx.addInitScript(watchShifts);
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 2000);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { ctx, p, errs };
}
const page = (p) => p.evaluate(() => document.querySelector("main")?.getAttribute("data-page"));
async function go(p, label, phone) {
  if (phone) { const more = p.locator("[data-nav-more]"); if (await more.count()) { await more.click(); await p.waitForTimeout(350); } }
  await p.evaluate((l) => { const btn = [...document.querySelectorAll("aside button.sb-item")].find((x) => x.offsetParent && x.innerText.split("\n")[0].trim() === l); if (btn) btn.click(); }, label);
  await settle(p, 1500);
}
// Open Machine Tracker from another page (the tap the owner feels) and return the shift total of that open.
async function openMtCls(p, phone) {
  await p.evaluate(() => { window.__mtCls = 0; window.__mtShifts = []; });
  await go(p, "Machine Tracker", phone);
  await p.waitForTimeout(2500);   // late panels (Rack View, Delay reasons, lazy panels) have joined by now
  return p.evaluate(() => ({ cls: +window.__mtCls.toFixed(3), shifts: window.__mtShifts.slice(0, 3) }));
}

// ── 1. No layout jump at 390 (admin / Production Head), first and second open ──
for (const [user, pass, who] of [["admin", "admin123", "admin"], ["head", "head123", "head"]]) {
  const { ctx, p, errs } = await open(user, pass, { width: 390, height: 844 }, true);
  const first = await openMtCls(p, true);
  ok(`${who} 390: first Machine Tracker open, layout shift < 0.1`, first.cls < 0.1, JSON.stringify(first));
  await go(p, "Dashboard", true);
  const again = await openMtCls(p, true);
  ok(`${who} 390: second open, layout shift < 0.1`, again.cls < 0.1, JSON.stringify(again));
  ok(`${who} 390: Production Rack View still drawn (the late panel joins)`, await p.locator("[data-mt-rack-section]").count() === 1);
  ok(`${who} 390: no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// ── 2. Worker (lands on Machine Tracker after sign-in) ──
{
  const { ctx, p, errs } = await open("mech", "mech123", { width: 390, height: 844 }, true);
  ok("worker 390: lands on Machine Tracker", await page(p) === "machines");
  await p.waitForTimeout(1500);
  const r = await p.evaluate(() => ({ cls: +window.__mtCls.toFixed(3), shifts: window.__mtShifts.slice(0, 3) }));
  ok("worker 390: sign-in → Machine Tracker, layout shift < 0.1", r.cls < 0.1, JSON.stringify(r));
  ok("worker 390: no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// ── 3. The view is remembered within the session; a Dashboard request still wins ──
{
  const { ctx, p, errs } = await open("admin", "admin123", { width: 1366, height: 900 }, false);
  await go(p, "Machine Tracker", false);
  const box = p.locator("[data-mt-search-input]");
  await box.fill("SN-104"); await settle(p, 600);
  const listText = () => p.evaluate(() => { const h = document.querySelector("[data-view-header]"); return h ? h.innerText.replace(/\s+/g, " ").trim() : ""; });
  const cardsTyped = await listText();
  await go(p, "Item Master", false);
  ok("view memory: left Machine Tracker", await page(p) === "inventory");
  await go(p, "Machine Tracker", false);
  ok("view memory: coming back keeps the search text", await box.inputValue() === "SN-104", await box.inputValue());
  const cardsBack = await listText();
  ok("view memory: the same filtered list shows (list header)", !!cardsTyped && cardsBack === cardsTyped, `${cardsTyped} → ${cardsBack}`);
  ok("view memory: kept in sessionStorage only (not localStorage)", await p.evaluate(() => Object.keys(sessionStorage).some((k) => k.startsWith("erp_mt_view")) && !Object.keys(localStorage).some((k) => k.startsWith("erp_mt_view"))));
  // One-shot Dashboard request ("See all in Machine Tracker") opens the normal Active list, not the remembered search.
  await go(p, "Dashboard", false);
  const seeAll = p.locator("[data-line-see-all]");
  if (await seeAll.count()) {
    await seeAll.first().click(); await settle(p, 1500);
    ok("view memory: Dashboard 'See all' wins over the remembered view", await page(p) === "machines" && await box.inputValue() === "", await box.inputValue());
  } else ok("view memory: Dashboard 'See all' link present for admin", false);
  // Clearing back to the defaults forgets the entry.
  await box.fill(""); await settle(p, 400);
  ok("view memory: default view leaves nothing stored", await p.evaluate(() => !Object.keys(sessionStorage).some((k) => k.startsWith("erp_mt_view"))));
  ok("view memory: no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
