// tests/poZeroRate.test.mjs — owner 2026-12-11 10:36 ("हाँ, जीरो रहते वो पक्का पूछा जाए"):
// a PO line with rate ₹0 (or blank) must ask in-page before the PO is saved; the user can still save.
// The browser half is tests/e2e/po-zero-rate.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { poLineRate, zeroRateLines, zeroRateMessage, ZERO_RATE_FIX_LABEL, ZERO_RATE_SAVE_LABEL } from "../src/modules/order-pipeline/poZeroRate.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("blank, missing and non-number rates count as ₹0", () => {
  assert.equal(poLineRate({ rate: 0 }), 0);
  assert.equal(poLineRate({ rate: "" }), 0);
  assert.equal(poLineRate({}), 0);
  assert.equal(poLineRate({ rate: "abc" }), 0);
  assert.equal(poLineRate({ rate: "45" }), 45);
});

test("zeroRateLines picks only the ₹0 / blank lines", () => {
  const lines = [{ name: "A", rate: 45 }, { name: "B", rate: 0 }, { name: "C", rate: "" }, { name: "D" }, { name: "E", rate: 0.5 }];
  assert.deepEqual(zeroRateLines(lines).map((l) => l.name), ["B", "C", "D"]);
  assert.deepEqual(zeroRateLines([]), []);
  assert.deepEqual(zeroRateLines(undefined), []);
});

test("the question names the lines: '2 lines have rate ₹0: <names>. Save anyway?'", () => {
  assert.equal(zeroRateMessage([{ name: "Bearing 6204" }, { name: "Belt A-42" }]), "2 lines have rate ₹0: Bearing 6204, Belt A-42. Save anyway?");
  assert.equal(zeroRateMessage([{ code: "X-1" }]), "1 line has rate ₹0: X-1. Save anyway?");
  const seven = Array.from({ length: 7 }, (_, i) => ({ name: `P${i + 1}` }));
  assert.equal(zeroRateMessage(seven), "7 lines have rate ₹0: P1, P2, P3, P4, P5 and 2 more. Save anyway?");
  assert.equal(ZERO_RATE_FIX_LABEL, "Go back and fix");
  assert.equal(ZERO_RATE_SAVE_LABEL, "Save with ₹0");
});

test("POModal.handleSave asks before onSave when a line is ₹0, and never uses window.confirm", () => {
  const s = src("src/modules/order-pipeline/POModal.jsx");
  const body = s.slice(s.indexOf("const handleSave = ("), s.indexOf("onSave({", s.indexOf("const handleSave = (")));
  assert.match(body, /zeroRateLines\(form\.lineItems\)\.length > 0\)\s*\{\s*setZeroAsk\(status\);\s*return;/, "handleSave must stop and ask before onSave");
  assert.match(s, /<ZeroRateConfirm[\s\S]*onSaveAnyway=\{\(\) => handleSave\(zeroAsk, true\)\}/, "Save with ₹0 must save with the same status");
  const dlg = src("src/modules/order-pipeline/ZeroRateConfirm.jsx");
  const code = (s + dlg).replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /(window\.|[^.\w])confirm\s*\(/, "no window.confirm() call");
  assert.match(dlg, /role="alertdialog"/);
});

test("every PO wizard save button goes through handleSave (Save Draft + Submit for Approval)", () => {
  const s = src("src/modules/order-pipeline/POModal.jsx");
  assert.equal((s.match(/onSave\(/g) || []).length, 1, "only handleSave may call onSave");
  assert.match(s, /onClick=\{\(\) => handleSave\("draft"\)\}/);
  assert.match(s, /onClick=\{\(\) => handleSave\("pending"\)\}/);
  // The only screens that save PO lines open POModal: Order Pipeline (new PO, Low Stock card, Vendor PO wizard)
  // and PurchasePage (create + edit). Neither calls onCreatePO / onUpdatePO with lines outside POModal's onSave.
  for (const f of ["src/modules/order-pipeline/OrderPipelinePage.jsx", "src/modules/order-pipeline/PurchasePage.jsx"]) {
    const t = src(f);
    assert.equal((t.match(/onCreatePO\(/g) || []).length, 1, `${f}: onCreatePO only from POModal onSave`);
    assert.doesNotMatch(t, /onUpdatePO\([^)]*lineItems/, `${f}: no line edit outside POModal`);
  }
});
