// motion4 (2026-12-09) — visual-only motion layer. Pins the contract the owner asked for:
// named tokens, a global reduced-motion switch, Machine Tracker skipped, transform/opacity only,
// and the count-up hook keeping the real number in the DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const css = read("src/shared/ui/motion4.css");

test("motion4: tokens exist; reduced motion zeroes ONLY its own tokens, never the --m-* Machine Tracker reads", () => {
  for (const t of ["--dur-fast: 140ms", "--dur-base: 200ms", "--dur-slow: 280ms", "--ease-in-out:", "--ease-spring:"]) assert.ok(css.includes(t), t);
  assert.match(read("src/world-ui.css"), /--ease-out: cubic-bezier/);
  const rm = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(rm, /--dur-base: \.01ms/);
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(code, /--m-[\w-]+\s*:/, "motion4.css must never set a Motion v2 --m-* token (mtMotion.css reads them)");
  assert.doesNotMatch(code, /(^|[\s,{}])\*(:[\w-]+(\([^)]*\))?|::[\w-]+)*\s*[,{]/m, "no universal-selector rule (it would reach Machine Tracker); main already has the global switch");
  // the global reduced-motion switch on main is still there
  assert.match(read("src/index.css"), /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{/);
  assert.match(read("src/world-ui.css"), /:not\(\.mt-premium\):not\(\.mt-premium \*\):not\(\.animate-spin\)/);
});

test("motion4: imported once from main.jsx; Machine Tracker skipped by every moving rule", () => {
  assert.equal((read("src/main.jsx").match(/shared\/ui\/motion4\.css/g) || []).length, 1);
  for (const m of css.matchAll(/^\s*([^@{}\n][^{}\n]*)\{[^}]*\banimation:\s*m4-(rise|shake)/gm)) assert.match(m[1], /:not\(\.mt-premium \*\)/, m[1]);
});

test("motion4: keyframes move only transform / opacity", () => {
  for (const k of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\}\s*\}/g)) {
    const props = [...k[2].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
    assert.deepEqual(props.filter((p) => p !== "transform" && p !== "opacity"), [], k[1]);
  }
});

test("motion4: Count keeps the real number as its text; the count-up is display only", () => {
  const count = read("src/shared/ui/Count.jsx");
  assert.match(count, /useCountUp\(elRef, value, \{ intro, locales, format \}\)/);
  assert.match(count, /<span ref=\{elRef\} className=\{cls\} \{\.\.\.rest\}>\{text\}<\/span>/);
  const hook = read("src/shared/motion/useCountUp.js");
  assert.match(hook, /claimFirstShow\(`count:\$\{intro\}`\)/);
  assert.match(hook, /startCountIntro\(elRef\.current, Number\(value\)/);
});
