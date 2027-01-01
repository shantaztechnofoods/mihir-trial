// 2027-01-01 (owner 14:42) — Production Rack View alignment for every login ("ये अलाइनमेंट सीधा करो ... जो भी जगह पे होगा").
// Root cause pinned here: world-ui.css `[data-staff-section] .grid { align-items: start }` also hit the rack shelf in the
// Mechanical rack view, so columns took their own heights; inside a column `auto 1fr 1fr` let a tall crate push its pair.
// Fix: the rack-align block at the end of src/index.css (entry CSS: the Machine Tracker CSS chunk is at its size budget) — shelf stretches again (higher specificity) and every column shares the shelf rows (subgrid).
// Browser measurement (crate top/height/bottom equal ±2 px at 1366 / 1920 / 390, admin / head / Mechanical): tests/e2e/rack-align.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const all = read("src/index.css"); const css = all.slice(all.indexOf("/* 2027-01-01 (owner 14:42, rack-align)"));
const page = read("src/modules/machine-tracker/MachinePage.jsx");

test("the rack shelf stretches its columns, beating [data-staff-section] .grid { align-items: start }", () => {
  assert.match(read("src/world-ui.css"), /\[data-staff-section\] \.grid \{ align-items: start; \}/, "the rule that caused it (if it changes, re-check this fix)");
  const m = css.match(/^\.rack-shelf\.grid\.grid \{ align-items: stretch; \}/m);
  assert.ok(m, "three classes (0,3,0) beat [data-staff-section] .grid (0,2,0) wherever the files load");
});

test("every rack column shares the shelf rows (subgrid): label row, M crate row, R crate row", () => {
  assert.match(css, /@supports \(grid-template-rows: subgrid\)/);
  assert.match(css, /\.rack-shelf > \.rack-set\.rack-set \{ grid-row: span 3; grid-template-rows: subgrid;/);
  assert.match(css, /\.rack-shelf > \.rack-set > \.rack-crate \{ height: 100%; \}/, "crate fills its row: empty = filled height");
  assert.match(css, /\.rack-shelf > \.rack-set > \.rack-crate > div:last-child \{ margin-top: auto;/, "rack number pinned at the bottom");
  assert.doesNotMatch(css, /display:\s*none|visibility:\s*hidden/, "display only — nothing is hidden");
});

test("the rack-align block is in the entry CSS and comes last (after the 2026-11-03 rack rules it overrides)", () => {
  assert.ok(all.indexOf("/* 2027-01-01 (owner 14:42, rack-align)") > all.indexOf(".rack-set { display: grid !important; grid-template-rows: auto 1fr 1fr; }"));
});

test('the crate face says "Assembled" once — the duplicate "✓ Assembled" pill is gone, the status pill and Missing line stay', () => {
  assert.doesNotMatch(page, />✓ Assembled\{niN \?/);
  assert.match(page, /: "Assembled"\}/, "status pill keeps Assembled");
  assert.match(page, /data-rack-missing=\{sl\.id\}/, "owed parts still listed (Missing: …)");
});

test("the rack-align browser suite is registered", () => {
  assert.match(read("scripts/e2e-pick.py"), /"rack-align"/);
  assert.ok(fs.existsSync(new URL("./e2e/rack-align.mjs", import.meta.url)));
});
