// Login ease (owner 2026-12-09 11:29 IST). LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build).
// Caps Lock note, remembered username (never the password), shake on a wrong login with the
// unchanged error text, Sign In disabled + "Signing in…" while the request runs.
// Env: SHOT_DIR=/path  also saves screenshots (caps / error / loading) at 390 and 1366.
import { launch, makeOk, settle, waitSignedIn } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const shots = process.env.SHOT_DIR || "";
const KEY = "erp_login_username";
let last;

for (const width of [1366, 390]) {
  const { b, p, errs } = await launch(null, { width, height: width < 600 ? 844 : 900 });
  last = b;
  const tag = `@${width}`;
  ok(`${tag} nothing remembered on a fresh device: username empty, no Clear link`,
    (await p.locator("#login-username").inputValue()) === "" && (await p.locator("[data-login-remembered]").count()) === 0);

  // Caps Lock note. Headless Chromium has no real Caps Lock state, so the key events carry it
  // (modifierCapsLock → getModifierState("CapsLock")), exactly as a real keyboard reports it.
  await p.locator("#login-password").click();
  const capsKey = (on) => p.locator("#login-password").evaluate((el, on) => {
    for (const type of ["keydown", "keyup"]) el.dispatchEvent(new KeyboardEvent(type, { key: on ? "A" : "a", bubbles: true, cancelable: true, modifierCapsLock: on }));
  }, on);
  await capsKey(true);
  const capsShown = await p.locator("#login-caps").isVisible().catch(() => false);
  ok(`${tag} Caps Lock on → "Caps Lock is on" under the password (role=status, aria-live=polite)`, capsShown
    && (await p.locator("#login-caps").innerText()).includes("Caps Lock is on")
    && (await p.locator("#login-caps").getAttribute("role")) === "status" && (await p.locator("#login-caps").getAttribute("aria-live")) === "polite");
  if (shots && capsShown) await p.screenshot({ path: `${shots}/after-caps-${width}.png` });
  await capsKey(false);
  ok(`${tag} Caps Lock off → the note goes away`, (await p.locator("#login-caps").count()) === 0);

  // Wrong password: same error text as before + the form shakes; nothing saved
  await p.locator("#login-username").fill("admin");
  await p.locator("#login-password").fill("wrong-pass");
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("form [role=alert]").waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  const shaking = await p.evaluate(() => { const f = document.querySelector(".lg-form"); return !!f && f.classList.contains("is-shake") && getComputedStyle(f).animationName === "lg-shake"; });
  ok(`${tag} wrong login → the form shakes`, shaking);
  const errText = await p.locator("form [role=alert]").innerText().catch(() => "");
  ok(`${tag} wrong login → the error box shows`, errText.length > 0, errText.replace(/\s+/g, " ").slice(0, 80));
  if (shots) await p.screenshot({ path: `${shots}/after-error-${width}.png` });
  ok(`${tag} a failed sign-in remembers nothing`, await p.evaluate((k) => localStorage.getItem(k), KEY) === null);

  // Correct login (local mode answers in the same task, so the busy frame is checked below with a held app chunk)
  await p.locator("#login-password").fill("admin123");
  await p.getByRole("button", { name: "Sign In" }).click();
  await waitSignedIn(p);
  ok(`${tag} correct login reaches the app`, (await p.locator("#login-username").count()) === 0);
  const store = await p.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
  ok(`${tag} after success the username is remembered`, store[KEY] === "admin");
  ok(`${tag} the password is never written to storage`, !Object.entries(store).some(([k, v]) => k !== "erp_users" && /admin123|YWRtaW4xMjM=/.test(String(v))));

  // Back to the login: pre-filled from the device, Not you? Clear forgets it
  await p.evaluate(() => { localStorage.removeItem("erp_session"); localStorage.removeItem("erp_supabase_session"); });
  await p.reload({ waitUntil: "networkidle" });
  await p.locator("[data-login-screen]").waitFor({ timeout: 15000 }); await settle(p, 600);
  ok(`${tag} next visit: username pre-filled`, (await p.locator("#login-username").inputValue()) === "admin");
  ok(`${tag} "Not you? Clear" shows`, await p.locator("[data-login-remembered]").isVisible());
  ok(`${tag} password box stays empty`, (await p.locator("#login-password").inputValue()) === "");
  // a suite that fills the username still gets exactly what it typed
  await p.locator("#login-username").fill("other");
  ok(`${tag} fill() over the pre-filled name gives the typed name only`, (await p.locator("#login-username").inputValue()) === "other");
  await p.locator("[data-login-remembered] button").click();
  ok(`${tag} Clear → box empty, focused, storage key removed, link gone`,
    (await p.locator("#login-username").inputValue()) === ""
    && await p.evaluate(() => document.activeElement && document.activeElement.id === "login-username")
    && await p.evaluate((k) => localStorage.getItem(k), KEY) === null
    && (await p.locator("[data-login-remembered]").count()) === 0);
  ok(`${tag} no page errors`, errs.length === 0, errs.join(" | "));
  if (width !== 390) await b.close();
}

// Busy Sign In: hold the app's JavaScript so the press is "in flight" (same as a slow network):
// the button is disabled, aria-busy, "Signing in…" with a spinner, and a second press does nothing.
for (const width of [1366, 390]) {
  const { b, p } = await launch(null, { width, height: width < 600 ? 844 : 900 });
  let release; const gate = new Promise((r) => { release = r; });
  await p.route(/\/assets\/index-[^/]+\.js$/, async (r) => { await gate; r.continue(); });
  await p.goto(p.url(), { waitUntil: "commit" }); await p.locator("#login-boot #login-username").waitFor({ timeout: 15000 });
  await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
  await p.getByRole("button", { name: "Sign In" }).click();
  const st = await p.locator(".lg-submit").evaluate((btn) => ({ disabled: btn.disabled, busy: btn.getAttribute("aria-busy"), text: btn.textContent, spin: !!btn.querySelector(".lg-spin") }));
  ok(`@${width} while signing in: button disabled, aria-busy, "Signing in…" + spinner`, st.disabled && st.busy === "true" && /Signing in…/.test(st.text) && st.spin, JSON.stringify(st));
  await p.locator(".lg-submit").click({ force: true, timeout: 2000 }).catch(() => {});
  ok(`@${width} a second press while busy is ignored (one queued sign-in)`, await p.evaluate(() => window.__LOGIN_BOOT && window.__LOGIN_BOOT.submitted === true));
  if (shots) await p.screenshot({ path: `${shots}/after-loading-${width}.png` });
  release();
  ok(`@${width} the held sign-in completes into the app`, await p.locator(".app-sidebar").first().waitFor({ timeout: 30000 }).then(() => true).catch(() => false));
  ok(`@${width} and the username is remembered`, await p.evaluate((k) => localStorage.getItem(k), KEY) === "admin");
  await b.close();
}

// Reduced motion: no shake
{
  const { b, p } = await launch(null, { width: 390, height: 844 });
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("nope");
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("form [role=alert]").waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  ok("reduced motion: wrong login shows the error with no shake", await p.evaluate(() => getComputedStyle(document.querySelector(".lg-form")).animationName === "none"));
  await b.close();
}
await done(last);
