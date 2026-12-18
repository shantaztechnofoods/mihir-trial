// 2026-12-17 (feat/self-healing-errors, watcher #698 round 2) — split out of tests/e2e/self-heal.mjs
// (one suite must stay under the CI per-suite cap). NEVER-AGAIN guards, each failing on head 6ea3116:
//  E. an open Accept sheet with a drawn signature (a canvas fires no input event) is NEVER reloaded
//     away by a stale build: no reload, the ink stays, "New version ready — tap to refresh" shows and,
//     riding the toast lane, covers none of the sheet's title / close / signature pad / primary button
//     (Machine Tracker user mech, 390 / 1366 / 1920);
//  F. a browser that blocks sessionStorage (reading it throws) still starts the app and signs in.
// LOCAL TEST DATA ONLY (localStorage mode build, see tests/e2e/lib/helpers.mjs).
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const SHOTS_ON = !!process.env.SHOT_DIR;
const ONLY = process.env.SELF_HEAL_ONLY || "";   // "E" or "F" runs one section
// The notes are short-lived (1 s / 4 s) and a slow runner can miss them between polls:
// record every one that ever appears, from the first paint of every load.
const watchNotes = (p) => p.addInitScript(() => {
  const seen = (window.__erpSeen = { healing: 0, updated: 0, prompt: 0 });
  const check = () => {
    if (document.querySelector("[data-page-healing]")) seen.healing++;
    if (document.querySelector("[data-erp-updated-toast]")) seen.updated++;
    if (document.querySelector("[data-erp-update-ready]")) seen.prompt++;
  };
  new MutationObserver(check).observe(document, { subtree: true, childList: true });
});
const seenNote = (p, k, ms = 8000) => p.waitForFunction((k) => window.__erpSeen && window.__erpSeen[k] > 0, k, { timeout: ms }).then(() => true, () => false);

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_staff", username: "staff", password: pw("staff123"), fullName: "Sonu (Assembly)", role: "dept_staff", status: "active", departments: ["Assembly"] },
  ]));
  localStorage.removeItem("erp_roles");
};

const WIDTHS = [390, 1366, 1920];
const STALE = "Failed to fetch dynamically imported module: http://localhost/assets/gone-after-deploy.js";
const fireStale = (p) => p.evaluate((msg) => { const e = new Event("vite:preloadError", { cancelable: true }); e.payload = new TypeError(msg); window.dispatchEvent(e); }, STALE);
let last;

// ── E. watcher #698-1: an open Accept sheet with a drawn signature is NEVER reloaded away ──
// (a canvas fires no input event; any open dialog / sheet now blocks the automatic reload).
if (!ONLY || ONLY.includes("E")) {
  const fs = await import("fs");
  const glw = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
  const mm = glw.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/);
  const mtSeed = eval("(" + mm[0].replace("const seed = ", "").replace(/;\s*$/, "") + ")");
  const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const width of WIDTHS) {
    const tag = `mech @${width}`;
    const { b, p } = await launch(mtSeed, { width, height: width <= 430 ? 844 : 900 });
    last = b;
    await watchNotes(p);
    let navs = 0;
    p.on("framenavigated", (f) => { if (f === p.mainFrame()) navs++; });
    await login(p, "mech", "mech123");
    await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click().catch(() => {});
    await settle(p, 1500);
    await p.locator("[data-staff-accept]").first().click();
    const pad = p.locator("[data-accept-signature] canvas").first();
    await pad.waitFor({ timeout: 8000 }).catch(() => {});
    await pad.scrollIntoViewIfNeeded().catch(() => {});
    const box = await pad.boundingBox();
    ok(`${tag}: E Accept sheet with the signature pad is open`, !!box);
    if (box) {
      await p.mouse.move(box.x + 30, box.y + box.height / 2); await p.mouse.down();
      for (let i = 1; i <= 8; i++) await p.mouse.move(box.x + 30 + i * (box.width - 60) / 8, box.y + box.height / 2 + (i % 2 ? -18 : 18));
      await p.mouse.up();
    }
    const inkBefore = await pad.evaluate((c) => c.toDataURL()).catch(() => "");
    navs = 0;
    await fireStale(p);
    await p.waitForTimeout(7000);
    ok(`${tag}: E drawn signature + stale build: NO automatic reload`, navs === 0, `navs=${navs}`);
    ok(`${tag}: E the sheet and the drawn signature are still there`, (await pad.count()) === 1 && (await pad.evaluate((c) => c.toDataURL()).catch(() => "x")) === inkBefore);
    const prompt = p.locator("[data-erp-update-ready]");
    ok(`${tag}: E "New version ready — tap to refresh" shows instead`, await prompt.filter({ hasText: "New version ready — tap to refresh" }).count() === 1);
    // Watcher #698-3: the prompt rides the toast lane — never on the sheet's title, close, signature pad or primary button.
    await p.waitForTimeout(400);
    const pr = await prompt.boundingBox().catch(() => null);
    const keys = [await pad.boundingBox().catch(() => null), await p.locator("[data-accept-confirm]").first().boundingBox().catch(() => null)];
    for (const sel of ["[aria-modal='true'] h2, [aria-modal='true'] h3, [role='dialog'] h2, [role='dialog'] h3", "[aria-modal='true'] button[aria-label*='lose' i], [role='dialog'] button[aria-label*='lose' i]"]) {
      keys.push(await p.locator(sel).first().boundingBox().catch(() => null));
    }
    ok(`${tag}: E the prompt covers none of the sheet's key controls`, !!pr && !keys.some((k) => overlap(pr, k)), JSON.stringify({ pr, keys }));
    ok(`${tag}: E the prompt fits the screen`, !!pr && pr.x >= 0 && pr.x + pr.width <= width + 1);
    if (SHOTS_ON) await p.screenshot({ path: `${process.env.SHOT_DIR}/self-heal-accept-prompt-${width}.png` }).catch(() => {});
    await b.close();
  }
}

// ── F. watcher #698-2: a browser that blocks sessionStorage (reading it throws) still starts and signs in ──
for (const width of !ONLY || ONLY.includes("F") ? [390, 1366] : []) {
  const tag = `blocked storage @${width}`;
  console.log(`F start ${width}`);
  const { b, p } = await launch(seed, { width, height: width <= 430 ? 844 : 900 });
  last = b;
  await p.addInitScript(() => {
    try { Object.defineProperty(window, "sessionStorage", { configurable: true, get() { throw new DOMException("The operation is insecure.", "SecurityError"); } }); } catch { /* ignore */ }
  });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch((e) => console.log("F reload: " + String(e).slice(0, 120)));
  const loginShown = await p.locator("#login-username").waitFor({ timeout: 20000 }).then(() => true, () => false);
  ok(`${tag}: F the login screen shows`, loginShown, errs.join(" | ").slice(0, 300));
  if (loginShown) {
    await login(p, "admin", "admin123");
    ok(`${tag}: F signs in`, await p.locator("main#main-content").waitFor({ timeout: 15000 }).then(() => true, () => false));
  }
  await b.close();
}
await done(last);
