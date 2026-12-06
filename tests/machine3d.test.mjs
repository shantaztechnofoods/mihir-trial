// tests/machine3d.test.mjs — Machine "3D view" rotation rules (2026-12-06).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AZIMUTH_LIMIT, POLAR_MIN, POLAR_MAX, HOME, clampRotation, dragRotation,
  springStep, stepRotation, isSettled, keyRotation, cappedPixelRatio,
} from "../src/modules/machine-tracker/machine3dControls.js";

const deg = (r) => (r * 180) / Math.PI;

test("azimuth is clamped to ±90° (180° total) and tilt to a small range", () => {
  assert.equal(deg(AZIMUTH_LIMIT), 90);
  assert.deepEqual(clampRotation({ azimuth: 5, polar: 9 }), { azimuth: AZIMUTH_LIMIT, polar: POLAR_MAX });
  assert.deepEqual(clampRotation({ azimuth: -5, polar: -9 }), { azimuth: -AZIMUTH_LIMIT, polar: POLAR_MIN });
  assert.deepEqual(clampRotation({ azimuth: 0.4, polar: HOME.polar }), { azimuth: 0.4, polar: HOME.polar });
  assert.ok(deg(POLAR_MAX - POLAR_MIN) < 20, "tilt range stays small");
});

test("bad input falls back to home", () => {
  assert.deepEqual(clampRotation(null), { ...HOME });
  assert.deepEqual(clampRotation({ azimuth: NaN, polar: Infinity }), { ...HOME });
});

test("a full-width drag turns 180° at most and never past the limit", () => {
  const r = dragRotation(HOME, -400, 0, 400);
  assert.ok(Math.abs(r.azimuth - AZIMUTH_LIMIT) < 1e-9);
  const far = dragRotation(r, -5000, 0, 400);
  assert.equal(far.azimuth, AZIMUTH_LIMIT);
  const back = dragRotation(HOME, 99999, 99999, 400);
  assert.equal(back.azimuth, -AZIMUTH_LIMIT);
  assert.equal(back.polar, POLAR_MAX);
});

test("spring returns gently to home without leaving the limits", () => {
  let cur = { azimuth: AZIMUTH_LIMIT, polar: POLAR_MAX }, vel = { azimuth: 0, polar: 0 };
  let maxOver = 0;
  for (let i = 0; i < 240 && !isSettled(cur, vel, HOME); i++) {
    ({ rotation: cur, velocity: vel } = stepRotation(cur, vel, HOME, 1 / 60));
    assert.ok(Math.abs(cur.azimuth) <= AZIMUTH_LIMIT && cur.polar >= POLAR_MIN && cur.polar <= POLAR_MAX);
    maxOver = Math.max(maxOver, -cur.azimuth);
  }
  assert.ok(isSettled(cur, vel, HOME), "settles within 4 s");
  assert.ok(maxOver < 0.06, `no big overshoot (${deg(maxOver).toFixed(1)}°)`);
});

test("spring step caps dt so one slow frame cannot fling the model", () => {
  const a = springStep(1, 0, 0, 5);
  const b = springStep(1, 0, 0, 0.05);
  assert.deepEqual(a, b);
});

test("keys turn in 15° steps, clamp, and Home resets", () => {
  const l = keyRotation(HOME, "ArrowLeft");
  assert.ok(Math.abs(deg(l.azimuth) - 15) < 1e-9);
  let r = HOME; for (let i = 0; i < 20; i++) r = keyRotation(r, "ArrowRight");
  assert.equal(r.azimuth, -AZIMUTH_LIMIT);
  assert.deepEqual(keyRotation(r, "Home"), { ...HOME });
  assert.equal(keyRotation(HOME, "Enter"), null);
});

test("pixel ratio is capped", () => {
  assert.equal(cappedPixelRatio(3, true), 1.5);
  assert.equal(cappedPixelRatio(3, false), 1.75);
  assert.equal(cappedPixelRatio(1, false), 1);
  assert.equal(cappedPixelRatio(undefined, false), 1);
});

test("three.js loads only from the lazy sheet, never from MachinePage itself", () => {
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  const btn = readFileSync(new URL("../src/modules/machine-tracker/Machine3DButton.jsx", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("../src/modules/machine-tracker/Machine3DSheet.jsx", import.meta.url), "utf8");
  for (const src of [page, btn, sheet]) assert.ok(!/from\s+["']three["']/.test(src), "no static three import");
  assert.match(btn, /lazy\(\(\) => import\("\.\/Machine3DSheet\.jsx"\)\)/);
  assert.match(sheet, /import\("\.\/machine3dScene\.js"\)/);
  const scene = readFileSync(new URL("../src/modules/machine-tracker/machine3dScene.js", import.meta.url), "utf8");
  assert.match(scene, /forceContextLoss\(\)/, "context released on close");
  assert.match(scene, /webglcontextlost/, "context loss falls back to 2D");
  assert.ok(!/addEventListener\(\s*["']wheel/.test(scene), "no zoom");
});

test("3D badge sits inside the 64px photo and never styles the time ring", () => {
  const css = readFileSync(new URL("../src/modules/machine-tracker/machine3d.css", import.meta.url), "utf8");
  const badge = css.match(/\.m3d-badge\s*\{([^}]*)\}/)[1];
  assert.match(badge, /position:\s*absolute/);
  assert.match(badge, /left:\s*50%/);
  assert.match(badge, /bottom:\s*4px/);
  const w = +badge.match(/width:\s*(\d+)px/)[1], h = +badge.match(/height:\s*(\d+)px/)[1];
  // Fits inside a 64px circle at the bottom centre (works for a round photo mask too).
  const halfChord = Math.sqrt(32 ** 2 - (32 - 4 - h) ** 2);
  assert.ok(w / 2 <= halfChord, `badge ${w}x${h} fits the round mask (${halfChord.toFixed(1)})`);
  const btn = css.match(/\.m3d-photo-btn\s*\{([^}]*)\}/)[1];
  assert.ok(!/(^|[^-])(width|height)\s*:/.test(btn), "the photo button never sets a size: the photo stays 64px");
  assert.ok(!/mt-tring/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "no rule touches .mt-tring* classes");
});

test("staff card: time ring outside, 64px photo inside, 3D badge inside the photo", () => {
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /<Machine3DButton machine=\{m \|\| h\} photoUrl=\{url\}>\{\(badge\) => \(\s*<TimeRing [^>]*><BomPhotoThumb url=\{url\} size=\{64\}[\s\S]*?\/>\{badge\}<\/TimeRing>/);
});
