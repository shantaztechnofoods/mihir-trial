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
const { loginBands, flightSeconds, SLEIGH_MIN_BAND, festiveMarkup } = await import(pathToFileURL(join(dir, "festiveArt.mjs")).href);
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
  assert.match(css, /\.fx\.fx-quiet:not\(\.fx--login\[data-fest="kite"\]\) \*:not\(\.fx-snow\)[^{]*\{ animation-play-state: paused !important; \}/, "typing rests the scene (the kite login keeps flying, compositor only)");
});

// Premium Uttarayan scene (owner 2026-12-27 20:46 / 21:02): its own lazy chunk (kiteScene.js/.css), Christmas untouched.
const kcss = read("src/shared/festive/kiteScene.css");
const kjs = read("src/shared/festive/kiteScene.js").replace(/^import "\.\/kiteScene\.css";$/m, "").replace('from "./festiveArt.js"', 'from "./festiveArt.mjs"');
writeFileSync(join(dir, "kiteScene.mjs"), kjs);
const ks = await import(pathToFileURL(join(dir, "kiteScene.mjs")).href);

test("kite scene is a separate lazy chunk: FestiveLayer loads kiteScene.js only for the kite theme; festive.css has none of it", () => {
  assert.match(read("src/shared/festive/FestiveLayer.jsx"), /fest\.theme === "kite" \? import\("\.\/kiteScene\.js"\) : import\("\.\/festiveArt\.js"\)/);
  assert.doesNotMatch(css, /fx-k-|kiteScene/);
  assert.match(art, /opts && typeof opts\.markup === "function" \? opts\.markup : festiveMarkup/);
});

test("login scene: dawn sky + pre-dawn veil, rising sun, clouds, birds, far kite, 6 sky kites + 2 near kites, each with a manja", () => {
  const m = ks.kiteMarkup("login", { theme: "kite", greeting: "Happy Uttarayan" });
  assert.match(m, /fx-k-predawn/); assert.match(m, /fx-orb/); assert.match(m, /fx-cloud c1/); assert.match(m, /fx-birds/); assert.match(m, /fx-far/);
  const top = m.slice(m.indexOf("fx-band--top"), m.indexOf("fx-band--low"));
  assert.equal((top.match(/class="fx-kite k\d/g) || []).length, ks.TOP_KITES);
  assert.equal((m.slice(m.indexOf("fx-band--low")).match(/class="fx-kite k\d/g) || []).length, 2, "two near kites live in the low band (under the logo, left of the card)");
  assert.equal((m.match(/class="fx-manja"/g) || []).length, 8 + 1);
  assert.equal((m.match(/class="fx-kl"/g) || []).length, 8, "every login kite launches");
  assert.doesNotMatch(m, /fx-sleigh|fx-snow|fx-gifts/);
  assert.equal((ks.kiteMarkup("dash", { theme: "kite", greeting: null }).match(/class="fx-kite k\d/g) || []).length, 3);
  assert.match(ks.kiteMarkup("card", { theme: "kite", greeting: "Uttarayan is coming" }), /fx-bloom[^]*Uttarayan is coming/);
});

test("motion system: transform/opacity keyframes only, base = final frame, reduced motion still", () => {
  const frames = [...kcss.matchAll(/@keyframes ([\w-]+) \{([^\n]*)\}\s*$/gm)];
  assert.ok(frames.length >= 10, String(frames.length));
  for (const [, name, body] of frames) {
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]).filter((p) => p !== "animation-timing-function");
    const allowed = ["transform", "opacity"];
    props.forEach((p) => assert.ok(allowed.includes(p), `${name} animates ${p}`));
  }
  // entrances fill backwards (base styles are the final frame, so animation: none = the finished scene)
  for (const k of ["fx-k-dawn", "fx-k-sun", "fx-k-lx", "fx-k-ly", "fx-k-pay", "fx-k-flutter"]) assert.match(kcss, new RegExp(`${k} [^;]*backwards`), k);
  assert.match(kcss, /\.fx\.fx--login\.fx-k-hold\[data-fest="kite"\] \*[^{]*\{ animation-play-state: paused; \}/, "the entrance hold pauses by specificity");
  assert.match(css, /\.fx\.fx-paused \*[^{]*\{ animation-play-state: paused !important; \}/, "a hidden tab still pauses everything");
  assert.match(kcss, /\.fx\.fx-paused\[data-fest="kite"\] \.fx-orb::before \{ animation-play-state: paused; \}/, "the sun rays (a pseudo-element) pause on a hidden tab too");
  assert.match(kcss.slice(kcss.lastIndexOf("@media (prefers-reduced-motion: reduce)")), /\.fx-kp \{ transform: none; \}/);
});

test("phones: 3 kites (k4-k6 hidden below 1024 px, the low band hides there too), kites clear of the top edge", () => {
  assert.match(kcss, /\.fx-kite\.k4, \.fx--login\[data-fest="kite"\] \.fx-kite\.k5, \.fx--login\[data-fest="kite"\] \.fx-kite\.k6 \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 1023\.98px\) \{ \.fx-band--low \{ display: none; \} \}/);
  for (const m of kcss.matchAll(/\.fx-kite\.k[1-6] \{[^}]*--y: ([^;]+);/g)) assert.match(m[1], /\d+px/, `kite top keeps a px margin: ${m[1]}`);
});

test("parallax is capped at ±0.5 of the depth, and the entrance hold gives up after 6 s", () => {
  assert.deepEqual(ks.parallaxOffset(0, 0, 1000, 800), [-0.5, -0.5]);
  assert.deepEqual(ks.parallaxOffset(500, 400, 1000, 800), [0, 0]);
  assert.deepEqual(ks.parallaxOffset(5000, -90, 1000, 800), [0.5, -0.5]);
  assert.equal(ks.KITE_HOLD_CAP_MS, 6000);
  assert.ok(Math.max(...ks.SCENE_KITES.map((k) => k[8])) * 0.5 <= 12, "no layer moves more than 12 px");
});

// Silky-smooth pass (owner 2026-12-28 10:44 "smooth nai lag raha he ... mast smooth"). Measured root causes on
// main (headless Chromium, 1366): every kite drawing was repainted on every frame of the entrance and of the
// pointer parallax (~2,200 paints in 16 s; the stroke-dashoffset manja + CSS drop-shadow filter inside the
// moving layers, and --mx/--my inherited by the whole scene), plus a sky veil animating inside a mask.
test("silky smooth: no per-frame repaint sources in the kite scene (no filter, no dashoffset, no !important, no parallax variable)", () => {
  const rules = kcss.replace(/\/\*[^]*?\*\//g, "");
  assert.doesNotMatch(rules, /(^|[;{\s])filter\s*:/, "no CSS filter (shadows / sun glow are baked into the drawings)");
  assert.doesNotMatch(rules, /stroke-dash/, "the manja pays out with a scaleY, not stroke-dashoffset");
  assert.doesNotMatch(rules, /!important/, "specificity instead of !important");
  assert.doesNotMatch(rules, /var\(--m[xy]/, "parallax is not an inherited CSS variable");
  assert.doesNotMatch(rules, /\.fx-k-sky[^{]*\{[^}]*animation/, "the masked sky itself never animates");
  assert.match(rules, /\.fx-k-predawn \{ position: absolute;/, "the pre-dawn veil is the sky's sibling layer");
  // steady flight loops: constant keyframes (no var(): no per-frame style work), sine in-out, two keyframes
  for (const k of ["fx-k-drift", "fx-k-drift-s", "fx-k-sway", "fx-k-tail", "fx-k-dip", "fx-k-rays"]) {
    const m = rules.match(new RegExp(`@keyframes ${k} \\{([^\\n]*)\\}\\s*$`, "m"));
    assert.ok(m, `${k} exists`); assert.doesNotMatch(m[1], /var\(/, `${k} has constant keyframes`);
  }
  for (const k of ["fx-k-drift", "fx-k-sway", "fx-k-tail"]) assert.match(rules, new RegExp(`animation: ${k} var\\(--d\\w+\\) var\\(--k-sine\\)[^;]*infinite alternate`), `${k}: sine, alternate (no mid-swing stall)`);
  const svg = ks.kiteSvg("t", "#000", "#fff", 1, 0);
  assert.doesNotMatch(svg, /filter|stroke-dash|pathLength/);
  assert.equal((svg.match(/<svg /g) || []).length, 3, "kite, manja and tassel are three drawings (three layers)");
  assert.ok(svg.indexOf('class="fx-manja"') > svg.indexOf("</svg>"), "the kite drawing is first (tests read k.querySelector('svg'))");
});

test("silky smooth: kites never move in sync, parallax writes one transform per layer, every timer is cleared", () => {
  const m = ks.kiteMarkup("login", { theme: "kite", greeting: null });
  const styles = [...m.matchAll(/class="fx-kite k\d" style="([^"]+)"/g)].map((x) => x[1]);
  assert.equal(styles.length, 8);
  for (const v of ["--dl", "--dl2", "--dl3", "--in"]) {
    const vals = styles.map((st) => st.match(new RegExp(`${v}:([^;]+)`))[1]);
    assert.equal(new Set(vals).size, vals.length, `${v} differs for every kite`);
  }
  assert.equal(ks.KITE_IN_MS + 7 * ks.KITE_STAGGER_MS + 1800 <= ks.KITE_FLIGHT_AT_MS + 200, true, "the last kite has taken off when the scene reports flight");
  assert.ok(ks.PARALLAX_EASE > 0 && ks.PARALLAX_EASE < 0.2);
  assert.match(kjs, /el\.style\.transform = `translate3d\(/);
  assert.doesNotMatch(kjs, /setProperty\("--m[xy]"/);
  assert.match(kjs, /settleT = setTimeout\(go, 250\)/);
  assert.match(kjs, /return \(\) => \{[^}]*clearTimeout\(settleT\)/, "the 250 ms settle timer is cleared on unmount (watcher note)");
  assert.match(m, /class="fx-k-layer" data-d="3"/); assert.match(m, /class="fx-kp" data-d="22"/);
});
