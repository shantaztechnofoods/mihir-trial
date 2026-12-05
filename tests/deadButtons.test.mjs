// 2026-12-05 — buttons with no click action are hidden (feature map, PR #364).
// A dead button confuses workers; these must not come back without a handler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("AI Assistant: no dead 'Auto-create all POs' button", () => {
  const src = read("src/modules/ai-assistant/AIPage.jsx");
  assert.doesNotMatch(src, /<Btn[^>]*>(?:(?!<\/Btn>).)*Auto-create all POs/s);
});

test("Analytics: no dead header buttons (All time / Email Report / Download PDF)", () => {
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  for (const label of ["All time", "Email Report", "Download PDF"]) {
    assert.doesNotMatch(src, new RegExp(`<Btn[^>]*>(?:(?!</Btn>).)*${label}`, "s"), label);
  }
});
