// Item Master data fixes: vendor from vendorLinks, lazy item_history in the
// detail popup, ISO + display outward dates, import fills blank fields,
// Clear Demo Data warning, rounded correction delta.
//   node --test tests/itemMasterData.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vendorFromLinks } from "../src/stores/itemsStore.js";
import { parseItemDate, monthKeyOf, compareDateDesc, displayItemDate } from "../src/modules/item-master/itemDates.js";
import { fillBlankItemFields, mapRow } from "../src/modules/item-master/itemImport.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("vendorFromLinks — Preferred link wins, else the first, else empty", () => {
  assert.equal(vendorFromLinks([{ vendorId: "a", vendorName: "Alpha", role: "Approved" }, { vendorId: "b", vendorName: "Beta", role: "Preferred" }]), "Beta");
  assert.equal(vendorFromLinks([{ vendorId: "a", vendorName: "Alpha", role: "Approved" }]), "Alpha");
  assert.equal(vendorFromLinks([]), "");
  assert.equal(vendorFromLinks(null), "");
  assert.equal(vendorFromLinks([{ vendorId: "x", role: "Preferred" }]), "");   // old {vendorId, role} rows
});

test("itemsStore.fromRow derives vendor from vendor_links (no hard-coded empty vendor)", () => {
  const s = src("src/stores/itemsStore.js");
  assert.match(s, /vendor:\s+vendorFromLinks\(r\.vendor_links\)/);
  assert.doesNotMatch(s, /vendor:\s+"",\s+\/\/ derived at render time/);
});

test("InventoryPage falls back to the vendor list for links without a name", () => {
  const s = src("src/modules/item-master/InventoryPage.jsx");
  assert.match(s, /vendor: item\.vendor \|\| vendorNameFromList\(item\.vendorLinks, vendorList\)/);
});

test("parseItemDate — ISO, timestamp and display formats", () => {
  const iso = parseItemDate("2026-12-06");
  assert.deepEqual([iso.getFullYear(), iso.getMonth(), iso.getDate()], [2026, 11, 6]);
  const disp = parseItemDate("06 Dec 2026");
  assert.equal(disp.getTime(), iso.getTime());
  assert.equal(parseItemDate("5 Sept 2026").getMonth(), 8);
  assert.ok(parseItemDate("2026-12-06T10:30:00Z"));
  assert.equal(parseItemDate("2026-02-31"), null);
  assert.equal(parseItemDate("garbage"), null);
  assert.equal(parseItemDate(""), null);
});

test("monthKeyOf — both formats land in the same month bucket", () => {
  assert.equal(monthKeyOf("2026-12-06"), "Dec-2026");
  assert.equal(monthKeyOf("06 Dec 2026"), "Dec-2026");
  assert.equal(monthKeyOf("6 Sept 2026"), "Sep-2026");
  assert.equal(monthKeyOf(null), null);
});

test("compareDateDesc — sorts by real date, mixed formats, unparseable last", () => {
  const dates = ["05 Nov 2026", "2026-12-06", "bad", "2026-01-15", "30 Dec 2026"];
  assert.deepEqual([...dates].sort(compareDateDesc), ["30 Dec 2026", "2026-12-06", "05 Nov 2026", "2026-01-15", "bad"]);
  assert.equal(displayItemDate("2026-12-06"), "06 Dec 2026");
});

test("ItemDetailModal — parses both date formats and lazy-loads item_history behind isSupabaseEnabled", () => {
  const s = src("src/modules/item-master/ItemDetailModal.jsx");
  assert.match(s, /const parseMonthYear = monthKeyOf;/);
  assert.match(s, /compareDateDesc\(a\.date, b\.date\)/);
  assert.doesNotMatch(s, /\(b\.date \|\| ""\)\.localeCompare/);
  assert.match(s, /if \(!isSupabaseEnabled\(\) \|\| !item\?\.id\) return undefined;/);
  assert.match(s, /fetchItemHistory\(item\.id/);
  assert.match(s, /Loading stock history…/);
  assert.doesNotMatch(s, /history\[0\]\.date : fmtDate\(new Date\(\)\)/);   // no fake "today"
});

test("fillBlankItemFields — fills only blanks, never stock, never overwrites", () => {
  const existing = { code: "", name: "Bolt", unit: "", min: 0, location: "", lastPurchaseRate: 0, stock: 42 };
  const row = { code: "7318", name: "Bolt", unit: "Nos", min: 5, location: "R1", lastPurchaseRate: 12.5, stock: 999 };
  const { merged, filled } = fillBlankItemFields(existing, row);
  assert.equal(merged.stock, 42);
  assert.deepEqual(filled.sort(), ["code", "lastPurchaseRate", "location", "min", "unit"].sort());
  assert.equal(merged.code, "7318");
  assert.equal(merged.unit, "Nos");

  const full = { code: "A1", name: "Nut", unit: "Kg", min: 3, location: "R2", lastPurchaseRate: 9, stock: 1 };
  const r2 = fillBlankItemFields(full, { ...mapRow({ Name: "Nut", "HSN Code": "B2" }) });
  assert.deepEqual(r2.filled, []);           // nothing to fill → caller counts it as skipped
  assert.equal(r2.merged.code, "A1");
});

test("handleBulkAddItems reports skipped rows; import modal text is honest", () => {
  const h = src("src/modules/item-master/handlers.js");
  assert.match(h, /fillBlankItemFields\(existing, row\)/);
  assert.match(h, /return \{ imported, updated, skipped, failed, failures \};/);
  assert.match(src("src/modules/item-master/InventoryPage.jsx"), /skipped \(already exist\)/);
  assert.doesNotMatch(src("src/modules/item-master/ItemImportModal.jsx"), /missing fields will be filled in/);
});

test("Clear Demo Data — no '(Trial only)', clear real-items warning", () => {
  const s = src("src/modules/item-master/InventoryPage.jsx");
  assert.doesNotMatch(s, /\(Trial only\)/);
  assert.match(s, /archives REAL items/);
});

test("handleInventoryCorrection rounds the stock difference", () => {
  assert.match(src("src/modules/item-master/handlers.js"), /const delta\s+= roundQty\(newStock - oldStock\);/);
});
