// PR #547 watcher finding: showToast gained a 3rd "ms" argument, but an existing
// Outward call passes "error" there:
//   showToast("Could not remove the machine from the rack", failReason(res?.error), "error")
// setTimeout(fn, "error") fires at 0 ms, so that error toast vanished at once
// (on main it stayed 3.5 s). Only a finite positive number may set the duration.
// This test runs the REAL showToast line from OutwardPage.jsx with a fake timer.
import test from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import { toastDurationMs, OUTWARD_TOAST_MS } from "../src/modules/outward/toastDuration.js";
import { bomDroppedMessage, bomDroppedToastMs } from "../src/modules/bom/bomDroppedLines.js";

const SRC = readSrc("src/modules/outward/OutwardPage.jsx");

// Build the page's own showToast from its source line, with setToast/setTimeout stubbed.
function realShowToast() {
  const m = SRC.match(/const showToast = (\([^)]*\) => \{[^\n]*\});/);
  assert.ok(m, "showToast definition not found in OutwardPage.jsx");
  const calls = [];
  const toasts = [];
  const make = new Function("setToast", "setTimeout", "toastDurationMs", `return ${m[1]};`);
  const showToast = make((t) => toasts.push(t), (fn, ms) => calls.push(ms), toastDurationMs);
  return { showToast, calls, toasts };
}

test("helper: only a finite number above 0 sets the duration, else 3500 ms", () => {
  assert.equal(OUTWARD_TOAST_MS, 3500);
  assert.equal(toastDurationMs(8000), 8000);
  assert.equal(toastDurationMs(3500), 3500);
  for (const bad of [undefined, null, "error", "8000", "", NaN, Infinity, -Infinity, 0, -5, {}, true]) {
    assert.equal(toastDurationMs(bad), 3500, `ms=${String(bad)}`);
  }
});

test("showToast with \"error\" as 3rd argument stays 3500 ms (not 0)", () => {
  const { showToast, calls, toasts } = realShowToast();
  showToast("Could not remove the machine from the rack", "Network error", "error");
  assert.deepEqual(calls, [3500]);
  assert.deepEqual(toasts, [{ text: "Could not remove the machine from the rack", sub: "Network error" }]);
  // The untouched call site still passes "error" (this fix must not change it).
  assert.match(SRC, /showToast\("Could not remove the machine from the rack", failReason\(res\?\.error\), "error"\);/);
});

test("BOM Created toast that lists dropped lines stays 8000 ms; without dropped lines 3500 ms", () => {
  const { showToast, calls } = realShowToast();
  const msg = bomDroppedMessage([{ code: "A1", qty: 2 }, { code: "B2", qty: 0 }], () => "");
  assert.ok(msg);
  showToast("BOM Created: X", msg, bomDroppedToastMs(msg));
  showToast("BOM Created: Y", "label", bomDroppedToastMs(""));
  assert.deepEqual(calls, [8000, 3500]);
});

test("2-argument showToast calls keep 3500 ms", () => {
  const { showToast, calls } = realShowToast();
  showToast("Issued: 2 pcs of Bolt", "Manual");
  showToast("Removed BOM-1", "3 component(s) returned to stock");
  assert.deepEqual(calls, [3500, 3500]);
});
