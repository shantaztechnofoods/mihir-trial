// 2026-12-10 — owner 17:46 IST ("5 नंबर वाला भी सही है ... वो भी कर सकते हो"): an admin types a
// critical part serial (motor, PLC, controller, AC drive …) in the global search and sees which
// machine has it, with the item, date and source, and opens that machine's report.
// Pins src/app/layout/partSerialIndex.js (pure index over rptCriticalItems — the same rows the
// machine report and the rack's Critical Serials view use) and its admin-only wiring.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});
mock.module(new URL("../src/utils/brandLogo.js", import.meta.url).href, { namedExports: { BRAND_LOGO_DATA_URI: "data:," } });
// modules/reports/index.js also re-exports JSX pages (not loadable in node): hand the helper the
// real reader from reportFormat.js, which is what index.js re-exports.
const { rptCriticalItems } = await import("../src/modules/reports/reportFormat.js");
mock.module(new URL("../src/modules/reports/index.js", import.meta.url).href, { namedExports: { rptCriticalItems } });
const { buildPartSerialIndex, searchPartSerials, normSerial } = await import("../src/app/layout/partSerialIndex.js");

const it = (code, name, crit, type = "serial") => ({ code, name, unit: "Nos", stock: 10, isCritical: crit, outwardInputType: type });
const items = {
  Electrical: [it("MTR-3HP", "Main motor 3 HP", true), it("PLC-S7", "PLC S7-1200", true), it("VFD-2K", "AC drive 2.2 kW", true)],
  Mechanical: [it("SEAL-45", "Oil seal 45 mm", true, "checkbox"), it("BLT-M10", "Bolt set M10", false)],
};
const machineLog = [
  { id: 201, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0457", stage: "BOM Issued", status: "active", issueId: 9101 },
  { id: 204, bomKey: "M-20", bomLabel: "Kneading Machine 20kg", serialNo: "SN-M20-0444", stage: "Mechanical", status: "active", issueId: 9104 },
  { id: 205, bomKey: "R-20", bomLabel: "Rack set 20kg", serialNo: "SN-R20-0441", stage: "Ready", status: "completed" },   // no issueId: matched by ref + serial
];
const outwardLog = [
  { id: 9101, date: "2026-12-09", ref: "M-20", serialNo: "SN-M20-0457", items: [
    { code: "MTR-3HP", name: "Main motor 3 HP", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-240917"] } },
    { code: "PLC-S7", name: "PLC S7-1200", issueQty: 1, criticalInput: { type: "serial", serials: ["S7 1200 AB 778"] } },
    { code: "SEAL-45", name: "Oil seal 45 mm", issueQty: 2, criticalInput: { type: "checkbox", confirmed: true } },
    { code: "BLT-M10", name: "Bolt set M10", issueQty: 24 } ] },
  { id: 9104, date: "2026-12-07", ref: "M-20", serialNo: "SN-M20-0444", items: [
    { code: "MTR-3HP", name: "Main motor 3 HP", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-250001"] } } ] },
  { id: 9105, date: "2026-12-01", ref: "R-20", serialNo: "SN-R20-0441", items: [
    { code: "VFD-2K", name: "AC drive 2.2 kW", issueQty: 1, criticalInput: { type: "serial", serials: ["vfd-2k-0099"] } } ] },
];
const auditLog = [
  { id: 1, ts: "2026-12-09T05:00:00.000Z", user: "Sunil (Stores)", type: "outward_bom", ref: "M-20", serialNo: "SN-M20-0457", details: {} },
  { id: 2, ts: "2026-12-08T06:00:00.000Z", user: "Ravi (Stores)", type: "pending_fulfilled", serialNo: "SN-M20-0444", itemCode: "PLC-S7", itemName: "PLC S7-1200", qty: 1,
    details: { criticalInput: { type: "serial", serials: ["S7-1200-AB-900"] } } },
];
const pendingItems = [
  // received later on a pending job: the receipt serial and the same partSerialNo → one entry
  { id: 61, machineId: 201, itemCode: "MTR-3HP", itemName: "Main motor 3 HP", qty: 1, critical: true, source: "not_issued", kind: "owed", status: "resolved",
    raisedAt: "2026-12-09T05:00:00.000Z", receivedAt: "2026-12-10T04:00:00.000Z", partSerialNo: "KM3-240988",
    receipts: [{ id: 1, qtyReceived: 1, receivedAt: "2026-12-10T04:00:00.000Z", receivedByName: "Mahesh (Stores)", verification: { kind: "serial", serials: ["KM3-240988"] } }] },
];
const all = { machineLog, outwardLog, auditLog, items, pendingItems, allUsers: [] };

test("normSerial ignores case, spaces and dashes", () => {
  assert.equal(normSerial(" KM3 - 240917 "), "km3240917");
  assert.equal(normSerial("S7–1200—AB"), "s71200ab");
  assert.equal(normSerial(null), "");
});

test("index covers BOM Outward serials, Pending Stock hand-outs and pending-job receipts", () => {
  const idx = buildPartSerialIndex(all);
  const by = (s) => idx.filter((e) => e.serial === s);
  const bom = by("KM3-240917");
  assert.equal(bom.length, 1);
  const { itemCode, itemName, machineId, machineSerial, bomKey, source, sourceLabel, by: who } = bom[0];
  assert.deepEqual({ itemCode, itemName, machineId, machineSerial, bomKey, source, sourceLabel, who },
    { itemCode: "MTR-3HP", itemName: "Main motor 3 HP", machineId: 201, machineSerial: "SN-M20-0457", bomKey: "M-20", source: "bom", sourceLabel: "Issued with BOM", who: "Sunil (Stores)" });
  assert.equal(bom[0].date, "2026-12-09T05:00:00.000Z");
  const ps = by("S7-1200-AB-900");
  assert.equal(ps.length, 1); assert.equal(ps[0].machineId, 204); assert.equal(ps[0].source, "pending_stock"); assert.equal(ps[0].by, "Ravi (Stores)");
  const rc = by("KM3-240988");
  assert.equal(rc.length, 1, "receipt serial + identical partSerialNo listed once"); assert.equal(rc[0].source, "pending_job"); assert.equal(rc[0].machineId, 201);
  const ref = by("vfd-2k-0099");
  assert.equal(ref.length, 1, "machine without issueId found by BOM key + serial"); assert.equal(ref[0].machineSerial, "SN-R20-0441");
  assert.equal(idx.some((e) => e.itemCode === "SEAL-45" || e.itemCode === "BLT-M10"), false, "only parts with serials");
});

test("search: prefix, case-insensitive, spaces and dashes ignored, exact first", () => {
  const idx = buildPartSerialIndex(all);
  assert.deepEqual(searchPartSerials(idx, "km3").map((e) => e.serial), ["KM3-240917", "KM3-240988", "KM3-250001"]);
  assert.deepEqual(searchPartSerials(idx, "km3 2409").map((e) => e.serial), ["KM3-240917", "KM3-240988"]);
  assert.deepEqual(searchPartSerials(idx, "s7-1200 ab 7").map((e) => e.serial), ["S7 1200 AB 778"]);
  assert.deepEqual(searchPartSerials(idx, "VFD2K").map((e) => e.machineSerial), ["SN-R20-0441"]);
  assert.deepEqual(searchPartSerials(idx, "240917"), [], "prefix only, not contains");
  assert.deepEqual(searchPartSerials(idx, "k"), [], "needs 2+ characters");
  assert.deepEqual(searchPartSerials(idx, "- -"), []);
  const exact = [{ key: "ab12", serial: "AB12", machineSerial: "B" }, { key: "ab1", serial: "AB1", machineSerial: "A" }, { key: "ab10", serial: "AB10", machineSerial: "C" }];
  assert.deepEqual(searchPartSerials(exact, "ab1").map((e) => e.serial), ["AB1", "AB10", "AB12"]);
});

test("duplicates: same serial on two machines stays two entries; same record twice is one", () => {
  const dup = { ...all, outwardLog: [...outwardLog, { id: 9106, ref: "R-20", serialNo: "SN-R20-0441", items: [{ code: "MTR-3HP", name: "Main motor 3 HP", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-240917", "km3 240917"] } }] }] };
  const hits = searchPartSerials(buildPartSerialIndex(dup), "KM3-240917");
  assert.deepEqual(hits.map((e) => e.machineSerial).sort(), ["SN-M20-0457", "SN-R20-0441"]);
});

test("empty and broken input never throws", () => {
  assert.deepEqual(buildPartSerialIndex(), []);
  assert.deepEqual(buildPartSerialIndex({ machineLog: [null, { id: 1 }], outwardLog: [null], auditLog: [null], pendingItems: [null] }), []);
  assert.deepEqual(searchPartSerials(undefined, "ab"), []);
});

test("read-only: the inputs are not changed", () => {
  const before = JSON.stringify(all);
  buildPartSerialIndex(all);
  assert.equal(JSON.stringify(all), before);
});

test("wiring: admin-only group in GlobalSearch, gated by canDo('machines','configDept'), opens the machine report", () => {
  const gs = readSrc("src/app/layout/GlobalSearch.jsx");
  assert.match(gs, /canSeePartSerials = false/);
  assert.match(gs, /!canSeePartSerials \|\| !partMod \|\| lq\.length < 2 \? \[\]/);
  assert.match(gs, /label: "Part serial"/);
  assert.match(gs, /import\("\.\/partSerialIndex\.js"\)/, "loaded lazily, not in the main bundle");
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /canSeePartSerials=\{!!canDo\("machines", "configDept"\)\}/);
  assert.match(app, /focusMachine=\{reportFocus\}/);
  const rc = readSrc("src/modules/reports/ReportCenterPage.jsx");
  assert.match(rc, /focusMachine = null/);
  assert.match(rc, /setAtozMachineId\(String\(focusMachine\.id\)\)/);
});
