// Page smoke (2026-11-04, module-folder split gate). LOCAL TEST DATA ONLY.
// For an admin, a Production Head and a department staff user, open EVERY page
// the sidebar shows them (desktop) and check: the page renders (no error
// boundary, the main area has content) and the browser logged no error
// (pageerror or console.error), apart from the expected localStorage-mode boot
// notice. Also opens the Machine Tracker staff layout on a phone.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, waitSignedIn } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const { ok, done } = makeOk();
const b = await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });

// Expected, not app errors: the localStorage-mode boot notice (src/config/env.js),
// and external resources (web fonts) the offline test sandbox cannot reach.
const EXPECTED = [/\[BOOT\] Supabase NOT configured/,
  /Failed to load resource: net::ERR_(TUNNEL_CONNECTION_FAILED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|PROXY_CONNECTION_FAILED)/];

async function open(user, pass, viewport, mobile = false) {
  const ctx = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 200)));
  p.on("console", (m) => { if (m.type() === "error" && !EXPECTED.some((r) => r.test(m.text()))) errs.push("console.error: " + m.text().slice(0, 200)); });
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(500);
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click();
  await waitSignedIn(p);   // fix/scout-bugs-0102 (scout A item 6): the real signed-in signal, not a fixed 1.5 s sleep
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { p, ctx, errs };
}
const broken = (p) => p.evaluate(() => {
  const t = document.body.innerText;
  if (/Something went wrong on this page/.test(t)) return "page error boundary shown";
  if (document.querySelector("[data-safe-boundary]")) return "block error boundary shown: " + document.querySelector("[data-safe-boundary]").getAttribute("data-safe-boundary");
  const main = document.querySelector("main") || document.body;
  return main.innerText.trim().length < 20 ? "page is empty" : "";
});

for (const [user, pass, who] of [["admin", "admin123", "admin"], ["head", "head123", "production head"], ["mech", "mech123", "staff (Mechanical)"]]) {
  const { p, ctx, errs } = await open(user, pass, { width: 1280, height: 900 });
  const labels = await p.locator("aside button.sb-item:visible").allInnerTexts();
  const pages = [...new Set(labels.map((l) => l.split("\n")[0].trim()).filter(Boolean))];
  ok(`${who}: sidebar lists pages`, pages.length > 0, pages.join(" | "));
  for (const label of pages) {
    const before = errs.length;
    await p.locator("aside button.sb-item:visible").filter({ hasText: label }).first().click();
    await p.waitForTimeout(1300);
    const bad = await broken(p);
    ok(`${who}: ${label} renders`, !bad, bad);
    ok(`${who}: ${label} — no browser error`, errs.length === before, errs.slice(before).join(" ; "));
    if (label === "Machine Tracker") await mtCardSweep(p, who, errs);
  }
  await ctx.close();
}

// 2026-12-14 14:39 incident (PR #617, "TrialGroupControls is not defined"): every Active Builds machine
// card crashed into its card-level error boundary on Live. Owner rule 51 (docs/OWNER-RULES.md, 14:40):
// the smoke opens every Machine Tracker card list for each role and proves the cards REALLY render —
// a seed with no cards must not let a crash pass. Admin / head: tap every summary tile (Pending
// Acceptance, On HOLD, On Rack, Active Builds, Ready, Pending Jobs); staff: the working cards.
async function mtCardSweep(p, who, errs) {
  const tiles = await p.locator("[data-summary-card]:visible").evaluateAll((els) => els.map((e) => e.getAttribute("data-summary-card")));
  if (tiles.length === 0) {
    // staff layout: its own working cards. The seed gives the Mechanical staff a working machine; the
    // production head's floor view may legitimately have none (count is logged, the boundary check still runs).
    const cards = await p.locator("[data-staff-actions]").count();
    if (who.startsWith("staff")) ok(`${who}: Machine Tracker shows working machine cards`, cards > 0, `${cards} cards`);
    else console.log(`info  ${who}: Machine Tracker floor view shows ${cards} working machine card(s)`);
    const bad = await broken(p);
    ok(`${who}: every working machine card renders (no error boundary)`, !bad, bad);
    return;
  }
  for (const key of tiles) {
    const before = errs.length;
    const tile = p.locator(`[data-summary-card="${key}"]`).first();
    const value = Number((await tile.locator(".mt-kpi-value, .mtl-nav-n").first().innerText().catch(() => "0")).replace(/[^\d]/g, "")) || 0;
    if (await tile.getAttribute("aria-current") === "page") await tile.click();   // a second tap would clear it: reset first
    await tile.click();
    await p.waitForTimeout(900);
    const bad = await broken(p);
    ok(`${who}: Machine Tracker "${key}" cards render (no error boundary)`, !bad, bad);
    ok(`${who}: Machine Tracker "${key}" — no browser error`, errs.length === before, errs.slice(before).join(" ; "));
    if (key === "dispatched") {   // 2027-01-01 18:54 (owner): the top Dispatched (N) opens a pop-up — it must render, then close (Escape)
      ok(`${who}: Dispatched pop-up opens`, await p.locator("[data-dispatched-dialog]").count() === 1);
      await p.keyboard.press("Escape"); await p.waitForTimeout(300);
      ok(`${who}: Dispatched pop-up closes with Escape`, await p.locator("[data-dispatched-dialog]").count() === 0);
    }
    if (key === "active") {
      const cards = await p.locator(".mt-list-card[data-mt-mid]").count();
      if (who === "admin") ok(`${who}: Active Builds has machines in the seed`, value > 0, `tile shows ${value}`);
      if (value > 0) ok(`${who}: Active Builds machine cards are on screen`, cards > 0, `tile ${value}, cards ${cards}`);
    }
  }
}

// Staff on a phone: the Machine Tracker staff layout renders without errors.
{
  const { p, ctx, errs } = await open("mech", "mech123", { width: 390, height: 844 }, true);
  // fix/scout-bugs-0102 (scout A item 6): wait for the staff card itself (the page's ready signal) instead of a
  // fixed 800 ms — under CPU load the first paint came later and gave a false "page is empty / 0 cards".
  // The assertions below are unchanged: if no card ever appears the check still fails.
  await p.locator("[data-staff-actions]").first().waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  const bad = await broken(p);
  ok("staff phone: landing page renders", !bad, bad);
  const phoneCards = await p.locator("[data-staff-actions]").count();
  ok("staff phone: working machine cards are on screen", phoneCards > 0, `${phoneCards} cards`);
  ok("staff phone: no browser error", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}
await done(b);
