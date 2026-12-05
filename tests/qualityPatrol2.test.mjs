// Quality patrol 2: optional fields (serialNo, bomKey, vendor, ...) never crash a screen,
// money sums never glue text amounts together, and display text never says "undefined".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSrc, srcFiles } from "./helpers/source.mjs";

const screenFiles = () => srcFiles("src").filter((f) => /^src\/(app|modules|shared)\//.test(f.replace(/\\/g, "/")) && /\.jsx?$/.test(f));

test("no string method called straight on an optional record field", () => {
  // m.serialNo.toLowerCase() throws on a machine with no serial; a PO with no vendor did the
  // same in History search and Global Search. Use (x.field || "") or x.field?.method().
  const bad = /\b[a-zA-Z_]+\.(serialNo|bomKey|bomLabel|vendor)\.(toLowerCase|toUpperCase|trim|split|startsWith|endsWith|includes|localeCompare|replace)\(/;
  const hits = [];
  for (const f of screenFiles()) {
    readSrc(f).split("\n").forEach((line, i) => { if (bad.test(line)) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  }
  assert.deepEqual(hits, [], `unguarded optional field:\n${hits.join("\n")}`);
});

test("Analytics and History money sums coerce text amounts to numbers", () => {
  const a = readSrc("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(a, /s \+ \(Number\(p\.amount \|\| p\.subtotal\) \|\| 0\)/);
  assert.match(a, /\(Number\(i\.stock\) \|\| 0\) \* \(Number\(i\.lastPurchaseRate\) \|\| 0\)/);
  assert.match(a, /\(Number\(li\.amount\) \|\| 0\)/);
  assert.ok(!/name\.split\(" "\)\[0\]/.test(a), "vendor chart must not cut names to the first word (duplicate labels)");
  const h = readSrc("src/modules/reports/HistoryPage.jsx");
  assert.match(h, /value \+= Number\(p\.amount\) \|\| 0/);
  assert.ok(!/s\+\(p\.amount\|\|0\)/.test(h), "Total PO Value must use Number(p.amount)");
});

test("PO with no vendor is grouped as 'Unknown vendor', never 'undefined'", () => {
  for (const f of ["src/modules/analytics/AnalyticsPage.jsx", "src/modules/reports/HistoryPage.jsx"]) {
    assert.match(readSrc(f), /p\.vendor \|\| "Unknown vendor"/, f);
  }
});

test("Machine Tracker toasts and labels have a fallback for a missing serial", () => {
  const m = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.ok(!/for \$\{m\.serialNo\}/.test(m), "rack crate text must fall back when serialNo is empty");
  assert.ok(!/showToast\(`\$\{machine\.bomKey\} — \$\{machine\.serialNo\}`/.test(m), "stage toast must not show 'undefined'");
  assert.ok(/>S\/N: \{machine\.serialNo \|\| "—"\}</.test(m), "card S/N chip must not be blank");
});

test("Dashboard small values are rounded (no long float tails)", () => {
  assert.match(readSrc("src/modules/dashboard/DashboardPage.jsx"), /\$\{curr\}\$\{Math\.round\(Number\(v\) \|\| 0\)\}/);
});
