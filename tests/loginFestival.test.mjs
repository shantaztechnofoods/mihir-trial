// Login festival animation (login-fx, owner 2026-12-11 13:5x): Santa flies across the login sky ONCE, on
// phones too, starting at once; the scene then settles; the logo never jumps when the 3D logo gives up.
// The browser proof (screenshots, long tasks, logo place) is tests/e2e/login-festival.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// festiveArt.js imports its CSS (a Vite chunk); load the JS alone for the pure helpers.
const art = read("src/shared/festive/festiveArt.js").replace(/^import "\.\/festive\.css";$/m, "");
const dir = mkdtempSync(join(tmpdir(), "loginfx-"));
writeFileSync(join(dir, "festiveArt.mjs"), art);
const { loginBands, flightSeconds, SLEIGH_MIN_BAND, festiveMarkup, afterPaint, cancelAfterPaint } = await import(pathToFileURL(join(dir, "festiveArt.mjs")).href);
const css = read("src/shared/festive/festive.css");
const page = read("src/app/LoginPage.jsx");

test("phone 390x844: the sky band above the logo (~86 px) is big enough for Santa's sleigh", () => {
  const host = { top: 0, left: 0, right: 390, bottom: 844 };
  const logo = { top: 98, bottom: 256, left: 28, right: 362 };
  const card = { top: 350, bottom: 760, left: 16, right: 374 };
  const b = loginBands(host, logo, card);
  assert.equal(b.top, 86);
  assert.equal(b.sleigh, true);
  assert.ok(SLEIGH_MIN_BAND <= 64);
});

test("laptop 1366x768: the sleigh flies in the band above the logo and the card", () => {
  const b = loginBands({ top: 0, left: 0, right: 1366, bottom: 768 }, { top: 168, bottom: 510, left: 60, right: 800 }, { top: 144, bottom: 624, left: 862, right: 1318 });
  assert.equal(b.top, 132); assert.equal(b.sleigh, true);
});

test("a very short sky (360x640) parks no sleigh over the logo", () => {
  const b = loginBands({ top: 0, left: 0, right: 360, bottom: 640 }, { top: 62, bottom: 205, left: 28, right: 332 }, { top: 260, bottom: 600, left: 16, right: 344 });
  assert.equal(b.sleigh, false);
});

test("the flight is calm on every screen (4.5-8 s)", () => {
  assert.equal(flightSeconds(390), 4.5);
  assert.ok(flightSeconds(1366) > 6 && flightSeconds(1366) < 7);
  assert.equal(flightSeconds(1920), 8);
  assert.equal(flightSeconds(undefined), 4.5);
});

test("the login sleigh flies once (not a 52 s loop) and starts at once, transform only", () => {
  const rule = css.match(/\.fx--login \.fx-sleigh \{[^}]*animation:\s*([^;]+);/);
  assert.ok(rule, "login sleigh has its own flight animation");
  assert.match(rule[1], /fx-flight/);
  assert.match(rule[1], /\s1\s+both$/, "one iteration, held at the end");
  assert.doesNotMatch(rule[1], /infinite/);
  const flight = css.match(/@keyframes fx-flight \{([^]*?)\}\s*\n/)[1] + css.match(/@keyframes fx-swoop \{([^]*?)\n\}/)[1];
  assert.doesNotMatch(flight.replace(/animation-timing-function:[^;]+;/g, ""), /\b(left|top|width|height|margin)\s*:/, "only transform in the flight keyframes");
});

test("phones keep the login sleigh (only the Dashboard sleigh hides on phones)", () => {
  const phone = css.match(/@media \(max-width: 767\.98px\) \{\n([^]*?)\n\}/g).join("\n");
  assert.doesNotMatch(phone, /(^|,)\s*\.fx-sleigh\s*[,{]/m, "no bare .fx-sleigh display:none on phones");
  assert.match(phone, /\.fx--dash \.fx-sleigh/);
});

test("settled scene: snow, stars, moon halo and the greeting glow keep breathing; reduced motion is one still frame", () => {
  assert.match(css, /\.fx--login\.fx-settled \.fx-sleigh \{ visibility: hidden; \}/);
  assert.match(css, /\.fx-stars \{[^}]*fx-twinkle[^}]*infinite/);
  assert.match(css, /\.fx-greet::before \{[^}]*fx-glow[^}]*infinite/);
  const reduce = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduce, /\.fx \*[^{]*\{ animation: none !important; \}/);
  assert.match(reduce, /\.fx--login\.fx-settled \.fx-sleigh \{ visibility: visible; \}/);
  const m = festiveMarkup("login", { theme: "xmas", greeting: "Merry Christmas" });
  assert.match(m, /fx-stars/); assert.match(m, /fx-sleigh/);
});

test("the login scene paints eagerly (before the 3D intro), not on an idle callback", () => {
  assert.match(page, /<FestiveLayer place="login" mode=\{festiveMode\} delay=\{0\} eager \/>/);
  assert.match(page, /<FestiveLayer place="card" mode=\{festiveMode\} delay=\{0\} eager \/>/);
});

test("the logo never jumps: when the 3D logo gives up, the flat logo stays in the 3D place and shows at once", () => {
  assert.match(page, /setHeroFellBack\(true\)/);
  assert.match(page, /const flat = \(hero === "still" \|\| hero === "css"\) && !heroFellBack;/);
  assert.match(page, /heroFellBack \? " is-back" : ""/);
  assert.match(read("src/world-ui.css"), /\.lg-poster\.is-back \{ transition: none; \}/);
});

test("no stutter at the start: snow and Santa wait (hold) until the 3D logo is up, at most 6 s", () => {
  assert.match(css, /\.fx--login\.fx-hold \.fx-sleigh, \.fx--login\.fx-hold \.fx-sleigh-arc, \.fx--login\.fx-hold \.fx-snow \{ animation-play-state: paused; \}/);
  assert.match(art, /host\.dataset\.fxPhase = "hold"; host\.classList\.add\("fx-hold"\);/);
  assert.match(art, /root\.getAttribute\("data-logo3d"\) === "started"/);
  assert.match(art, /capTimer = setTimeout\(fly, 6000\)/);
});

test("typing never competes with the animation: a tap / key ends the flight and rests everything but the snow", () => {
  assert.match(art, /document\.addEventListener\("keydown", onType, true\)/);
  assert.match(art, /document\.addEventListener\("pointerdown", onType, true\)/);
  assert.match(art, /host\.classList\.add\("fx-quiet"\)/);
  assert.match(css, /\.fx\.fx-quiet \*:not\(\.fx-snow\)[^{]*\{ animation-play-state: paused !important; \}/);
});

// fix/login-festival-flake (2026-12-14): the first tap in the form also ended the flight in the SAME frame, so
// the tap's paint carried the whole scene's restyle (CI: tap frame 224-248 ms vs 112-128 ms without the
// festival). The restyle now waits until the tap has painted (yield to paint, INP).
test("the tap that ends the flight paints first: the scene's restyle runs only after the next frame", async () => {
  const order = [];
  let frame = null;
  const raf = (cb) => { frame = cb; return 7; };
  afterPaint(() => order.push("restyle"), raf);
  order.push("tap handler done");
  assert.deepEqual(order, ["tap handler done"], "nothing runs inside the tap's handler");
  frame(); order.push("frame painted");
  assert.deepEqual(order, ["tap handler done", "frame painted"], "nothing runs inside the frame's rAF either");
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(order, ["tap handler done", "frame painted", "restyle"]);
  // cancel (the login page unmounts before the frame): nothing runs
  let ran = false, cancelled = 0;
  const h = afterPaint(() => { ran = true; }, (cb) => { frame = cb; return 9; });
  cancelAfterPaint(h, (id) => { cancelled = id; });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(cancelled, 9); assert.equal(ran, false);
  // a busy main thread (no frame for a long time): the restyle still runs within the cap — the flight ends at once
  const order2 = [];
  afterPaint(() => order2.push("restyle"), () => 11, 10);   // this frame never comes
  assert.deepEqual(order2, []);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(order2, ["restyle"], "capped: runs without waiting for a frame");
  // the frame and the cap both come: the restyle runs exactly once
  let n = 0; let f2 = null;
  afterPaint(() => { n += 1; }, (cb) => { f2 = cb; return 12; }, 10);
  f2(); await new Promise((r) => setTimeout(r, 30));
  assert.equal(n, 1);
  // no rAF (old browser / tests): still deferred, never synchronous
  let late = false; afterPaint(() => { late = true; }, null); assert.equal(late, false);
  await new Promise((r) => setTimeout(r, 5)); assert.equal(late, true);
});

test("the tap / key handler itself never restyles the scene: fx-quiet and settled are set inside afterPaint", () => {
  const handler = art.slice(art.indexOf("onType = (e) => {"), art.indexOf("document.addEventListener(\"focusin\", onType, true)"));
  const sync = handler.slice(0, handler.indexOf("afterPaint("));
  assert.ok(handler.includes("quietTimer = afterPaint(() => {"), "restyle deferred");
  assert.doesNotMatch(sync, /classList\.add\("fx-(quiet|settled)"\)|fxPhase = "settled"/, "no restyle before the paint");
  assert.match(art, /cancelAfterPaint\(quietTimer\)/, "unmount cancels a pending restyle");
});
