// Item Master sheet import / export (owner 2027-01-01 15:16–15:37) — pure rules in
// src/modules/item-master/itemSheetIO.js, plus the real fixture files in tests/fixtures/item-import
// (5000-row xlsx / csv / header offset / old .xls, error mix, min-stock re-import, multi-column).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import {
  normNickname, looseKey, suggestMapping, detectHeaderRowIndex, sheetFromAoa, parseFieldValue, FIELD_BY_KEY,
  buildImportPlan, toRpcRows, buildExportAoa, buildExportMetaAoa, readExportMeta, exportColumns, applyPlanLocal,
  undoBatchLocal, errorRowsAoa, isItemSheetAdmin, statusFor, chunk, flattenItems, bulkNearChoice, nearDuplicateLabel, pinProblemRows,
} from "../src/modules/item-master/itemSheetIO.js";
import { newItemDefaultsLine, mappingConflicts, sheetReadOptions } from "../src/modules/item-master/itemImportPreview.js";
import { isPlaceholderCode, displayItemCode, newPlaceholderCode, NO_CODE_LABEL, UNCATEGORISED } from "../src/utils/itemCode.js";

const FX = new URL("./fixtures/item-import/", import.meta.url);
const readAoa = (name) => {
  const wb = XLSX.read(readFileSync(new URL(name, FX)), { type: "buffer" });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", blankrows: true, raw: true });
};
const planFor = (aoa, items = {}, extra = {}) => {
  const hi = detectHeaderRowIndex(aoa);
  const sheet = sheetFromAoa(aoa, hi);
  return { sheet, plan: buildImportPlan({ rows: sheet.rows, mapping: suggestMapping(sheet.headers), items, ...extra }) };
};
const item = (o) => ({ id: o.id || `id-${o.code}`, code: o.code, nickname: o.nickname || "", name: o.name || o.code, category: o.category || "Mechanical", unit: o.unit ?? "Nos", stock: o.stock ?? 0, min: o.min ?? 0, location: o.location || "", history: o.history || [], ...o });

test("normalisation: case and spaces are the same nickname; punctuation is only a near-duplicate", () => {
  assert.equal(normNickname("  SS   Bolt 10 "), "ss bolt 10");
  assert.equal(normNickname("SS BOLT 10"), normNickname("ss bolt 10"));
  assert.notEqual(normNickname("ss bolt-10"), normNickname("SS Bolt 10"));
  assert.equal(looseKey("ss bolt-10"), looseKey("SS Bolt 10"));
});

test("header auto-mapping: fuzzy names, any order, unknown columns ignored", () => {
  const m = suggestMapping(["min stk", "NICKNAME", "Unit ", "Location/Rack", "Category", "Remarks"]);
  assert.deepEqual(m, { 0: "min", 1: "nickname", 2: "unit", 3: "location", 4: "category" });
  assert.deepEqual(suggestMapping(["Nick Name", "Stock Qty"]), { 0: "nickname", 1: "stock" });
  assert.equal(suggestMapping(["Min Stock"])[0], "min");
  assert.equal(suggestMapping(["Item Name", "Reorder Level", "GST %"])[1], "reorderLevel");
});

test("header row detection skips title rows (file with header on row 4)", () => {
  const aoa = readAoa("start_5000_headeroffset.xlsx");
  assert.equal(detectHeaderRowIndex(aoa), 3);
});

test("value parsing: numbers, thousand separators, negatives, text, Yes/No, GST", () => {
  const st = FIELD_BY_KEY.stock;
  assert.deepEqual(parseFieldValue(st, " 12 "), { value: 12 });
  assert.deepEqual(parseFieldValue(st, "1,200"), { value: 1200 });
  assert.deepEqual(parseFieldValue(st, 12.5), { value: 12.5 });
  assert.ok(parseFieldValue(st, "10 pcs").error);
  assert.ok(parseFieldValue(st, -5).error);
  assert.ok(parseFieldValue(st, "").empty);
  assert.equal(parseFieldValue(FIELD_BY_KEY.isCritical, "yes").value, true);
  assert.ok(parseFieldValue(FIELD_BY_KEY.isCritical, "maybe").error);
  assert.equal(parseFieldValue(FIELD_BY_KEY.gstRate, "18%").value, 18);
  assert.ok(parseFieldValue(FIELD_BY_KEY.gstRate, "17").error);
});

test("empty-cell rule: an empty cell never changes an existing value; only mapped columns change", () => {
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A", stock: 10, min: 5, unit: "Nos", location: "R1" })] };
  const rows = [{ rowNo: 2, cells: ["Bolt A", "", "7", ""] }];
  const p = buildImportPlan({ rows, mapping: { 0: "nickname", 1: "stock", 2: "min", 3: "unit" }, items });
  assert.equal(p.rows[0].status, "update");
  assert.deepEqual(p.rows[0].changes, { min: 7 });
  assert.deepEqual(p.rows[0].diffs.map((d) => [d.field, d.old, d.new]), [["min", 5, 7]]);
  const rpc = toRpcRows(p);
  assert.deepEqual(rpc[0].changes, { min_stock: 7 });
  assert.equal(rpc[0].expected_stock, null);
});

test("same values → No change; case / spacing of the nickname is not a change", () => {
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A", stock: 10 })] };
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["  BOLT   a ", 10] }], mapping: { 0: "nickname", 1: "stock" }, items });
  assert.equal(p.rows[0].status, "nochange");
  assert.equal(p.canApply, false);
});

test("new item: empty stock → 0, empty unit stays blank, code = file code else a \"No code yet\" placeholder (never the nickname)", () => {
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["New X", "", ""] }, { rowNo: 3, cells: ["New Y", "4", "C-9"] }], mapping: { 0: "nickname", 1: "stock", 2: "code" }, items: {} });
  assert.deepEqual(p.rows[0].changes, { nickname: "New X", stock: 0 });
  assert.deepEqual(toRpcRows(p)[1].changes, { stock: 4, code: "C-9", nickname: "New Y", category: "Uncategorised", name: "New Y" });
  assert.match(toRpcRows(p)[0].changes.code, /^NC-[0-9A-Z]{10}$/);
  const { grouped } = applyPlanLocal({}, p, { batchId: "b1" });
  const x = flattenItems(grouped).find((i) => i.nickname === "New X");
  assert.ok(isPlaceholderCode(x.code)); assert.notEqual(x.code, "New X"); assert.equal(x.unit, ""); assert.equal(x.stock, 0);
  assert.equal(flattenItems(grouped).find((i) => i.nickname === "New Y").code, "C-9");
});

test("new item whose file code is already taken is an error; a nickname equal to another item's code is fine (the nickname is never the code)", () => {
  const items = { Mechanical: [item({ code: "BOLT A", nickname: "" , name: "Something"})] };
  assert.equal(buildImportPlan({ rows: [{ rowNo: 2, cells: ["Bolt A"] }], mapping: { 0: "nickname" }, items }).rows[0].status, "new");
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["Nut Z", "bolt a"] }], mapping: { 0: "nickname", 1: "code" }, items });
  assert.equal(p.rows[0].status, "error");
});

test("duplicates in the file: every occurrence is an error; skipping one fixes the other", () => {
  const rows = [{ rowNo: 2, cells: ["Bolt A", 1] }, { rowNo: 3, cells: ["bolt  a", 2] }, { rowNo: 4, cells: ["Nut", 3] }];
  const mapping = { 0: "nickname", 1: "stock" };
  let p = buildImportPlan({ rows, mapping, items: {} });
  assert.deepEqual(p.rows.map((r) => r.status), ["error", "error", "new"]);
  assert.equal(p.canApply, false);
  p = buildImportPlan({ rows, mapping, items: {}, skips: new Set([3]) });
  assert.deepEqual(p.rows.map((r) => r.status), ["new", "skipped", "new"]);
  assert.equal(p.canApply, true);
});

test("inline edit fixes a bad value without re-reading the file", () => {
  const rows = [{ rowNo: 2, cells: ["Bolt A", "abc"] }];
  const mapping = { 0: "nickname", 1: "stock" };
  assert.equal(buildImportPlan({ rows, mapping, items: {} }).rows[0].status, "error");
  const p = buildImportPlan({ rows, mapping, items: {}, edits: { 2: { stock: "12" } } });
  assert.equal(p.rows[0].status, "new"); assert.equal(p.rows[0].changes.stock, 12);
});

test("near-duplicates get the yellow choice (default Add to existing); Create new keeps a new row; Mark as same still sets the nickname", () => {
  const items = { Mechanical: [item({ code: "SSB10", name: "SS Bolt 10", nickname: "" })] };
  const mapping = { 0: "nickname", 1: "stock" };
  const rows = [{ rowNo: 2, cells: ["ss bolt-10", 5] }];
  // owner 2027-01-02 11:46: default = add to the existing item (no nickname yet → the nickname is written)
  let p = buildImportPlan({ rows, mapping, items });
  assert.equal(p.rows[0].status, "update");
  assert.equal(p.rows[0].near.choice, "add");
  assert.equal(p.rows[0].item.code, "SSB10");
  assert.deepEqual(p.rows[0].changes, { nickname: "ss bolt-10", stock: 5 });
  assert.equal(p.rows[0].warnings[0].message, "Looks like existing item SS Bolt 10 (SSB10) — add to it?");
  p = buildImportPlan({ rows, mapping, items, nearChoice: { 2: "new" } });
  assert.equal(p.rows[0].status, "new");
  assert.equal(p.rows[0].near.choice, "new");
  assert.equal(p.rows[0].warnings.length, 1);
  assert.equal(p.rows[0].candidate.code, "SSB10");
  p = buildImportPlan({ rows, mapping, items, sameAs: { 2: "id-SSB10" } });
  assert.equal(p.rows[0].status, "update");
  assert.deepEqual(p.rows[0].changes, { nickname: "ss bolt-10", stock: 5 });
  // within the file
  const q = buildImportPlan({ rows: [{ rowNo: 2, cells: ["SS Bolt 10", 1] }, { rowNo: 3, cells: ["ss bolt-10", 2] }], mapping, items: {} });
  assert.deepEqual(q.rows.map((r) => r.status), ["new", "new"]);
  assert.equal(q.rows[1].warnings.length, 1);
});

// ── near-duplicate choice (owner 2027-01-02 11:46: "ha aapki vaja sahi he is se duplicate item nai banegi …") ──
test("near-duplicate choice: matching rules (loose nickname, or a no-nickname item's name; never a different nickname / digits)", () => {
  const items = { Mechanical: [
    item({ code: "SSB10", name: "Stainless bolt 10mm", nickname: "SS Bolt 10" }),
    item({ code: "W25", name: "Wire 25 sqmm", nickname: "Wire 25" }),
    item({ code: "GB", name: "Gear Box 40", nickname: "" }),
    item({ code: "MOT", name: "Motor 1HP", nickname: "Motor Big" }),
  ] };
  const mapping = { 0: "nickname", 1: "name", 2: "stock" };
  const p = buildImportPlan({ rows: [
    { rowNo: 2, cells: ["ss_bolt-10", "", 4] },     // loose nickname → SSB10
    { rowNo: 3, cells: ["Wire 2.5", "", 1] },       // digits differ → no near-duplicate
    { rowNo: 4, cells: ["GBX-40", "Gear Box 40", ""] },   // no nickname yet, same name → GB
    { rowNo: 5, cells: ["Motor Small", "Motor 1HP", 2] },  // same name but the item HAS another nickname → old warning only
  ], mapping, items });
  const by = new Map(p.rows.map((r) => [r.rowNo, r]));
  assert.equal(by.get(2).near.item.code, "SSB10"); assert.equal(by.get(2).status, "update");
  assert.equal(by.get(3).near, undefined); assert.equal(by.get(3).status, "new");
  assert.equal(by.get(4).near.item.code, "GB"); assert.equal(by.get(4).status, "update");
  assert.deepEqual(by.get(4).changes, { nickname: "GBX-40" });   // same name → only the nickname is written
  assert.equal(by.get(5).near, undefined); assert.equal(by.get(5).status, "new"); assert.equal(by.get(5).candidate.code, "MOT");
  assert.match(by.get(5).warnings[0].message, /mark as same/);
  assert.equal(p.counts.near, 2); assert.equal(p.counts.nearAdd, 2);
  assert.equal(nearDuplicateLabel(items.Mechanical[0]), "SS Bolt 10 (SSB10)");
  // the yellow row sits with the other rows to check (after errors, before plain rows)
  assert.deepEqual(pinProblemRows(p.rows).map((r) => r.rowNo), [2, 4, 5, 3]);
});

test("near-duplicate choice → commit payload: Add = update of that item id (only mapped non-empty cells, ERP nickname kept); Create new = create", () => {
  const items = { Mechanical: [item({ id: "11111111-1111-1111-1111-111111111111", code: "SSB10", name: "SS Bolt 10", nickname: "SS Bolt 10", stock: 3, min: 7, unit: "Nos" })] };
  const mapping = { 0: "nickname", 1: "stock", 2: "min", 3: "unit" };
  const rows = [{ rowNo: 2, cells: ["ss bolt-10", 5, "", "Nos"] }];
  const add = buildImportPlan({ rows, mapping, items });
  assert.equal(add.canApply, true);
  assert.deepEqual(toRpcRows(add), [{ row_no: 2, action: "update", item_id: "11111111-1111-1111-1111-111111111111", item_code: "SSB10", changes: { stock: 5 }, expected_stock: 3 }]);
  // local apply: the existing item changes, no new item, nickname spelling kept, empty min cell keeps 7
  const { grouped } = applyPlanLocal(items, add, { batchId: "n1" });
  const flat = flattenItems(grouped);
  assert.equal(flat.length, 1); assert.equal(flat[0].stock, 5); assert.equal(flat[0].min, 7); assert.equal(flat[0].nickname, "SS Bolt 10");
  const mk = buildImportPlan({ rows, mapping, items, nearChoice: { 2: "new" } });
  assert.equal(mk.canApply, true);
  const mkRpc = toRpcRows(mk);
  assert.match(mkRpc[0].changes.code, /^NC-[0-9A-Z]{10}$/);
  assert.deepEqual({ ...mkRpc[0], changes: { ...mkRpc[0].changes, code: "NC" } }, { row_no: 2, action: "create", item_id: null, item_code: null, changes: { nickname: "ss bolt-10", stock: 5, unit: "Nos", code: "NC", category: "Uncategorised", name: "ss bolt-10" }, expected_stock: null });
  assert.equal(flattenItems(applyPlanLocal(items, mk, { batchId: "n2" }).grouped).length, 2);
});

test("near-duplicate choice: Create new refused when the exact nickname is taken (archived); bulk Add all / Create all new; two rows onto one item", () => {
  const items = { Mechanical: [item({ code: "SSB10", name: "SS Bolt 10", nickname: "SS Bolt 10" }), item({ code: "NUT8", name: "Nut M8", nickname: "Nut M8" })] };
  const archived = [{ item: { code: "OLD9", name: "Old bolt", nickname: "ss bolt-10" } }];
  const mapping = { 0: "nickname", 1: "stock" };
  const rows = [{ rowNo: 2, cells: ["ss bolt-10", 5] }, { rowNo: 3, cells: ["nut-m8", 1] }];
  const p = buildImportPlan({ rows, mapping, items, archived, nearChoice: { 2: "new", 3: "new" } });
  const r2 = p.rows[0], r3 = p.rows[1];
  assert.match(r2.near.createBlocked, /^Create new is not possible: nickname "ss bolt-10" already belongs to an archived item Old bolt/);
  assert.equal(r2.near.choice, "add"); assert.equal(r2.status, "update");   // the refused "new" falls back to add
  assert.equal(r3.near.choice, "new"); assert.equal(r3.status, "new"); assert.equal(r3.near.createBlocked, "");
  // bulk: Create all new skips the blocked row; Add all = back to the default
  assert.deepEqual(bulkNearChoice(p, "new"), { 3: "new" });
  assert.deepEqual(bulkNearChoice(p, "add"), {});
  const back = buildImportPlan({ rows, mapping, items, archived, nearChoice: bulkNearChoice(p, "add") });
  assert.deepEqual(back.rows.map((r) => r.status), ["update", "update"]);
  // two file rows that both look like the same item: the second one must be fixed (choose Create new or skip)
  const two = buildImportPlan({ rows: [{ rowNo: 2, cells: ["ss bolt-10", 5] }, { rowNo: 3, cells: ["SS_Bolt_10", 6] }], mapping, items });
  assert.deepEqual(two.rows.map((r) => r.status), ["update", "error"]);
  assert.equal(two.canApply, false);
  const fixed = buildImportPlan({ rows: [{ rowNo: 2, cells: ["ss bolt-10", 5] }, { rowNo: 3, cells: ["SS_Bolt_10", 6] }], mapping, items, nearChoice: { 3: "new" } });
  assert.deepEqual(fixed.rows.map((r) => r.status), ["update", "new"]);
});

// ── no guessed fields (owner 2027-01-02 16:27 / 16:36: "अरे कोड अभी कंपलसरी नहीं है …") ──
test("no guessing: Nickname + Stock only → placeholder code, Uncategorised, nickname as name; the preview says so plainly", () => {
  const rows = Array.from({ length: 335 }, (_, i) => ({ rowNo: i + 2, cells: [`Part ${i + 1}`, i] }));
  const p = buildImportPlan({ rows, mapping: { 0: "nickname", 1: "stock" }, items: {} });
  assert.deepEqual([p.counts.new, p.counts.noCode, p.counts.noCategory, p.counts.noName], [335, 335, 335, 335]);
  assert.equal(newItemDefaultsLine(p.counts), '335 new items — no Code in file: they will show "No code yet"; no Category: "Uncategorised"; no Item Name: the nickname is used as the name');
  const rpc = toRpcRows(p);
  assert.equal(rpc.every((r) => isPlaceholderCode(r.changes.code) && r.changes.category === "Uncategorised" && r.changes.name === r.changes.nickname), true);
  assert.equal(new Set(rpc.map((r) => r.changes.code)).size, 335);   // every placeholder unique
  assert.equal(rpc.some((r) => r.changes.category === "Mechanical" || r.changes.code === r.changes.nickname), false);
  const { grouped } = applyPlanLocal({}, p, { batchId: "ng" });
  assert.deepEqual(Object.keys(grouped), ["Uncategorised"]);
  assert.equal(flattenItems(grouped).every((i) => isPlaceholderCode(i.code) && displayItemCode(i.code) === "" && i.unit === ""), true);
  // with a Code / Category / Name column nothing is defaulted and the line is empty; partly empty cells are counted
  const q = buildImportPlan({ rows: [{ rowNo: 2, cells: ["A", "C-1", "Fasteners", "Bolt A"] }, { rowNo: 3, cells: ["B", "", "Fasteners", "Bolt B"] }], mapping: { 0: "nickname", 1: "code", 2: "category", 3: "name" }, items: {} });
  assert.equal(newItemDefaultsLine(q.counts), '2 new items — 1 no Code in file: they will show "No code yet"');
  assert.equal(newItemDefaultsLine({ new: 1, noCode: 0, noCategory: 0, noName: 0 }), "");
  assert.equal(NO_CODE_LABEL, "No code yet"); assert.equal(UNCATEGORISED, "Uncategorised");
});

test("placeholder codes: pattern, display, unique generation; export writes an empty Code cell", () => {
  assert.equal(isPlaceholderCode("NC-AB12CD34EF"), true);
  for (const c of ["NC-100", "nc-ab12cd34ef", "OIL-HYD46", "", null]) assert.equal(isPlaceholderCode(c), false, String(c));
  assert.equal(displayItemCode("NC-AB12CD34EF"), ""); assert.equal(displayItemCode("C-9"), "C-9");
  const taken = new Set(["NC-0000000000"]); let n = 0; const seq = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const code = newPlaceholderCode(taken, () => seq[n++ % seq.length]);
  assert.notEqual(code, "NC-0000000000"); assert.ok(taken.has(code));   // a taken placeholder is never repeated
  const items = { Uncategorised: [item({ code: "NC-AB12CD34EF", nickname: "Bolt A", category: "Uncategorised" })] };
  const aoa = buildExportAoa(items, ["code", "stock"]);
  assert.deepEqual(aoa[1].slice(0, 2), ["Bolt A", ""]);
});

test("a later import WITH Code / Item Name / Category matched by nickname fills them; a real code still never changes", () => {
  const items = { Uncategorised: [
    item({ id: "u1", code: "NC-AB12CD34EF", nickname: "SS Bolt 10", name: "SS Bolt 10", category: "Uncategorised", stock: 4 }),
    item({ id: "u2", code: "NC-ZZ12CD34EF", nickname: "Washer 8", name: "Washer 8", category: "Uncategorised" }),
  ], Fasteners: [item({ id: "r1", code: "REAL-1", nickname: "Real Bolt", category: "Fasteners" })] };
  const mapping = { 0: "nickname", 1: "code", 2: "name", 3: "category" };
  const p = buildImportPlan({ rows: [
    { rowNo: 2, cells: ["ss bolt 10", "SSB-10", "SS Bolt 10 mm", "Fasteners"] },
    { rowNo: 3, cells: ["Washer 8", "", "", ""] },            // empty cells: nothing changes, placeholder stays
    { rowNo: 4, cells: ["Real Bolt", "XX-1", "", ""] },        // real code: warning only
  ], mapping, items });
  const [a, b, c] = p.rows;
  assert.equal(a.status, "update"); assert.equal(a.codeFill, true);
  assert.deepEqual(a.changes, { code: "SSB-10", name: "SS Bolt 10 mm", category: "Fasteners" });
  assert.deepEqual(a.diffs.find((d) => d.field === "code"), { field: "code", label: "Code", old: "No code yet", new: "SSB-10" });
  assert.equal(b.status, "nochange");
  assert.equal(c.status, "nochange"); assert.match(c.warnings[0].message, /codes are not changed by import/);
  assert.equal(p.counts.codeFill, 1);
  assert.deepEqual(toRpcRows(p), [{ row_no: 2, action: "update", item_id: "u1", item_code: "NC-AB12CD34EF", changes: { code: "SSB-10", name: "SS Bolt 10 mm", category: "Fasteners" }, expected_stock: null }]);
  // local apply + undo: the code is filled, then undo puts the placeholder, name and category back
  const { grouped, batch } = applyPlanLocal(items, p, { batchId: "fill" });
  const filled = flattenItems(grouped).find((i) => i.nickname === "SS Bolt 10");
  assert.deepEqual([filled.code, filled.name, filled.category], ["SSB-10", "SS Bolt 10 mm", "Fasteners"]);
  assert.ok(grouped.Fasteners.some((i) => i.code === "SSB-10"));
  const u = undoBatchLocal(grouped, batch);
  assert.equal(u.ok, true, u.error);
  const back = flattenItems(u.grouped).find((i) => i.nickname === "SS Bolt 10");
  assert.deepEqual([back.code, back.name, back.category], ["NC-AB12CD34EF", "SS Bolt 10", "Uncategorised"]);
  // the filled code clashes with another item, or two rows give the same code → error
  const clash = buildImportPlan({ rows: [{ rowNo: 2, cells: ["SS Bolt 10", "real-1", "", ""] }], mapping, items });
  assert.equal(clash.rows[0].status, "error"); assert.match(clash.rows[0].errors[0].message, /already used by another item/);
  const twice = buildImportPlan({ rows: [{ rowNo: 2, cells: ["SS Bolt 10", "K-1", "", ""] }, { rowNo: 3, cells: ["New Part", "K-1", "", ""] }], mapping, items });
  assert.deepEqual(twice.rows.map((r) => r.status), ["error", "error"]); assert.match(twice.rows[1].errors[0].message, /would be given to rows 2, 3/);
});

// ── import / export audit (owner 2027-01-02 16:46: "जहाँ पे भी इन फ्यूचर कुछ गलती हो सके … वो सब ठीक करो") ──
test("audit: an HSN / Type / Reorder Qty column is never auto-mapped to Code / Category / Reorder Level", () => {
  const m = suggestMapping(["Nickname", "HSN Code", "HSN", "Type", "Reorder Qty", "Item Code"]);
  assert.deepEqual(m, { 0: "nickname", 5: "code" });
  assert.deepEqual(suggestMapping(["Nickname", "HSN Code", "Reorder Qty"]), { 0: "nickname" });   // even with no other code column
});

test("audit: two columns that both look like Stock are named (used / ignored), never silently dropped", () => {
  const headers = ["Nickname", "Opening Stock", "Closing Stock"];
  const map = suggestMapping(headers);
  assert.equal(Object.values(map).filter((k) => k === "stock").length, 1);
  assert.deepEqual(mappingConflicts(headers, map), [{ field: "Stock", used: "Opening Stock", ignored: "Closing Stock" }]);
  assert.deepEqual(mappingConflicts(["Nickname", "Stock", "Unit"], suggestMapping(["Nickname", "Stock", "Unit"])), []);
});

test("audit: re-importing an exported file changes nothing (double spaces, 5-decimal stock)", () => {
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A", name: "SS  Bolt   A", stock: 1.23456, unit: "Kg", location: "Rack  2" })] };
  const aoa = buildExportAoa(items, ["name", "code", "stock", "unit", "location", "min", "isCritical"]);
  const sheet = sheetFromAoa(aoa, 0);
  const p = buildImportPlan({ rows: sheet.rows, mapping: suggestMapping(sheet.headers), items });
  assert.equal(p.rows[0].status, "nochange", JSON.stringify(p.rows[0].diffs));
});

test("audit: a CSV keeps leading zeros in codes and nicknames (read as text)", () => {
  assert.deepEqual(sheetReadOptions("items.CSV"), { type: "array", raw: true });
  assert.deepEqual(sheetReadOptions("items.xlsx"), { type: "array" });
  const buf = new TextEncoder().encode("Nickname,Code,Stock\n0123,007,5\n");
  const wb = XLSX.read(buf, sheetReadOptions("x.csv"));
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: true });
  const p = buildImportPlan({ rows: sheetFromAoa(aoa, 0).rows, mapping: { 0: "nickname", 1: "code", 2: "stock" }, items: {} });
  assert.deepEqual([p.rows[0].changes.nickname, p.rows[0].changes.code, p.rows[0].changes.stock], ["0123", "007", 5]);
});

test("audit: 2.5 as the stock of a Nos item is an error (file unit, else the item's unit); Kg may have decimals", () => {
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A", unit: "Nos", stock: 1 })] };
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["Bolt A", 2.5, ""] }, { rowNo: 3, cells: ["New N", 1.5, "Nos"] }, { rowNo: 4, cells: ["New K", 1.5, "Kg"] }], mapping: { 0: "nickname", 1: "stock", 2: "unit" }, items });
  assert.deepEqual(p.rows.map((r) => r.status), ["error", "error", "new"]);
  assert.match(p.rows[0].errors[0].message, /whole numbers/);
});

test("a code in the file never changes an existing item's code (warning only)", () => {
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A" })] };
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["Bolt A", "ZZ"] }], mapping: { 0: "nickname", 1: "code" }, items });
  assert.equal(p.rows[0].status, "nochange");
  assert.equal(p.rows[0].warnings.length, 1);
});

test("stale-file guard: stock changed after export warns, and the preview's stock is sent for compare-and-set", () => {
  const items = { Mechanical: [item({ id: "u1", code: "A1", nickname: "Bolt A", stock: 15 })] };
  const meta = readExportMeta(buildExportMetaAoa([{ ...items.Mechanical[0], stock: 10 }]));
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["Bolt A", 12] }], mapping: { 0: "nickname", 1: "stock" }, items, meta });
  assert.equal(p.rows[0].stale, true); assert.equal(p.counts.stale, 1);
  assert.equal(toRpcRows(p)[0].expected_stock, 15);
  // local apply refuses when the stock moved between preview and apply (nothing half-applied)
  const moved = { Mechanical: [{ ...items.Mechanical[0], stock: 16 }] };
  assert.throws(() => applyPlanLocal(moved, p, { batchId: "b" }), /STALE/);
});

test("export: nickname always first; blank template has headers only; meta sheet round-trips", () => {
  assert.deepEqual(exportColumns(["min", "nickname", "stock"]), ["nickname", "min", "stock"]);
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A", stock: 3, min: 2, isCritical: true })] };
  const aoa = buildExportAoa(items, ["stock", "min", "isCritical"]);
  assert.deepEqual(aoa, [["Nickname", "Stock", "Minimum Stock", "Critical"], ["Bolt A", 3, 2, "Yes"]]);
  assert.deepEqual(buildExportAoa(items, ["stock"], { withData: false }), [["Nickname", "Stock"]]);
  const meta = readExportMeta(buildExportMetaAoa(items));
  assert.equal(meta.byId.get("id-A1"), 3);
  // the export re-imports with the same mapping and no changes
  const sheet = sheetFromAoa(aoa, detectHeaderRowIndex(aoa));
  const p = buildImportPlan({ rows: sheet.rows, mapping: suggestMapping(sheet.headers), items });
  assert.equal(p.counts.nochange, 1);
});

test("local apply + undo restores previous values exactly; created items are archived; history labels", () => {
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A", stock: 10, min: 5, history: [{ change: 10 }] }), item({ code: "B1", nickname: "Nut B", stock: 0, min: 0 })] };
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["Bolt A", 12, 7] }, { rowNo: 3, cells: ["Nut B", 4, ""] }, { rowNo: 4, cells: ["New C", "", ""] }], mapping: { 0: "nickname", 1: "stock", 2: "min" }, items });
  assert.deepEqual([p.counts.new, p.counts.update], [1, 2]);
  const { grouped, batch, stockEvents } = applyPlanLocal(items, p, { batchId: "b1" });
  const a = flattenItems(grouped).find((i) => i.code === "A1");
  assert.deepEqual([a.stock, a.min, a.unit], [12, 7, "Nos"]);
  assert.equal(stockEvents.find((e) => e.code === "A1").label, "Stock correction (import)");
  assert.equal(stockEvents.find((e) => e.code === "B1").label, "Opening stock");
  assert.deepEqual(batch.rows.find((r) => r.code === "A1").previous, { stock: 10, min: 5 });
  const u = undoBatchLocal(grouped, batch);
  assert.equal(u.ok, true);
  const a2 = flattenItems(u.grouped).find((i) => i.code === "A1");
  assert.deepEqual([a2.stock, a2.min], [10, 5]);
  assert.equal(flattenItems(u.grouped).some((i) => i.name === "New C"), false);
  assert.equal(u.archivedRows[0].item.name, "New C"); assert.ok(isPlaceholderCode(u.archivedRows[0].item.code));
  assert.equal(a2.status, statusFor(10, 5));
});

test("undo refuses (changes nothing) when an item changed after the import, or after 24 hours", () => {
  const items = { Mechanical: [item({ code: "A1", nickname: "Bolt A", stock: 10, min: 5 })] };
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["Bolt A", 7] }], mapping: { 0: "nickname", 1: "min" }, items });
  const { grouped, batch } = applyPlanLocal(items, p, { batchId: "b1" });
  const edited = { Mechanical: grouped.Mechanical.map((i) => ({ ...i, min: 9 })) };
  const r = undoBatchLocal(edited, batch);
  assert.equal(r.ok, false); assert.match(r.error, /changed after the import/);
  const late = undoBatchLocal(grouped, batch, { now: new Date(Date.now() + 25 * 3600 * 1000) });
  assert.equal(late.ok, false); assert.match(late.error, /24 hours/);
});

test("error rows sheet carries the row number, the original cells and the problem", () => {
  const p = buildImportPlan({ rows: [{ rowNo: 5, cells: ["", 3] }], mapping: { 0: "nickname", 1: "stock" }, items: {} });
  const aoa = errorRowsAoa(["Nick Name", "Stock"], p);
  assert.deepEqual(aoa[0], ["Row", "Nick Name", "Stock", "Problem"]);
  assert.equal(aoa[1][0], 5); assert.match(aoa[1][3], /Nickname is empty/);
});

test("admin only: Super Admin / Admin; chunking for 5000 rows", () => {
  assert.equal(isItemSheetAdmin({ role: "super_admin" }), true);
  assert.equal(isItemSheetAdmin({ role: "Admin" }), true);
  assert.equal(isItemSheetAdmin({ role: "Store Manager" }), false);
  assert.equal(isItemSheetAdmin({ role: "Purchase Manager" }), false);
  assert.equal(isItemSheetAdmin(null), false);
  assert.deepEqual(chunk(Array.from({ length: 5000 }), 2000).map((c) => c.length), [2000, 2000, 1000]);
});

// ── real fixture files ──
const startItems = () => {
  const aoa = readAoa("start_5000.xlsx");
  const { plan } = planFor(aoa);
  return applyPlanLocal({}, plan, { batchId: "start" }).grouped;
};

for (const f of ["start_5000.xlsx", "start_5000.csv", "start_5000_headeroffset.xlsx"]) {
  test(`fixture ${f}: 5000 New on an empty Item Master, under 1 second to plan`, () => {
    const aoa = readAoa(f);
    const t0 = performance.now();
    const { plan } = planFor(aoa);
    const ms = performance.now() - t0;
    assert.deepEqual([plan.counts.new, plan.counts.update, plan.counts.error], [5000, 0, 0]);
    assert.equal(plan.rows.filter((r) => r.changes.stock === 0).length >= 150, true);
    assert.ok(ms < 1000, `plan took ${ms} ms`);
    console.log(`  [timing] ${f}: plan ${Math.round(ms)} ms`);
  });
}

test("fixture start_small_legacy.xls: 50 New; after the 5000 start import all 50 are No change", () => {
  const aoa = readAoa("start_small_legacy.xls");
  assert.equal(planFor(aoa).plan.counts.new, 50);
  assert.equal(planFor(aoa, startItems()).plan.counts.nochange, 50);
});

test("fixture errors_mix.xlsx against the 5000 items (owner rule: punctuation variants warn, not merge)", () => {
  const { plan } = planFor(readAoa("errors_mix.xlsx"), startItems());
  const byRow = new Map(plan.rows.map((r) => [r.rowNo, r]));
  for (const n of [10, 138, 19, 104, 51, 72, 96, 130, 171, 184, 81, 22, 88, 161, 77, 48, 186, 197]) assert.equal(byRow.get(n).status, "error", `row ${n}`);
  for (const n of [28, 169, 107, 112, 201, 196, 109, 27, 46]) assert.equal(byRow.get(n).status, "new", `row ${n}`);
  assert.equal(byRow.get(169).changes.stock, 12); assert.equal(byRow.get(107).changes.stock, 1200); assert.equal(byRow.get(28).changes.stock, 0);
  // "ss  bolt-10" / "aps-200 controller" / "chakri_bolt m8" / "wire 2 5 sqmm red": near-duplicates → New with a yellow warning
  for (const n of [44, 70, 165, 62]) { assert.equal(byRow.get(n).status, "new", `row ${n}`); assert.ok(byRow.get(n).warnings.length, `row ${n} warns`); }
  for (const n of [95, 192, 174, 133]) assert.notEqual(byRow.get(n).status, "update");
  assert.equal(plan.counts.update, 25); assert.equal(plan.counts.nochange, 10);
  // vs the fixture README (which merges - _ . into a space): 8 punctuation-variant rows are New + warning, not Error
  assert.equal(plan.counts.error, 18);
  assert.equal(plan.counts.new, 147);
});

test("fixture minstock_update_200.xlsx: only Minimum Stock changes; no stock changes; empty min → no change", () => {
  const items = startItems();
  const { plan } = planFor(readAoa("minstock_update_200.xlsx"), items);
  assert.equal(plan.rows.every((r) => !("stock" in r.changes) || r.status === "new"), true);
  for (const r of plan.rows.filter((x) => x.status === "update")) assert.deepEqual(Object.keys(r.changes), ["min"]);
  for (const n of [48, 102, 131, 143, 153, 179, 191, 196, 197, 198]) assert.equal(plan.rows.find((r) => r.rowNo === n).status, "nochange");
  // 5 UPPER / spaced spellings match exactly; 5 dash spellings are near-duplicates → added to the existing item by
  // default (owner 2027-01-02 11:46), the ERP nickname spelling kept; "Create all new" turns them back into New rows
  assert.equal(plan.counts.update, 200); assert.equal(plan.counts.nochange, 10); assert.equal(plan.counts.near, 5);
  assert.equal(plan.rows.filter((r) => r.near).every((r) => r.status === "update" && !("nickname" in r.changes)), true);
  const allNew = buildImportPlan({ rows: planFor(readAoa("minstock_update_200.xlsx")).sheet.rows, mapping: { 0: "nickname", 1: "min" }, items, nearChoice: bulkNearChoice(plan, "new") });
  assert.equal(allNew.counts.update, 195); assert.equal(allNew.counts.nearNew, 5);
  const dash = allNew.rows.filter((r) => r.status === "new" && r.candidate);
  assert.equal(dash.length, 5);
  const sameAs = Object.fromEntries(dash.map((r) => [r.rowNo, r.candidate.id || r.candidate.code]));
  const fixed = buildImportPlan({ rows: planFor(readAoa("minstock_update_200.xlsx")).sheet.rows, mapping: { 0: "nickname", 1: "min" }, items, sameAs, nearChoice: bulkNearChoice(plan, "new") });
  assert.equal(fixed.counts.update, 200); assert.equal(fixed.counts.new, 2);
  // apply: stock of every item unchanged
  const before = new Map(flattenItems(items).map((i) => [i.code, i.stock]));
  const { grouped } = applyPlanLocal(items, fixed, { batchId: "m" });
  assert.equal(flattenItems(grouped).filter((i) => before.has(i.code)).every((i) => i.stock === before.get(i.code)), true);
});

test("fixture multi_column_update.xlsx: 95 Update, 5 No change, blank cells keep old values", () => {
  const { sheet, plan } = planFor(readAoa("multi_column_update.xlsx"), startItems());
  assert.deepEqual(Object.values(suggestMapping(sheet.headers)).sort(), ["category", "location", "min", "nickname", "unit"]);
  assert.deepEqual([plan.counts.update, plan.counts.nochange, plan.counts.error, plan.counts.new], [95, 5, 0, 0]);
});

test("5000-row timing: plan + local apply + undo", () => {
  const aoa = readAoa("start_5000.xlsx");
  const t0 = performance.now();
  const { plan } = planFor(aoa);
  const t1 = performance.now();
  const { grouped, batch } = applyPlanLocal({}, plan, { batchId: "t" });
  const t2 = performance.now();
  const reStock = buildImportPlan({ rows: sheetFromAoa(aoa, 0).rows.map((r) => ({ ...r, cells: [r.cells[0], (Number(r.cells[1]) || 0) + 1] })), mapping: { 0: "nickname", 1: "stock" }, items: grouped });
  const t3 = performance.now();
  assert.equal(reStock.counts.update, 5000);
  const u = undoBatchLocal(grouped, batch);
  const t4 = performance.now();
  assert.equal(u.ok, true); assert.equal(flattenItems(u.grouped).length, 0);
  console.log(`  [timing] 5000 rows: plan ${Math.round(t1 - t0)} ms · local apply ${Math.round(t2 - t1)} ms · re-plan 5000 updates ${Math.round(t3 - t2)} ms · undo ${Math.round(t4 - t3)} ms`);
  assert.ok(t1 - t0 < 1000 && t3 - t2 < 1000);
});

// review-council #768 (coordinator 2027-01-01): a clean preview must never fail at apply
test("preview: a nickname held by an ARCHIVED item is an error (the unique index covers archived rows)", () => {
  const archived = [{ category: "Mechanical", item: item({ code: "OLDX", nickname: "Gear Z", name: "Old gear" }) }];
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["gear  z", 1] }], mapping: { 0: "nickname", 1: "stock" }, items: {}, archived });
  assert.equal(p.rows[0].status, "error");
  assert.match(p.rows[0].errors.map((e) => e.message).join(" "), /archived item/);
});

test("preview: two NEW rows that would get the same code are both errors", () => {
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["Pin A", "C-1"] }, { rowNo: 3, cells: ["Pin B", "c-1"] }, { rowNo: 4, cells: ["Pin C", ""] }], mapping: { 0: "nickname", 1: "code" }, items: {} });
  assert.deepEqual(p.rows.map((r) => r.status), ["error", "error", "new"]);
});

test("local undo of a created item: archived with stock back to 0 and a history row; trend follows stock", () => {
  const p = buildImportPlan({ rows: [{ rowNo: 2, cells: ["New D", 6] }], mapping: { 0: "nickname", 1: "stock" }, items: {} });
  const { grouped, batch } = applyPlanLocal({}, p, { batchId: "b" });
  const u = undoBatchLocal(grouped, batch);
  assert.equal(u.ok, true);
  const a = u.archivedRows[0].item;
  assert.deepEqual([a.stock, a.history[0].event, a.history[0].change], [0, "Import undone (item archived)", -6]);
  const items = { Mechanical: [item({ code: "T1", nickname: "T1", stock: 2, trend: [2, 2, 2, 2, 2] })] };
  const q = buildImportPlan({ rows: [{ rowNo: 2, cells: ["T1", 9] }], mapping: { 0: "nickname", 1: "stock" }, items });
  const ap = applyPlanLocal(items, q, { batchId: "c" });
  assert.equal(flattenItems(ap.grouped)[0].trend.at(-1), 9);
  assert.equal(flattenItems(undoBatchLocal(ap.grouped, ap.batch).grouped)[0].trend.at(-1), 2);
});
