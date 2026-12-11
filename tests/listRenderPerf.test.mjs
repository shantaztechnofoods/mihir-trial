// perf/list-render (2026-12-11, WP7; audit 04-speed findings 04-2 Item Master and 04-7 Vendors).
// UI-only speed work: no number, rule, permission or word changes. The measured proof is the
// browser INP suite tests/e2e/inp-guard.mjs ("1440 Item Master: + Add Item opens" and
// "1440 Vendors: + Add Vendor opens"), which CI runs in "e2e perf (report-only)". This file
// keeps each speed fix in place (so a later edit cannot quietly undo it) and renders the
// Vendors page to prove the memoised on-time / PO-count values are still the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── Item Master (04-2) ─────────────────────────────────────────────────────
test("Item Master: no component is created inside InventoryPage (the header arrows were re-mounted on every render)", () => {
  const inv = read("src/modules/item-master/InventoryPage.jsx");
  const page = inv.slice(inv.indexOf("export function InventoryPage("));
  assert.doesNotMatch(page, /const SortIcon = \(\{/, "SortIcon as an inner component is a new type every render");
  assert.doesNotMatch(page, /<SortIcon /);
  assert.match(page, /\{label\}\{col && sortIcon\(col\)\}/, "the arrow is drawn by a plain function");
});

test("Item Master: the drawn row elements are memoised, so popups / toasts skip the rows", () => {
  const inv = read("src/modules/item-master/InventoryPage.jsx");
  assert.match(inv, /const ItemMasterRow = React\.memo\(/, "rows stay a memo component");
  const m = inv.match(/const masterRowEls = useMemo\(\(\) => sorted\.slice\(0, masterRowsShown\)\.map\([\s\S]*?\)\), \[([^\]]*)\]\);/);
  assert.ok(m, "masterRowEls = useMemo(sorted.slice(0, shown).map(<ItemMasterRow …>))");
  // every value the row props read is a dependency (a missing one would show stale rows)
  for (const dep of ["sorted", "masterRowsShown", "idleByKey", "lastAddedCode", "canAdjust", "canEdit"])
    assert.ok(m[1].split(",").map((s) => s.trim()).includes(dep), `dependency ${dep}`);
  assert.match(inv, /\) : masterRowEls\}/, "the table body draws the memoised rows");
  assert.equal((inv.match(/<ItemMasterRow /g) || []).length, 1, "one place builds the rows");
});

test("Item Master phone cards skip off-screen layout and paint (content-visibility), screen only", () => {
  const css = read("src/modules/item-master/item-master.css");
  const phone = css.slice(css.indexOf("@media screen and (max-width: 767.98px) {"));
  const card = phone.slice(phone.indexOf(".wu-imtable-box tr.wu-imrow {"), phone.indexOf("}", phone.indexOf(".wu-imtable-box tr.wu-imrow {")));
  assert.match(card, /content-visibility: auto;/);
  assert.match(card, /contain-intrinsic-size: auto \d+px;/, "keeps a remembered height so the scrollbar is steady");
  assert.doesNotMatch(css.slice(0, css.indexOf("@media screen and (max-width: 767.98px) {")), /content-visibility/, "desktop table rows untouched");
});

// ── Vendors (04-7) ────────────────────────────────────────────────────────
test("Vendors: derived lists are memoised (no 400-item flatten / per-card PO scan on every render)", () => {
  const v = read("src/modules/vendors/VendorsPage.jsx");
  assert.match(v, /const activeVendors = useMemo\(\(\) => vendorList\.filter\(\(v\) => !v\.archived\), \[vendorList\]\);/);
  assert.match(v, /const allFlatItems = useMemo\(\(\) => Object\.entries\(items\)\.flatMap\([\s\S]*?\), \[items\]\);/);
  assert.match(v, /const vendorPOCounts = useMemo\(\(\) => poCountsByVendorId\(pos, vendorList\), \[pos, vendorList\]\);/);
  assert.match(v, /const filtered = useMemo\(\(\) => activeVendors\.filter\([\s\S]*?\), \[activeVendors, search\]\);/);
  assert.match(v, /const onTimeByVendor = useMemo\(\(\) => \{[\s\S]*?vendorOnTime\(v\.name, posForVendor\(pos, v\)[\s\S]*?\}, \[activeVendors, pos\]\);/);
  assert.match(v, /const ot = onTimeByVendor\.get\(v\);/, "the card reads the memoised on-time value");
  assert.match(v, /existingNames=\{existingVendorNames\}/);
});

test("Vendors: the Add / Edit Vendor form is drawn after the page, not in front of it", () => {
  const v = read("src/modules/vendors/VendorsPage.jsx");
  assert.equal((v.match(/<VendorModal\b/g) || []).length, 1);
  assert.ok(v.indexOf("<VendorModal") > v.indexOf('<ArchivedSection kind="vendor"'), "VendorModal comes after the page content");
  assert.ok(v.indexOf("<VendorModal") > v.indexOf("<Topbar"), "VendorModal comes after the page header");
});

test("Vendors: the vendor popups dim the page, no backdrop blur", () => {
  const modal = read("src/modules/vendors/VendorModal.jsx");
  const page = read("src/modules/vendors/VendorsPage.jsx");
  const css = read("src/modules/vendors/vendors.css");
  assert.match(modal, /import "\.\/vendors\.css";/);
  assert.match(modal, /className="modal-backdrop vendor-dim /);
  assert.doesNotMatch(modal, /backdropFilter/);
  assert.match(page, /className="modal-backdrop vendor-dim /, "Archive vendor confirm too");
  assert.doesNotMatch(page, /backdropFilter/);
  // the shared backdropIn animation animates backdrop-filter, and an animation beats inline styles
  assert.match(css, /\.modal-backdrop\.vendor-dim \{\s*backdrop-filter: none !important;\s*-webkit-backdrop-filter: none !important;\s*\}/);
});

test("Vendors page renders the same on-time line and PO counts from the memoised values", async () => {
  const { render, V } = await loadJsx({ V: "src/modules/vendors/VendorsPage.jsx" });
  const vendorList = [
    { id: "V1", name: "Acme Tools", status: "preferred", category: "Tools" },
    { id: "V2", name: "Beta Metals", status: "review", category: "Metals" },
    { id: "V3", name: "Old Co", status: "poor", archived: true },
  ];
  const pos = [
    { id: "PO-1", vendorId: "V1", vendor: "Acme Tools", status: "received", eta: "2026-11-10", receivedDate: "2026-11-09", lineItems: [] },
    { id: "PO-2", vendorId: "V1", vendor: "Acme Tools", status: "received", eta: "2026-11-10", receivedDate: "2026-11-12", lineItems: [] },
    { id: "PO-3", vendor: "acme tools", status: "ordered", lineItems: [] },
  ];
  const items = { Mechanical: [{ code: "M-1", name: "Bolt", stock: 1, min: 1, unit: "Nos", vendor: "Acme Tools" }] };
  const h = render(V.VendorsPage, { vendorList, pos, items, onAddVendor: () => {}, onEditVendor: () => {}, onDeleteVendor: () => {}, onBulkAddVendors: () => {} });
  assert.match(h, /On-time <!-- -->1<!-- -->\/<!-- -->2<!-- --> \(<!-- -->50<!-- -->%\)/, "Acme: 1 of 2 received on time");
  assert.match(h, /data-testid="vendor-ontime-empty"/, "Beta: no delivery data yet");
  assert.match(h, /3 POs/, "Acme: 2 by id + 1 by name");
  assert.match(h, /0 POs/, "Beta: none");
  assert.doesNotMatch(h, /Old Co<\/div>/, "archived vendor is not a card");
  assert.doesNotMatch(h, /role="dialog"/, "no popup on first render");
});
