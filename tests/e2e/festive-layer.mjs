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
// 2a. Premium kite scene (owner 2026-12-27 21:02): 8 kites at 1366 (6 sky + 2 near), every kite clear of the logo,
//     the sign-in card and the screen edges at rest; the form stays on top; the card text stays readable.
const kiteScene = () => p.evaluate(() => {
  const vis = [...document.querySelectorAll(".fx--login .fx-kite")].filter((k) => k.checkVisibility());
  const logo = document.querySelector(".lg-poster .lg-logo2d").getBoundingClientRect(), card = document.querySelector(".lg-card").getBoundingClientRect();
  const hit = (a, c) => a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top;
  const bad = [];
  for (const k of vis) {
    const band = k.closest(".fx-band").getBoundingClientRect(), sv = k.querySelector("svg").getBoundingClientRect();
    const body = { left: sv.left, right: sv.right, top: sv.top, bottom: sv.top + sv.height * 0.45 };   // kite + tassel (the manja fades out)
    if (body.top < 0 || body.left < 0 || body.right > innerWidth) bad.push(`${k.className} off-screen`);
    const v = { left: Math.max(body.left, band.left), right: Math.min(body.right, band.right), top: Math.max(body.top, band.top), bottom: Math.min(body.bottom, band.bottom) };
    if (v.right > v.left && v.bottom > v.top && (hit(v, logo) || hit(v, card))) bad.push(`${k.className} over logo/card`);
  }
  const u = document.getElementById("login-username").getBoundingClientRect();
  const under = document.elementFromPoint(u.x + u.width / 2, u.y + u.height / 2);
  const t = getComputedStyle(document.querySelector(".lg-title"));
  return { n: vis.length, bad, userOnTop: !!under && under.id === "login-username", title: t.color, phase: document.querySelector(".fx--login").dataset.fxKites };
});
await p.locator(".fx--login[data-fx-kites=flight]").waitFor({ state: "attached", timeout: 20000 });
const ks1366 = await kiteScene();
ok("login 1366 kites: 8 kites (6 in the sky, 2 near), none over the logo / card or off-screen", ks1366.n === 8 && ks1366.bad.length === 0, JSON.stringify(ks1366));
ok("login 1366 kites: the Username box is on top and the card title stays white", ks1366.userOnTop && /255, 255, 255|248, 250, 252|241, 245, 249/.test(ks1366.title), JSON.stringify(ks1366));
if (SHOTS) await p.screenshot({ path: `${SHOTS}/e2e-uttarayan-login-1366.png` });
// 2a-ii. Silky smooth (owner 2026-12-28 10:44): in flight, with a pointer sweep driving the parallax, (1) every
//     running animation of the scene animates transform / opacity only, (2) the scene is not repainted per frame
//     (main had ~23 kite repaints per frame-second each: stroke-dashoffset + filter in moving layers, parallax via
//     an inherited variable), (3) rAF frame intervals are REPORTED (not gated) next to the same page with no
//     festival: headless CI boxes are compositor-bound at 1366 (the no-festival control itself runs ~30 fps).
const smooth = async (q, sweep) => {
  const s = await q.context().newCDPSession(q);
  const ev = []; s.on("Tracing.dataCollected", (d) => ev.push(...d.value)); const fin = new Promise((r) => s.once("Tracing.tracingComplete", r));
  await s.send("Tracing.start", { traceConfig: { includedCategories: ["devtools.timeline"] }, transferMode: "ReportEvents" });
  await q.evaluate(() => { window.__sf = []; let l = 0; const f = (t) => { if (l) window.__sf.push(t - l); l = t; if (window.__sf.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  if (sweep) { await q.mouse.move(160, 120, { steps: 25 }); await q.mouse.move(1200, 620, { steps: 50 }); }
  await q.waitForTimeout(3000);
  await s.send("Tracing.end"); await fin; await s.detach();
  const fr = (await q.evaluate(() => window.__sf)).sort((a, c) => a - c);
  return { paints: ev.filter((e) => e.name === "Paint").length, p95: Math.round(fr[Math.floor(fr.length * 0.95)] || 0), long: fr.filter((x) => x > 50).length, n: fr.length };
};
const props = await p.evaluate(() => {
  const bad = [];
  for (const a of document.getAnimations()) {
    const el = a.effect && a.effect.target; if (!el || !el.closest || !el.closest(".fx--login") || a.playState !== "running") continue;
    for (const k of a.effect.getKeyframes()) for (const x of Object.keys(k)) if (!["offset", "easing", "composite", "computedOffset", "transform", "opacity"].includes(x)) bad.push(`${a.animationName}:${x}`);
  }
  return [...new Set(bad)];
});
ok("login 1366 kites in flight: every running animation is transform / opacity only (compositor)", props.length === 0, JSON.stringify(props));
let sm = await smooth(p, true);
if (sm.paints >= 60) sm = await smooth(p, true);   // a busy shared box: measure once more
const { b: cb, p: cp } = await launch(seedBase, { width: 1366, height: 768 });
await cp.goto(url("2027-02-20T10:00"), { waitUntil: "networkidle" }); await cp.waitForTimeout(2500);
const ctl = await smooth(cp, true); await cb.close();
console.log(`kite smoothness 1366: scene ${JSON.stringify(sm)} | no festival ${JSON.stringify(ctl)}`);
ok("login 1366 kites: no per-frame repaint during flight + parallax sweep (< 60 paints in ~4.5 s)", sm.paints < 60, JSON.stringify({ sm, ctl }));
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);
const ks390 = await kiteScene();
ok("login 390 kites: 3 kites, none over the logo / card or off-screen", ks390.n === 3 && ks390.bad.length === 0, JSON.stringify(ks390));
ok("login 390: no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await p.setViewportSize({ width: 1366, height: 768 });

// 2b. Reduced motion on a kite date: the finished scene, still (no running animation), kites in place
{
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
  const q = await ctx.newPage();
  await q.goto(url("2027-01-14T10:00"), { waitUntil: "load" });
  await q.locator(".fx--login[data-fx-kites=flight]").waitFor({ state: "attached", timeout: 15000 });
  await q.waitForTimeout(500);
  const r = await q.evaluate(() => {
    const fx = document.querySelector(".fx--login");
    const moving = [...fx.querySelectorAll("*")].filter((el) => el.getAnimations().some((a) => a.playState === "running")).map((el) => el.className.baseVal ?? el.className).slice(0, 4);
    const kites = [...fx.querySelectorAll(".fx-kite")].filter((k) => k.checkVisibility() && k.getBoundingClientRect().width > 10 && Number(getComputedStyle(k).opacity) === 1).length;
    return { moving, kites };
  });
  ok("reduced motion (kites): the finished scene, nothing moves", r.moving.length === 0 && r.kites === 8, JSON.stringify(r));
  await ctx.close();
}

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
