// 2026-12-16 — owner 10:26 (power-5 video ideas 1, 2, 4, 5): Trial Certificate "Parameter Set Value"
// grid fast entry. Enter = next box DOWN the same Speed column, column end = top of the next column,
// Shift+Enter = up, Enter never submits. UI only: values, handlers and saving are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { tcGridNextIndex, tcGridKeyDown } from "../src/modules/trial-certificate/tcGridNav.js";
import { readSrc } from "./helpers/source.mjs";

// 3 rows x 3 speed columns, listed row by row (the DOM order).
const cells = [];
for (let r = 0; r < 3; r++) for (let c = 1; c <= 3; c++) cells.push({ row: r, col: c });
const at = (i) => cells[i];

test("Enter moves down the same column", () => {
  assert.deepEqual(at(tcGridNextIndex(cells, { row: 0, col: 1 })), { row: 1, col: 1 });
  assert.deepEqual(at(tcGridNextIndex(cells, { row: 1, col: 2 })), { row: 2, col: 2 });
});

test("Enter at the column end goes to the top of the next column", () => {
  assert.deepEqual(at(tcGridNextIndex(cells, { row: 2, col: 1 })), { row: 0, col: 2 });
  assert.deepEqual(at(tcGridNextIndex(cells, { row: 2, col: 2 })), { row: 0, col: 3 });
});

test("Shift+Enter goes up, and from the top to the bottom of the previous column", () => {
  assert.deepEqual(at(tcGridNextIndex(cells, { row: 2, col: 1 }, true)), { row: 1, col: 1 });
  assert.deepEqual(at(tcGridNextIndex(cells, { row: 0, col: 3 }, true)), { row: 2, col: 2 });
});

test("first / last cell and unknown cells do not move", () => {
  assert.equal(tcGridNextIndex(cells, { row: 2, col: 3 }), -1);
  assert.equal(tcGridNextIndex(cells, { row: 0, col: 1 }, true), -1);
  assert.equal(tcGridNextIndex(cells, { row: 9, col: 9 }), -1);
  assert.equal(tcGridNextIndex(null, { row: 0, col: 1 }), -1);
});

test("keydown: Enter is always swallowed in the grid (never submits); other keys untouched", () => {
  let prevented = 0;
  const input = { tagName: "INPUT", type: "text", disabled: false, closest: () => null };
  tcGridKeyDown({ key: "Enter", target: input, currentTarget: {}, preventDefault: () => { prevented++; } });
  assert.equal(prevented, 1);
  tcGridKeyDown({ key: "a", target: input, currentTarget: {}, preventDefault: () => { prevented++; } });
  tcGridKeyDown({ key: "Enter", ctrlKey: true, target: input, currentTarget: {}, preventDefault: () => { prevented++; } });
  assert.equal(prevented, 1);
});

test("both Parameter Set Value grids are wired; Standard grid boxes use the number keyboard", () => {
  const modal = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  const tpl = readSrc("src/modules/trial-certificate/TcTemplateFields.jsx");
  assert.match(modal, /onKeyDown=\{tcGridKeyDown\} data-tc-grid="khakhra"/);
  assert.match(tpl, /onKeyDown=\{tcGridKeyDown\} data-tc-grid="khakhra"/);
  assert.match(modal, /<input value=\{cert\.khakhraMode\[s\]\[f\]\} inputMode="decimal"/);
  assert.match(modal, /<input value=\{cert\.khakhraMode\[s\]\[p\]\[sf\]\} inputMode="decimal"/);
  // No auto-fill (owner said no): the helper never writes a value.
  assert.doesNotMatch(readSrc("src/modules/trial-certificate/tcGridNav.js"), /\.value\s*=|upd\(/);
});
