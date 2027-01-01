import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { itemMasterTransferAllowed } from "../src/modules/item-master/itemMasterAccess.js";

const can = (perms) => (m, a) => !!perms[`${m}.${a}`];

test("store login (BOM issue, no purchase approve, no item add) gets no Export/Import", () => {
  assert.equal(itemMasterTransferAllowed(can({ "outward.bom": true, "inventory.adjust": true })), false);
});
test("admin, purchase manager and non-BOM roles keep Export", () => {
  assert.equal(itemMasterTransferAllowed(can({ "outward.bom": true, "pipeline.approve": true, "inventory.add": true })), true);
  assert.equal(itemMasterTransferAllowed(can({ "pipeline.approve": true })), true);
  assert.equal(itemMasterTransferAllowed(can({})), true);
});
test("Item Master Export and Import buttons are gated by itemMasterTransferAllowed", () => {
  const src = readFileSync(new URL("../src/modules/item-master/InventoryPage.jsx", import.meta.url), "utf8");
  assert.match(src, /\{itemMasterTransferAllowed\(canDo\) && <Btn[^]*?Export<\/Btn>\}/);
  assert.match(src, /canDo\("inventory","add"\) && itemMasterTransferAllowed\(canDo\)/);
});
