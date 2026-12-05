// Owner rule (2026-12-05): every word shown inside the ERP is English.
// No Hindi / Devanagari text anywhere in the app code, so a screen can
// never ship with a Hindi label by accident.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../src/", import.meta.url).pathname;
const DEVANAGARI = /[ऀ-ॿ]/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(jsx?|mjs|tsx?|css|json|html)$/.test(name)) out.push(p);
  }
  return out;
}

test("ERP screens are English only (no Devanagari in src/)", () => {
  const hits = [];
  for (const f of walk(ROOT)) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (DEVANAGARI.test(line)) hits.push(`${f.slice(ROOT.length)}:${i + 1}: ${line.trim().slice(0, 80)}`);
    });
  }
  assert.deepEqual(hits, [], "Hindi text found in ERP code — use English:\n" + hits.join("\n"));
});
