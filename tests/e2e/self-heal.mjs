// 2026-12-17 (feat/self-healing-errors) — owner 16:29 / 16:32: "if an error happens it
// fixes itself automatically". NEVER-AGAIN browser guards, admin AND staff, at 390,
// 1366 and 1920:
//  A. a stale build (vite:preloadError for code that is gone) reloads EXACTLY once,
//     says "Updated to the latest version", and a second failure never reloads again;
//  B. unsaved input on screen blocks that reload: "New version ready — tap to refresh"
//     shows instead, and only a tap reloads;
//  C. a one-time render crash heals itself ("Fixing this page…", no error screen); a crash
//     that persists still shows the unchanged error screen and its buttons;
//  D. (admin, 1366) a real page chunk that 404s after a deploy: exactly one reload, never a loop.
// Each check fails on the old code (no prompt, no note, no automatic retry).
// LOCAL TEST DATA ONLY (localStorage mode build, see tests/e2e/lib/helpers.mjs).
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const SHOTS_ON = !!process.env.SHOT_DIR;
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
const USERS = [["admin", "admin123"], ["staff", "staff123"]];
const STALE = "Failed to fetch dynamically imported module: http://localhost/assets/gone-after-deploy.js";
const fireStale = (p) => p.evaluate((msg) => { const e = new Event("vite:preloadError", { cancelable: true }); e.payload = new TypeError(msg); window.dispatchEvent(e); }, STALE);
const errorScreen = (p) => p.getByText("Something went wrong on this page").count();
const appAlive = async (p) => (await p.locator("main#main-content").count()) > 0;

let last;
// SELF_HEAL_ONLY=EF runs only sections E and F (used to prove they fail on an older head).
const ONLY = process.env.SELF_HEAL_ONLY || "";
for (const [user, pass] of ONLY ? [] : USERS) for (const width of WIDTHS) {
  const tag = `${user} @${width}`;
  const { b, p, errs } = await launch(seed, { width, height: width <= 430 ? 844 : 900 });
  last = b;
  await watchNotes(p);
  let navs = 0;
  p.on("framenavigated", (f) => { if (f === p.mainFrame()) navs++; });
  await login(p, user, pass);
  await p.locator("main#main-content").waitFor({ timeout: 15000 }).catch(() => {});
  ok(`${tag}: signed in`, await appAlive(p));

  // ── A. stale build → exactly one reload + the calm note ──
  navs = 0;
  await fireStale(p);
  await p.waitForEvent("framenavigated", { timeout: 12000 }).catch(() => {});
  await p.locator("main#main-content").waitFor({ timeout: 15000 }).catch(() => {});
  const note = p.locator("[data-erp-updated-toast]");
  ok(`${tag}: A stale build reloads once by itself`, navs === 1, `navs=${navs}`);
  ok(`${tag}: A "Updated to the latest version" shows after it`, await seenNote(p, "updated"));
  if (await note.count()) {
    const bx = await note.boundingBox();
    ok(`${tag}: A the note fits the screen`, bx && bx.x >= 0 && bx.x + bx.width <= width + 1, JSON.stringify(bx));
  }
  await fireStale(p);
  await p.waitForTimeout(7000);
  ok(`${tag}: A a second failure right after never reloads again (no loop)`, navs === 1 && await appAlive(p), `navs=${navs}`);

  // ── B. unsaved input blocks the reload ──
  await p.evaluate(() => sessionStorage.removeItem("erp_chunk_reload"));   // a later deploy (guard window passed)
  await p.evaluate(() => { const d = document.createElement("div"); d.id = "e2e-form"; d.style.cssText = "position:fixed;left:8px;bottom:60px;z-index:50"; d.innerHTML = '<label>Qty <input id="e2e-qty" type="text"></label>'; document.body.appendChild(d); });
  await p.locator("#e2e-qty").click();
  await p.keyboard.type("12");
  navs = 0;
  await fireStale(p);
  await p.waitForTimeout(7000);
  const prompt = p.locator("[data-erp-update-ready]");
  ok(`${tag}: B unsaved input: no automatic reload`, navs === 0 && await p.locator("#e2e-qty").inputValue() === "12", `navs=${navs}`);
  ok(`${tag}: B "New version ready — tap to refresh" shows`, await prompt.filter({ hasText: "New version ready — tap to refresh" }).count() === 1);
  if (await prompt.count()) {
    const bx = await prompt.boundingBox();
    ok(`${tag}: B the button fits the screen and is tappable (≥ 44 px)`, bx && bx.x >= 0 && bx.x + bx.width <= width + 1 && bx.height >= 44, JSON.stringify(bx));
    if (width === 1366) await p.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/self-heal-prompt-${user}-${width}.png` }).catch(() => {});
    await prompt.click();
    await p.waitForEvent("framenavigated", { timeout: 10000 }).catch(() => {});
    await p.locator("main#main-content").waitFor({ timeout: 15000 }).catch(() => {});
    ok(`${tag}: B a tap refreshes once`, navs === 1 && await appAlive(p), `navs=${navs}`);
  }

  // ── C. one-time render crash heals itself ──
  // The crash is armed on the page already open and fired by the next re-render of the
  // app (Ctrl+K opens Search). A crash while SWITCHING pages was already reset at once by
  // the boundary's page-change reset (unchanged), so this is the case the retry is for.
  const pageId = await p.locator("main#main-content").getAttribute("data-page");
  const rerender = async () => { await p.keyboard.press("Control+k"); await p.waitForTimeout(400); await p.keyboard.press("Escape"); };
  await p.evaluate((id) => { sessionStorage.removeItem("erp_e2e_crash_mode"); sessionStorage.setItem("erp_e2e_crash_page", id); }, pageId);
  navs = 0;
  await rerender();
  const healing = await seenNote(p, "healing", 10000);
  ok(`${tag}: C a crash first shows "Fixing this page…"`, healing, `page=${pageId}`);
  await p.locator("[data-page-healing]").waitFor({ state: "detached", timeout: 6000 }).catch(() => {});
  await settle(p, 1500);
  ok(`${tag}: C the page heals by itself (no error screen, no reload)`, await errorScreen(p) === 0 && await p.locator("[data-page-healing]").count() === 0 && await appAlive(p) && navs === 0, `navs=${navs}`);
  if (width === 1366) await p.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/self-heal-healed-${user}-${width}.png` }).catch(() => {});
  // A crash that does not go away still shows the old error screen with its buttons.
  await p.evaluate(() => sessionStorage.setItem("erp_e2e_crash_mode", "always"));
  await rerender();
  const shown = await p.getByText("Something went wrong on this page").waitFor({ timeout: 10000 }).then(() => true, () => false);
  ok(`${tag}: C a lasting crash still shows the error screen`, shown);
  for (const label of ["Try again", "Reload page"]) ok(`${tag}: C error screen keeps "${label}"`, await p.getByRole("button", { name: new RegExp(label) }).count() > 0);
  await p.evaluate(() => { sessionStorage.removeItem("erp_e2e_crash_page"); sessionStorage.removeItem("erp_e2e_crash_mode"); });
  await p.getByRole("button", { name: /Try again/ }).click();
  await settle(p, 1500);
  ok(`${tag}: C Try again brings the page back`, await errorScreen(p) === 0 && await appAlive(p));
  ok(`${tag}: no page errors besides the planned crash`, errs.filter((e) => !/E2E one-time render crash/.test(e)).length === 0, errs.join(" | ").slice(0, 300));
  const sideways = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok(`${tag}: no sideways scroll`, !sideways);
  await b.close();
}

// ── D. a real page chunk that is gone after a deploy (admin, 1366): one reload, never a loop ──
if (!ONLY) {
  const { b, p } = await launch(seed, { width: 1366, height: 900 });
  last = b;
  await watchNotes(p);
  let navs = 0;
  p.on("framenavigated", (f) => { if (f === p.mainFrame()) navs++; });
  // Phase 1: every JS file first asked for after `blocking` (User Management's chunks) is
  // "gone" (404). Phase 2 (after the reload): only those same files stay gone.
  const seen = new Set(), gone = new Set();
  let blocking = false, phase = 1;
  p.on("request", (r) => { if (!blocking && /\/assets\/.*\.js/.test(r.url())) seen.add(r.url().split(/[?#]/)[0]); });
  await p.route(/\/assets\/.*\.js/, (route) => {
    const u = route.request().url().split(/[?#]/)[0];
    if (gone.has(u) || (blocking && phase === 1 && !seen.has(u))) { gone.add(u); return route.fulfill({ status: 404, body: "gone" }); }
    return route.continue();
  });
  p.on("framenavigated", (f) => { if (f === p.mainFrame() && blocking) phase = 2; });
  await login(p, "admin", "admin123");
  await p.locator("aside button.sb-item").first().waitFor({ timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(6000);   // background prefetch settles; User Management is never prefetched
  blocking = true; navs = 0;
  await p.locator("aside button.sb-item").filter({ hasText: /^\s*User Management/ }).first().click();
  await p.waitForEvent("framenavigated", { timeout: 15000 }).catch(() => {});
  const updated = await seenNote(p, "updated");
  await p.locator("aside button.sb-item").first().waitFor({ timeout: 15000 }).catch(() => {});
  ok("D a missing page chunk reloads the app once by itself", navs === 1, `navs=${navs} gone=${gone.size}`);
  ok("D after it: \"Updated to the latest version\"", updated);
  await p.locator("aside button.sb-item").filter({ hasText: /^\s*User Management/ }).first().click();
  await p.waitForTimeout(9000);
  ok("D still missing right after: no second reload (no loop), the app stays", navs === 1 && await p.locator("aside button.sb-item").count() > 0, `navs=${navs}`);
  await b.close();
}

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
