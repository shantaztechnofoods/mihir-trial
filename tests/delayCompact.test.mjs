// 2026-12-16 — "Why machines got delayed": 0 reasons = one compact line; tap shows the full card.
// Source-level check (the browser suite tests/e2e/delay-reasons.mjs covers the full card).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/modules/machine-tracker/DelayReasonsCard.jsx", import.meta.url), "utf8");

test("0 reasons and not yet tapped: the compact line is shown", () => {
  assert.match(src, /if \(data\.total === 0 && !zeroShown\)/);
  assert.match(src, /data-delay-compact/);
  assert.match(src, /0 reasons \{periodLabel\.toLowerCase\(\)\}/);
  assert.match(src, /Show ›/);
});
test("compact line keeps the hooks other tests read (title, subtitle, late now, waiting parts)", () => {
  const compact = src.slice(src.indexOf("data-delay-compact"), src.indexOf("return (", src.indexOf("data-delay-compact") + 1) > 0 ? src.indexOf("  return (\n    <div className=\"section-card no-lift delay-card p-4") : undefined);
  for (const h of ["Why machines got delayed", "data-delay-toggle", "data-delay-subtitle", "Reasons recorded", "data-delay-late-now", "Late right now:", "data-delay-waiting-parts", "still awaited"]) assert.ok(compact.includes(h), h);
  assert.match(compact, /lateNow > 0 \?/, "Late right now is red only when N > 0");
});
test("tapping opens the full card; the full card is unchanged (tabs, empty text, hooks)", () => {
  assert.match(src, /onClick=\{\(\) => \{ setZeroShown\(true\); if \(!open\) toggle\(\); \}\}/);
  for (const h of ["data-delay-period", "No delay reasons recorded", "data-delay-total", "data-delay-depts", "data-delay-texts", "By department:"]) assert.ok(src.includes(h), h);
});
