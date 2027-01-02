// Login festival animation (owner 2026-12-11 13:5x, task LOGIN-FX). Christmas on the login, at 390 and 1366:
//   * the scene paints at once (no idle wait) and Santa's sleigh flies across the sky ONCE on a smooth path
//     (dives in from above, glides, climbs out) — on phones too — then the scene settles (data-fx-phase);
//   * settled = snow still falling, the moon halo and the greeting glow still breathing, the sleigh gone;
//   * the SHANTAZ logo stays visible and in the same place from 0 s to settled, and when the 3D logo gives
//     up (WebGL context lost) the flat logo is back at once in the SAME place (no jump, no blink);
//   * the sleigh never touches the logo or the sign-in card; the form takes typing during the flight;
//     no long task blocks input; no layout shift; reduced motion = one still premium frame.
// Screenshots (0 s, mid-flight, settled, reduced motion) go to $E2E_LOGS/login-festival-shots, which CI
// uploads with the shard logs (artifact e2e-logs-shard-N). LOCAL TEST DATA ONLY (?festive-date= works only
// in a local-mode build).
import { mkdirSync } from "node:fs";
import { launch, seedBase, makeOk, BASE } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SHOTS = process.env.LOGIN_FX_SHOTS || `${process.env.E2E_LOGS || "e2e-logs"}/login-festival-shots`;
mkdirSync(SHOTS, { recursive: true });
const URL = `${BASE}?festive-date=2026-12-24T10:00`;
const LONG_MS = 200;   // a main-thread task / input delay this long would make typing feel stuck (INP 'good' = 200 ms)

const { b, p, errs } = await launch(seedBase, { width: 1366, height: 768 });
const cons = []; p.on("console", (m) => { if (m.type() === "error") cons.push(m.text().slice(0, 160)); });
await p.addInitScript(() => {
  window.__fx = { long: [], ev: [], cls: [] };
  const obs = (type, fn, extra = {}) => { try { new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: true, ...extra }); } catch { /* not supported */ } };
  obs("longtask", (e) => window.__fx.long.push([Math.round(e.startTime), Math.round(e.duration)]));
  obs("event", (e) => window.__fx.ev.push([e.name, Math.round(e.startTime), Math.round(e.duration)]), { durationThreshold: 16 });
  obs("layout-shift", (e) => { if (!e.hadRecentInput) window.__fx.cls.push([Math.round(e.startTime), e.value]); });
  // when the 3D logo starts and when the festive phase changes (for the report)
  new MutationObserver((ms) => ms.forEach((m) => {
    const v = m.target.getAttribute(m.attributeName);
    if (m.attributeName === "data-logo3d" && v) window.__fx.logo3d = Math.round(performance.now());
    if (m.attributeName === "data-fx-phase") window.__fx[`phase_${v}`] = Math.round(performance.now());
  })).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-logo3d", "data-fx-phase"] });
});

const rectOf = (sel) => p.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }, sel);
const same = (a, b2, tol = 2) => !!a && !!b2 && ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b2[k]) <= tol);
// Is a SHANTAZ logo on screen: the 3D canvas (started, opaque) or the flat poster (opacity 1, visible)?
const logoVisible = () => p.evaluate(() => {
  const root = document.querySelector("[data-login-screen]");
  const cv = document.querySelector(".lg-3d canvas");
  // (during the 600 ms cross-fade from poster to 3D the two opacities add up to ~1)
  const threeOp = root && root.getAttribute("data-logo3d") === "started" && cv ? Number(getComputedStyle(cv).opacity) : 0;
  const po = document.querySelector(".lg-poster"); const cs = po && getComputedStyle(po);
  const flatOp = po && cs.visibility === "visible" && po.querySelector("svg").getBoundingClientRect().width > 100 ? Number(cs.opacity) : 0;
  return { three: threeOp >= 0.99, flat: flatOp >= 0.99, any: threeOp + flatOp >= 0.9, threeOp, flatOp, cls: po ? po.className : "" };
});

for (const [w, h] of [[390, 844], [1366, 768]]) {
  await p.setViewportSize({ width: w, height: h });
  await p.goto(URL, { waitUntil: "load" });
  await p.locator(".fx--login[data-fx-phase]").waitFor({ state: "attached", timeout: 15000 });
  await p.screenshot({ path: `${SHOTS}/login-fx-${w}-0s.png` });
  const paint = await p.evaluate(() => { const fx = document.querySelector(".fx--login"); return { ms: Number(fx.dataset.fxPaintMs), phase: fx.dataset.fxPhase, noSleigh: fx.classList.contains("fx-no-sleigh"), band: getComputedStyle(fx).getPropertyValue("--fx-top-h") }; });
  // 2027-01-02 (CI flake "logo timing", owner 12:01): the flat logo has its own 0.9 s entrance (lg-logo-in: scale .97 →
  // 1, translateY 10 → 0). Read right when the festive layer attached, its box was sometimes mid-entrance ({w:803}
  // vs {w:806} settled: a 3 px "move" that is the logo's own intro, not the festival). The start box is now read
  // once that entrance has finished; every later position check compares against it with the same 2 px tolerance.
  await p.evaluate(() => Promise.race([
    Promise.all((document.querySelector(".lg-poster .lg-logo2d")?.getAnimations() || []).map((a) => a.finished.catch(() => {}))),
    new Promise((r) => setTimeout(r, 3000)),
  ]));
  const logo0 = await rectOf(".lg-poster .lg-logo2d");
  ok(`${w}: the festive scene paints in one short step (< 50 ms)`, paint.ms >= 0 && paint.ms < 50, JSON.stringify(paint));
  ok(`${w}: the scene waits for the logo (hold) or is already flying`, ["hold", "flight"].includes(paint.phase) && !paint.noSleigh, JSON.stringify(paint));
  // Santa takes off once the 3D logo is up (its shader compile would otherwise freeze a moving sleigh)
  await p.locator(".fx--login[data-fx-phase=flight]").waitFor({ state: "attached", timeout: 30000 });
  const t0 = await p.evaluate(() => window.__fx.phase_flight || performance.now());
  const order = await p.evaluate(() => ({ logo3d: window.__fx.logo3d || null, hero: document.querySelector(".lg-poster").getAttribute("data-hero"), flight: window.__fx.phase_flight || null }));
  ok(`${w}: Santa takes off only after the 3D logo is up (or there is no 3D logo)`, order.hero !== "webgl" || (order.logo3d && order.flight >= order.logo3d), JSON.stringify(order));
  await p.screenshot({ path: `${SHOTS}/login-fx-${w}-takeoff.png` });


  // Mid-flight: hold the flight at its halfway frame for the picture (a slow software GPU may otherwise
  // let it finish before the screenshot lands), then let it fly on from there.
  const held = await p.evaluate(() => new Promise((res) => {
    const sl = document.querySelector(".fx--login .fx-sleigh"); if (!sl) return res(null);
    const anims = [sl, sl.firstElementChild].flatMap((e) => e.getAnimations());
    const tm = anims[0].effect.getComputedTiming(); const mid = (tm.delay || 0) + (tm.activeDuration || 0) / 2;
    const was = anims[0].currentTime;
    anims.forEach((a) => { a.pause(); a.currentTime = mid; });
    window.__fxHeld = anims;
    requestAnimationFrame(() => requestAnimationFrame(() => res({ was: Math.round(was), mid: Math.round(mid) })));
  }));
  await p.screenshot({ path: `${SHOTS}/login-fx-${w}-mid-flight.png` });
  const mid = await p.evaluate(() => {
    const sl = document.querySelector(".fx--login .fx-sleigh svg"), band = document.querySelector(".fx--login .fx-band--top").getBoundingClientRect();
    const r = sl.getBoundingClientRect(), logo = document.querySelector(".lg-poster .lg-logo2d").getBoundingClientRect(), card = document.querySelector(".lg-card").getBoundingClientRect();
    const hit = (a, c) => a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top;
    const v = { left: Math.max(r.left, band.left), right: Math.min(r.right, band.right), top: Math.max(r.top, band.top), bottom: Math.min(r.bottom, band.bottom) };
    const u = document.getElementById("login-username").getBoundingClientRect();
    const under = document.elementFromPoint(u.x + u.width / 2, u.y + u.height / 2);
    return { onScreen: v.right - v.left > 20 && v.bottom - v.top > 8, hitsLogo: hit(v, logo), hitsCard: hit(v, card), userOnTop: under && under.id === "login-username", sl: [Math.round(r.left), Math.round(r.top), Math.round(r.width)] };
  });
  ok(`${w}: mid-flight the sleigh is on screen, in the sky`, mid.onScreen, JSON.stringify(mid));
  ok(`${w}: mid-flight the sleigh touches neither the logo nor the sign-in card`, !mid.hitsLogo && !mid.hitsCard, JSON.stringify(mid));
  ok(`${w}: the Username box is the element under its own centre (the layer never takes a click)`, mid.userOnTop);
  const midLogo = await logoVisible();
  ok(`${w}: the logo is on screen mid-flight`, midLogo.any, JSON.stringify(midLogo));
  await p.evaluate(() => { (window.__fxHeld || []).forEach((a) => a.play()); });   // fly on from halfway
  console.log(`mid-flight frame ${w}: ${JSON.stringify(held)}`);

  // The form is usable at once: type while the sleigh flies
  await p.locator("#login-username").click();
  await p.keyboard.type("admin", { delay: 40 });
  ok(`${w}: typing works during the flight`, (await p.locator("#login-username").inputValue()).endsWith("admin"));
  const quiet = await p.evaluate(() => { const fx = document.querySelector(".fx--login"); return { phase: fx.dataset.fxPhase, quiet: fx.classList.contains("fx-quiet") }; });
  ok(`${w}: a tap / key in the form ends the flight at once (settled + quiet)`, quiet.phase === "settled" && quiet.quiet, JSON.stringify(quiet));

  // Settled
  await p.locator(".fx--login[data-fx-phase=settled]").waitFor({ state: "attached", timeout: 15000 });
  await p.waitForTimeout(700);
  await p.screenshot({ path: `${SHOTS}/login-fx-${w}-settled.png` });
  const st = await p.evaluate(() => {
    const fx = document.querySelector(".fx--login");
    const running = (sel) => [...document.querySelectorAll(sel)].some((el) => el.getAnimations().some((a) => a.playState === "running"));
    const greet = document.querySelector(".fx--card .fx-greet");
    return { snow: running(".fx--login .fx-snow"), halo: running(".fx--login .fx-halo"), stars: running(".fx--login .fx-stars"),
      glow: !!greet && greet.getAnimations({ subtree: true }).some((a) => a.playState === "running" && a.animationName === "fx-glow"),
      sleighGone: getComputedStyle(fx.querySelector(".fx-sleigh")).visibility === "hidden" };
  });
  // after typing the scene is quiet: only the light CSS snow keeps moving (the breathing rests while you type)
  ok(`${w}: settled while typing — the snow keeps falling, nothing else competes`, st.snow && !st.stars && !st.halo && !st.glow, JSON.stringify(st));
  ok(`${w}: settled — the sleigh has flown away (no layer left)`, st.sleighGone);
  const endLogo = await logoVisible();
  ok(`${w}: the SHANTAZ logo is still visible after the animation`, endLogo.any, JSON.stringify(endLogo));
  const logoEnd = await rectOf(".lg-poster .lg-logo2d");
  ok(`${w}: the logo has not moved from 0 s to settled`, same(logo0, logoEnd), `${JSON.stringify(logo0)} → ${JSON.stringify(logoEnd)}`);

  // Input never blocked: long tasks and typing latency between the paint and the settled frame
  const perf = await p.evaluate((t0) => {
    const now = performance.now(), fx = window.__fx;
    const longs = fx.long.filter(([s, d]) => s + d > t0 && s <= now);   // tasks running during the flight + settle
    const keys = fx.ev.filter(([n, s]) => /^key|input|pointer|click/.test(n) && s >= t0);
    const cls = fx.cls.filter(([s]) => s >= t0 - 100).reduce((a, [, v]) => a + v, 0);
    return { maxLong: Math.max(0, ...longs.map(([, d]) => d)), longs: longs.slice(0, 6), before: fx.long.filter(([s]) => s < t0).slice(-6), maxInput: Math.max(0, ...keys.map(([, , d]) => d)), cls: Math.round(cls * 1000) / 1000,
      logo3d: fx.logo3d || null, hold: fx.phase_hold || null, flight: fx.phase_flight || null, settled: fx.phase_settled || null };
  }, t0);
  // Report only here: on the CI runner's software GPU the 3D logo's own frames are 100-600 ms tasks (its
  // compile ~7 s) while it runs. The festival's own cost is asserted below with the flat logo.
  console.log(`perf ${w} (with the 3D logo, report only): ${JSON.stringify(perf)}`);
  ok(`${w}: no layout shift from the animation (CLS ${perf.cls})`, perf.cls < 0.01);
  ok(`${w}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // The 3D logo gives up (lost WebGL context, as on a weak GPU after the intro): the flat logo is back
  // at once, in the same place.
  if (w === 1366) {
    const lost = await p.evaluate(() => {
      const cv = document.querySelector(".lg-3d canvas"); if (!cv) return "no-3d";
      const gl = cv.getContext("webgl2") || cv.getContext("webgl"); const ext = gl && gl.getExtension("WEBGL_lose_context");
      if (!ext) return "no-ext"; ext.loseContext(); return "lost";
    });
    await p.waitForTimeout(120);
    const back = await logoVisible();
    const logoBack = await rectOf(".lg-poster .lg-logo2d");
    await p.screenshot({ path: `${SHOTS}/login-fx-${w}-3d-fallback.png` });
    ok(`${w}: 3D logo gone (${lost}) → the flat logo shows at once`, back.flat, JSON.stringify(back));
    ok(`${w}: …in exactly the same place (no jump)`, same(logo0, logoBack) && back.cls.includes("lg-poster--3d"), `${JSON.stringify(logo0)} → ${JSON.stringify(logoBack)} ${back.cls}`);
  }
}

// The festival alone (flat logo: a device the 3D logo skips, deviceMemory 2): from take-off to settled no
// long task may block input, and typing during the flight stays quick.
// Robust measurement (fix/login-festival-flake, 2026-12-14): one sample on a shared CI runner is noisy — the
// SAME control (no festival, same click + typing) measured 112, 120, 128 and 248 ms across runs of one commit,
// and every failure seen (#620: 224 > 218, 248 > 230) was the tap's pointerover/pointerenter frame, never a
// keystroke. So the limit itself is unchanged (≤ max(200, control × 1.5 + 50), long tasks < 200 ms); a miss
// is measured once more in a fresh page, with a fresh control, and only a miss on BOTH tries fails. A real
// lag fails every try. The tap and the keystrokes are reported apart so a failure names which one was slow.
// Checked as a product cause first (PR #627): moving the tap's scene restyle to after the paint did not clear
// the gap (tap 144-216 ms vs control 104-200 ms) and broke 'a tap / key ends the flight at once' while the 3D
// logo keeps the main thread busy, so the product stays as it is: no long task, keystrokes at control speed.
// Measurement fix (fix/atomic-retry-key polish, 2026-12-23): Trial main went red on 3a4a1ca with
// "festival alone 390 … slowest 256 ms ≤ 200 … control 0 ms" on BOTH tries (CI shard 5, 21 Dec). A
// control of 0 ms is not a fast runner (the same runner measured 160 ms at 1366; locally 390 measures
// ~200 ms): it is an EMPTY read. Event Timing entries reach a PerformanceObserver asynchronously — only
// after the next paint, in a low-priority observer task — and the control was read the moment the
// typing ended, so on a busy runner none of its entries had arrived yet and the bar fell to the 200 ms
// floor, while the festival read (taken after waiting for "settled") had all of its entries. Both reads
// now flush first (two frames, then takeRecords() on every observer), so the control and the festival
// are measured the same way. The limit is unchanged: ≤ max(200, control × 1.5 + 50), long tasks < 200 ms.
const isInput = /^key|input|pointer|click/;
// Uttarayan (owner 2026-12-27 21:02): the same input check on a kite date, typed while the kites launch.
const KITE_URL = `${BASE}?festive-date=2027-01-14T10:00`;
const SLEIGH = { url: URL, start: ".fx--login[data-fx-phase=flight]", end: ".fx--login[data-fx-phase=settled]" };
const KITES = { url: KITE_URL, start: ".fx--login[data-fx-kites=launch], .fx--login[data-fx-kites=flight]", end: ".fx--login[data-fx-kites]" };
async function festivalAlone(w, h, scene = SLEIGH) {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  const q = await ctx.newPage();
  await q.addInitScript(() => {
    try { Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => 2, configurable: true }); } catch { /* ignore */ }
    window.__fx = { long: [], ev: [] };
    const all = [];
    const obs = (type, fn, extra = {}) => { try { const o = new PerformanceObserver((l) => l.getEntries().forEach(fn)); o.observe({ type, buffered: true, ...extra }); all.push([o, fn]); } catch { /* not supported */ } };
    obs("longtask", (e) => window.__fx.long.push([Math.round(e.startTime), Math.round(e.duration)]));
    obs("event", (e) => window.__fx.ev.push([e.name, Math.round(e.startTime), Math.round(e.duration)]), { durationThreshold: 16 });
    // every entry up to now, delivered: wait for the paint that queues the last events' timing, then
    // take what the observers hold but have not handed over yet
    window.__fxFlush = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
      for (const [o, fn] of all) { try { o.takeRecords().forEach(fn); } catch { /* ignore */ } }
      res();
    }, 50))));
  });
  // control: the same login with no festival, same typing → the runner's own input-to-paint time
  await q.goto(BASE, { waitUntil: "load" });
  await q.locator("#login-username").waitFor({ timeout: 15000 }); await q.waitForTimeout(1500);
  const c0 = await q.evaluate(() => performance.now());
  await q.locator("#login-username").click();
  await q.keyboard.type("admin", { delay: 60 });
  await q.evaluate(() => window.__fxFlush());
  const control = await q.evaluate(([c0, src]) => Math.max(0, ...window.__fx.ev.filter(([n, s]) => new RegExp(src).test(n) && s >= c0).map(([, , d]) => d)), [c0, isInput.source]);
  await q.goto(scene.url, { waitUntil: "load" });
  await q.locator(scene.start).first().waitFor({ state: "attached", timeout: 15000 });
  const t0 = await q.evaluate(() => performance.now());
  const hero = await q.locator(".lg-poster").getAttribute("data-hero");
  await q.waitForTimeout(1500);   // same settle time as the control (the page's own first paints are not the festival's)
  await q.locator("#login-username").click();
  await q.keyboard.type("admin", { delay: 60 });
  await q.locator(scene.end).first().waitFor({ state: "attached", timeout: 15000 });
  await q.evaluate(() => window.__fxFlush());
  const perf = await q.evaluate(([t0, src]) => {
    const fx = window.__fx, re = new RegExp(src);
    const longs = fx.long.filter(([s, d]) => s + d > t0);
    const keys = fx.ev.filter(([n, s]) => re.test(n) && s >= t0);
    const mx = (a) => Math.max(0, ...a.map(([, , d]) => d));
    return { maxLong: Math.max(0, ...longs.map(([, d]) => d)), longs: longs.slice(0, 6), maxInput: mx(keys), maxTap: mx(keys.filter(([n]) => /^pointer|click|mouse/.test(n))),
      maxKey: mx(keys.filter(([n]) => /^key|input|beforeinput/.test(n))), inputs: keys.length, slowest: keys.sort((a, c) => c[2] - a[2]).slice(0, 4) };
  }, [t0, isInput.source]);
  const typed = (await q.locator("#login-username").inputValue()) === "admin";
  await ctx.close();
  // input-to-paint on this runner without the festival is the bar (software rendering on CI is slow at 1366)
  const bar = Math.max(LONG_MS, control * 1.5 + 50);
  return { hero, control, bar, typed, ...perf, pass: hero !== "webgl" && perf.maxLong < LONG_MS && perf.maxInput <= bar && typed };
}
for (const [w, h] of [[390, 844], [1366, 768]]) {
  let r = await festivalAlone(w, h), tries = 1;
  console.log(`perf ${w} (festival + flat logo, try 1): ${JSON.stringify(r)}`);
  if (!r.pass) { r = await festivalAlone(w, h); tries = 2; console.log(`perf ${w} (festival + flat logo, try 2): ${JSON.stringify(r)}`); }
  ok(`festival alone ${w} (${r.hero} logo): no long task blocks input from take-off to settled (max ${r.maxLong} ms < ${LONG_MS}, try ${tries})`, r.hero !== "webgl" && r.maxLong < LONG_MS, JSON.stringify(r.longs));
  ok(`festival alone ${w}: tap + typing during the flight respond as fast as without the festival (slowest ${r.maxInput} ms ≤ ${Math.round(r.bar)}: tap ${r.maxTap}, keystroke ${r.maxKey}, control ${r.control} ms, try ${tries})`, r.maxInput <= r.bar && r.typed, JSON.stringify(r.slowest));
}
for (const [w, h] of [[390, 844], [1366, 768]]) {   // Uttarayan kites (owner 2026-12-27 21:02)
  let r = await festivalAlone(w, h, KITES), tries = 1;
  console.log(`perf ${w} (kites + flat logo, try 1): ${JSON.stringify(r)}`);
  if (!r.pass) { r = await festivalAlone(w, h, KITES); tries = 2; console.log(`perf ${w} (kites + flat logo, try 2): ${JSON.stringify(r)}`); }
  ok(`kites alone ${w} (${r.hero} logo): no long task blocks input from take-off to settled (max ${r.maxLong} ms < ${LONG_MS}, try ${tries})`, r.hero !== "webgl" && r.maxLong < LONG_MS, JSON.stringify(r.longs));
  ok(`kites alone ${w}: tap + typing during the flight respond as fast as without the festival (slowest ${r.maxInput} ms ≤ ${Math.round(r.bar)}: tap ${r.maxTap}, keystroke ${r.maxKey}, control ${r.control} ms, try ${tries})`, r.maxInput <= r.bar && r.typed, JSON.stringify(r.slowest));
}

// Reduced motion: one still premium frame — the sleigh parked in the sky, snow still, settled at once.
for (const [w, h] of [[390, 844], [1366, 768]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
  const q = await ctx.newPage();
  await q.goto(URL, { waitUntil: "load" });
  await q.locator(".fx--login[data-fx-phase]").waitFor({ state: "attached", timeout: 15000 });
  await q.waitForTimeout(600);
  await q.screenshot({ path: `${SHOTS}/login-fx-${w}-reduced-motion.png` });
  const r = await q.evaluate(() => {
    const fx = document.querySelector(".fx--login"), sl = fx.querySelector(".fx-sleigh svg");
    const band = fx.querySelector(".fx-band--top").getBoundingClientRect(), s = sl.getBoundingClientRect();
    const logo = document.querySelector(".lg-poster .lg-logo2d").getBoundingClientRect(), card = document.querySelector(".lg-card").getBoundingClientRect();
    const hit = (a, c) => a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top;
    const moving = [...fx.querySelectorAll("*")].some((el) => el.getAnimations().some((a) => a.playState === "running"));
    return { phase: fx.dataset.fxPhase, parked: getComputedStyle(fx.querySelector(".fx-sleigh")).visibility === "visible" && s.left >= band.left - 1 && s.right <= band.right + 1 && s.top >= band.top - 1,
      apart: !hit(s, logo) && !hit(s, card), moving };
  });
  ok(`reduced motion ${w}: settled at once, nothing moves`, r.phase === "settled" && !r.moving, JSON.stringify(r));
  ok(`reduced motion ${w}: the sleigh is parked in the sky, clear of the logo and the card`, r.parked && r.apart, JSON.stringify(r));
  await ctx.close();
}

ok("no page errors", errs.length === 0, errs.join(" | "));
ok("no console errors", cons.filter((c) => !/Failed to load resource|favicon|\[BOOT\] Supabase NOT configured|WebGL|context lost/i.test(c)).length === 0, cons.join(" | "));
console.log(`screenshots: ${SHOTS}`);
await done(b);
