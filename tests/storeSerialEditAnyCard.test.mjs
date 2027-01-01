// Owner 2027-01-01 13:04: the store (Piyush) must be able to edit PART serials from any department's machine card
// and from the Production Rack View panel; the machine's main serial stays Admin / Super Admin only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isStorePartSerialEditor } from "../src/modules/machine-tracker/storePartSerials.js";

const src = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");

test("card and rack serial panels pass edit handlers to the store editor", () => {
  const hits = src.match(/onCorrect=\{\(isAdminUser \|\| canStorePartSerials\) \? onCorrectCriticalSerial : null\} onAdd=\{\(isAdminUser \|\| canStorePartSerials\) \? onAddCriticalSerial : null\}/g) || [];
  assert.equal(hits.length, 2, "both the rack panel and the machine card must allow the store to edit part serials");
  assert.match(src, /const canStorePartSerials = isStorePartSerialEditor\(currentUser, canDo\)/);
});

test("main machine serial stays Admin only", () => {
  const main = src.match(/onChangeMain=\{isAdminUser \? onChangeMachineSerial : null\}/g) || [];
  assert.equal(main.length, 2);
});

test("store manager qualifies, production head does not", () => {
  const store = (m, a) => (m === "outward" && a === "bom") || (m === "inward" && a === "submit");
  const prod = (m, a) => m === "outward" && a === "bom";
  assert.equal(isStorePartSerialEditor({ role: "Store Manager", status: "active" }, store), true);
  assert.equal(isStorePartSerialEditor({ role: "Production", status: "active" }, prod), false);
});
