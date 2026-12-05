// dev-audit-a (2026-12-05): IST day filter (#3), chunk-load reload guard,
// xlsx 0.20.3 (SheetJS CDN) still parses item + vendor import sheets (#10).
process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const { matchDateRange } = await import("../src/modules/reports/historyDate.js");
const { localIsoDate } = await import("../src/stores/localDate.js");
const { isChunkLoadError, shouldReloadForChunkError, RELOAD_WINDOW_MS } = await import("../src/utils/lazyImport.js");
const XLSX = await import("xlsx");
const { buildRowsFromSheet, parseRows } = await import("../src/modules/item-master/itemImport.js");

test("History: From=To=2026-12-05 matches '5 Dec 2026' in IST", () => {
  assert.equal(matchDateRange("5 Dec 2026", "2026-12-05", "2026-12-05"), true);
  assert.equal(matchDateRange("4 Dec 2026", "2026-12-05", "2026-12-05"), false);
});

test("History: an action at 00:30 IST is on that IST day, not the UTC day before", () => {
  const ts = "2026-12-04T19:00:00.000Z";   // 00:30 IST on 5 Dec
  assert.equal(matchDateRange(ts, "2026-12-05", "2026-12-05"), true);
  assert.equal(matchDateRange(ts, "2026-12-04", "2026-12-04"), false);
});

test("History: no filter passes everything; set filter rejects empty/invalid", () => {
  assert.equal(matchDateRange("", "", ""), true);
  assert.equal(matchDateRange("", "2026-12-05", ""), false);
  assert.equal(matchDateRange("not a date", "2026-12-05", ""), false);
});

test("a certificate date made at 00:30 IST is today's IST date", () => {
  // localIsoDate is the helper the date fields use instead of toISOString().slice(0,10).
  const at0030 = new Date("2026-12-04T19:00:00.000Z");
  assert.equal(localIsoDate(at0030), "2026-12-05");
  assert.equal(at0030.toISOString().slice(0, 10), "2026-12-04", "the old UTC way was a day early");
});

test("History screen no longer builds its filter day from toISOString()", () => {
  const src = fs.readFileSync(new URL("../src/modules/reports/HistoryPage.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /toISOString\(\)\.slice\(0,\s*10\)/);
  assert.match(src, /matchDateRange\(dateStr, dateFrom, dateTo\)/);
  assert.doesNotMatch(src, /export function inDateRange/);
});

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test("chunk reload: recognises Safari/Chrome/Firefox chunk-load errors only", () => {
  assert.equal(isChunkLoadError(new TypeError("Importing a module script failed.")), true);
  assert.equal(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://x/assets/a.js")), true);
  assert.equal(isChunkLoadError(new TypeError("error loading dynamically imported module")), true);
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')")), false);
  assert.equal(isChunkLoadError(null), false);
});

test("chunk reload: reloads once, then not again inside the window (no loop)", () => {
  const s = mem(); const e = new TypeError("Importing a module script failed.");
  assert.equal(shouldReloadForChunkError(e, s, 1_000_000), true);
  assert.equal(shouldReloadForChunkError(e, s, 1_000_000 + 5_000), false);
  assert.equal(shouldReloadForChunkError(e, s, 1_000_000 + RELOAD_WINDOW_MS + 1), true, "a later deploy can reload again");
});

test("chunk reload: a normal bug never reloads; blocked storage never reloads", () => {
  assert.equal(shouldReloadForChunkError(new Error("boom"), mem()), false);
  const blocked = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  assert.equal(shouldReloadForChunkError(new TypeError("Importing a module script failed."), blocked), false);
});

const sheetBuf = (aoa) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Sheet1");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" });
};

test("xlsx 0.20.3: item import sheet round-trips like ItemImportModal reads it", () => {
  assert.equal(XLSX.version, "0.20.3");
  const data = sheetBuf([["Name", "HSN Code"], ["Bearing 6205", 84821011], ["SS Pipe 2in", "73064000"]]);
  const wb = XLSX.read(data, { type: "array" });
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", blankrows: false, raw: true });
  const rows = buildRowsFromSheet(aoa);
  const out = parseRows(rows.rows ?? rows, {});
  const flat = JSON.stringify(out);
  assert.match(flat, /Bearing 6205/);
  assert.match(flat, /84821011/);
  assert.match(flat, /SS Pipe 2in/);
});

test("xlsx 0.20.3: vendor import sheet reads like VendorImportModal reads it", () => {
  const data = sheetBuf([["Name", "GSTIN", "Phone"], ["Acme Steels", "24ABCDE1234F1Z5", "9800000000"]]);
  const wb = XLSX.read(data, { type: "array" });
  const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
  assert.deepEqual(raw, [{ Name: "Acme Steels", GSTIN: "24ABCDE1234F1Z5", Phone: "9800000000" }]);
});
