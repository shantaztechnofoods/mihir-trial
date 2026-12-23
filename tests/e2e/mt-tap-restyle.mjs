// 2026-12-23 (MT audit M10) — phone taps over 200 ms at 390 px / 4x CPU. Two root causes,
// both "the whole page is restyled on one tap" (measured with a Chrome trace: ~880 elements,
// 100–190 ms of style recalculation per tap):
//   1. Every sheet / dialog moves the toast lane, and toastLane.js wrote its two CSS variables on
//      <html>; custom properties inherit, so each write restyled the whole page (Accept, Mark jobs
//      done, Called, Trial Certificate…). Now they are written on one CSS rule that matches only the
//      hosts that read them.
//   2. "Issue a BOM" draws the lazy Outward page; with no Suspense boundary of its own, its first
//      draw hid the WHOLE Machine Tracker (display:none), showed it again and replayed the card
//      entrance (.mt-enter). Now a local boundary keeps the wait inside the card.
// Deterministic checks (DOM mutations, not stopwatch times), plus "the lane still places the toast".
// LOCAL TEST DATA ONLY (localStorage-mode build).
import fs from "fs";
import { launch, login, loginAdmin, gotoMachineTracker, settle, makeOk } from "./lib/helpers.mjs";

const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const m = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/); const seed = eval("(" + m[0].replace("const seed = ", "").replace(/;\s*$/, "") + ")");
const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed);

// Records, during one tap: style writes on <html>, and display / class changes on the MT root.
const watch = () => p.evaluate(() => {
  const root = document.querySelector(".mt-premium");
  const rec = { htmlStyle: 0, rootHidden: 0, rootEnter: 0 };
  const mo = new MutationObserver((ms) => { for (const x of ms) {
    if (x.target === document.documentElement && x.attributeName === "style") rec.htmlStyle++;
    if (x.target === root && x.attributeName === "style" && /display:\s*none/.test(root.getAttribute("style") || "")) rec.rootHidden++;
    if (x.target === root && x.attributeName === "class" && root.classList.contains("mt-enter")) rec.rootEnter++;
  } });
  mo.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ["style", "class"] });
  window.__tapWatch = { rec, mo };
});
const stop = () => p.evaluate(() => { window.__tapWatch.mo.disconnect(); return window.__tapWatch.rec; });

// 1. Admin, phone: "Issue a BOM" never hides / replays the page.
// The section remembers open / closed (erp_mt_bom_open): start closed, so the lazy page draws on the tap.
await p.evaluate(() => localStorage.setItem("erp_mt_bom_open", "0")); await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
await loginAdmin(p); await gotoMachineTracker(p);
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 1500); await p.waitForTimeout(1000);
ok("Issue a BOM starts closed", (await p.locator("#mt-bom-section > button").getAttribute("aria-expanded")) === "false");
await watch();
await p.locator("#mt-bom-section > button").click();
await p.locator("#mt-bom-section").getByText("Open BOM").first().waitFor({ timeout: 15000 }).catch(() => {});
await settle(p, 800);
const r1 = await stop();
ok("Issue a BOM: the BOM list is drawn", await p.locator("#mt-bom-section").getByText("Open BOM").count() > 0);
ok("Issue a BOM: the Machine Tracker page is never hidden (no page-level Suspense)", r1.rootHidden === 0, JSON.stringify(r1));
ok("Issue a BOM: the card entrance does not replay (.mt-enter not re-added)", r1.rootEnter === 0, JSON.stringify(r1));
await p.locator("#mt-bom-section > button").click(); await settle(p, 400);   // Hide
await watch();
await p.locator("#mt-bom-section > button").click(); await settle(p, 800);
const r1b = await stop();
ok("Issue a BOM second open: still no page hide", r1b.rootHidden === 0 && r1b.rootEnter === 0, JSON.stringify(r1b));

// 2. Department login, phone: opening the Accept sheet writes nothing on <html>
await p.evaluate(() => { localStorage.removeItem("erp_session"); sessionStorage.clear(); }); await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
await p.setViewportSize({ width: 1200, height: 1000 });
await login(p, "mech", "mech123"); await gotoMachineTracker(p);
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 1500); await p.waitForTimeout(800);
await watch();
await p.locator('[data-staff-accept="21"]').click();
await p.locator("[data-accept-confirm]").waitFor({ timeout: 10000 }).catch(() => {});
await p.waitForTimeout(600);   // the lane re-measures after the next paint
const r2 = await stop();
ok("Accept sheet opens", await p.locator("[data-accept-confirm]").count() === 1);
ok("Accept: no style write on <html> (the toast lane no longer restyles the whole page)", r2.htmlStyle === 0, JSON.stringify(r2));
const lane = await p.evaluate(() => { const st = document.querySelector("style[data-toast-lane]"); return st ? st.sheet.cssRules[0].style.getPropertyValue("--toast-lane-top") : ""; });
ok("…the lane variables are kept on the lane hosts' rule", /\d+px/.test(lane), lane);
// The lane still places a toast host: a .toast-container takes the lane top.
const placed = await p.evaluate(() => {
  const c = document.createElement("div"); c.className = "toast-container"; c.style.cssText = "position:fixed;z-index:9999"; document.body.appendChild(c);
  const top = getComputedStyle(c).top; const want = document.querySelector("style[data-toast-lane]").sheet.cssRules[0].style.getPropertyValue("--toast-lane-next").trim();
  c.remove(); return { top, want };
});
ok("…and a toast host still sits on the lane (top = --toast-lane-next)", placed.want !== "" && placed.top === placed.want, JSON.stringify(placed));
await p.keyboard.press("Escape"); await settle(p, 400);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
