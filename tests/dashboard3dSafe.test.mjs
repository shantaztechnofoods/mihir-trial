// Dashboard 3D view must never hang or crash a weak PC / TV (TV sweep, 2026-12-06).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide3d, probeGpu, LOAD_TIMEOUT_MS, NOTE_NO_WEBGL, NOTE_TOO_LIGHT, NOTE_TIMEOUT, NOTE_LOST } from "../src/modules/dashboard/gpuCheck.js";

const src = (f) => readFileSync(new URL(`../src/modules/dashboard/${f}`, import.meta.url), "utf8");

test("3D safe: decide3d picks full / safe / off from the device", () => {
  assert.deepEqual(decide3d({ webgl: false }), { mode: "off", note: NOTE_NO_WEBGL });
  assert.equal(decide3d({ webgl: true, deviceMemory: 8, cores: 8 }).mode, "full");
  assert.equal(decide3d({ webgl: true }).mode, "full", "unknown memory / cores → full");
  assert.equal(decide3d({ webgl: true, caveat: true, deviceMemory: 8, cores: 8 }).mode, "safe", "software GPU → safe");
  // regression-hunt 08 #4 (owner-approved 2026-12-07): a 4 GB / 2-core device with a real GPU keeps the full scene.
  assert.equal(decide3d({ webgl: true, deviceMemory: 4, cores: 8 }).mode, "full");
  assert.equal(decide3d({ webgl: true, deviceMemory: 8, cores: 2 }).mode, "full");
  assert.deepEqual(decide3d({ webgl: true, deviceMemory: 1 }), { mode: "off", note: NOTE_TOO_LIGHT });
  assert.equal(decide3d({ webgl: true, cores: 1 }).mode, "off");
  assert.equal(decide3d({ webgl: true, caveat: true, deviceMemory: 2 }).mode, "off", "software GPU on a 2 GB box → Line");
  for (const n of [NOTE_NO_WEBGL, NOTE_TOO_LIGHT, NOTE_TIMEOUT, NOTE_LOST]) assert.match(n, /^[\x20-\x7E]+$/, "English, plain ASCII");
  for (const n of [NOTE_NO_WEBGL, NOTE_TOO_LIGHT, NOTE_TIMEOUT, NOTE_LOST]) assert.match(n, /Showing Line\.$/);
});

test("3D safe: probeGpu reads failIfMajorPerformanceCaveat, deviceMemory and cores", () => {
  const fake = (fastOk, anyOk, nav) => ({
    navigator: nav,
    document: { createElement: () => ({ getContext: (_k, o) => ((o && o.failIfMajorPerformanceCaveat) ? (fastOk ? {} : null) : (anyOk ? { getExtension: () => ({ loseContext() {} }) } : null)) }) },
  });
  assert.deepEqual(probeGpu(fake(true, true, { deviceMemory: 8, hardwareConcurrency: 8 })), { webgl: true, caveat: false, deviceMemory: 8, cores: 8 });
  assert.deepEqual(probeGpu(fake(false, true, {})), { webgl: true, caveat: true, deviceMemory: null, cores: null });
  assert.deepEqual(probeGpu(fake(false, false, {})), { webgl: false, caveat: false, deviceMemory: null, cores: null });
  const boom = { navigator: {}, document: { createElement: () => { throw new Error("no canvas"); } } };
  assert.equal(probeGpu(boom).webgl, false, "a throwing canvas never crashes the probe");
});

test("3D safe: DPR is capped (2 desktop, 1.5 phone, 1 safe, big TV by width)", async () => {
  const { dprFor } = await import("../src/modules/dashboard/line3d.js");
  assert.equal(dprFor(3, {}), 2);
  assert.equal(dprFor(3, { lite: true }), 1.5);
  assert.equal(dprFor(2, { safe: true }), 1);
  assert.equal(dprFor(2, { width: 1800 }) <= 2560 / 1800 + 1e-9, true, "a 1800 px TV panel never gets a buffer wider than 2560 px");
  assert.equal(dprFor(1, { width: 4000 }), 1, "never below 1");
});

test("3D safe: the view falls back to Line (timeout, context lost, device check) and disposes", () => {
  const v = src("Line3DView.jsx"), l = src("line3d.js");
  assert.equal(LOAD_TIMEOUT_MS, 8000);
  assert.match(v, /check3d\(\)/, "device check runs before the scene");
  assert.match(v, /setTimeout\([^]*?failRef\.current\?\.\(NOTE_TIMEOUT\)[^]*?LOAD_TIMEOUT_MS|LOAD_TIMEOUT_MS[^]*?NOTE_TIMEOUT/, "load timeout → Line");
  assert.match(v, /onLost:[^\n]*NOTE_LOST/, "context lost → Line");
  assert.match(v, /safe,/, "safe mode reaches the renderer");
  assert.match(v, /api\.stop\(\)/, "scene disposed on unmount");
  assert.match(l, /addEventListener\("webglcontextlost"/);
  assert.match(l, /removeEventListener\("webglcontextlost"[^]*?forceContextLoss\(\)/, "own dispose is not reported as a crash");
  assert.match(l, /r\.dispose\(\); r\.forceContextLoss\(\)/);
  assert.match(l, /shadowMap\.enabled = !noShadow/);
  assert.match(l, /if \(!noEnv\) \{ const pmrem/, "safe mode skips the environment map");
  assert.doesNotMatch(l, /blending: dark \? THREE\.AdditiveBlending/, "no additive halos in safe mode");
  // the parent turns onFail into the Line view with a note
  const panel = src("ProductionLinePanel.jsx");
  assert.match(panel, /const fail3d = \(msg\) => \{ setView\("line"\); setNote3d\(msg\); \}/);
  assert.match(panel, /onFail=\{fail3d\}/);
});

test("3D safe: theme switch rebuilds only on a real light/dark flip; stage labels not shown twice", () => {
  const v = src("Line3DView.jsx"), css = src("line3d.css");
  assert.match(v, /if \(d !== was\) \{ was = d; setMountN/);
  assert.match(v, /className="f3-chips" ref=\{chipsRef\} data-wait=\{firstDone \? undefined : ""\}/, "chips wait for the first 3D frame (the poster already shows the labels)");
  assert.match(css, /\.f3-chips\[data-wait\] \{ visibility: hidden; \}/);
});
