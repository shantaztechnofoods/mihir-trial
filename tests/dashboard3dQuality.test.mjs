// tests/dashboard3dQuality.test.mjs — regression-hunt 08 items #3 and #4 (2026-12-07).
// #3: the "no first 3D frame" timer must not count download time (photos + the
//     three.js chunk) on slow Wi-Fi, and its note must not blame the device.
// #4: normal 4 GB / 2-core laptops and tablets get the FULL scene again; the safe
//     scene is only for a genuinely weak GPU (software / blocklisted WebGL, #421 intent).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide3d, NOTE_TIMEOUT, NOTE_TOO_LIGHT } from "../src/modules/dashboard/gpuCheck.js";

const view = readFileSync(new URL("../src/modules/dashboard/Line3DView.jsx", import.meta.url), "utf8");

test("#4: 4 GB / 2-core devices with a real GPU get the full 3D scene", () => {
  assert.equal(decide3d({ webgl: true, deviceMemory: 4, cores: 8 }).mode, "full");
  assert.equal(decide3d({ webgl: true, deviceMemory: 4, cores: 4 }).mode, "full");
  assert.equal(decide3d({ webgl: true, deviceMemory: 8, cores: 2 }).mode, "full");
  assert.equal(decide3d({ webgl: true, deviceMemory: 4, cores: 2 }).mode, "full");
  assert.equal(decide3d({ webgl: true, deviceMemory: 2, cores: 2 }).mode, "full", "deviceMemory is a rough hint; only the GPU decides safe");
});

test("#4: the safe scene stays for a weak (software / blocklisted) GPU; Line for the lightest", () => {
  assert.equal(decide3d({ webgl: true, caveat: true, deviceMemory: 8, cores: 8 }).mode, "safe");
  assert.equal(decide3d({ webgl: true, caveat: true, deviceMemory: 4, cores: 2 }).mode, "safe");
  assert.equal(decide3d({ webgl: true, caveat: true }).mode, "safe");
  assert.deepEqual(decide3d({ webgl: true, caveat: true, deviceMemory: 2 }), { mode: "off", note: NOTE_TOO_LIGHT });
  assert.equal(decide3d({ webgl: true, deviceMemory: 1 }).mode, "off");
});

test("#3: the timeout note does not blame the device", () => {
  assert.doesNotMatch(NOTE_TIMEOUT, /device/i);
  assert.match(NOTE_TIMEOUT, /Showing Line\.$/);
});

test("#3: the 8 s timer starts only after the photos and the 3D code have loaded", () => {
  // No timer keyed on the device check alone (that one ran while assets were still downloading).
  assert.doesNotMatch(view, /setTimeout\([^;]*NOTE_TIMEOUT[^;]*\}, ms\);\s*return \(\) => clearTimeout\(t\);\s*\}, \[gpu\]\);/);
  // The timer is armed inside the scene effect (which waits for `photos`), after loadLine3d() resolves.
  const scene = view.slice(view.indexOf("// 2. Scene:"), view.indexOf("function start("));
  assert.match(scene, /if \(!photos \|\| !glRef\.current \|\| !gpu/, "scene effect waits for the photos");
  assert.match(scene, /loadLine3d\(\)\.then\(\(mod\) => \{[^]*?armTimeout\(\)[^]*?start\(mod\)/, "timer armed after the three.js chunk arrives");
  assert.match(scene, /clearTimeout\(timer\)/, "timer cleared on unmount / rebuild");
  assert.match(view, /LOAD_TIMEOUT_MS/);
  assert.match(view, /window\.__dash3dTimeoutMs/, "e2e hook kept");
});

test("2026-12-18: the 8 s timer starts only once the 3D area is on screen (phone, 3D opened below the screen edge)", () => {
  // line3d.js draws its first frame only while the canvas is visible (IntersectionObserver), so a timer that
  // ran while the area was below the screen edge always fired "took too long" on the Dashboard v2 phone layout.
  const scene = view.slice(view.indexOf("// 2. Scene:"), view.indexOf("function start("));
  assert.match(scene, /new IntersectionObserver\(\(es\) => \{ if \(es\.some\(\(e\) => e\.isIntersecting\)\)[^]*?arm\(\)/, "timer armed when the 3D area intersects");
  assert.match(scene, /seen\.observe\(glRef\.current\)/, "observes the 3D canvas host");
  assert.match(scene, /seen\?\.disconnect\(\)/, "observer released on unmount / first sight");
  assert.match(scene, /typeof IntersectionObserver === "undefined"[^]*?arm\(\)/, "no IntersectionObserver → old behaviour (timer at once)");
});
