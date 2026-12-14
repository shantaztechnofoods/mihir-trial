// perf/item-master-popup-dim (2026-12-11): the Item Master Add / Edit popup dims the page
// instead of blurring it, the same change PR #594 made to the Vendor popups. A full-screen
// backdrop blur re-paints the whole Item Master list under the popup on every frame of its
// fade-in. UI-only: same popup, same words, same fields, same layer. The measured proof is
// tests/e2e/inp-guard.mjs ("1440 Item Master: + Add Item" / "Edit item" samples), which CI
// runs in "e2e perf (report-only)". This file keeps the fix in place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Add / Edit Item popup: dim backdrop, no inline blur", () => {
  const src = read("src/modules/item-master/AddItemModal.jsx");
  const i = src.indexOf('aria-label={isEdit ? "Edit inventory item" : "Add inventory item"}');
  assert.ok(i > 0, "the one popup serves Add and Edit");
  const backdrop = src.slice(src.lastIndexOf("<div className=\"modal-backdrop", i), i);
  assert.match(backdrop, /className="modal-backdrop item-dim /);
  assert.match(backdrop, /background: "rgba\(17,24,39,0\.55\)"/);
  assert.doesNotMatch(backdrop, /backdropFilter|blur\(/, "no backdrop blur on the Item popup");
});

test("item-master.css turns the shared backdropIn blur off for .item-dim (beats the animation)", () => {
  const css = read("src/modules/item-master/item-master.css");
  const m = css.match(/\.modal-backdrop\.item-dim\s*\{([^}]*)\}/);
  assert.ok(m, ".modal-backdrop.item-dim rule");
  assert.match(m[1], /(^|[^-])backdrop-filter:\s*none\s*!important/);
  assert.match(m[1], /-webkit-backdrop-filter:\s*none\s*!important/);
  // the CSS reaches the popup: its only renderer imports the file
  const inv = read("src/modules/item-master/InventoryPage.jsx");
  assert.match(inv, /import "\.\/item-master\.css";/);
  assert.equal((inv.match(/<AddItemModal /g) || []).length, 2, "Add and Edit both render AddItemModal");
});
