// Shared helpers for tests/e2e/*.mjs (the folder `lib` is not run as a test).
// Usage:  import { launch, seedBase, loginAdmin, gotoMachineTracker, makeOk } from "./lib/helpers.mjs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
export const BASE = process.env.E2E_BASE || "http://localhost:5183/";
export const makeOk = () => { const results = []; const ok = (name, cond, note = "") => { results.push([!!cond, name]); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${note ? "  — " + note : ""}`); };
  const done = async (b) => { const failed = results.filter(([x]) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); await b.close(); process.exit(failed ? 1 : 0); }; return { ok, done, results }; };
// Every browser a suite opens is closed even when the suite crashes (a failed
// click throws at top level) or is killed by ship.sh's timeout — no orphan
// chromium left eating the shared CPUs. Call track(b) for browsers you launch yourself.
const browsers = new Set();
export const track = (b) => { browsers.add(b); return b; };
const closeAll = () => Promise.allSettled([...browsers].map((b) => b.close()));
let crashing = false;
const crash = async (e) => { if (crashing) return; crashing = true; console.error(e); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(1); };
process.on("uncaughtException", crash); process.on("unhandledRejection", crash);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, async () => { await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(1); });
// Wait for the page to go quiet (no DOM change for `quiet` ms) instead of a
// fixed sleep; never waits longer than `max` (the old fixed sleep), so it is
// only ever faster. Use after an action whose result renders in place.
export const settle = (p, max = 1200, quiet = 250) => p.evaluate(([max, quiet]) => new Promise((res) => {
  const t0 = performance.now(); let last = t0;
  const mo = new MutationObserver(() => { last = performance.now(); });
  mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const tick = () => { const n = performance.now(); if (n - last >= quiet || n - t0 >= max) { mo.disconnect(); res(); } else setTimeout(tick, 40); };
  setTimeout(tick, 40);
}), [max, quiet]).catch(() => {});
// Browser + page (local storage mode), seeded with `seedFn` (runs inside the page), logged-out at the start.
export async function launch(seedFn, viewport = { width: 1200, height: 1000 }) {
  const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
  const ctx = await b.newContext({ viewport }); const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seedFn || seedBase); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username, nav, main").first().waitFor({ timeout: 15000 }).catch(() => {}); await settle(p, 600);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { b, p, errs };
}
// 2026-12-23 — launch() with the browser clock pinned to `now` BEFORE the seed runs, so every
// Date.now()-relative seed ("30 h ago") is relative to that fixed instant. For suites whose
// "late" expectation must not depend on the real weekday (Tuesday weekly off pauses timers).
export async function launchAt(seedFn, viewport = { width: 1200, height: 1000 }, now) {
  const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
  const ctx = await b.newContext({ viewport }); const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.clock.install({ time: now });
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seedFn || seedBase); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username, nav, main").first().waitFor({ timeout: 15000 }).catch(() => {}); await settle(p, 600);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { b, p, errs };
}
// After "Sign In": wait for the real outcome — the login form is gone (signed in)
// or the error box shows — then for the app to finish rendering. Was a fixed 1.5 s.
export const waitSignedIn = async (p) => {
  await Promise.race([
    p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }),
    p.locator("form [role=alert]").waitFor({ state: "visible", timeout: 15000 }),
  ]).catch(() => {});
  await settle(p, 1500);
};
// Minimal seed: super admin only (admin / admin123). Add your own localStorage keys after calling this in your seed.
export const seedBase = () => { const pwd = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }])); };
export const login = async (p, u, pass) => { await p.locator("#login-username").fill(u); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await waitSignedIn(p); };
export const loginAdmin = (p) => login(p, "admin", "admin123");
export const gotoMachineTracker = async (p) => { await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click(); await settle(p, 1200); };
// Wait until an element has stopped moving (same rect for `frames` animation frames in a row:
// scroll, entrance animation and layout shifts are over), then return its bounding box.
// Use before pointer/touch input at coordinates, instead of a fixed sleep after scrollIntoView.
export const stableBox = async (loc, max = 3000, frames = 3) => {
  await loc.evaluate((el, [max, frames]) => new Promise((res) => {
    const t0 = performance.now(); let last = "", same = 0;
    const tick = () => {
      const r = el.getBoundingClientRect(); const k = [r.x, r.y, r.width, r.height].map((v) => v.toFixed(1)).join();
      same = k === last ? same + 1 : 0; last = k;
      if (same >= frames || performance.now() - t0 >= max) res(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), [max, frames]).catch(() => {});
  return loc.boundingBox();
};
export const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
// 2026-12-14 (owner 11:57) — Part received needs "Received by" (pre-filled with the login's name) and
// a signature. Draws a stroke on the receive dialog's pad and saves it. Call after the qty / tick / serials.
export const signReceipt = async (p) => {
  const canvas = p.locator("[data-receive-signature] canvas").first();
  if (!(await canvas.count())) return false;
  await canvas.scrollIntoViewIfNeeded().catch(() => {});
  const box = await stableBox(canvas);
  await p.mouse.move(box.x + 30, box.y + box.height / 2); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(box.x + 30 + i * (box.width - 60) / 8, box.y + box.height / 2 + (i % 2 ? -18 : 18));
  await p.mouse.up();
  await p.locator("[data-receive-signature]").getByRole("button", { name: "Save Signature" }).click();
  await p.locator("[data-receive-signed]").waitFor({ timeout: 3000 }).catch(() => {});
  return (await p.locator("[data-receive-signed]").count()) > 0;
};
// 2026-12-15 (MT-03) helper. Since 2026-12-16 00:08 (owner) every card action is visible again (no "⋯ More"),
// so this simply returns the locator once it is visible; the More-opening branch is a no-op kept for safety.
export async function revealInMore(p, target) {
  const l = typeof target === "string" ? p.locator(target).first() : target;
  if (await l.isVisible().catch(() => false)) return l;
  await l.evaluate((el) => { const t = el.closest("[data-card-more]")?.querySelector("[data-card-more-toggle]"); if (t && t.getAttribute("aria-expanded") !== "true") t.click(); }).catch(() => {});
  await l.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  return l;
}
// 2026-12-25 (app-like feel): page switches now add same-document history entries (pushState), which
// Playwright also reports as "framenavigated". A RELOAD / real navigation is a navigation request for
// the main frame — count and wait for those instead.
export const isDocNav = (p) => (r) => r.isNavigationRequest() && r.frame() === p.mainFrame();
export const onDocNav = (p, fn) => p.on("request", (r) => { if (isDocNav(p)(r)) fn(r); });
export const waitDocNav = async (p, timeout) => { await p.waitForEvent("request", { predicate: isDocNav(p), timeout }); await p.waitForLoadState("domcontentloaded").catch(() => {}); };
