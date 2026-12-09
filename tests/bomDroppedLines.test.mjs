// Owner 2026-12-09 12:09 IST ("5 नंबर वाला भी करो"), hardening finding 4:
// a BOM line with a blank / 0 / negative / invalid quantity used to be dropped
// on Create BOM with no message. The save itself is unchanged (same lines kept,
// same lines dropped); the person is now told which lines were not saved.
import test from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import { bomDroppedLines, bomDroppedMessage, bomLineKept, bomDroppedToastMs } from "../src/modules/bom/bomDroppedLines.js";
import { createBomHandlers } from "../src/modules/bom/handlers.js";
import { validateBomLines } from "../src/utils/bomCost.js";

const NAMES = { A1: "Motor 2HP", B2: "Hopper", C3: "Belt", D4: "Bolt M8", E5: "Panel" };
const nameOf = (c) => NAMES[c];
const MIXED = [
  { code: "A1", qty: 2, checkPoints: ["tight"] },
  { code: "B2", qty: "" },          // box cleared
  { code: "C3", qty: 0 },           // zero
  { code: "D4", qty: 1.5 },
  { code: "E5", qty: -3 },          // negative
  { code: "F6", qty: "abc" },       // not a number, unknown item → shown by code
  { code: "G7", qty: null },
];

test("the message names exactly the dropped lines, in order", () => {
  const msg = bomDroppedMessage(MIXED, nameOf);
  assert.equal(msg,
    "5 lines have no valid quantity and were not saved: Hopper, Belt, Panel, F6, G7. Open the BOM to add them with a quantity.");
  for (const kept of ["Motor 2HP", "Bolt M8"]) assert.ok(!msg.includes(kept), `${kept} was saved, must not be listed`);
  assert.deepEqual(bomDroppedLines(MIXED).map((l) => l.code), ["B2", "C3", "E5", "F6", "G7"]);
});

test("one dropped line reads in the singular", () => {
  assert.equal(bomDroppedMessage([{ code: "A1", qty: 1 }, { code: "C3", qty: 0 }], nameOf),
    "1 line has no valid quantity and was not saved: Belt. Open the BOM to add it with a quantity.");
});

test("a BOM with only valid lines shows no message", () => {
  assert.equal(bomDroppedMessage([{ code: "A1", qty: 2 }, { code: "D4", qty: "0.25" }], nameOf), "");
  assert.equal(bomDroppedMessage([], nameOf), "");
  assert.equal(bomDroppedMessage(undefined, nameOf), "");
});

// The saved BOM is what main saves: handlers.js is untouched, and the helper's
// keep-rule matches what handleCreateBOM keeps, line for line.
function runCreate(items) {
  let defs = {};
  const shell = {
    bomDefs: {}, call: () => {}, logAudit: () => {}, machineLog: [], notSaved: () => {}, saveFailed: () => {},
    setBomDefs: (f) => { defs = typeof f === "function" ? f(defs) : f; },
    setChecklistTemplates: () => {}, setMachineLog: () => {}, setOutwardLog: () => {}, setPendingLog: () => {},
  };
  const res = createBomHandlers(shell).handleCreateBOM("T-1", { label: "Test", items, rackCapacity: "0" });
  return { res, saved: defs["T-1"] };
}

test("saved data is unchanged: valid lines saved exactly as main, dropped lines are the listed ones", () => {
  const { res, saved } = runCreate(MIXED);
  assert.equal(res.success, true);
  assert.deepEqual(saved.items, [
    { code: "A1", qty: 2, checkPoints: ["tight"] },
    { code: "D4", qty: 1.5, checkPoints: [] },
  ]);
  const savedCodes = saved.items.map((i) => i.code);
  assert.deepEqual(MIXED.filter(bomLineKept).map((i) => i.code), savedCodes);
  assert.deepEqual(bomDroppedLines(MIXED).map((i) => i.code), MIXED.map((i) => i.code).filter((c) => !savedCodes.includes(c)));
});

test("every line invalid: the create still goes through with no lines (as on main), and the message lists all of them", () => {
  const all = [{ code: "B2", qty: 0 }, { code: "C3", qty: "" }];
  const { res, saved } = runCreate(all);
  assert.equal(res.success, true);
  assert.deepEqual(saved.items, []);
  assert.match(bomDroppedMessage(all, nameOf), /^2 lines have no valid quantity and were not saved: Hopper, Belt\./);
});

test("BOM edit drawer drops nothing silently: validateBomLines refuses every line its qty>0 filter would drop", () => {
  for (const l of MIXED) {
    const dropsInDrawer = !(l.qty > 0);
    if (dropsInDrawer) assert.equal(validateBomLines([l], () => ({})).ok, false, `${l.code} qty ${l.qty}`);
  }
  const drawer = readSrc("src/modules/bom/BOMDrawer.jsx");
  assert.match(drawer, /const v = validateBomLines\(editItems, findInv\);\s*\n\s*if \(!v\.ok\) \{ setEditValidationErr/);
});

test("Outward Create BOM shows the message and still passes the lines unchanged", () => {
  const src = readSrc("src/modules/outward/OutwardPage.jsx");
  assert.match(src, /const droppedMsg = bomDroppedMessage\(createItems, \(code\) => findItem\(code\)\?\.name\);/);
  assert.match(src, /items: createItems,/);
  assert.match(src, /showToast\(`BOM Created: \$\{bomKey\}`, droppedMsg \|\| createForm\.label, bomDroppedToastMs\(droppedMsg\)\);/);
});

test("toast duration: 8 s when lines were dropped, the usual 3.5 s otherwise", () => {
  assert.equal(bomDroppedToastMs(bomDroppedMessage(MIXED, nameOf)), 8000);
  assert.equal(bomDroppedToastMs(bomDroppedMessage([{ code: "A1", qty: 2 }], nameOf)), 3500);
  assert.equal(bomDroppedToastMs(""), 3500);
  const src = readSrc("src/modules/outward/OutwardPage.jsx");
  // Every other Outward toast keeps 3.5 s (default), and the toast still has its ✕.
  assert.match(src, /const showToast = \(text, sub, ms\) => \{ setToast\(\{ text, sub \}\); setTimeout\(\(\) => setToast\(null\), toastDurationMs\(ms\)\); \};/);
  assert.match(src, /onClick=\{\(\) => setToast\(null\)\} aria-label="Close message"/);
});
