// tests/bomPickList.test.mjs — idea 6 (2026-12-11): picture pick list at BOM issue.
// Pure sort / build rules + a source guard that the view stays read-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPickList, splitLocation, compareNatural, groupByRack } from "../src/modules/bom/pickList.js";

const it = (code, name, location, extra = {}) => ({ code, name, unit: "Nos", stock: 100, min: 1, location, ...extra });

test("splitLocation splits rack from the place on the rack", () => {
  assert.deepEqual(splitLocation("Rack M-2, Bin 4"), { rack: "Rack M-2", place: "Bin 4" });
  assert.deepEqual(splitLocation("R3 / Shelf B"), { rack: "R3", place: "Shelf B" });
  assert.deepEqual(splitLocation("R3 | B2"), { rack: "R3", place: "B2" });
  assert.deepEqual(splitLocation("A-1 - Top"), { rack: "A-1", place: "Top" });
  assert.deepEqual(splitLocation("Store room"), { rack: "Store room", place: "" });
  assert.deepEqual(splitLocation("M-2"), { rack: "M-2", place: "" }, "a hyphen inside a name is not a split");
  assert.deepEqual(splitLocation(""), { rack: "", place: "" });
  assert.deepEqual(splitLocation(null), { rack: "", place: "" });
});

test("compareNatural orders numbers naturally and puts empty last", () => {
  assert.ok(compareNatural("R2", "R10") < 0);
  assert.ok(compareNatural("bin 9", "Bin 10") < 0);
  assert.ok(compareNatural("", "R1") > 0);
  assert.ok(compareNatural("R1", "") < 0);
  assert.equal(compareNatural("", ""), 0);
});

test("buildPickList sorts by rack, then place, then code; no-location parts last", () => {
  const items = {
    Mechanical: [
      it("B-2", "Bolt", "Rack 10, Bin 1"),
      it("A-9", "Axle", "Rack 2, Bin 10"),
      it("A-1", "Arm", "Rack 2, Bin 2"),
      it("C-1", "Cover", ""),
    ],
    Electrical: [it("E-1", "Wire", "Rack 2, Bin 2"), it("Z-1", "Switch", "Rack 1")],
  };
  const bom = [
    { code: "C-1", qty: 1 }, { code: "B-2", qty: 2 }, { code: "A-9", qty: 1 },
    { code: "E-1", qty: 3 }, { code: "A-1", qty: 1 }, { code: "Z-1", qty: 1 },
  ];
  const lines = buildPickList(bom, items, 1);
  assert.deepEqual(lines.map((l) => l.code), ["Z-1", "A-1", "E-1", "A-9", "B-2", "C-1"]);
  assert.deepEqual(groupByRack(lines).map((g) => g.rack), ["Rack 1", "Rack 2", "Rack 10", ""]);
});

test("buildPickList multiplies qty by units, keeps photo / name / unit, drops qty 0 and blank lines", () => {
  const items = { M: [it("P-1", "Plate", "R1, B1", { photo: "https://x.test/p.png", unit: "Kg", stock: 1 })] };
  const lines = buildPickList([{ code: "P-1", qty: 1.5 }, { code: "Q-0", qty: 0 }, null, { qty: 2 }], items, 3);
  assert.equal(lines.length, 1);
  assert.deepEqual(
    { code: lines[0].code, name: lines[0].name, unit: lines[0].unit, qty: lines[0].qty, photo: lines[0].photo, rack: lines[0].rack, place: lines[0].place, stock: lines[0].stock },
    { code: "P-1", name: "Plate", unit: "Kg", qty: 4.5, photo: "https://x.test/p.png", rack: "R1", place: "B1", stock: 1 });
});

test("a BOM line whose item is not in Item Master still shows (code as name, no location, last)", () => {
  const lines = buildPickList([{ code: "GONE", qty: 1 }, { code: "K", qty: 1 }], { M: [it("K", "Key", "R1")] }, 1);
  assert.deepEqual(lines.map((l) => [l.code, l.name, l.known]), [["K", "Key", true], ["GONE", "GONE", false]]);
});

test("buildPickList never changes its inputs", () => {
  const items = { M: [it("A", "A", "R2"), it("B", "B", "R1")] };
  const bom = [{ code: "A", qty: 1 }, { code: "B", qty: 2 }];
  const snap = JSON.stringify({ items, bom });
  buildPickList(bom, items, 4);
  assert.equal(JSON.stringify({ items, bom }), snap);
});

test("the pick list view is read-only: no stock, BOM, store or audit calls", () => {
  const src = readFileSync(new URL("../src/modules/bom/BomPickList.jsx", import.meta.url), "utf8")
    + readFileSync(new URL("../src/modules/bom/pickList.js", import.meta.url), "utf8");
  for (const bad of ["handleUpdateStock", "onIssue", "onUpdateBOM", "logAudit", "stores/", "localStorage", "supabase", "window.print"]) {
    assert.ok(!src.includes(bad), `pick list must not use ${bad}`);
  }
  const drawer = readFileSync(new URL("../src/modules/bom/BOMDrawer.jsx", import.meta.url), "utf8");
  assert.match(drawer, /<BomPickListButton bomKey=\{bomKey\} bom=\{bom\} items=\{items\} units=\{units\} serialNo=\{serialNo\} \/>/,
    "the BOM issue drawer offers the Pick list, passing only read-only data");
});
