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
// owner 2027-01-01 18:08–18:11: ONE Export + ONE Import; the store login still gets neither.
test("one Export and one Import button in the Item Master header, same gates", () => {
  const src = readFileSync(new URL("../src/modules/item-master/InventoryPage.jsx", import.meta.url), "utf8");
  const top = src.slice(src.indexOf("<Topbar title=\"Item Master\""), src.indexOf("</Topbar>"));
  assert.equal((top.match(/>Export<\/Btn>/g) || []).length, 1);
  assert.equal((top.match(/"Import"\}/g) || []).length, 1);
  assert.doesNotMatch(top, />Export sheet<|>Import sheet<|"Import Items"\}/);
  assert.match(top, /\{\(itemSheetAllowed \|\| \(canDo\("inventory","add"\) && itemMasterTransferAllowed\(canDo\)\)\) && \(/);
  // non-admins keep the old one-tap export; admins open the Export dialog
  assert.match(top, /if \(itemSheetAllowed\) \{ setSheetDialog\("export"\); return; \}/);
  // old Import Items stays reachable: direct for non-admins, "Old format import" for admins
  assert.match(top, /itemSheetAllowed \? setSheetDialog\("import"\) : setShowImport\(true\)/);
  assert.match(src, /onOldImport=\{canDo\("inventory","add"\) && itemMasterTransferAllowed\(canDo\) \? \(\) => \{ setSheetDialog\(null\); setShowImport\(true\); \} : null\}/);
});
