// 2026-12-15 — fix/item-master-display: three DISPLAY-only bugs in Item Master.
// No stock, rule, permission or saved value changes; only what the screen shows.
// Every test here fails on origin/main 1bd136b and passes with the fix.
//  1. The "Location" column header showed a sort arrow and toggled it, but the sort
//     switch had no "location" case, so the rows were sorted by item NAME instead.
//  2. Money worked out on screen (stock × rate) printed with a bare toLocaleString("en-IN"),
//     i.e. 0–3 decimals (e.g. "₹86.415"); the project's one money format is rupees().
//  3. Consumption / movement totals in the item popup added floats without rounding, so
//     0.1 m + 0.2 m showed "0.30000000000000004 m".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roundQty, rupees } from "../src/shared/format.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const INV = read("src/modules/item-master/InventoryPage.jsx");
const DETAIL = read("src/modules/item-master/ItemDetailModal.jsx");
const ADD = read("src/modules/item-master/AddItemModal.jsx");

test("1. every sortable Item Master column has its own case in the sort switch", () => {
  const colsBlock = INV.match(/const cols = \[([\s\S]*?)\];/);
  assert.ok(colsBlock, "cols array found");
  const sortable = [...colsBlock[1].matchAll(/col:\s*"([a-zA-Z]+)"/g)].map((m) => m[1]);
  assert.ok(sortable.includes("location"), "Location is a sortable header");
  const sortBlock = INV.match(/const sorted = useMemo\(\(\) => \{([\s\S]*?)\}, \[filtered, listSortCol, listSortDir\]\);/);
  assert.ok(sortBlock, "sort pipeline found");
  const cases = new Set([...sortBlock[1].matchAll(/case "([a-zA-Z]+)":/g)].map((m) => m[1]));
  // "name" is the default branch of the switch.
  for (const col of sortable.filter((c) => c !== "name")) {
    assert.ok(cases.has(col), `header "${col}" shows a sort arrow but the switch has no case "${col}" (it would sort by name)`);
  }
  assert.match(sortBlock[1], /case "location":\s*av = a\.location \|\| "";\s*bv = b\.location \|\| "";/);
});

test("2. Item Master money totals use rupees(), never a bare ₹ + toLocaleString", () => {
  const raw = /₹ ?\$?\{[^{}`]*\.toLocaleString\("en-IN"\)\}/;
  const rawExpr = /₹\{\([^}]*\)\.toLocaleString\("en-IN"\)\}/;
  assert.doesNotMatch(INV, /filteredVal\.toLocaleString/, "footer Inventory Value");
  assert.doesNotMatch(INV, /idle\.value\.toLocaleString/, "Idle stock card value");
  assert.match(INV, /\{rupees\(filteredVal\)\}/);
  assert.match(INV, /`Value \$\{rupees\(idle\.value\)\}`/);
  assert.doesNotMatch(DETAIL, /invValue\.toLocaleString/, "item popup Inventory Value");
  assert.match(DETAIL, /value: invValue \? rupees\(invValue\) : "—"/);
  assert.doesNotMatch(ADD, rawExpr, "Add Item inventory value");
  assert.match(ADD, /\{rupees\(Number\(form\.stock\) \* Number\(form\.lastPurchaseRate\)\)\}/);
  for (const [f, src] of [["InventoryPage", INV], ["ItemDetailModal", DETAIL], ["AddItemModal", ADD]]) {
    const lines = src.split("\n").filter((l) => raw.test(l) && !/lastPurchaseRate\)\.toLocaleString/.test(l));
    assert.deepEqual(lines, [], `${f}: computed ₹ value still printed with 0–3 decimals`);
  }
  // what the screen now shows for the example values
  assert.equal(rupees(7 * 12.345), "₹86.42");
  assert.equal(rupees(3 * 100), "₹300");
});

test("3. consumption and movement totals in the item popup are rounded sums", () => {
  for (const re of [
    /const totalConsumed = itemOutward\.reduce\(\(s, e\) => roundQty\(s \+ getQty\(e\)\), 0\);/,
    /byBOM\[e\.ref\] = roundQty\(\(byBOM\[e\.ref\] \|\| 0\) \+ getQty\(e\)\);/,
    /byMachine\[e\.serialNo\] = roundQty\(\(byMachine\[e\.serialNo\] \|\| 0\) \+ getQty\(e\)\);/,
    /parseMonthYear\(e\.date\) === key \? roundQty\(s \+ getQty\(e\)\) : s/,
    /const totalIn  = filtered\.reduce\(\(s, m\) => roundQty\(s \+ m\.qtyIn\),  0\);/,
    /const totalOut = filtered\.reduce\(\(s, m\) => roundQty\(s \+ m\.qtyOut\), 0\);/,
  ]) assert.match(DETAIL, re);
  // the bug and the fix, with the same reduce shape
  const qtys = [0.1, 0.2];
  assert.equal(qtys.reduce((s, q) => s + q, 0), 0.30000000000000004, "plain sum shows float noise");
  assert.equal(qtys.reduce((s, q) => roundQty(s + q), 0), 0.3);
});
