// Hardening H3 (2026-12-09) — typed numbers go through safeQty() (src/shared/num.js).
//
// `parseFloat(e.target.value) || 0` and `Number(e.target.value)` on a quantity box
// stored -5 when a worker typed a minus, turned a box cleared to retype into 0, and
// kept float noise past 4 decimals. Screen code (src/app, src/modules, src/shared)
// must read typed quantities with safeQty(e.target.value) instead.
//
// FROZEN modules (owner lock) are not changed by this guard; each such hit is listed
// below with the reason, and is fixed only when the owner opens that module.
import test from "node:test";
import assert from "node:assert/strict";
import { srcFiles, readSrc } from "./helpers/source.mjs";

const SCREEN_DIRS = ["src/app", "src/modules", "src/shared"];
const BANNED = /\b(parseFloat|Number)\(\s*\w+\.(target|currentTarget)\.value\s*\)/;

// "file::trimmed line start" → reason. Keep every entry's reason honest.
const ALLOW = {
  "src/modules/bom/BOMDrawer.jsx::parseFloat(e.target.value)":
    "FROZEN bom/ module (BOM edit qty box). Same fix as OutwardPage (safeQty) needs the owner to open the BOM module; the file is also at its size cap.",
  "src/modules/audit-trail/AuditHistoryPage.jsx::Number(e.target.value)":
    "Rows-per-page <select> with fixed options (25/50/100…), not a typed quantity: the value can never be blank, negative or fractional.",
};

test("guard: no parseFloat/Number(e.target.value) in screen code (use safeQty)", (t) => {
  const hits = [];
  const used = new Set();
  for (const dir of SCREEN_DIRS) {
    for (const f of srcFiles(dir)) {
      if (f === "src/shared/num.js") continue;
      readSrc(f).split("\n").forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        const m = line.match(BANNED);
        if (!m) return;
        const key = `${f}::${m[0]}`;
        if (key in ALLOW) { used.add(key); return; }
        hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 150)}`);
      });
    }
  }
  for (const k of Object.keys(ALLOW)) if (!used.has(k)) t.diagnostic(`stale allowlist entry (fixed? delete it): ${k}`);
  assert.deepEqual(hits, [], `Typed number read without safeQty() — use safeQty(e.target.value) from src/shared/num.js:\n${hits.join("\n")}`);
});

test("OutwardPage Create-BOM qty box reads the typed value with safeQty", () => {
  const src = readSrc("src/modules/outward/OutwardPage.jsx");
  assert.match(src, /import \{ safeQty \} from "\.\.\/\.\.\/shared\/num\.js";/);
  assert.match(src, /setCreateItems\(\(p\) => p\.map\(\(i\) => i\.code === ci\.code \? \{ \.\.\.i, qty: safeQty\(e\.target\.value\) \} : i\)\)/);
});
