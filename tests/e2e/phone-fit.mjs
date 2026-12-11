// Phone fit guard (2026-12-11, phone audit 01, src/shared/ui/phone-fit.css). LOCAL TEST DATA ONLY.
// Phones 360 / 390 / 430, isMobile + hasTouch, Super Admin. The keyboard is simulated the way the
// audit did it: the viewport 320px shorter (the app uses interactive-widget=resizes-content).
//  1. Keyboard up: Audit Trail "Rows per page" is not under the bottom tab bar when it gets focus.
//  2. Page titles are not cut to "Good mor…": the h1 wraps (two lines) and is not clipped.
//  3. Keyboard up: the Item Master / Order Pipeline header stays short, with every action button kept.
//  4. Header Light/Dark switch is 44x44 on Analytics, AI Assistant, Audit Trail and Role Management.
//  5. Role colour swatches, "turn all on", and Show password are at least 44x44.
//  6. The build badge does not sit on the bottom tab bar.
// Machine Tracker (locked) is not measured here.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const shots = process.env.SHOT_DIR || "/tmp";
const { ok, done } = makeOk();
const b = await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const errs = [];
const KB = 320;   // simulated soft keyboard height

async function open(width, height) {
  const ctx = await b.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(500);
  await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
  await p.getByRole("button", { name: "Sign In" }).click(); await p.waitForTimeout(1500);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { p, ctx };
}
const goto = async (p, label) => {
  await p.locator('[aria-label="All pages"]').click(); await p.waitForTimeout(400);
  await p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first().click(); await p.waitForTimeout(900);
};
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const box = (loc) => loc.boundingBox();
const big = (bb) => !!bb && bb.width >= 43.5 && bb.height >= 43.5;

for (const [w, h] of [[360, 780], [390, 844], [430, 932]]) {
  const { p, ctx } = await open(w, h);

  // ── 2 · titles wrap instead of "…" ──
  for (const label of ["Dashboard", "Item Master", "Inward", "Pending Stock", "Order Pipeline", "Vendors", "History . Reports", "Audit Trail", "Settings", "User Management", "Role Management"]) {
    await goto(p, label);
    const t = await p.evaluate(() => {
      const h1 = document.querySelector("main .page-header h1"); if (!h1) return null;
      const sub = h1.nextElementSibling;
      return { clipped: h1.scrollWidth > h1.clientWidth + 1 || h1.scrollHeight > h1.clientHeight + 1, sw: h1.scrollWidth, cw: h1.clientWidth,
               subWraps: !sub || getComputedStyle(sub).whiteSpace !== "nowrap" };
    });
    ok(`${w}: ${label} — page title is not cut off`, t && !t.clipped, JSON.stringify(t));
    ok(`${w}: ${label} — subtitle may wrap to a second line`, t && t.subWraps);
    ok(`${w}: ${label} — no sideways scroll`, await noSideScroll(p));
  }

  // ── 6 · build badge is not on the tab bar ──
  const bad = await p.evaluate(() => {
    const e = document.getElementById("erp-build-badge"), t = document.querySelector(".mobile-tabbar");
    if (!e || !t || getComputedStyle(e).display === "none") return "n/a";
    const a = e.getBoundingClientRect(), c = t.getBoundingClientRect();
    return a.bottom > c.top && a.top < c.bottom ? `badge ${Math.round(a.top)}-${Math.round(a.bottom)} on tab bar ${Math.round(c.top)}` : "ok";
  });
  ok(`${w}: build badge does not sit on the bottom tab bar`, bad === "ok" || bad === "n/a", bad);

  // ── 4 · theme switch 44x44 ──
  for (const label of ["Analytics", "AI Assistant", "Audit Trail", "Role Management", "Item Master"]) {
    await goto(p, label);
    const s = await box(p.locator("main .page-header .theme-switch button[aria-checked='true']:visible").first());
    ok(`${w}: ${label} — header Light/Dark switch is at least 44x44`, big(s), JSON.stringify(s));
  }

  // ── 1 · keyboard up: Audit Trail "Rows per page" is not under the tab bar ──
  await goto(p, "Audit Trail");
  await p.setViewportSize({ width: w, height: h - KB }); await p.waitForTimeout(400);
  const sel = p.getByLabel("Rows per page");
  await sel.focus(); await p.waitForTimeout(400);
  const kb = await sel.evaluate((el) => {
    const r = el.getBoundingClientRect(), bar = document.querySelector(".mobile-tabbar");
    const top = bar ? bar.getBoundingClientRect().top : innerHeight;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), barTop: Math.round(top), vh: innerHeight, self: !!hit && (hit === el || el.contains(hit)), hit: hit && (hit.getAttribute("aria-label") || hit.textContent || hit.tagName).slice(0, 30) };
  });
  ok(`${w}: keyboard up — Audit Trail "Rows per page" is above the tab bar`, kb.bottom <= kb.barTop + 1 && kb.self, JSON.stringify(kb));
  await p.screenshot({ path: `${shots}/phone-fit-audit-kb-${w}.png` });
  await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(300);

  // ── 3 · keyboard up: short header, every action kept ──
  for (const label of ["Item Master", "Order Pipeline"]) {
    await goto(p, label);
    const acts = () => p.evaluate(() => [...document.querySelectorAll("main .page-header .page-header-actions button, main .page-header .page-header-actions a")]
      .filter((e) => getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden").map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim()).join("|"));
    const full = await acts();
    await p.setViewportSize({ width: w, height: h - KB }); await p.waitForTimeout(400);
    const hh = await p.evaluate(() => Math.round(document.querySelector("main .page-header").getBoundingClientRect().height));
    ok(`${w}: keyboard up — ${label} header is at most 132px (${hh}px of ${h - KB})`, hh <= 132);
    ok(`${w}: keyboard up — ${label} keeps every header button`, (await acts()) === full, full);
    ok(`${w}: keyboard up — ${label} no sideways page scroll`, await noSideScroll(p));
    await p.screenshot({ path: `${shots}/phone-fit-header-kb-${label.replace(/\s/g, "")}-${w}.png` });
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(300);
  }

  // ── 5 · Role Management: colour swatches and "turn all on" ──
  await goto(p, "Role Management");
  await p.locator("button:visible", { hasText: /New Role/ }).first().click(); await p.waitForTimeout(600);
  const sw = await p.locator('[role="dialog"] button[aria-label^="Colour "]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  ok(`${w}: New Role — every colour swatch is at least 44x44`, sw.length > 0 && sw.every(([a, c]) => a >= 44 && c >= 44), JSON.stringify(sw));
  const all = await p.locator('[role="dialog"] button[aria-label$=": turn all on"]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }).filter(([a, c]) => a && c));
  ok(`${w}: New Role — every "turn all on" button is at least 44x44`, all.length > 0 && all.every(([a, c]) => a >= 44 && c >= 44), JSON.stringify(all.slice(0, 3)));
  ok(`${w}: New Role — no sideways scroll`, await noSideScroll(p));
  await p.screenshot({ path: `${shots}/phone-fit-new-role-${w}.png` });
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  if (await p.locator('[role="dialog"][aria-label="New role"]').count()) { await p.locator('[role="dialog"] button[aria-label="Close"]').first().click(); await p.waitForTimeout(300); }

  // ── 5 · User Management: Show password ──
  await goto(p, "User Management");
  await p.locator("button:visible", { hasText: /Add User/ }).first().click(); await p.waitForTimeout(600);
  const eye = await box(p.locator('button[aria-label="Show password"]:visible').first());
  ok(`${w}: Add User — Show password is at least 44x44`, big(eye), JSON.stringify(eye));
  await ctx.close();
}
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
