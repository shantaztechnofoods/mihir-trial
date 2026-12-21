// 2026-12-07 — owner: with an existing BOM whose rack is full, a new serial must
// go DIRECTLY into production from the destination popup, also when parts are
// short. Unified with Fill Rack (PR #486 + #487 → fix/bom-shortage-unified):
// rack AND direct send the shortfall to the SAME "Part not issued at BOM
// Outward" pending job (Stores, owed) — never Pending Stock, so nothing is
// counted twice. Browser proof: tests/e2e/direct-production-rack-full.mjs.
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

test("no material-short gate: neither rack nor direct is refused for short components", () => {
  assert.doesNotMatch(drawer, /if \(serialNo && shortLines\.length > 0 && finalDest === "rack"\)/);
  assert.doesNotMatch(drawer, /if \(serialNo && shortLines\.length > 0\) \{/);
  assert.doesNotMatch(drawer, /Materials short: \$\{shortLines/);
  assert.match(drawer, /const shortToPending = !!serialNo && shortLines\.length > 0;/);
});

test("short lines on a machine issue (rack or direct) become not-issued pending jobs, not Pending Stock", () => {
  // the shortToPending branch returns before pending.push, so a serial issue
  // never sends a short line to Pending Stock (no double counting)
  assert.match(drawer, /if \(item\.pendingQty > 0 && shortToPending\) \{[\s\S]{0,800}?notIssued: true, short: true,[\s\S]{0,300}?requiredQty: item\.pendingQty \} \}\);\n        return;\n      \}\n      if \(item\.pendingQty > 0\) pending\.push\(\{ \.\.\.item \}\);/);
  // shortToPending does not depend on the destination
  assert.doesNotMatch(drawer, /shortToPending = [^;]*finalDest/);
  // 2026-12-21 (116): the payload is built once (issuePayload) for the atomic save AND onIssue.
  assert.match(drawer, /const issuePayload = \{ bomKey, label: bom\.label, units, issued, pending,/);
  assert.match(drawer, /onIssue\(issuePayload\)/);
  assert.match(drawer, /"Short components go to Pending Jobs \(Stores\) on this machine"/);
});
