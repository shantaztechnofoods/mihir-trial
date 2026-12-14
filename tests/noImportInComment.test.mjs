// 2026-12-14: an `import` placed after a `//` comment on the same line was silently
// commented out (MachinePage.jsx — "TrialGroupControls is not defined" on Live).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

test("no import statement hides inside a // comment", () => {
  const bad = [];
  for (const f of walk("src")) {
    fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      const c = line.indexOf("//");
      if (c < 0 || !/^\s*import\s/.test(line)) return;
      if (/\bimport\s*\{[^}]*\}\s*from\s*["']/.test(line.slice(c))) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test("MachinePage imports TrialGroupControls on a live line", () => {
  const src = fs.readFileSync("src/modules/machine-tracker/MachinePage.jsx", "utf8");
  const line = src.split("\n").find((l) => l.includes('import { TrialGroupControls }'));
  assert.ok(line, "import line exists");
  const imp = line.indexOf("import { TrialGroupControls }");
  const cmt = line.indexOf("//");
  assert.ok(cmt < 0 || imp < cmt, "the import must come before any // on its line");
});
