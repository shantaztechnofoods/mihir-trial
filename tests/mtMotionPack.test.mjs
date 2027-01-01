// Machine Tracker motion pack (2026-12-15, owner 23:37). Visual only: pins the maths and
// the CSS contract (Motion v2 tokens, transform / opacity only, a reduced-motion path for
// every effect, no endless repaint loop on a late ring).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sheetDimFor, sheetRubber, sheetCloseMs } from "../src/utils/worldMotion.js";
import { deltaChipText, shouldShowDelta, DELTA_SETTLE_MS, DELTA_OWN_MS } from "../src/shared/ui/countDelta.js";
import { turnedLate } from "../src/modules/machine-tracker/mtMotionPack.js";

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("item 2: sheet drag — dim follows the finger, rubber band ≤ 12 px, flick closes in 140–240 ms", () => {
  assert.equal(sheetDimFor(0, 600), 1);
  assert.equal(sheetDimFor(300, 600), 0.7);
  assert.equal(sheetDimFor(900, 600), 0.4);            // never below 0.4
  assert.equal(sheetDimFor(-50, 600), 1);
  assert.equal(sheetRubber(10), 0);                    // downward: no rubber band
  assert.equal(sheetRubber(-9), 6);
  assert.equal(sheetRubber(-400), 12);                 // capped
  assert.equal(sheetCloseMs(500, 5), 140);             // fast flick
  assert.equal(sheetCloseMs(500, 0.1), 240);           // slow drag
  assert.equal(sheetCloseMs(160, 0), 200);             // 160 px at the 0.8 px/ms floor
});

test("item 2: the old close rules stay exactly as they were", () => {
  const src = read("src/utils/worldMotion.js");
  assert.match(src, /if \(\(dy > 120 \|\| \(dy > 40 && v > 0\.6\)\) && btn && !btn\.disabled\)/);
  assert.match(src, /const v = dy \/ Math\.max\(1, performance\.now\(\) - t0\);/);
  assert.match(src, /btn\.click\(\);/);
  const css = noComments(read("src/shared/ui/sheet.css"));
  assert.match(css, /\.modal-backdrop\.wu-dragging::before \{[^}]*opacity: var\(--wu-dim, 1\)/);
});

test("item 7: live +1 chip — text and when it may show", () => {
  assert.equal(deltaChipText(1), "+1");
  assert.equal(deltaChipText(-2), "−2");
  assert.equal(deltaChipText(0), "");
  const base = { before: 3, after: 4, bornAt: 0, now: 10_000, lastUserAt: 0 };
  assert.equal(shouldShowDelta(base), true);
  assert.equal(shouldShowDelta({ ...base, now: DELTA_SETTLE_MS - 1 }), false, "not in the first 1.5 s");
  assert.equal(shouldShowDelta({ ...base, lastUserAt: base.now - DELTA_OWN_MS + 1 }), false, "not the user's own change");
  assert.equal(shouldShowDelta({ ...base, before: 0, firstChange: true }), false, "0 → N is the data arriving");
  assert.equal(shouldShowDelta({ ...base, after: 3 }), false);
  assert.equal(shouldShowDelta({ ...base, before: "—" }), false);
});

test("item 7: delta is opt-in; without it Count renders exactly as before", () => {
  const src = read("src/shared/ui/Count.jsx");
  assert.match(src, /delta = false/);
  assert.match(src, /return delta \? <span className="wu-delta-wrap">\{plain\}\{chip\}<\/span> : plain;/);
  assert.match(src, /className="wu-delta" aria-hidden="true"/);
  // 2026-12-25 15:04 (owner "decision aap lo" on "every count in ONE place"): the summary boxes are the Factory line band's summary line.
  assert.match(read("src/modules/machine-tracker/MtNavSummary.jsx"), /<Count value=\{c\.value\} intro="mt" delta \/>/);
});

test("item 3: a cue only when a machine TURNS late — never on first sight", () => {
  const m = (o) => new Map(Object.entries(o).map(([k, late]) => [k, { late }]));
  assert.deepEqual(turnedLate(null, m({ "t:1": true })), []);
  assert.deepEqual(turnedLate(m({ "t:1": false, "r:1": false, "t:2": true }), m({ "t:1": true, "r:1": true, "t:2": true, "t:3": true })), ["t:1", "r:1"]);
  assert.deepEqual(turnedLate(m({ "t:1": true }), m({ "t:1": false })), []);
});

test("item 3: the late ring no longer loops (no per-frame SVG repaint); the dot pauses off screen", () => {
  const ring = noComments(read("src/modules/machine-tracker/timeRing.css"));
  assert.doesNotMatch(ring, /mt-tring-val\s*\{[^}]*infinite/);
  const pack = noComments(read("src/modules/machine-tracker/mtMotionPack.css"));
  assert.match(pack, /\[data-mt-off\] \.wu-timer\.is-bad::after \{ animation-play-state: paused; \}/);
  assert.match(pack, /html\.wu-lite \.wu-timer\.is-bad::after \{ animation: none;/);
  assert.doesNotMatch(pack, /infinite/);
});

test("motion pack CSS: keyframes move only transform / opacity; every effect has a reduced-motion path", () => {
  for (const f of ["src/modules/machine-tracker/mtMotionPack.css", "src/shared/ui/countDelta.css"]) {
    const css = noComments(read(f));
    for (const k of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)) {
      const props = [...k[2].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]).filter((p) => p !== "animation-timing-function");
      assert.deepEqual(props.filter((p) => p !== "transform" && p !== "opacity"), [], `${f} ${k[1]}`);
    }
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, f);
  }
  const pack = noComments(read("src/modules/machine-tracker/mtMotionPack.css"));
  const rm = pack.slice(pack.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  for (const sel of [".tc-form", "data-tc-phone-step", ".mt-turned-late", ".mt-flash::before", ".kpi-tile", "data-delay-card"]) assert.ok(rm.includes(sel), `reduced-motion path for ${sel}`);
  assert.match(pack, /html\.wu-lite \.tc-form \{ backdrop-filter: none !important;/);
});

test("item 1: the Trial Certificate form leaves through the same exit ghost", () => {
  const js = read("src/modules/machine-tracker/mtMotion.js");
  assert.match(js, /n\.classList\.contains\("tc-form"\)\) dialogGhost\(n\)/);
  assert.match(js, /if \(tcFill\) node\.setAttribute\("data-tc-fill", ""\)/);
});

test("item 8: late-joining panels keep their space (pure additions beside the real panels)", () => {
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /\{isAdminUser && !staffMode && !idleReady && <div className="mt-idle-slot mt-idle-delay wu-sk" aria-hidden="true" \/>\}/);
  assert.match(page, /\{!idleReady && \(staffMode \? \(isProdHead \|\| isAssemblyFloor \|\| isStoreDesk \|\| rackOnlyView\) : mtTab === "production"\) && <div className="mt-idle-slot mt-idle-rack wu-sk" aria-hidden="true" \/>\}/);
});

test("item 5: the list fade is decided after the commit (header + rows can land in one commit or two)", () => {
  const js = read("src/modules/machine-tracker/useMtListMotion.js");
  assert.match(js, /if \(sameRows\) s\.armed = now\(\) \+ ARM_MS;/, "rows one commit later: arm");
  assert.match(js, /else if \(play\(s, list, prev, rows\)\) quietListMotion\(400\);/, "rows in the same commit: play now");
  assert.match(js, /copy\.classList\.remove\("mt-list-card", "wu-row-in"\)/, "a ghost is never counted as a card");
  assert.doesNotMatch(js, /useRowMotion\(/, "no render-time key (it missed the same-commit case)");
});

test("item 8: kept space matches the real panels (measured 2026-12-16)", () => {
  const css = noComments(read("src/modules/machine-tracker/mtMotionPack.css"));
  assert.match(css, /\.mt-idle-delay \{ min-height: 272px; \}/);
  assert.match(css, /\.mt-idle-rack \{ min-height: 1160px; \}/);
  assert.match(css, /@media screen and \(min-width: 640px\) \{\s*\.mt-idle-rack \{ min-height: 820px; \}/);
  assert.match(css, /@media screen and \(min-width: 1024px\) \{\s*\.mt-idle-rack \{ min-height: 500px; \}/);
});
