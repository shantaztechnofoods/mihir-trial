// Festival decorations (owner 2026-12-10): Login + Dashboard header render the layer for a pretend
// date (?festive-date=, local-mode builds only), with no console errors; the layer never takes a
// click (Sign In, + New PO stay clickable through it); it sits outside the layout (zero shift);
// 1 Feb shows nothing; Settings "Off" hides it. Screenshots: FESTIVE_SHOTS=<dir> (optional).
import { launch, seedBase, loginAdmin, settle, makeOk, BASE } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const SHOTS = process.env.FESTIVE_SHOTS || "";
const url = (d) => `${BASE}?festive-date=${d}`;

const { b, p, errs } = await launch(seedBase, { width: 1366, height: 768 });
const cons = []; p.on("console", (m) => { if (m.type() === "error") cons.push(m.text().slice(0, 160)); });

// 1. Login, Christmas
await p.goto(url("2026-12-24T10:00"), { waitUntil: "networkidle" });
await p.locator(".fx--login .fx-orb").waitFor({ timeout: 10000 });
await p.locator(".fx--card .fx-greet").waitFor({ timeout: 10000 });
const login = await p.evaluate(() => {
  const fx = document.querySelector(".fx--login"), card = document.querySelector(".fx--card");
  const btn = [...document.querySelectorAll("button")].find((x) => /Sign In/.test(x.textContent));
  const r = btn.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { aria: fx.getAttribute("aria-hidden"), pe: getComputedStyle(fx).pointerEvents, pos: getComputedStyle(fx).position, greet: (card && card.textContent) || "",
    cap: !!document.querySelector(".fx--card .fx-cap"), hitOk: btn.contains(hit), snow: document.querySelectorAll(".fx--login .fx-snow").length, sleigh: !!document.querySelector(".fx--login .fx-sleigh"),
    sleighTop: document.querySelector(".fx--login .fx-sleigh").offsetTop / innerHeight };
});
ok("login: Christmas layer renders (moon, snow, sleigh, card rim)", login.snow > 0 && login.sleigh && login.cap, JSON.stringify(login));
ok("login: greeting Merry Christmas on the card", /Merry Christmas/.test(login.greet));
ok("login: the sleigh flies in the sky band above the logo (its own variables, not the page's --sy)", login.sleighTop < 0.15, String(login.sleighTop));
ok("login: layer is decorative (aria-hidden, pointer-events none, absolute)", login.aria === "true" && login.pe === "none" && login.pos === "absolute");
ok("login: Sign In is the element under its own centre (layer never takes the click)", login.hitOk);
if (SHOTS) await p.screenshot({ path: `${SHOTS}/e2e-christmas-login-1366.png` });

// 1b. The sleigh's whole crossing never touches the logo or the sign-in card (1366 and 1920).
//     Scrubs its two CSS animations (Web Animations API) through the full cycle and compares the
//     sleigh's rect, clipped to its band, with the logo (the poster: the 3D logo's exact box) and the card.
const crossing = () => p.evaluate(async () => {
  const sl = document.querySelector(".fx--login .fx-sleigh"); if (!sl) return { err: "no sleigh" };
  const anims = [sl, sl.firstElementChild].flatMap((e) => e.getAnimations());
  const logo = document.querySelector(".lg-poster .lg-logo2d").getBoundingClientRect(), card = document.querySelector(".lg-card").getBoundingClientRect();
  const band = sl.parentElement.getBoundingClientRect();
  const hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const bad = []; let seen = 0;
  const was = anims.map((a) => [a, a.playState, a.currentTime]);
  anims.forEach((a) => a.pause());
  // login-fx (2026-12-11): one flight (delay + duration from the animation itself), not the old 52 s loop
  const tm = anims[0].effect.getComputedTiming(), from = tm.delay || 0, to = from + (tm.activeDuration || 0);
  for (let ms = from; ms <= to; ms += Math.max(50, (to - from) / 80)) {
    anims.forEach((a) => { a.currentTime = ms; });
    const r = sl.querySelector("svg").getBoundingClientRect();
    const v = { left: Math.max(r.left, band.left), right: Math.min(r.right, band.right), top: Math.max(r.top, band.top), bottom: Math.min(r.bottom, band.bottom) };
    if (v.right <= v.left || v.bottom <= v.top) continue;           // off-screen at this moment
    seen++;
    if (hit(v, logo) || hit(v, card)) bad.push(`${ms}ms ${Math.round(v.left)},${Math.round(v.top)}-${Math.round(v.right)},${Math.round(v.bottom)}`);
    // it dives in from above the screen (clipped by the band), but never reaches below its band
    if (r.bottom > band.bottom + 1) bad.push(`${ms}ms below its band`);
  }
  was.forEach(([a, st, t]) => { if (st === "finished") a.finish(); else { a.currentTime = t; a.play(); } });
  return { seen, bad: bad.slice(0, 5), logoTop: Math.round(logo.top), cardTop: Math.round(card.top), band: Math.round(band.height) };
});
for (const [w, h] of [[1366, 768], [1920, 1080]]) {
  await p.setViewportSize({ width: w, height: h }); await settle(p, 1500); await p.waitForTimeout(1300);
  const c = await crossing();
  ok(`login ${w}: the sleigh's full crossing never touches the logo or the card`, !c.err && c.seen > 20 && c.bad.length === 0, JSON.stringify(c));
}
await p.setViewportSize({ width: 1366, height: 768 }); await settle(p, 800);

// 2. Login, Uttarayan (14 Jan) + phone
await p.goto(url("2027-01-14T10:00"), { waitUntil: "networkidle" });
await p.locator(".fx--login .fx-kite").first().waitFor({ timeout: 10000 });
await p.locator(".fx--card .fx-greet").waitFor({ timeout: 10000 });
ok("login: Uttarayan kites + Happy Uttarayan", (await p.locator(".fx--login .fx-kite").count()) >= 3 && /Happy Uttarayan/.test(await p.locator(".fx--card").innerText()));
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);
ok("login 390: no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await p.setViewportSize({ width: 1366, height: 768 });

// 3. 1 Feb → nothing
await p.goto(url("2027-02-01T10:00"), { waitUntil: "networkidle" }); await settle(p, 1500);
ok("1 Feb: no festive layer", (await p.locator(".fx").count()) === 0);

// 4. Dashboard header, Christmas: sign in with the pretend date in the URL
await p.goto(url("2026-12-24T10:00"), { waitUntil: "networkidle" });
await loginAdmin(p); await settle(p, 1500);
await p.locator(".page-header .fx--dash .fx-zone").waitFor({ timeout: 10000 });
const dash = await p.evaluate(() => {
  const h = document.querySelector(".page-header"), fx = h.querySelector(".fx--dash");
  const btn = [...h.querySelectorAll("button")].find((x) => /New PO/.test(x.textContent));
  const r = btn.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  const rg = document.createRange(); rg.selectNodeContents(h.querySelector("h1")); const t = rg.getBoundingClientRect(), z = fx.querySelector(".fx-zone").getBoundingClientRect();
  return { pe: getComputedStyle(fx).pointerEvents, hitOk: btn.contains(hit), greet: fx.textContent, apart: z.left >= t.right - 1 || getComputedStyle(fx.querySelector(".fx-zone")).display === "none" };
});
ok("dashboard: header strip renders with Merry Christmas", /Merry Christmas/.test(dash.greet), JSON.stringify(dash));
ok("dashboard: + New PO is the element under its own centre", dash.hitOk);
ok("dashboard: the scene never sits over the greeting title", dash.apart);
if (SHOTS) await p.screenshot({ path: `${SHOTS}/e2e-christmas-dash-1366.png` });
await p.locator(".page-header button").filter({ hasText: "New PO" }).first().click(); await settle(p, 1200);
ok("dashboard: clicking + New PO through the layer opens Order Pipeline", await p.evaluate(() => /Order Pipeline|Purchase Order/i.test(document.body.innerText)));

// 5. Settings → Festival decorations: Off hides it
await p.goto(url("2026-12-24T10:00"), { waitUntil: "networkidle" }); await settle(p, 1500);
if (await p.locator("#login-username").count()) { await loginAdmin(p); await settle(p, 1200); }
await p.locator("aside button, aside a").filter({ hasText: /^Settings/ }).first().click(); await settle(p, 1200);
const offBtn = p.locator("[data-festive-mode='off']");
ok("settings: Super Admin sees Festival decorations Auto / Off", (await offBtn.count()) === 1 && (await p.locator("[data-festive-mode='auto']").getAttribute("aria-checked")) === "true");
await offBtn.click(); await settle(p, 1200);
ok("settings: Off saved", (await offBtn.getAttribute("aria-checked")) === "true" && await p.evaluate(() => JSON.parse(localStorage.getItem("erp_settings") || "{}").festiveMode === "off"));
await p.locator("aside button, aside a").filter({ hasText: /^Dashboard/ }).first().click(); await settle(p, 2000);
ok("dashboard: Off → no festive layer", (await p.locator(".fx").count()) === 0);
await p.locator("aside button, aside a").filter({ hasText: /^Settings/ }).first().click(); await settle(p, 1000);
await p.locator("[data-festive-mode='auto']").click(); await settle(p, 800);

ok("no page errors", errs.length === 0, errs.join(" | "));
ok("no console errors", cons.filter((c) => !/Failed to load resource|favicon|\[BOOT\] Supabase NOT configured/.test(c)).length === 0, cons.join(" | "));
await done(b);
