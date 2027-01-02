// ONE Export + ONE Import in Item Master (owner 2027-01-01 18:08 "complicated lag raha he thoda", 18:11 "ek import
// or ek export"). Pure helpers in src/modules/item-master/itemSheetIO.js; nothing of the old Export / Import Items lost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mappingSummary, importSummaryLine, pinProblemRows, suggestMapping, FIELD_BY_KEY } from "../src/modules/item-master/itemSheetIO.js";
import { EXPORT_PRESETS, exportPresetsFor, fullItemListRows } from "../src/modules/item-master/itemExportPresets.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Export presets: Stock, Minimum stock, Full item list, Blank template — in that order", () => {
  assert.deepEqual(EXPORT_PRESETS.map((p) => p.label), ["Stock", "Minimum stock", "Full item list", "Blank template"]);
  for (const p of EXPORT_PRESETS) for (const k of p.keys || []) assert.ok(FIELD_BY_KEY[k], `${p.id}: ${k}`);
  assert.equal(EXPORT_PRESETS.find((p) => p.id === "blank").withData, false);
  assert.ok(EXPORT_PRESETS.find((p) => p.id === "stock").keys.includes("stock"));
  assert.ok(EXPORT_PRESETS.find((p) => p.id === "min").keys.includes("min"));
});
test("non-admin gets only the old Full item list; admin gets every preset", () => {
  assert.deepEqual(exportPresetsFor(false).map((p) => p.id), ["full"]);
  assert.equal(exportPresetsFor(true).length, 4);
});
test("Full item list = the old header Export columns, exactly", () => {
  const rows = fullItemListRows([{ code: "C1", name: "Bolt", category: "Mech", unit: "Nos", stock: 5, min: 2, lastPurchaseRate: 0, status: "safe", isCritical: true, vendor: "", location: "R1" }]);
  assert.deepEqual(Object.keys(rows[0]), ["Code", "Name", "Category", "Unit", "Stock", "Min", "Rate ₹", "Status", "Critical", "Vendor", "Location"]);
  assert.equal(fullItemListRows([{ code: "NC-AB12CD34EF", name: "X" }])[0].Code, "");
  assert.equal(rows[0].Critical, "Yes"); assert.equal(rows[0]["Rate ₹"], 0); assert.equal(rows[0].Vendor, "");
  // the same mapping still lives in InventoryPage (non-admin one-tap Export) — both must stay identical
  const inv = read("src/modules/item-master/InventoryPage.jsx");
  const src = read("src/modules/item-master/itemExportPresets.js");
  // owner 2027-01-02 16:36: a "No code yet" placeholder exports as an empty Code cell (displayItemCode), in both places
  const map = '({ Code: displayItemCode(i.code), Name: i.name, Category: i.category, Unit: i.unit, Stock: i.stock, Min: i.min, "Rate ₹": i.lastPurchaseRate || 0, Status: i.status, Critical: i.isCritical ? "Yes" : "", Vendor: i.vendor || "", Location: i.location || "" })';
  assert.ok(inv.includes(map), "InventoryPage old export mapping");
  assert.ok(src.includes(map), "fullItemListRows mapping");
});
test("compact mapping check lists file column → ERP field and counts ignored columns", () => {
  const headers = ["Nick Name", "Stock Qty", "Remarks"];
  const ms = mappingSummary(headers, suggestMapping(headers));
  assert.deepEqual(ms.pairs.map((p) => `${p.file} → ${p.field}`), ["Nick Name → Nickname", "Stock Qty → Stock"]);
  assert.equal(ms.ignored, 1);
});
test("plain summary line", () => {
  assert.equal(importSummaryLine({ new: 150, update: 20, error: 3 }), "150 new · 20 will change · 3 need fixing");
  assert.equal(importSummaryLine({ new: 0, update: 1, error: 0, warning: 2, nochange: 5, skipped: 1 }), "0 new · 1 will change · 0 need fixing · 2 to check · 5 no change · 1 skipped");
});
test("problem rows pinned on top, skipped last, stable order", () => {
  const r = (rowNo, status, w = 0) => ({ rowNo, status, warnings: Array(w).fill({}) });
  const out = pinProblemRows([r(1, "new"), r(2, "skipped"), r(3, "error"), r(4, "update", 1), r(5, "error"), r(6, "nochange")]);
  assert.deepEqual(out.map((x) => x.rowNo), [3, 5, 4, 1, 6, 2]);
});
test("dialog: Yes, continue confirms the mapping; Change opens the full editor; Save; Old format import; Undo stays", () => {
  const ui = read("src/modules/item-master/ItemSheetIO.jsx") + read("src/modules/item-master/ItemExportDialog.jsx");
  assert.match(ui, /onClick=\{\(\) => \{ setConfirmed\(true\); goPreview\(\); \}\} data-testid="item-import-map-yes">Yes, continue</);
  assert.match(ui, />Change</);
  assert.match(ui, /I have checked this mapping/);
  assert.match(ui, /disabled=\{!confirmed \|\| !keyMapped\}/);
  assert.match(ui, /`Save \$\{saveN\} change/);
  assert.match(ui, />Old format import</);
  assert.match(ui, /Undo this import/);
  assert.match(ui, />\{busy \? "Preparing…" : "Download Excel"\}</);
  assert.match(ui, />Choose columns</);
  assert.doesNotMatch(ui, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, "no emoji in the dialogs");
});
