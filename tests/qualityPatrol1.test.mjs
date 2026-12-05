// Quality patrol 1: plain failure text, icon-button labels, vendor archive guard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { failMessage, failReason } from "../src/utils/failMessage.js";

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("failMessage says what did not happen and what to do next", () => {
  assert.equal(failMessage("archive this item", undefined), "Could not archive this item. Please check the internet and try again.");
  assert.equal(failMessage("delete this role", "unknown"), "Could not delete this role. Please check the internet and try again.");
  assert.equal(failMessage("save the new item", "no client"), "Could not save the new item. Please check the internet and try again.");
  assert.equal(failMessage("save the item changes", "Code already used."), "Could not save the item changes. Reason: Code already used. Please try again.");
  assert.equal(failReason(new Error("timeout")), "Reason: timeout. Please try again.");
});

test("no 'unknown error' / 'Failed:' text left on the patrolled screens", () => {
  for (const p of ["modules/item-master/InventoryPage.jsx", "modules/vendors/VendorsPage.jsx",
                   "modules/users-roles/RoleManagementPage.jsx", "modules/outward/OutwardPage.jsx"]) {
    const s = src(p);
    assert.ok(!/"unknown error"|\|\| "unknown"\)/.test(s), `${p} still shows "unknown error"`);
    assert.ok(!/showToast\(`Failed: /.test(s), `${p} still shows "Failed:"`);
  }
});

test("icon-only close / step buttons have an aria-label", () => {
  const want = {
    "app/App.jsx": ["Close keyboard shortcuts", "Close stock error", "Close save error", 'className="toast-close" aria-label="Close message"'],
    "modules/order-pipeline/OrderPipelinePage.jsx": ["Close PO details", "Decrease quantity", "Increase quantity"],
    "modules/order-pipeline/POModal.jsx": ["Remove this item line"],
    "modules/vendors/VendorsPage.jsx": ["Close vendor profile", 'setToast(null)} aria-label="Close message"'],
    "modules/settings/SettingsPage.jsx": ['setSaveError("")} aria-label="Close error"'],
    "modules/outward/OutwardPage.jsx": ["aria-label={`Remove ${ci.code}`}"],
  };
  for (const [p, labels] of Object.entries(want)) for (const l of labels) assert.ok(src(p).includes(l), `${p} missing ${l}`);
});

test("vendor archive cannot fire twice and closes the profile with functional setState", () => {
  const s = src("modules/vendors/VendorsPage.jsx");
  assert.match(s, /disabled=\{archiving\}/);
  assert.match(s, /if \(archiving\) return;/);
  assert.match(s, /setProfileVendor\(\(prev\) => \(prev\?\.id === target\.id \? null : prev\)\)/);
});
