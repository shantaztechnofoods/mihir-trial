// Owner rule (2026-12-05): every word SHOWN inside the ERP is English.
// No Hindi / Devanagari text in screen code, so a screen can never ship
// with a Hindi label by accident.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../src/", import.meta.url).pathname;
const DEVANAGARI = /[ऀ-ॿ]/;

// Not screen text, so allowed:
//  - code comments (owner quotes)
//  - voice INPUT parsers: they must understand Hindi speech ("M 10" spoken in Hindi)
//  - spoken alarm voice (ringAlert hiText): heard, not shown; the screen line is English
const SPEECH_FILES = new Set(["utils/voiceSearch.js", "utils/voiceNote.js"]);
const isComment = (l) => /^\s*(\/\/|\*|\/\*)/.test(l);
const isSpokenAlert = (l) => /ringAlert\(|const hiLeft =/.test(l);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(jsx?|mjs|tsx?|css|json|html)$/.test(name)) out.push(p);
  }
  return out;
}

test("ERP screens are English only (no Hindi text in src/)", () => {
  const hits = [];
  for (const f of walk(ROOT)) {
    const rel = f.slice(ROOT.length);
    if (SPEECH_FILES.has(rel)) continue;
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (DEVANAGARI.test(line) && !isComment(line) && !isSpokenAlert(line)) {
        hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 80)}`);
      }
    });
  }
  assert.deepEqual(hits, [], "Hindi text found in ERP screen code - use English:\n" + hits.join("\n"));
});
