// 2026-12-11 — owner approved item 10 (11:47 IST; Machine Tracker is LOCKED), audit 01-phone
// #1 / #3 / #7 / #9 / #11: phone layout, tap size and keyboard only. Fails on main before the fix.
// The real-screen proof at 360 / 390 / 430 is tests/e2e/mt-phone-taps-keyboard.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const MP = () => readSrc("src/modules/machine-tracker/MachinePage.jsx");
const phone = () => {
  const css = readSrc("src/modules/machine-tracker/mtMotion.css");
  const i = css.indexOf("audit\n   01-phone #1 / #3 / #7 / #9");
  assert.ok(i > 0, "the phone taps / keyboard block exists");
  const at = css.indexOf("@media screen and (max-width: 767.98px) {", i);
  assert.ok(at > 0, "phone only");
  return css.slice(at, css.indexOf("\n}\n", at) + 2);
};

test("#11: the ON HOLD sheet has a header ✕ that closes it the same way as Cancel (no save)", () => {
  const src = MP();
  assert.match(src, /<FocusDialog aria-labelledby="mt-hold-title" className="relative w-full max-w-md rounded-2xl p-5"/);
  assert.match(src, /<ModalX disabled=\{!!holdModal\.busy\} onClose=\{\(\) => setHoldModal\(null\)\} \/><h3 id="mt-hold-title" className="text-base font-black text-slate-800 mb-1 pr-12">/);
  // ModalX is the shared 44 × 44 phone close (index.css .modal-x)
  assert.match(readSrc("src/modules/machine-tracker/parts.jsx"), /className="modal-x absolute/);
  assert.match(readSrc("src/index.css"), /\.modal-x \{ width: 44px !important; height: 44px !important; \}/);
});

test("#7: the Departments Called ✕ and the report ✕ are 44 × 44 on a phone", () => {
  assert.match(MP(), /onClick=\{\(\) => setShowCalled\(false\)\} aria-label="Close" data-called-close/);
  const css = phone();
  assert.match(css, /\.mt-premium \[data-called-close\],\s*\.mt-premium button\[aria-label="Close report"\] \{\s*min-width: 44px !important; min-height: 44px !important;/);
  // 2027-01-01: both report viewers moved verbatim into MtRareSheets.jsx (MT chunk budget), still inside the .mt-premium root
  assert.equal(((MP() + readSrc("src/modules/machine-tracker/MtRareSheets.jsx")).match(/aria-label="Close report"/g) || []).length, 2, "both report viewers");
});

test("#9: the Completed jobs disclosure is 44px tall on a phone", () => {
  assert.match(MP(), /<div data-jobs-board className="space-y-4">/);
  assert.match(phone(), /\.mt-premium \[data-jobs-board\] > details > summary \{\s*min-height: 44px;/);
});

test("#1 / #3: focused boxes in tracker sheets scroll clear of the sticky action row", () => {
  assert.match(phone(), /\.mt-premium \.modal-backdrop > div,\s*\.mt-premium \.modal-backdrop > div > \.overflow-y-auto \{\s*scroll-padding-bottom: 96px;/);
  // the keyboard lift from #569 is still installed on the tracker root
  assert.match(readSrc("src/modules/machine-tracker/mtMotion.js"), /installKeyboardLift\(rootRef\.current\)/);
});

test("layout only: the new phone block sets no colour and hides nothing", () => {
  const css = phone();
  assert.doesNotMatch(css, /display:\s*none|visibility:\s*hidden|opacity:\s*0|color:|background/);
});
