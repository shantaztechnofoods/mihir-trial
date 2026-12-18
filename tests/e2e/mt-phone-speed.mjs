// tests/e2e/mt-phone-speed.mjs — Machine Tracker phone speed (owner 2026-12-18 11:04 IST:
// "ये 4 काम आपको शुरू तो करना है"; speed and plumbing only). LOCAL TEST DATA ONLY.
// Render-count guard (deterministic, not timing-noisy): a React DevTools-style commit hook counts the
// components each commit rendered (React calls __REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot in
// production builds too). Fails on the old code (main before PR "perf/mt-phone-speed"):
//   1. MT opens with 24 cards mounted → now ≤ 8 (more load as the list nears the screen; search,
//      the "Machines (N)" chip and scrolling still reach every machine);
//   2. opening a sheet (Put on hold / Finish → / Accept into) redrew the whole board (~1,170
//      components) → now only the sheet (≤ SHEET_MAX components in the 2.5 s after the tap);
//   3. Confirm on Put ON HOLD painted nothing until the save was done → now a frame with
//      "Saving…" is painted first; the saved hold is the same (holdActive + the chip as reason);
//   4. the 60 s clock redrew every card in ONE commit → now no single commit of the minute tick
//      renders more than TICK_COMMIT_MAX components (each card ticks on its own, a few per task).
// Data: go-live seed + ~30 machines (same as inp-guard). 390 phone (admin) and 1366 laptop (admin).
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle } from "./lib/helpers.mjs";

const SHEET_MAX = Number(process.env.MT_SHEET_MAX || 250);
const TICK_COMMIT_MAX = Number(process.env.MT_TICK_COMMIT_MAX || 900);
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const inpSrc = fs.readFileSync(new URL("./inp-guard.mjs", import.meta.url), "utf8");
const bulkSrc = inpSrc.match(/const bulk = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const bulk = ", "").replace(/;\s*$/, "");

// Runs before the app: counts rendered components per React commit; remembers 60 s intervals.
const hook = () => {
  window.__commits = []; window.__minute = [];
  const si = window.setInterval;
  window.setInterval = function (f, ms, ...a) { if (ms === 60000 && typeof f === "function") window.__minute.push(f); return si.call(this, f, ms, ...a); };
  const COMP = new Set([0, 1, 11, 14, 15]);   // function, class, forwardRef, memo, simple memo
  const count = (root) => {
    let n = 0; const stack = [root.current];
    while (stack.length) {
      const f = stack.pop(); const alt = f.alternate;
      const rendered = COMP.has(f.tag) && (!alt || (f.flags & 1));   // mounted, or PerformedWork in this commit
      if (rendered) n++;
      if (alt && f.child === alt.child && !rendered) { if (f.sibling) stack.push(f.sibling); continue; }   // subtree bailed out
      if (f.child) stack.push(f.child);
      if (f.sibling) stack.push(f.sibling);
    }
    return n;
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false,
    inject() { return 1; }, checkDCE() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {},
    onCommitFiberRoot(_id, root) { try { window.__commits.push({ t: performance.now(), n: count(root) }); } catch { window.__commits.push({ t: performance.now(), n: -1 }); } } };
};

const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));

async function session(viewport, mobile) {
  const ctx = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  await ctx.addInitScript(hook);
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.evaluate(`(${bulkSrc})()`); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 20000 }); await settle(p, 2500, 400);
  if (mobile) { await p.locator("[data-nav-more]").first().click(); await p.waitForTimeout(400); }
  await p.locator("aside button.sb-item").filter({ hasText: "Machine Tracker" }).first().click();
  await p.locator(".mt-card").first().waitFor({ timeout: 20000 }); await settle(p, 3000, 500);
  return { ctx, p, errs };
}
const now = (p) => p.evaluate(() => performance.now());
const commitsSince = (p, t0) => p.evaluate((t0) => window.__commits.filter((c) => c.t >= t0 - 1).map((c) => c.n), t0);
const card = (p, re) => p.locator(".mt-card button").filter({ hasText: re }).first();
const total = (a) => a.reduce((x, y) => x + y, 0);

async function sheetOpens(p, tag) {
  for (const [name, re, dlg] of [["Put on hold", /Put on hold$/, "[data-hold-modal]"], ["Finish →", /^Finish → /, "[role=dialog]"], ["Accept into", /^Accept into /, "[role=dialog]"]]) {
    const btn = card(p, re);
    await btn.scrollIntoViewIfNeeded(); await settle(p, 2500, 500);   // let a scroll-triggered card batch finish first
    const t0 = await now(p); await btn.click();
    await p.locator(dlg).first().waitFor({ state: "visible", timeout: 15000 }); await p.waitForTimeout(2500);
    const c = await commitsSince(p, t0);
    ok(`${tag}: opening "${name}" renders only the sheet, not the board (${total(c)} components ≤ ${SHEET_MAX}; commits ${c.join("/")})`, total(c) <= SHEET_MAX);
    await p.keyboard.press("Escape"); await p.locator(dlg).first().waitFor({ state: "detached", timeout: 5000 }).catch(() => {}); await settle(p, 2500, 500);
  }
}

// ── Phone 390 ────────────────────────────────────────────────────────────
{
  const { ctx, p, errs } = await session({ width: 390, height: 844 }, true);
  const machines = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_machines")).filter((m) => m.status !== "completed" && m.stage !== "BOM Issued").length);
  const first = await p.locator(".mt-card[data-mt-mid]").count();
  ok(`390: Machine Tracker opens with at most 8 cards mounted (${first}; was 24)`, first > 0 && first <= 8);
  const more = Number(await p.locator("[data-more-rows]").first().getAttribute("data-more-rows").catch(() => "0"));
  ok(`390: the rest are waiting below, not lost (${first} shown + ${more} more ≥ 20)`, first + more >= 20, `machines ${machines}`);
  const chip = await p.locator("[data-mt-jump-machines]").first().getAttribute("data-mt-jump-machines").catch(() => null);
  ok(`390: the "Machines (N)" chip still counts every machine in the list (${chip} = ${first + more})`, chip === null || Number(chip) === first + more, String(chip));
  // search finds a machine that is not mounted yet
  const lastSerial = await p.evaluate(() => { const ms = JSON.parse(localStorage.getItem("erp_machines")); return ms[ms.length - 1].serialNo; });
  const mountedBefore = await p.locator(".mt-card").filter({ hasText: lastSerial }).count();
  const box = p.locator('input[aria-label="Search machine or serial number"]').first();
  await box.fill(lastSerial); await settle(p, 2500, 400);
  const found = await p.locator(".mt-card").filter({ hasText: lastSerial }).count();
  ok(`390: search finds ${lastSerial} even when it was not mounted (${mountedBefore} → ${found})`, found >= 1);
  await box.fill(""); await settle(p, 2500, 400);
  // scrolling to the end mounts every card
  for (let k = 0; k < 10 && (await p.locator("[data-more-rows]").count()); k++) {
    await p.evaluate(() => { const el = document.querySelector("[data-more-rows]"); if (el) el.scrollIntoView({ block: "end" }); });
    await settle(p, 2000, 400);
  }
  const all = await p.locator(".mt-card[data-mt-mid]").count();
  ok(`390: scrolling down reaches every card (${all} = ${first + more})`, all === first + more);
  await p.evaluate(() => document.querySelector(".mt-premium")?.scrollTo(0, 0)); await settle(p, 1500, 400);

  await sheetOpens(p, "390");

  // Confirm on Put ON HOLD: a frame with "Saving…" is painted before the sheet closes; same data saved.
  const btn = card(p, /Put on hold$/);
  await btn.scrollIntoViewIfNeeded(); await settle(p, 2000, 400);
  const mid = await btn.evaluate((el) => el.closest("[data-mt-mid]")?.getAttribute("data-mt-mid"));
  await btn.click(); await p.locator("[data-hold-modal]").waitFor();
  const chipText = await p.locator("[data-hold-chip]").first().getAttribute("data-hold-chip");
  await p.locator("[data-hold-chip]").first().click(); await settle(p, 1000, 300);
  await p.evaluate(() => { window.__frames = []; const f = () => { const el = document.querySelector("[data-hold-confirm]"); window.__frames.push(el ? el.textContent.trim() : "(closed)"); if (window.__frames.length < 400 && el) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await p.locator("[data-hold-confirm]").click();
  await p.locator("[data-hold-modal]").waitFor({ state: "detached", timeout: 15000 });
  const frames = await p.evaluate(() => [...new Set(window.__frames)]);
  ok(`390: Confirm paints "Saving…" before the save finishes (frames: ${frames.join(" → ")})`, frames.some((t) => /Saving/.test(t)));
  const saved = await p.evaluate((mid) => JSON.parse(localStorage.getItem("erp_machines")).find((m) => String(m.id) === String(mid)), mid);
  ok(`390: the hold is saved exactly as before (holdActive, reason starts with "${chipText}")`, saved && saved.holdActive === true && String(saved.holdReason || "").startsWith(chipText), JSON.stringify({ a: saved?.holdActive, r: saved?.holdReason }));
  await settle(p, 3000, 500);

  // The 60 s clock: no single commit redraws every card.
  const t0 = await now(p);
  const n = await p.evaluate(() => { window.__minute.forEach((f) => { try { f(); } catch { /* a cleared interval */ } }); return window.__minute.length; });
  await p.waitForTimeout(3000);
  const c = await commitsSince(p, t0);
  ok(`390: the minute tick never redraws the whole board in one commit (largest ${Math.max(0, ...c)} ≤ ${TICK_COMMIT_MAX}; ${c.length} commits, ${n} timers; commits ${c.join("/")})`, Math.max(0, ...c) <= TICK_COMMIT_MAX);
  const timers = await p.locator(".mt-card-timer").count();
  ok(`390: card timers still show after the tick (${timers})`, timers > 0);
  ok("390: no browser errors", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}

// ── Laptop 1366 ──────────────────────────────────────────────────────────
{
  const { ctx, p, errs } = await session({ width: 1366, height: 900 }, false);
  await sheetOpens(p, "1366");
  ok("1366: no browser errors", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}
await done(b);
