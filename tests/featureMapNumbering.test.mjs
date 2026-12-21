// 2026-12-21: two PRs merged on the same day each took §22 number 118 from their own base; preflight.sh
// checks this locally, but CI must catch it too (protocol: shared doc numbering is coordinated at merge).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const map = fs.readFileSync(path.resolve(import.meta.dirname, "../docs/FEATURE-MAP.md"), "utf8");
test("FEATURE-MAP §22 numbers are unique", () => {
  const s22 = map.slice(map.indexOf("## 22."), map.indexOf("## 23."));
  const nums = [...s22.matchAll(/^(\d+[a-z]?)\. /gm)].map((m) => m[1]);
  const dup = nums.filter((n, i) => nums.indexOf(n) !== i);
  assert.deepEqual(dup, [], `duplicate §22 numbers: ${dup.join(", ")} — renumber the newer entry and its FEATURES.json source`);
});
test("migration numbers are unique", () => {
  const dir = path.resolve(import.meta.dirname, "../supabase/migrations");
  const nums = fs.readdirSync(dir).filter((f) => /^\d+_/.test(f) && !/_rollback\.sql$/.test(f)).map((f) => f.split("_")[0]);
  const dup = nums.filter((n, i) => nums.indexOf(n) !== i);
  assert.deepEqual(dup, [], `duplicate migration numbers: ${dup.join(", ")}`);
});
