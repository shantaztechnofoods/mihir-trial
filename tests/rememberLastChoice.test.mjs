// tests/rememberLastChoice.test.mjs — Inward keeps the vendor and Manual Outward
// keeps the department after a save (owner approval 2026-12-05: fewer repeated taps).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preferredVendorName } from "../src/utils/preferredVendor.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const body = (s, start, end) => { const a = s.indexOf(start); assert.ok(a >= 0, `${start} not found`); return s.slice(a, s.indexOf(end, a)); };

test("Inward save clears item and qty but keeps the vendor", () => {
  const save = body(src("src/modules/inward/InwardPage.jsx"), "const handleSubmit = async", "\n  };\n");
  assert.match(save, /setSelectedCode\(""\)/);
  assert.match(save, /setQty\(""\)/);
  assert.doesNotMatch(save, /setVendor\(/, "the vendor must stay selected after an inward save");
});

test("Inward pre-fills the preferred vendor only when the vendor is empty", () => {
  const s = src("src/modules/inward/InwardPage.jsx");
  assert.match(s, /if \(!vendor\) \{[\s\S]{0,200}inwardPrefillVendor\(/);
});

test("Manual Outward issue clears item and qty but keeps the department", () => {
  const save = body(src("src/modules/outward/OutwardPage.jsx"), "const handleManualSubmit = async", "\n  };\n");
  assert.match(save, /setManualCode\(""\)/);
  assert.match(save, /setManualQty\(""\)/);
  assert.doesNotMatch(save, /setManualDept\(/, "the department must stay selected after an issue");
});

test("preferredVendorName: Preferred link, then vendorId, then legacy name", () => {
  const vendors = [{ id: 1, name: "Acme" }, { id: 2, name: "Bharat Steel" }];
  assert.equal(preferredVendorName({ vendorLinks: [{ vendorId: 1, role: "Alternate" }, { vendorId: 2, role: "Preferred" }] }, vendors), "Bharat Steel");
  assert.equal(preferredVendorName({ vendorLinks: [{ vendorId: 9, vendorName: "Old Co", role: "Preferred" }] }, vendors), "Old Co");
  assert.equal(preferredVendorName({ vendorId: 1 }, vendors), "Acme");
  assert.equal(preferredVendorName({ vendor: "Legacy Ltd" }, vendors), "Legacy Ltd");
  assert.equal(preferredVendorName({ vendor: "—" }, vendors), "");
  assert.equal(preferredVendorName(null, vendors), "");
  assert.equal(preferredVendorName({}, null), "");
});
