// tests/vendorPreference.test.mjs — vendor 1st / 2nd / 3rd preference per item.
// Since the first build (8e3687c, 2026-05-28) each item's vendor_links carry a role:
// Preferred = 1st, Approved = 2nd, Backup = 3rd. 6053f14 (2026-10-30) hid the picker behind
// the collapsed "Purchase / Vendor / Media details" section and the owner thought the logic
// was gone (7 Dec 2026 17:10: "old logic is never removed"). These tests pin the ranking, the
// item form and every place that uses it. Browser check: tests/e2e/vendor-preference.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VENDOR_ROLES, VENDOR_ROLE_RANK, vendorRankShort, vendorRankLabel, vendorRoleOptionLabel, sortVendorLinks } from "../src/utils/vendorPreference.js";
import { preferredVendorName } from "../src/utils/preferredVendor.js";
import { inwardPrefillVendor } from "../src/modules/inward/inwardVendor.js";
import { itemVendorName } from "../src/modules/item-master/itemVendor.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const V = [{ id: "v1", name: "Alpha Steel" }, { id: "v2", name: "Beta Bearings" }, { id: "v3", name: "Gamma Tools" }];
// Saved deliberately out of order: 3rd, 1st, 2nd.
const LINKS = [
  { vendorId: "v3", vendorName: "Gamma Tools", role: "Backup" },
  { vendorId: "v1", vendorName: "Alpha Steel", role: "Preferred" },
  { vendorId: "v2", vendorName: "Beta Bearings", role: "Approved" },
];

test("rank order is Preferred (1st) → Approved (2nd) → Backup (3rd)", () => {
  assert.deepEqual(VENDOR_ROLES, ["Preferred", "Approved", "Backup"]);
  assert.deepEqual(VENDOR_ROLE_RANK, { Preferred: 0, Approved: 1, Backup: 2 });
  assert.deepEqual(VENDOR_ROLES.map(vendorRankShort), ["1st", "2nd", "3rd"]);
  assert.deepEqual(VENDOR_ROLES.map(vendorRankLabel), ["1st Preference", "2nd Preference", "3rd Preference"]);
  assert.equal(vendorRoleOptionLabel("Approved"), "2nd Preference (Approved)");
  assert.equal(vendorRankLabel("Other"), "");
  assert.equal(vendorRoleOptionLabel("Other"), "Other");
});

test("sortVendorLinks puts 1st, 2nd, 3rd first, keeps saved order on ties, survives bad data", () => {
  assert.deepEqual(sortVendorLinks(LINKS).map((l) => l.vendorName), ["Alpha Steel", "Beta Bearings", "Gamma Tools"]);
  const ties = [{ vendorId: "a", role: "Approved" }, { vendorId: "x", role: "?" }, { vendorId: "b", role: "Approved" }, null];
  assert.deepEqual(sortVendorLinks(ties).map((l) => l.vendorId), ["a", "b", "x"]);
  assert.deepEqual(sortVendorLinks({}), []);
  assert.deepEqual(sortVendorLinks(null), []);
  assert.equal(LINKS[0].role, "Backup", "sorting must not change the saved list");
});

test("every screen sorts linked vendors with the same 1st/2nd/3rd order", () => {
  const order = /\{ Preferred: 0, Approved: 1, Backup: 2 \}/;
  for (const f of ["src/modules/item-master/ItemDetailModal.jsx", "src/modules/order-pipeline/POModal.jsx", "src/modules/order-pipeline/OrderPipelinePage.jsx"]) {
    assert.match(src(f), order, `${f} lost the 1st/2nd/3rd vendor order`);
  }
  const po = src("src/modules/order-pipeline/POModal.jsx");
  assert.match(po, /const itemLinkedVendors = [\s\S]{0,900}\.sort\(\(a, b\) => \(roleOrder\[a\.itemLinkRole\] \?\? 3\) - \(roleOrder\[b\.itemLinkRole\] \?\? 3\)\)/, "+ New PO vendor list must sort the picked item's vendors 1st → 3rd");
  assert.match(po, /const linkedVendors = [\s\S]{0,1800}\.sort\(\(a, b\) => \(pOrder\[a\.linkRole\] \?\? 3\) - \(pOrder\[b\.linkRole\] \?\? 3\)\)/, "Low Stock vendor cards must sort 1st → 3rd");
});

test("Item form: the vendor preference picker offers 1st / 2nd / 3rd and saves it", () => {
  const f = src("src/modules/item-master/AddItemModal.jsx");
  assert.match(f, /Purchase \/ Vendor \/ Media details/);
  assert.match(f, /Linked Vendors · 1st \/ 2nd \/ 3rd Preference/);
  assert.match(f, /VENDOR_ROLES\.map\(\(r\) => <option key=\{r\} value=\{r\}>\{vendorRoleOptionLabel\(r\)\}<\/option>\)/, "the role select must offer all three preferences");
  assert.match(f, /role: prev\.length === 0 \? "Preferred" : "Approved"/, "first vendor added = 1st preference, next = 2nd");
  assert.match(f, /const preferredLink = vendorLinks\.find\(\(l\) => l\.role === "Preferred"\) \|\| vendorLinks\[0\]/, "the item's main vendor = 1st preference");
  assert.match(f, /^\s+vendorLinks,$/m, "the links (with roles) must be saved with the item");
});

test("the ranking is saved per item in items.vendor_links (no migration needed)", () => {
  assert.match(src("supabase/migrations/002_master.sql"), /vendor_links\s+jsonb/);
  const store = src("src/stores/itemsStore.js");
  assert.match(store, /vendor_links:\s+item\.vendorLinks\s+\|\| \[\]/);
  assert.match(store, /vendorLinks:\s+r\.vendor_links \|\| \[\]/);
  assert.match(store, /vendor_links:\s+updatedItem\.vendorLinks\s+\|\| \[\]/);
});

test("Low Stock → Create PO pre-selects by preference (1st, else 2nd, else 3rd) and passes all links to the PO", () => {
  const op = src("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(op, /const openCreatePO = [\s\S]{0,700}const preferredLink = sortVendorLinks\(item\.vendorLinks\)\[0\];/);
  assert.match(op, /vendorLinks: item\.vendorLinks \|\|/);
  assert.equal(sortVendorLinks(LINKS)[0].vendorName, "Alpha Steel");
  assert.equal(sortVendorLinks(LINKS.filter((l) => l.role !== "Preferred"))[0].vendorName, "Beta Bearings", "no 1st → the 2nd, never the 3rd saved first");
  assert.equal(sortVendorLinks(LINKS.filter((l) => l.role === "Backup"))[0].vendorName, "Gamma Tools");
});

test("Create Vendor PO wizard and the PO low-stock picker count only the 1st preference", () => {
  const op = src("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(op, /const vendorsWithPreferredLowStock = [\s\S]{0,400}\.find\(\(l\) => l\.role === "Preferred"\)/);
  const po = src("src/modules/order-pipeline/POModal.jsx");
  assert.match(po, /\(i\.vendorLinks \|\| \[\]\)\.find\(\(l\) => l\.role === "Preferred"\)\?\.vendorId === selectedVendorObj\.id/);
});

test("Inward pre-fills the 1st preference, else the 2nd, else the 3rd — never by saved order", () => {
  // item.vendor = the first SAVED link (fromRow) — here the 3rd preference; it must not win.
  const item = { code: "X", vendorLinks: LINKS, vendor: "Gamma Tools" };
  assert.equal(inwardPrefillVendor(item, V), "Alpha Steel");
  assert.equal(preferredVendorName(item, V), "Alpha Steel");
  assert.equal(inwardPrefillVendor({ code: "Y", vendorLinks: LINKS.filter((l) => l.role !== "Preferred"), vendor: "Gamma Tools" }, V), "Beta Bearings");
  assert.equal(inwardPrefillVendor({ code: "Z", vendorLinks: LINKS.filter((l) => l.role === "Backup"), vendor: "Gamma Tools" }, V), "Gamma Tools");
  // current vendor-list name wins over the stored link name (renamed vendor)
  assert.equal(inwardPrefillVendor({ vendorLinks: [{ vendorId: "v2", vendorName: "Beta Old", role: "Approved" }] }, V), "Beta Bearings");
  // unknown roles only: the item's own vendorId, else nothing; legacy items keep their typed name
  assert.equal(inwardPrefillVendor({ vendorLinks: [{ vendorId: "v1", role: "Other" }], vendorId: "v3" }, V), "Gamma Tools");
  assert.equal(inwardPrefillVendor({ vendorLinks: [{ vendorId: "v1", role: "Other" }], vendor: "Alpha Steel" }, V), "");
  assert.equal(inwardPrefillVendor({ vendor: "Legacy Ltd" }, V), "Legacy Ltd");
  assert.equal(inwardPrefillVendor({ vendorLinks: {} , vendor: "Legacy Ltd" }, V), "Legacy Ltd");
  assert.equal(inwardPrefillVendor(null, V), "");
});

test("Item Master Vendor column and reports show the 1st preference", () => {
  assert.equal(itemVendorName({ vendorLinks: LINKS, vendor: "Gamma Tools" }, V), "Alpha Steel");
  assert.match(src("src/modules/reports/HistoryPage.jsx"), /\(i\.vendorLinks \|\| \[\]\)\.find\(\(x\) => x\.role === "Preferred"\)/);
});
