// LOGIC LOCK — FEATURE INVENTORY (owner, 2026-12-07 17:08). docs/FEATURES.json lists every
// user-facing capability with evidence: a UI string / selector and the handler / function name.
// This test fails when any evidence of a "locked" feature disappears from src/. Removing a
// feature therefore means editing docs/FEATURES.json, and scripts/logic-lock.mjs fails that PR
// unless it carries the owner's recorded yes (label owner-approved-logic + "Owner approval:" line).
// Never loosen this test or drop evidence to make a PR pass.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, srcFiles } from "./helpers/source.mjs";

const inv = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/FEATURES.json"), "utf8"));
const features = inv.features || [];
// Every .js/.jsx/.mjs under src/ (same corpus as appSource) + src CSS for selectors.
const cssFiles = [];
(function walk(d) {
  for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const rel = `${d}/${e.name}`;
    if (e.isDirectory()) walk(rel); else if (e.name.endsWith(".css")) cssFiles.push(rel);
  }
})("src");
const SRC = [...srcFiles("src"), ...cssFiles].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasSymbol = (s) => new RegExp(`(^|[^A-Za-z0-9_$])${esc(s)}(?![A-Za-z0-9_$])`).test(SRC);

// The capabilities the owner named on 2026-12-07; they may never silently leave the inventory.
const REQUIRED = [
  "item-image-upload", "item-drawing-upload", "item-image-view", "po-design-attach", "vendor-preference-order",
  "pipeline-low-stock-column", "auto-po-vendor-wizard", "pending-autofill-inward", "pending-autofill-po-receive",
  "bom-duplicate", "bom-rename", "bom-archive", "rack-fill", "direct-production",
  "trial-certificate-standard", "trial-certificate-srm", "report-center", "machine-pdf-reports", "history-tabs",
  "excel-import-items", "excel-import-vendors", "excel-export",
];

test("FEATURES.json is well formed: unique kebab-case ids, description, ui + symbol evidence, status", () => {
  assert.ok(features.length >= 90, `expected the full inventory (>= 90 features), got ${features.length}`);
  const seen = new Set();
  for (const f of features) {
    assert.match(f.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `bad id ${f.id}`);
    assert.ok(!seen.has(f.id), `duplicate id ${f.id}`); seen.add(f.id);
    assert.ok(typeof f.description === "string" && f.description.length >= 8, `${f.id}: one-line description`);
    assert.ok(!/\n/.test(f.description), `${f.id}: description is one line`);
    assert.ok(Array.isArray(f.ui) && f.ui.length >= 1 && f.ui.every((s) => typeof s === "string" && s.length >= 2), `${f.id}: at least one ui string`);
    assert.ok(Array.isArray(f.symbols) && f.symbols.length >= 1 && f.symbols.every((s) => /^[A-Za-z_$][\w$]*$/.test(s)), `${f.id}: at least one handler / function symbol`);
    assert.ok(f.status === "locked" || f.status === "pending", `${f.id}: status locked | pending`);
    if (f.status === "pending") assert.ok(f.pendingReason, `${f.id}: a pending feature says why`);
  }
});

test("the owner's named capabilities are all in the inventory", () => {
  const ids = new Set(features.map((f) => f.id));
  for (const id of REQUIRED) assert.ok(ids.has(id), `missing required feature ${id}`);
});

test("every §22 'already exists' line of FEATURE-MAP.md is seeded into the inventory", () => {
  const map = fs.readFileSync(path.join(ROOT, "docs/FEATURE-MAP.md"), "utf8");
  const s22 = map.slice(map.indexOf("## 22."), map.indexOf("## 23."));
  const nums = [...s22.matchAll(/^(\d+[a-z]?)\. /gm)].map((m) => m[1]);
  assert.ok(nums.length >= 80, "§22 list found");
  const cited = new Set();
  for (const f of features) for (const m of String(f.source || "").matchAll(/#(\d+[a-z]?)/g)) cited.add(m[1]);
  const missing = nums.filter((n) => !cited.has(n));
  assert.deepEqual(missing, [], `§22 items not in docs/FEATURES.json: ${missing.join(", ")}`);
});

for (const f of features) {
  const name = `feature still exists: ${f.id} — ${f.description}`;
  if (f.status !== "locked") {
    test(name, { todo: `pending: ${f.pendingReason}` }, () => {
      for (const s of f.ui) assert.ok(SRC.includes(s), `ui ${JSON.stringify(s)}`);
      for (const s of f.symbols) assert.ok(hasSymbol(s), `symbol ${s}`);
    });
    continue;
  }
  test(name, () => {
    const lost = [...f.ui.filter((s) => !SRC.includes(s)).map((s) => `ui ${JSON.stringify(s)}`),
      ...f.symbols.filter((s) => !hasSymbol(s)).map((s) => `symbol ${s}`)];
    assert.deepEqual(lost, [], `${f.id}: evidence gone from src/ — ${lost.join(", ")}. ` +
      "Read docs/OWNER-RULES.md, docs/FEATURES.json, docs/FEATURE-MAP.md. Put the feature back; " +
      "removing it needs the owner's yes (label owner-approved-logic + 'Owner approval: <date> <time> <quote>').");
  });
}
