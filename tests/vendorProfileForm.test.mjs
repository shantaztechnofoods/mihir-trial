// fix/vendor-profile-form (2026-12-15) — Vendors screen. Each test failed on main:
//   1. Edit Vendor on a vendor read from the database (leadDays / performance null when blank) gave the
//      Lead Days / On-time inputs value={null}: React's "value prop on input should not be null" warning and an
//      uncontrolled input that flips to controlled on the first keystroke.
//   2. The selected vendor card's ring shadow never applied: the Tailwind class had spaces inside
//      "rgba(46, 80, 214,0.06)", which split it into three meaningless classes.
//   3. Vendor profile → PO History search called toLowerCase on a number PO id / item code (crash).
//   4. Vendor profile → Contact showed a bare phone / mail icon when the number or email is blank.
//   5. Linked Items keyed rows by item code alone: the same code in two categories gave a duplicate React key.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const page = read("src/modules/vendors/VendorsPage.jsx");

test("Edit Vendor with null leadDays / performance renders controlled inputs (value=\"\")", async () => {
  const { render, M } = await loadJsx({ M: "src/modules/vendors/VendorModal.jsx" });
  const vendor = { id: 9, name: "Acme", category: "", contactPerson: "", phone: "", email: "", gst: "", location: "",
    paymentTerms: "30 days", status: "active", priority: "Approved", leadDays: null, performance: null, address: "", notes: "" };
  const h = render(M.VendorModal, { initialVendor: vendor, onSave: () => {}, onClose: () => {} });
  const input = (id) => (h.match(new RegExp(`<input aria-labelledby="${id}"[^>]*>`)) || [""])[0];
  assert.match(input("vend-lead-days"), /value=""/, "Lead Days input must carry value=\"\"");
  assert.match(input("vend-on-time-delivery"), /value=""/, "On-time input must carry value=\"\"");
});

test("selected vendor card shadow class has no spaces inside the arbitrary value", () => {
  assert.doesNotMatch(page, /shadow-\[[^\]"`]* [^\]"`]*\]/, "a Tailwind arbitrary class must not contain spaces");
  assert.match(page, /shadow-\[0_0_0_3px_rgba\(46,80,214,0\.06\),0_2px_8px_rgba\(17,24,39,0\.08\)\]/);
});

test("PO History search does not call toLowerCase on a raw id / code", () => {
  assert.doesNotMatch(page, /\(po\.id \|\| ""\)\.toLowerCase\(\)/);
  assert.doesNotMatch(page, /\(li\.code \|\| ""\)\.toLowerCase\(\)/);
  assert.match(page, /String\(po\.id \?\? ""\)\.toLowerCase\(\)/);
  assert.match(page, /String\(li\.code \?\? ""\)\.toLowerCase\(\)/);
});

test("Contact shows '—' for a blank phone / email", () => {
  assert.match(page, /<LeadIcon e="📞" \/>\{String\(v\.phone \|\| ""\)\.trim\(\) \|\| "—"\}/);
  assert.match(page, /<LeadIcon e="✉️" \/>\{String\(v\.email \|\| ""\)\.trim\(\) \|\| "—"\}/);
});

test("Linked Items rows are keyed by category and code", () => {
  assert.doesNotMatch(page, /<div key=\{item\.code\}/);
  assert.match(page, /key=\{`\$\{item\.category\}:\$\{item\.code\}`\}/);
});
