// Super Admin "Correct stock" button (ItemDetailModal) → handleInventoryCorrection.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canCorrectStock, stockCorrectionPreview } from "../src/modules/item-master/stockCorrection.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("only super_admin with inventory.adjust may correct stock", () => {
  const yes = () => true, no = () => false;
  assert.equal(canCorrectStock("super_admin", yes), true);
  assert.equal(canCorrectStock("super_admin", no), false);
  assert.equal(canCorrectStock("admin", yes), false);
  assert.equal(canCorrectStock("store_manager", yes), false);
  assert.equal(canCorrectStock(undefined, yes), false);
});

test("preview shows Current → New (diff ±Z) and needs qty + reason", () => {
  assert.deepEqual(stockCorrectionPreview(10, "7", "Physical count"),
    { valid: true, newQty: 7, diff: -3, label: "Current 10 → New 7 (diff −3)", error: "" });
  assert.equal(stockCorrectionPreview(10, "12.5", "count").label, "Current 10 → New 12.5 (diff +2.5)");
  assert.equal(stockCorrectionPreview(10, "0", "scrap").valid, true);
  assert.equal(stockCorrectionPreview(10, "12", "  ").valid, false);
  assert.equal(stockCorrectionPreview(10, "12", "").error, "Enter a reason.");
  assert.equal(stockCorrectionPreview(10, "", "x").valid, false);
  assert.equal(stockCorrectionPreview(10, "-1", "x").valid, false);
  assert.equal(stockCorrectionPreview(10, "10", "x").valid, false);
});

test("button is wired: App → InventoryPage → ItemDetailModal → handleInventoryCorrection", () => {
  const app = read("src/app/App.jsx");
  assert.match(app, /onCorrectStock=\{currentUser\?\.role === "super_admin" && canDo\("inventory","adjust"\) \? handleInventoryCorrection : null\}/);
  const page = read("src/modules/item-master/InventoryPage.jsx");
  assert.match(page, /onCorrectStock=\{onCorrectStock && canDo\("inventory","adjust"\) \? onCorrectStock : undefined\}/);
  const modal = read("src/modules/item-master/ItemDetailModal.jsx");
  assert.match(modal, /\{onCorrectStock && <Btn .*>Correct stock<\/Btn>\}/);
  assert.match(modal, /onCorrectStock\(category, item\.code, corrPreview\.newQty, corrReason\.trim\(\)\)/);
});

test("handler keeps its super_admin gate and inventory_correction audit", () => {
  const h = read("src/modules/item-master/handlers.js");
  assert.match(h, /handleInventoryCorrection = async \(category, code, newStock, reason = ""\)/);
  assert.match(h, /currentUser\?\.role !== "super_admin"/);
  assert.match(h, /type: "inventory_correction", module: "Inventory"/);
});
