// 2026-12-07 (fix/ux) — UX audit finding 01 (Critical). Opening a page whose code
// is not downloaded yet, while the internet is down, used to reload the whole ERP
// into Chrome's "No internet" page. Now the app stays, shows an in-app
// "No internet — Try again" card, and the page loads when the connection is back.
// User Management / Audit Trail are never prefetched (admin pages load on first
// open), so they are the reliable "not loaded yet" pages.
// LOCAL TEST DATA ONLY (localStorage mode build, see tests/e2e/lib/helpers.mjs).
import fs from "fs";
import { launch, loginAdmin, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const m = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/); const seed = eval("(" + m[0].replace("const seed = ", "").replace(/;\s*$/, "") + ")");
const SHOTS = process.env.SHOT_DIR || new URL("../screenshots/", import.meta.url).pathname;
const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed);
const ctx = p.context();
const navTo = async (label) => {
  await p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first().click();
  await settle(p, 1500);
};
const appAlive = async () => !/^chrome-error:/.test(p.url()) && (await p.locator("aside").count()) > 0;
let navigations = 0;
// Diagnostic trail (printed only when step 3 fails), so a CI-only failure shows what happened.
const T0 = Date.now(); const trail = []; const note = (...a) => { trail.push(`[${Date.now() - T0}ms] ${a.join(" ")}`); if (trail.length > 120) trail.shift(); };
p.on("framenavigated", (f) => { if (f === p.mainFrame()) { navigations++; note("NAV", f.url()); } });
p.on("requestfailed", (r) => note("REQFAIL", r.url().replace(/^https?:\/\/[^/]+/, ""), r.failure()?.errorText || ""));
p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") note("CONSOLE", m.type(), m.text().slice(0, 200)); });
p.on("pageerror", (e) => note("PAGEERROR", String(e).slice(0, 300)));
p.on("crash", () => note("PAGE CRASHED"));
const dumpTrail = async (why) => {
  console.log(`--- diagnostic trail (${why}) ---`);
  console.log(`url=${p.url()} navigations=${navigations} aside=${await p.locator("aside").count().catch(() => "?")} card=${await p.locator("[data-offline-page]").count().catch(() => "?")}`);
  console.log(`body: ${(await p.locator("body").innerText({ timeout: 2000 }).catch(() => "?")).slice(0, 300).replace(/\n/g, " | ")}`);
  for (const t of trail) console.log(t);
  console.log("--- end trail ---");
};

// 2026-12-16 (fix/offline-page-load-dep-race) — the CI flake ("raced=111 remembered=0",
// "back online: User Management loads" failing on unrelated PRs). The suite went offline
// while the background page prefetch was still running on a slow runner, so the shared
// chunks User Management imports (e.g. adminApi) were not loaded yet. After "online" the
// race below could then abort one of THOSE instead of the page chunk; the CI Chromium
// remembers a failed module for the life of the page and the fresh-URL retry only renews
// the page chunk itself, so every retry failed and lazyImport fell back to its one reload
// (the trail showed NAV at ~22 s). On a fast machine the prefetch had always finished.
// Now: before the Wi-Fi drops, wait until the app's asset traffic is idle (the prefetch is
// done), as on a phone that has been open a while — the step the suite meant to test.
const ASSET_IDLE_MS = 1500, ASSET_IDLE_MAX_MS = 30000;
let assetsPending = 0, lastAssetAt = Date.now();
const isAsset = (r) => /\/assets\//.test(r.url());
p.on("request", (r) => { if (isAsset(r)) { assetsPending++; lastAssetAt = Date.now(); } });
for (const ev of ["requestfinished", "requestfailed"]) p.on(ev, (r) => { if (isAsset(r)) { assetsPending = Math.max(0, assetsPending - 1); lastAssetAt = Date.now(); } });
const waitAssetsIdle = async () => {
  const t0 = Date.now();
  while (Date.now() - t0 < ASSET_IDLE_MAX_MS && (assetsPending > 0 || Date.now() - lastAssetAt < ASSET_IDLE_MS)) await p.waitForTimeout(100);
  return assetsPending === 0 && Date.now() - lastAssetAt >= ASSET_IDLE_MS;
};

await loginAdmin(p);
await p.locator("aside button.sb-item").first().waitFor({ timeout: 15000 }).catch(() => {});
ok("signed in (sidebar visible)", await p.locator("aside button.sb-item").count() > 0);
ok("background prefetch finished before the Wi-Fi drops (asset traffic idle)", await waitAssetsIdle(), `pending=${assetsPending}`);
navigations = 0;

// ── 1. Internet drops; the app waits a while (background prefetch runs) ──
await ctx.setOffline(true); await p.waitForTimeout(3000);
ok("offline banner shows", (await p.locator("[data-offline-banner]").getAttribute("data-offline-banner", { timeout: 3000 }).catch(() => null)) === "offline");
ok("idle offline: no reload, the ERP is still on screen", navigations === 0 && await appAlive(), p.url());

// Files that fail while a page is opened offline. The CI Chromium (like older
// Safari / Firefox) REMEMBERS a failed dynamic import: import() of the same URL
// fails again with no request until a reload. The route in step 3 recreates that
// on every browser: these exact URLs keep failing; only a fresh ?erp_retry= URL loads.
const remembered = new Set(); let watchFails = false;
const plain = (u) => u.split(/[?#]/)[0];
p.on("requestfailed", (r) => { if (watchFails && /\/assets\//.test(r.url())) remembered.add(plain(r.url())); });

// ── 2. Open a page that is not loaded yet ──
watchFails = true;
await navTo("User Management");
const card = p.locator("[data-offline-page]");
await card.waitFor({ timeout: 8000 }).catch(() => {});
ok("no reload into the browser error page", navigations === 0 && await appAlive(), p.url());
ok("in-app 'No internet' card shows", await card.count() === 1 && /No internet/.test(await card.innerText()));
ok("card says the page opens when the connection is back", /This page will open when the connection is back\./.test(await card.innerText()));
const retry = p.locator("[data-offline-retry]");
const rb = await retry.boundingBox();
ok("Try again button is visible and ≥ 44px tall", rb && rb.height >= 43.5 && /Try again/.test(await retry.innerText()), JSON.stringify(rb));
ok("sidebar and offline banner are still there", await p.locator("aside").count() > 0 && await p.locator("[data-offline-banner='offline']").count() === 1);
await p.screenshot({ path: SHOTS + "offline-page-load-card-1200.png" });

// Try again while still offline: stays in the app, says so.
await retry.click(); await p.waitForTimeout(1200);
watchFails = false;
ok("Try again while offline: still in the app, 'Still no connection'", navigations === 0 && await appAlive()
  && /Still no connection/.test(await card.innerText()));

// Phone width: the card fits, no sideways scroll.
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
ok("390px: card visible, no sideways scroll", await card.isVisible() && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
await p.screenshot({ path: SHOTS + "offline-page-load-card-390.png" });
await p.setViewportSize({ width: 1200, height: 1000 }); await p.waitForTimeout(300);

// ── 3. Back online → Try again → the page loads ──
// The CI failures (PR #529): (a) "online" fires a moment before the network
// carries requests, so the first requests after it fail; (b) the browser remembers
// the chunk that failed offline (see `remembered`). Both are recreated here: the
// first 2 other asset requests after going online fail, and remembered URLs
// keep failing unless they carry a fresh ?erp_retry= query.
let raced = 0, rememberedHits = 0;
const ASSET_RE = /\/assets\/.*\.(js|css)(\?.*)?$/;
await p.route(ASSET_RE, (r) => {
  const url = r.request().url(), u = url.replace(/^https?:\/\/[^/]+/, "");
  if (remembered.has(plain(url)) && !/[?&]erp_retry=/.test(url)) { rememberedHits++; note("REMEMBERED-FAIL", u); return r.abort("internetdisconnected"); }
  if (raced++ < 2) { note("RACE-ABORT", u); return r.abort("internetdisconnected"); }
  note("ASSET", u); return r.continue();
});
note("STEP 3: going online");
await ctx.setOffline(false); await p.waitForTimeout(300);
if (await retry.count()) await retry.click({ timeout: 3000 }).catch(() => {});   // it may already have loaded by itself on "online"
await p.getByText(/Add User/).first().waitFor({ timeout: 10000 }).catch(() => {});
ok("back online: User Management loads", await p.getByText(/Add User/).count() > 0 && await card.count() === 0);
const step3ok = await p.getByText(/Add User/).count() > 0 && await card.count() === 0 && navigations === 0 && await appAlive();
ok("still the same page load (never reloaded), even when the first requests after 'online' failed", navigations === 0 && await appAlive(), `raced=${raced} remembered=${remembered.size}`);
ok("a stylesheet that failed offline is loaded again (fresh copy)", await p.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"][href*="/assets/"]')]
  .filter((l) => !l.sheet && !/erp_retry=/.test(l.href)).every((l) => [...document.querySelectorAll('link[rel="stylesheet"]')].some((n) => n.sheet && n.href.split("?")[0] === l.href.split("?")[0]))));
if (!step3ok) await dumpTrail("step 3 failed");
await p.screenshot({ path: SHOTS + "offline-page-load-loaded-1200.png" });

// ── 4. Second unloaded page: comes back by itself on 'online' (no tap) ──
await ctx.setOffline(true); await p.waitForTimeout(400);
watchFails = true;
await navTo("Audit Trail");
await card.waitFor({ timeout: 8000 }).catch(() => {});
watchFails = false;
ok("Audit Trail offline: in-app card, no reload", await card.count() === 1 && navigations === 0 && await appAlive());
await ctx.setOffline(false);
await card.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
ok("Audit Trail loads by itself when the connection is back", await card.count() === 0 && navigations === 0 && await appAlive());
if (await card.count() !== 0 || navigations !== 0) await dumpTrail("step 4 failed");
await p.unroute(ASSET_RE);

// ── 5. A page left and opened again after loading shows at once ──
await navTo("Dashboard"); await navTo("User Management");
ok("User Management opens again normally", await p.getByText(/Add User/).count() > 0 && await card.count() === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
