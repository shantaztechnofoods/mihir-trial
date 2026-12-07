// 2026-12-07 — owner: with an existing BOM whose rack is full, a new serial must
// go DIRECTLY into production from the destination popup, also when parts are
// short (the short parts go to Stores Pending Stock). Only a rack keeps the
// complete-BOM-stock rule. Browser proof: tests/e2e/direct-production-rack-full.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const drawer = readSrc("src/modules/bom/BOMDrawer.jsx");
const directBtn = (drawer.match(/<button data-dest="direct"[\s\S]*?disabled=\{([^}]*)\}/) || [])[1];

test("Direct Production button is not disabled by short components", () => {
  assert.ok(directBtn !== undefined, "destination popup has the Direct Production button");
  assert.equal(directBtn.trim(), "issuing", "only an in-flight issue disables Direct Production");
});

test("short components do not skip the destination popup", () => {
  assert.doesNotMatch(drawer, /return doIssue\(rackTracked \? "rack" : "direct", \{ durationConfirmed: true \}\);/);
});

test("the material-short gate applies to the rack only", () => {
  assert.match(drawer, /if \(serialNo && shortLines\.length > 0 && finalDest === "rack"\)/);
  assert.doesNotMatch(drawer, /if \(serialNo && shortLines\.length > 0\) \{/);
});

test("short lines still reach onIssue as Pending Stock", () => {
  assert.match(drawer, /if \(item\.pendingQty > 0\) pending\.push\(\{ \.\.\.item \}\);/);
  assert.match(drawer, /onIssue\(\{ bomKey, label: bom\.label, units, issued, pending,/);
});
