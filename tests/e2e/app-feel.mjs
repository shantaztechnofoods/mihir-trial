// App-like feel, phase 1 (owner 2026-12-25 16:49: "ऐप वर्क करता है वैसे वर्क करना चाहिए").
// LOCAL TEST DATA ONLY (localStorage-mode build). Before (origin/main 1da917d,
// /home/claude/notes/app-feel-1225.md): Back left the ERP from every page and from 5/5
// phone form sheets; scroll reset to 0 on every page switch; no installable manifest.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const { ok, done } = makeOk();
const b = await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });

async function open(user, pass, vp, touch) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, hasTouch: touch });
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await p.setViewportSize(vp); await settle(p, 600);
  await p.waitForFunction(() => history.state && history.state.erpPage, null, { timeout: 5000 }).catch(() => {});
  return { ctx, p, errs };
}
const page = (p) => p.evaluate(() => document.querySelector("main")?.getAttribute("data-page"));
const startUrl = (p) => p.url();
async function go(p, label, phone) {
  if (phone) { await p.locator("[data-nav-more]").click(); await p.waitForTimeout(350); }
  await p.locator("aside button.sb-item:visible").filter({ hasText: label }).first().click();
  await settle(p, 1500);
}
const back = async (p) => { await p.goBack({ timeout: 4000 }).catch(() => {}); await settle(p, 1200); };
const overlay = (p) => p.evaluate(() => !!document.querySelector('.modal-backdrop, [role="dialog"][aria-modal="true"], .nav-backdrop'));

// ── Admin on a phone ──
{
  const { ctx, p, errs } = await open("admin", "admin123", { width: 390, height: 844 }, true);
  const url = startUrl(p);
  ok("phone: starts on Dashboard", await page(p) === "dashboard");

  // 1. Back between pages
  await go(p, "Item Master", true); await go(p, "Vendors", true);
  ok("phone: Item Master → Vendors opened", await page(p) === "vendors");
  await back(p);
  ok("phone: Back → Item Master (stays in the ERP, URL unchanged)", await page(p) === "inventory" && p.url() === url, `${await page(p)} ${p.url()}`);
  await back(p);
  ok("phone: Back again → Dashboard", await page(p) === "dashboard" && p.url() === url, String(await page(p)));
  await p.goForward().catch(() => {}); await settle(p, 1200);
  ok("phone: Forward → Item Master", await page(p) === "inventory");

  // 2. Back closes a form sheet, never leaves the page
  await p.locator("main button:visible").filter({ hasText: /Add Item/ }).first().click(); await settle(p, 800);
  ok("phone: Add Item sheet is open", await overlay(p));
  await back(p);
  ok("phone: Back closes the Add Item sheet", !(await overlay(p)));
  ok("phone: …and stays on Item Master in the ERP", await page(p) === "inventory" && p.url() === url);
  await back(p);
  ok("phone: next Back goes to the previous page (Dashboard)", await page(p) === "dashboard" && p.url() === url, String(await page(p)));

  // 3. Back closes the phone menu
  await p.locator("[data-nav-more]").click(); await p.waitForTimeout(400);
  ok("phone: menu drawer open", await p.locator(".nav-backdrop").count() === 1);
  await back(p);
  ok("phone: Back closes the menu, still on Dashboard", await p.locator(".nav-backdrop").count() === 0 && await page(p) === "dashboard" && p.url() === url);

  // 4. Scroll memory
  const scrolled = await p.evaluate(() => {
    const m = document.querySelector("main"); const s = [document.scrollingElement, ...m.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 400 && (e === document.scrollingElement || /auto|scroll/.test(getComputedStyle(e).overflowY)));
    if (!s) return 0; s.scrollTop = 500; s.dispatchEvent(new Event("scroll")); return s.scrollTop;
  });
  await p.waitForTimeout(200);
  await go(p, "Item Master", true); await back(p); await p.waitForTimeout(600);
  const after = await p.evaluate(() => {
    const m = document.querySelector("main"); const s = [document.scrollingElement, ...m.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 400 && (e === document.scrollingElement || /auto|scroll/.test(getComputedStyle(e).overflowY)));
    return s ? s.scrollTop : -1;
  });
  ok("phone: Dashboard scrolled down before leaving", scrolled >= 400, String(scrolled));
  ok("phone: Back to Dashboard puts the scroll back (was reset to 0)", Math.abs(after - scrolled) < 8, `${scrolled} → ${after}`);

  // 5. Instant press + no double-tap zoom
  const tab = p.locator(".mobile-tabbar > button").first(); const bb = await tab.boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await p.waitForTimeout(150);
  const pressed = await tab.evaluate((e) => ({ attr: e.hasAttribute("data-af-press"), t: getComputedStyle(e).transform }));
  await p.mouse.up(); await p.waitForTimeout(150);
  ok("phone: a press marks the control at once", pressed.attr, JSON.stringify(pressed));
  ok("phone: pressed control scales down", /matrix\(0\.9[0-9]*/.test(pressed.t), pressed.t);
  ok("phone: released → mark cleared", !(await tab.evaluate((e) => e.hasAttribute("data-af-press"))));
  const ta = await p.evaluate(() => [...document.querySelectorAll("button")].filter((e) => e.offsetParent).slice(0, 40).map((e) => getComputedStyle(e).touchAction));
  ok("phone: buttons have touch-action: manipulation (no double-tap zoom)", ta.length > 10 && ta.every((x) => x === "manipulation"), `${ta.filter((x) => x === "manipulation").length}/${ta.length}`);

  // 6. Installable
  const man = await p.evaluate(async () => { const l = document.querySelector('link[rel="manifest"]'); if (!l) return null; const r = await fetch(l.href); return r.ok ? r.json() : null; });
  ok("manifest served: standalone, start /, 192 + 512 icons", man && man.display === "standalone" && man.start_url === "/" && man.icons.some((i) => i.sizes === "192x192") && man.icons.some((i) => i.sizes === "512x512"), JSON.stringify(man && man.display));
  const icon = await p.evaluate(async () => (await fetch("/icons/icon-192.png")).headers.get("content-type"));
  ok("icon served as PNG", /png/.test(icon || ""), icon);
  ok("phone: no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// ── Admin on a laptop: Back between pages too ──
{
  const { ctx, p, errs } = await open("admin", "admin123", { width: 1366, height: 768 }, false);
  const url = startUrl(p);
  await go(p, "Outward", false); await go(p, "Order Pipeline", false);
  await back(p);
  ok("laptop: Back → Outward, in the ERP", await page(p) === "outward" && p.url() === url, String(await page(p)));
  await p.locator("main button:visible").filter({ hasText: /New BOM/ }).first().click(); await settle(p, 800);
  const opened = await overlay(p);
  await back(p);
  ok("laptop: Back with New BOM open closes it, stays on Outward", opened && !(await overlay(p)) && await page(p) === "outward" && p.url() === url, `opened=${opened} page=${await page(p)}`);
  // A sheet with no Escape handler (Order Pipeline "Select Vendor") closes through its own ✕
  await go(p, "Order Pipeline", false);
  await p.locator("main button:visible").filter({ hasText: /Create Vendor PO/ }).first().click(); await settle(p, 800);
  const vOpen = await overlay(p);
  await back(p);
  ok("laptop: Back closes the Select Vendor sheet (no Esc handler), stays on Order Pipeline", vOpen && !(await overlay(p)) && await page(p) === "pipeline" && p.url() === url, `opened=${vOpen} page=${await page(p)}`);
  ok("laptop: no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// ── Department worker (one page): Machine Tracker popups keep their own Back ──
{
  const { ctx, p, errs } = await open("mech", "mech123", { width: 390, height: 844 }, true);
  const url = startUrl(p);
  ok("worker: lands on Machine Tracker", await page(p) === "machines");
  const st = await p.evaluate(() => history.state);
  ok("worker: no extra entry for the refused Dashboard (it was replaced)", st && st.erpPage === "machines", JSON.stringify(st));
  const acc = p.locator('[data-staff-accept="21"]');
  if (await acc.count()) {
    await acc.click(); await p.waitForTimeout(500);
    ok("worker: Accept screen open", await p.locator("[data-accept-confirm]").count() === 1);
    await back(p);
    ok("worker: Back closes Accept, stays in the ERP", await p.locator("[data-accept-confirm]").count() === 0 && p.url() === url && await page(p) === "machines");
  }
  ok("worker: no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
