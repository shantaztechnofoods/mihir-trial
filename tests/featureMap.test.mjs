// tests/featureMap.test.mjs — docs/FEATURE-MAP.md must name every page
// component and every `handle*` handler in src/ (CLAUDE.md rule 12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFeatureMap, collectNames, missingFromMap } from "../scripts/feature-map-check.mjs";

test("docs/FEATURE-MAP.md exists and mentions every page and handler in src/", () => {
  const r = checkFeatureMap();
  assert.ok(r.mapExists, "docs/FEATURE-MAP.md is missing");
  assert.ok(r.pages.size >= 15, `expected the ERP's pages, found ${r.pages.size}`);
  assert.ok(r.handlers.size >= 60, `expected the ERP's handlers, found ${r.handlers.size}`);
  assert.deepEqual(r.missingPages, [], `Add these pages to docs/FEATURE-MAP.md: ${r.missingPages.join(", ")}`);
  assert.deepEqual(r.missingHandlers, [], `Add these handlers to docs/FEATURE-MAP.md: ${r.missingHandlers.join(", ")}`);
});

test("the check finds a new page and handler and reports them when the map lacks them", () => {
  const dir = mkdtempSync(join(tmpdir(), "fmap-"));
  mkdirSync(join(dir, "m"));
  writeFileSync(join(dir, "m", "X.jsx"),
    "export function StockCountPage() {}\nconst handleCountRack = () => {};\nconst obj = {\n  handleOther(a) {},\n};\n");
  const { pages, handlers } = collectNames(dir);
  assert.ok(pages.has("StockCountPage"));
  assert.ok(handlers.has("handleCountRack"));
  assert.ok(handlers.has("handleOther"));
  assert.deepEqual(missingFromMap("Only `handleCountRack` is documented.", handlers), ["handleOther"]);
  assert.deepEqual(missingFromMap("handleCountRackX", new Map([["handleCountRack", ""]])), ["handleCountRack"], "whole-word match only");
});
