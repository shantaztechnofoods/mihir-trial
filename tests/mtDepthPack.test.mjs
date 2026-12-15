// tests/mtDepthPack.test.mjs — Machine Tracker depth pack (owner 2026-12-15 23:37, visual only).
// Pins the budgets and gates: screen only (print untouched), off on cheap phones (html.wu-lite),
// every motion rule behind prefers-reduced-motion: no-preference, transform/opacity animation only,
// no Active Builds card / stepper styling (owner 2026-12-16 00:08), 3D scene ≤ 60k triangles, DPR ≤ 1.75.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cappedPixelRatio } from "../src/modules/machine-tracker/machine3dControls.js";
import { buildMachineModel } from "../src/modules/machine-tracker/machine3dModel.js";

const css = readFileSync(new URL("../src/modules/machine-tracker/mtDepth.css", import.meta.url), "utf8");
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
const btn = readFileSync(new URL("../src/modules/machine-tracker/Machine3DButton.jsx", import.meta.url), "utf8");

test("depth CSS is loaded with the Machine Tracker and stays inside its budget", () => {
  assert.match(btn, /import "\.\/mtDepth\.css";/);
  const min = bare.replace(/\s+/g, " ").length;
  assert.ok(min <= 3700, `mtDepth.css ~${min} bytes minified (≤3 KB + the 3D sheet part)`);
});

test("every rule is screen-only or forced-colors, and every styled selector skips html.wu-lite", () => {
  const top = bare.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  for (const m of top.matchAll(/@media([^{]+)\{/g)) {
    const q = m[1].trim();
    if (/^\((hover|pointer)/.test(q)) continue; // nested inside a screen block
    assert.ok(/^screen\b/.test(q) || q === "(forced-colors: active)", `unexpected @media ${q}`);
  }
  const screenPart = bare.slice(0, bare.indexOf("@media (forced-colors"));
  for (const sel of screenPart.matchAll(/^\s*(html[^{]*)\{/gm)) assert.match(sel[1], /html:not\(\.wu-lite\)/);
});

test("motion only without reduced motion, and it animates transform / opacity only", () => {
  const still = bare.slice(0, bare.indexOf("@media screen and (prefers-reduced-motion: no-preference)"));
  assert.doesNotMatch(still, /transition|animation|translate|scale\(|rotate/);
  for (const t of bare.matchAll(/transition:\s*([^;}]+)/g))
    for (const part of t[1].split(/,(?![^(]*\))/)) assert.match(part.trim(), /^(transform|opacity|translate|scale)\b/, part);
  for (const k of bare.matchAll(/@keyframes[^{]+\{([\s\S]*?\})\s*\}/g))
    for (const d of k[1].matchAll(/([a-z-]+)\s*:/g)) assert.ok(["transform", "opacity"].includes(d[1]), d[1]);
});

test("the Active Builds card and its stepper are not styled (owner 2026-12-16 00:08)", () => {
  assert.doesNotMatch(bare, /mt-card|mt-jstep|mt-jdot|mt-jline|data-step-glide|data-bead|mt-list-card/);
});

test("3D sheet budget: ≤ 60k triangles, DPR ≤ 1.75 (phone 1.5)", () => {
  for (const lite of [false, true]) {
    const m = buildMachineModel({ lite }); let tris = 0;
    m.group.traverse((o) => { if (o.isMesh) { const g = o.geometry; tris += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1); } });
    m.dispose();
    assert.ok(tris <= 60000, `${lite ? "lite" : "full"} model has ${tris} triangles`);
  }
  assert.equal(cappedPixelRatio(3, false), 1.75);
  assert.equal(cappedPixelRatio(3, true), 1.5);
});
