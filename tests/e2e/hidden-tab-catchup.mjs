// 2026-12-17 (owner 16:45 / 18:22, scale to 200 users, phase 1) — NEVER-AGAIN guard:
// a tab hidden for 2+ minutes leaves the live channel, and when it is visible again it
// rejoins and still shows a change another user made meanwhile.
//
// LOCAL TEST DATA ONLY (localStorage-mode build). Two tabs of one browser context share
// localStorage; the `storage` event is the local-mode stand-in for Supabase realtime and
// follows the same hidden-tab rule (src/app/App.jsx, src/realtime/scale.js). The 2 minutes
// are simulated with the test seam window.__erpRealtimeSim = { hideAfterMs } and the tab's
// visibility is faked (document.visibilityState + a visibilitychange event).
//
// Fails on the old code: no seam log ("paused" never appears) and the hidden tab kept
// applying the other tab's write at once.
// Widths 390 / 1366 / 1920 × Super Admin (Vendors page) and Mechanical staff (Machine Tracker).
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle, login } from "./lib/helpers.mjs";

const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const m = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/);
const seedSrc = m[0].replace("const seed = ", "").replace(/;\s*$/, "");
const HIDE_MS = 400;

const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));

const initSeam = (hideAfterMs) => {
  window.__erpRealtimeSim = { hideAfterMs, log: [] };
  let vis = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => vis });
  Object.defineProperty(document, "hidden", { configurable: true, get: () => vis === "hidden" });
  window.__setVis = (v) => { vis = v; document.dispatchEvent(new Event("visibilitychange")); };
};
const log = (p) => p.evaluate(() => (window.__erpRealtimeSim?.log || []).map((e) => e.state + (e.why ? `:${e.why}` : "")));
const hide = (p) => p.evaluate(() => window.__setVis("hidden"));
const show = (p) => p.evaluate(() => window.__setVis("visible"));
const body = (p) => p.locator("body").innerText().catch(() => "");

async function openPair(width, height) {
  const ctx = await b.newContext({ viewport: { width, height } });
  await ctx.addInitScript(initSeam, HIDE_MS);
  const A = await ctx.newPage(); const errs = [];
  A.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await A.goto(BASE, { waitUntil: "networkidle" });
  await A.evaluate(`(${seedSrc})();`);
  await A.reload({ waitUntil: "networkidle" });
  await A.locator("#login-username").waitFor({ timeout: 15000 });
  await A.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { ctx, A, errs };
}
async function openB(ctx, errs) {
  const B = await ctx.newPage();
  B.on("pageerror", (e) => errs.push("B: " + String(e).slice(0, 200)));
  await B.goto(BASE, { waitUntil: "networkidle" }); await settle(B, 800);
  await B.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return B;
}
const addVendor = (B, name) => B.evaluate((name) => {
  const v = JSON.parse(localStorage.getItem("erp_vendors") || "[]");
  v.push({ id: Date.now(), name, status: "preferred", contact: "", phone: "", email: "", gst: "", address: "", city: "", notes: "", archived: false });
  localStorage.setItem("erp_vendors", JSON.stringify(v));
}, name);
async function holdFromB(B, reason) {
  await B.locator('[data-staff-hold="1"]').first().click(); await settle(B, 600);
  await B.locator("[data-hold-reason]").fill(reason);
  await B.locator("[data-hold-confirm]").click(); await settle(B, 900);
}
async function releaseFromB(B, reason) {
  await B.locator('[data-staff-release-hold="1"]').first().click(); await settle(B, 600);
  await B.locator("[data-hold-reason]").fill(reason);
  await B.locator("[data-hold-confirm]").click(); await settle(B, 900);
}
const gotoMachineTracker = async (p) => { await p.locator("aside button.sb-item, button, a").filter({ hasText: /^Machine Tracker/ }).first().dispatchEvent("click"); await settle(p, 1200); };
const holdBadge = async (A) => (await A.locator('[data-staff-hold-badge="1"]').first().innerText().catch(() => ""));

for (const [w, h] of [[390, 844], [1366, 768], [1920, 1080]]) {
  // ── Super Admin on Vendors ──────────────────────────────────────────────
  {
    const tag = `${w} admin`;
    const { ctx, A, errs } = await openPair(w, h);
    await login(A, "admin", "admin123");
    const B = await openB(ctx, errs);
    // Open Vendors from the sidebar (on a phone the sidebar is off-screen: a DOM click, test setup only).
    const openVendors = async () => {
      await A.locator("aside button.sb-item").filter({ hasText: /^Vendors/ }).first().dispatchEvent("click"); await settle(A, 900);
    };
    await openVendors();
    // a short hide (< the pause time) changes nothing
    await hide(A); await A.waitForTimeout(HIDE_MS / 4); await show(A); await A.waitForTimeout(HIDE_MS * 2);
    ok(`${tag}: a short hide does not leave the channel`, !(await log(A)).includes("paused"), (await log(A)).join(","));
    // hidden past the pause time → leaves
    await hide(A); await A.waitForTimeout(HIDE_MS * 2);
    ok(`${tag}: hidden 2+ min (simulated) → left the live channel`, (await log(A)).filter((x) => x === "paused").length === 1, (await log(A)).join(","));
    await addVendor(B, `Hidden Tab Vendor ${w}`);
    await A.waitForTimeout(500);
    ok(`${tag}: while left, the other tab's change is not pushed in`, !(await body(A)).includes(`Hidden Tab Vendor ${w}`));
    await show(A); await settle(A, 1200);
    ok(`${tag}: visible again → rejoined once and caught up`, JSON.stringify((await log(A)).slice(-3)) === JSON.stringify(["paused", "live", "catch-up:rejoined"]), (await log(A)).join(","));
    ok(`${tag}: the change made meanwhile shows after coming back`, (await body(A)).includes(`Hidden Tab Vendor ${w}`));
    // live again: the next change arrives at once (one listener, not two, not zero)
    await addVendor(B, `Live Again Vendor ${w}`); await A.waitForTimeout(700);
    ok(`${tag}: live again — next change arrives without hiding`, (await body(A)).includes(`Live Again Vendor ${w}`));
    // second cycle: balanced, no duplicate rejoin
    await hide(A); await A.waitForTimeout(HIDE_MS * 2); await addVendor(B, `Second Cycle Vendor ${w}`); await show(A); await settle(A, 1200);
    const l = await log(A);
    ok(`${tag}: second cycle balanced (2 leaves, 2 rejoins, 2 catch-ups)`, l.filter((x) => x === "paused").length === 2 && l.filter((x) => x === "live").length === 2 && l.filter((x) => x === "catch-up:rejoined").length === 2, l.join(","));
    ok(`${tag}: second change shows`, (await body(A)).includes(`Second Cycle Vendor ${w}`));
    ok(`${tag}: no horizontal scroll`, await A.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
  // ── Mechanical staff on Machine Tracker ─────────────────────────────────
  {
    const tag = `${w} staff`;
    const { ctx, A, errs } = await openPair(w, h);
    await login(A, "mech", "mech123"); await gotoMachineTracker(A);
    const B = await openB(ctx, errs); await gotoMachineTracker(B);
    await A.locator('[data-staff-finish="1"]').first().waitFor({ timeout: 15000 }).catch(() => {});
    await B.locator('[data-staff-hold="1"]').first().waitFor({ timeout: 15000 }).catch(() => {});
    ok(`${tag}: both tabs show machine 1`, (await A.locator('[data-staff-finish="1"]').count()) >= 1 && (await B.locator('[data-staff-hold="1"]').count()) >= 1);
    await hide(A); await A.waitForTimeout(HIDE_MS * 2);
    ok(`${tag}: hidden 2+ min (simulated) → left the live channel`, (await log(A)).includes("paused"), (await log(A)).join(","));
    await holdFromB(B, "Hidden tab check");
    await A.waitForTimeout(500);
    ok(`${tag}: while left, the hold is not pushed in`, !/ON HOLD/.test(await holdBadge(A)));
    await show(A); await settle(A, 1500);
    ok(`${tag}: visible again → rejoined and caught up`, JSON.stringify((await log(A)).slice(-3)) === JSON.stringify(["paused", "live", "catch-up:rejoined"]), (await log(A)).join(","));
    ok(`${tag}: the hold made meanwhile shows after coming back`, /ON HOLD · Hidden tab check/.test(await holdBadge(A)), await holdBadge(A));
    await releaseFromB(B, "Hidden tab done"); await A.waitForTimeout(900);
    ok(`${tag}: live again — the release arrives at once`, !/ON HOLD/.test(await holdBadge(A)) && (await A.locator('[data-staff-finish="1"]').count()) >= 1);
    ok(`${tag}: no horizontal scroll`, await A.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
await done(b);
