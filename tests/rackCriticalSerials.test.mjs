// 2026-12-10 — owner 11:04 IST: "जो हमने बीओएम करके रैक में रखा है ... क्रिटिकल आइटम ...
// उसके सीरियल नंबर क्या है ... उसकी फैसिलिटी ही नहीं है। तो वो तो होना चाहिए"; preview approved
// 14:23 IST. A machine on the rack shows, read-only, its critical parts and serial numbers.
// Pins src/modules/machine-tracker/rackSerials.js (view model over rptCriticalItems, the
// same rows the machine report prints) and the wiring in MachinePage: the "Serials (N)"
// chip on a rack card, the "Critical Serials" tab of the Rack Details panel, nothing writes.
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

const { rptCriticalItems } = await import("../src/modules/reports/reportFormat.js");
const { rackCriticalView, filterRackCritical, sourceRangeLabel, RACK_SERIAL_STATUS } = await import("../src/modules/machine-tracker/rackSerials.js");

const it = (code, name, crit, type = "serial") => ({ code, name, unit: "Nos", stock: 10, isCritical: crit, outwardInputType: type });
const items = {
  Electrical: [it("CTL-24V", "Controller card 24V", true), it("MTR-05", "Motor 0.5 HP", true), it("MTR-3HP", "Main motor 3 HP", true)],
  Mechanical: [it("GBX-140", "Gearbox 1:40", true), it("BRG-6205", "Bearing 6205", true, "checkbox"), it("SEAL-45", "Oil seal 45 mm", true, "checkbox"), it("BLT-M10", "Bolt set M10", false)],
};
const ctl = Array.from({ length: 32 }, (_, i) => `CTL24-2612-${String(i + 1).padStart(3, "0")}`);
const r20 = { id: 202, bomKey: "R-20", serialNo: "SN-R20-0458", stage: "BOM Issued", rackSlot: "R-20-1#1", issueId: 9102 };
const m20 = { id: 201, bomKey: "M-20", serialNo: "SN-M20-0457", stage: "BOM Issued", rackSlot: "M-20-1#1", issueId: 9101 };
const outwardLog = [
  { id: 9101, ref: "M-20", serialNo: "SN-M20-0457", date: "2026-12-09", items: [
    { code: "GBX-140", name: "Gearbox 1:40", unit: "Nos", issueQty: 2, criticalInput: { type: "serial", serials: ["GB140-88213", "GB140-88214"] } },
    { code: "MTR-3HP", name: "Main motor 3 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-240917"] } },
    { code: "SEAL-45", name: "Oil seal 45 mm", unit: "Nos", issueQty: 2, criticalInput: { type: "checkbox", confirmed: true } },
    { code: "BLT-M10", name: "Bolt set M10", unit: "Nos", issueQty: 24 } ] },
  { id: 9102, ref: "R-20", serialNo: "SN-R20-0458", date: "2026-12-09", items: [
    { code: "MTR-05", name: "Motor 0.5 HP", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["CG05-771203"] } },
    { code: "CTL-24V", name: "Controller card 24V", unit: "Nos", issueQty: 32, criticalInput: { type: "serial", serials: ctl } },
    { code: "BRG-6205", name: "Bearing 6205", unit: "Nos", issueQty: 4, criticalInput: { type: "checkbox", confirmed: true } },
    { code: "BLT-M10", name: "Bolt set M10", unit: "Nos", issueQty: 12 } ] },
];
const auditLog = [
  { type: "outward_bom", ref: "R-20", serialNo: "SN-R20-0458", user: "Sunil (Stores)", ts: "2026-12-09T09:30:00.000Z" },
  { type: "outward_bom", ref: "M-20", serialNo: "SN-M20-0457", user: "Sunil (Stores)", ts: "2026-12-09T09:00:00.000Z" },
];
// The second main motor was short at BOM issue and was received later on a pending job, with its serial.
const pendingItems = [
  { id: 61, machineId: 201, itemCode: "MTR-3HP", itemName: "Main motor 3 HP", qty: 1, critical: true, source: "not_issued", kind: "owed", status: "resolved", receivedAt: "2026-12-10T05:00:00.000Z",
    receipts: [{ id: 1, qtyReceived: 1, receivedAt: "2026-12-10T05:00:00.000Z", receivedByName: "Mahesh (Stores)", verification: { kind: "serial", critical: true, serials: ["KM3-240988"] } }] },
];
const viewOf = (machine, extra = {}) => rackCriticalView(rptCriticalItems({ machine, outwardLog, auditLog, items, pendingItems, allUsers: [], ...extra }));

test("R-20 on the rack: 1 motor + 32 controller serials + a checked bearing; non-critical bolts are left out", () => {
  const v = viewOf(r20);
  assert.equal(v.items, 3);
  assert.equal(v.serialCount, 33);
  assert.equal(v.open, 0);
  assert.deepEqual(v.rows.map((r) => r.code), ["MTR-05", "CTL-24V", "BRG-6205"]);
  const c = v.rows.find((r) => r.code === "CTL-24V");
  assert.equal(c.qty, 32); assert.deepEqual(c.serials, ctl); assert.equal(c.label, "Serials recorded");
  assert.equal(c.sources.length, 1); assert.equal(c.sources[0].by, "Sunil (Stores)"); assert.equal(c.sources[0].via, "Issued with BOM");
  const b = v.rows.find((r) => r.code === "BRG-6205");
  assert.equal(b.status, "verified"); assert.equal(b.label, "Confirmed"); assert.equal(b.verifyOnly, true); assert.deepEqual(b.serials, []);
});

test("M-20: the motor received later on a pending job joins the BOM motor on ONE card, each serial keeps who / when", () => {
  const v = viewOf(m20);
  assert.equal(v.items, 3);
  assert.equal(v.serialCount, 4);
  const m = v.rows.find((r) => r.code === "MTR-3HP");
  assert.equal(m.qty, 2);
  assert.deepEqual(m.serials, ["KM3-240917", "KM3-240988"]);
  assert.equal(m.sources.length, 2);
  assert.equal(sourceRangeLabel(m.sources[0], true), "Serial 1");
  assert.equal(sourceRangeLabel(m.sources[1], true), "Serial 2");
  assert.equal(m.sources[1].via, "Received on a pending job");
  assert.equal(m.sources[1].by, "Mahesh (Stores)");
  assert.equal(sourceRangeLabel(m.sources[0], false), "", "a single-record card prints no range");
  assert.deepEqual(v.rows.find((r) => r.code === "GBX-140").serials, ["GB140-88213", "GB140-88214"]);
});

test("a part still awaited, a serial short, an unconfirmed check: each shows as not complete (warn), never as recorded", () => {
  const pend = [{ id: 70, machineId: 201, itemCode: "MTR-3HP", itemName: "Main motor 3 HP", qty: 1, critical: true, source: "not_issued", kind: "owed", status: "open", receipts: [] }];
  const ow = [{ id: 9101, ref: "M-20", serialNo: "SN-M20-0457", items: [
    { code: "GBX-140", name: "Gearbox 1:40", issueQty: 2, criticalInput: { type: "serial", serials: ["GB140-88213"] } },
    { code: "MTR-3HP", name: "Main motor 3 HP", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-240917"] } },
    { code: "SEAL-45", name: "Oil seal 45 mm", issueQty: 2, criticalInput: { type: "checkbox", confirmed: false } } ] }];
  const v = rackCriticalView(rptCriticalItems({ machine: m20, outwardLog: ow, auditLog, items, pendingItems: pend }));
  const g = v.rows.find((r) => r.code === "GBX-140");
  assert.equal(g.tone, "warn"); assert.equal(g.missing, 1); assert.equal(g.label, "1 of 2 serials");
  const m = v.rows.find((r) => r.code === "MTR-3HP");
  assert.equal(m.status, "not_issued"); assert.equal(m.label, "To be fitted"); assert.equal(m.qty, 2);
  const s = v.rows.find((r) => r.code === "SEAL-45");
  assert.equal(s.status, "unconfirmed"); assert.equal(s.label, "Not verified");
  assert.equal(v.done, 0); assert.equal(v.open, 3);
});

test("no critical part / empty input: zero items (the tab shows 'No critical parts on this machine')", () => {
  assert.deepEqual(rackCriticalView([]), { rows: [], items: 0, serialCount: 0, done: 0, open: 0 });
  const v = viewOf({ id: 300, bomKey: "M-10", serialNo: "SN-X", issueId: 1 }, { outwardLog: [{ id: 1, ref: "M-10", serialNo: "SN-X", items: [{ code: "BLT-M10", name: "Bolt", issueQty: 12 }] }] });
  assert.equal(v.items, 0);
  assert.equal(rackCriticalView(null).items, 0);
});

test("Find serial: one serial among 32 keeps its own number; a part-name match keeps the whole card", () => {
  const v = viewOf(r20);
  const f = filterRackCritical(v.rows, "017");
  assert.equal(f.length, 1); assert.equal(f[0].code, "CTL-24V"); assert.deepEqual(f[0].match, [16]);
  assert.equal(f[0].serials.length, 32, "the serial list itself is untouched, only `match` narrows what shows");
  assert.equal(filterRackCritical(v.rows, "motor")[0].match, undefined);
  assert.equal(filterRackCritical(v.rows, "  ").length, 3);
  assert.equal(filterRackCritical(v.rows, "zzz").length, 0);
});

test("every status the reports use has rack words", () => {
  for (const k of ["serial", "serial_partial", "verified", "unconfirmed", "none", "not_issued"]) assert.ok(RACK_SERIAL_STATUS[k] && RACK_SERIAL_STATUS[k].label, k);
});

test("wired into the rack: card chip opens the Critical Serials tab; read-only (no handler, no write)", () => {
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const D = "data={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers }}";
  assert.ok(mp.includes(`<RackSerialsChip slotId={sl.id} machine={m} ${D} onOpen={() => { setRackPanelTab("serials"); setRackPanel(sl.id); }} />`), "chip on the rack card");
  assert.ok(mp.includes(`["serials", <RackSerialsTabLabel machine={m} ${D} />]`), "fourth tab of the Rack Details panel");
  assert.ok(mp.includes('{rackPanelTab === "serials" && <RackSerialsPanel machine={m} data={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers, machineLog }} onCorrect='), "tab body");
  const view = readSrc("src/modules/machine-tracker/RackCriticalSerials.jsx");
  assert.match(view, /rackCriticalView\(rptCriticalItems\(\{ machine, outwardLog: d\.outwardLog/);
  assert.match(view, /e\.stopPropagation\(\);\s*onOpen\(\);/, "the chip tap does not also trigger the card's own click");
  const all = view + readSrc("src/modules/machine-tracker/rackSerials.js");
  assert.doesNotMatch(all, /logAudit|supabase|localStorage|setItem|\bon(Update|Issue|Resolve|Receive|Fill|Remove|Release|Start|Delete)\w*/, "the view writes nothing itself: no store, no audit, no ERP handler (a correction goes through onCorrect)");
  assert.match(readSrc("src/modules/reports/index.js"), /export \{ rptCriticalItems, rptWhen \} from "\.\/reportFormat\.js"/);
});

// ── 2026-12-10 14:35 IST (owner) — Super Admin corrects a wrong serial ───────
// "सुपर एडमिन के पास अथॉरिटी रहनी चाहिए ... किसी ने स्टाफ ने गलती कर दी सीरियल नंबर लिखने में
// तो ... सुपर एडमिन ये चेंज कर सकता है". Pure helpers + the handler (local mode) + migration 084.
const { locateSerial, findSerialElsewhere, serialCorrectionError, applyOutwardSerialFix, applyPendingSerialFix } = await import("../src/modules/machine-tracker/rackSerials.js");
const { createSerialCorrectionHandler } = await import("../src/modules/machine-tracker/serialCorrection.js");
const m203 = { id: 203, bomKey: "M-20", serialNo: "SN-M20-0450", issueId: 9103 };
const ow3 = [...outwardLog, { id: 9103, ref: "M-20", serialNo: "SN-M20-0450", items: [{ code: "GBX-140", name: "Gearbox 1:40", issueQty: 1, criticalInput: { type: "serial", serials: ["GB140-77777"] } }] }];
const pend2 = [...pendingItems, { id: 62, machineId: 201, itemCode: "ENC-1", itemName: "Encoder", qty: 1, critical: true, status: "open", partSerialNo: "ENC-501", receipts: [] }];
const ctx = { machine: m20, machineLog: [m20, r20, m203], outwardLog: ow3, pendingItems: pend2, auditLog: [] };

test("correct serial: each serial is traced to the record it was written to", () => {
  assert.deepEqual(locateSerial(ctx, "GBX-140", "GB140-88214"), { source: "outward", recordId: 9101, editable: true });
  assert.deepEqual(locateSerial(ctx, "MTR-3HP", "KM3-240988"), { source: "receipt", recordId: 1, pendingItemId: 61, editable: true });
  assert.deepEqual(locateSerial(ctx, "ENC-1", "ENC-501"), { source: "part_serial", recordId: 62, editable: true });
  assert.equal(locateSerial(ctx, "GBX-140", "GB140-77777"), null, "another machine's serial is not this machine's record");
  const au = [{ type: "pending_fulfilled", serialNo: "SN-M20-0457", itemCode: "SNS-1", details: { criticalInput: { type: "serial", serials: ["SNS-77"] } } }];
  assert.deepEqual(locateSerial({ ...ctx, auditLog: au }, "SNS-1", "SNS-77"), { source: "stock_audit", editable: false }, "a Pending Stock hand-out lives only in the audit trail: not editable");
});

test("correct serial: duplicate check is per part, any machine, any record, case-insensitive", () => {
  assert.deepEqual(findSerialElsewhere(ctx, "GBX-140", "gb140-77777", "GB140-88214"), { label: "SN-M20-0450" });
  assert.deepEqual(findSerialElsewhere(ctx, "GBX-140", "GB140-88213", "GB140-88214"), { label: "SN-M20-0457" }, "same machine counts too");
  assert.deepEqual(findSerialElsewhere(ctx, "MTR-3HP", "KM3-240988", "KM3-240917"), { label: "SN-M20-0457" }, "a receipt serial counts");
  assert.equal(findSerialElsewhere(ctx, "CTL-24V", "GB140-77777", "CTL24-2612-003"), null, "same text on a different part is fine");
  assert.equal(findSerialElsewhere(ctx, "GBX-140", "gb140-88214", "GB140-88214"), null, "a case-only fix of the same serial is not a duplicate");
});

test("correct serial: form rules match the database (new serial, not same, ≤ 80, reason 3+ letters)", () => {
  assert.equal(serialCorrectionError({ oldSerial: "A1", newSerial: " ", reason: "typo" }), "Type the correct serial number");
  assert.equal(serialCorrectionError({ oldSerial: "A1", newSerial: "A1", reason: "typo" }), "The new serial number is the same as the old one");
  assert.match(serialCorrectionError({ oldSerial: "A1", newSerial: "x".repeat(81), reason: "typo" }), /too long/);
  assert.match(serialCorrectionError({ oldSerial: "A1", newSerial: "A2", reason: " - " }), /reason/);
  assert.equal(serialCorrectionError({ oldSerial: "A1", newSerial: "A2", reason: "typo" }), "");
});

test("correct serial: only that one serial changes in the app's copy", () => {
  const out = applyOutwardSerialFix(ow3, 9101, "GBX-140", "GB140-88214", "GB140-88241");
  assert.deepEqual(out[0].items[0].criticalInput.serials, ["GB140-88213", "GB140-88241"]);
  assert.equal(out[0].items[0].issueQty, 2); assert.equal(out[0].items[1], ow3[0].items[1]); assert.equal(out[1], ow3[1]); assert.equal(out[2], ow3[2]);
  assert.deepEqual(ow3[0].items[0].criticalInput.serials, ["GB140-88213", "GB140-88214"], "input not mutated");
  const pr = applyPendingSerialFix(pend2, { source: "receipt", recordId: 1, pendingItemId: 61 }, "KM3-240988", "KM3-240989");
  assert.deepEqual(pr[0].receipts[0].verification.serials, ["KM3-240989"]); assert.equal(pr[0].receipts[0].qtyReceived, 1); assert.equal(pr[1], pend2[1]);
  const ps = applyPendingSerialFix(pend2, { source: "part_serial", recordId: 62 }, "ENC-501", "ENC-510");
  assert.equal(ps[1].partSerialNo, "ENC-510"); assert.equal(ps[1].status, "open"); assert.equal(ps[0], pend2[0]);
});

const shellFor = (role, log) => {
  const state = { outward: ow3, pending: pend2 };
  return { state, shell: {
    currentUser: { role, fullName: "Owner" }, machineLog: [m20, r20, m203], outwardLog: ow3, pendingHandoverItems: pend2,
    setOutwardLog: (f) => { state.outward = f(state.outward); }, setPendingHandoverItems: (f) => { state.pending = f(state.pending); },
    logAudit: (e) => log.push(e),
  } };
};

// 2026-12-14 11:49 IST (owner): Admin may correct too (migration 103); every other role is still refused.
test("correct serial handler: Super Admin and Admin only; others are refused and nothing changes", async () => {
  for (const role of ["Production", "Production Head", "Store Manager", "dept_staff"]) {
    const log = []; const { state, shell } = shellFor(role, log);
    const r = await createSerialCorrectionHandler(shell).handleCorrectCriticalSerial({ machineId: 201, itemCode: "GBX-140", oldSerial: "GB140-88214", newSerial: "GB140-88241", reason: "typo by staff" });
    assert.equal(r.success, false, role); assert.match(r.error, /Admin or Super Admin/);
    assert.equal(state.outward, ow3); assert.equal(log.length, 0);
  }
});

test("correct serial handler (local mode): saves to the source record, writes the audit row, refuses a duplicate", async () => {
  const log = []; const { state, shell } = shellFor("super_admin", log);
  const h = createSerialCorrectionHandler(shell).handleCorrectCriticalSerial;
  const dup = await h({ machineId: 201, itemCode: "GBX-140", oldSerial: "GB140-88214", newSerial: "GB140-77777", reason: "typo by staff" });
  assert.equal(dup.success, false); assert.match(dup.error, /SN-M20-0450/); assert.equal(state.outward, ow3); assert.equal(log.length, 0);
  const ok1 = await h({ machineId: 201, itemCode: "GBX-140", itemName: "Gearbox 1:40", oldSerial: "GB140-88214", newSerial: " GB140-88241 ", reason: "Staff swapped two digits" });
  assert.deepEqual(ok1, { success: true, source: "outward" });
  assert.deepEqual(state.outward[0].items[0].criticalInput.serials, ["GB140-88213", "GB140-88241"]);
  assert.equal(log.length, 1);
  assert.equal(log[0].type, "critical_serial_corrected");
  assert.deepEqual([log[0].oldValue, log[0].newValue, log[0].itemCode, log[0].serialNo, log[0].details.reason, log[0].details.source, log[0].details.recordId],
    [{ serial: "GB140-88214" }, { serial: "GB140-88241" }, "GBX-140", "SN-M20-0457", "Staff swapped two digits", "outward", 9101]);
  const ok2 = await h({ machineId: 201, itemCode: "MTR-3HP", oldSerial: "KM3-240988", newSerial: "KM3-240989", reason: "label read wrong" });
  assert.equal(ok2.source, "receipt"); assert.deepEqual(state.pending[0].receipts[0].verification.serials, ["KM3-240989"]);
  const stale = await h({ machineId: 201, itemCode: "GBX-140", oldSerial: "GB140-00000", newSerial: "GB140-00001", reason: "typo by staff" });
  assert.equal(stale.success, false); assert.match(stale.error, /no longer recorded/);
  // the machine report reads the corrected rows
  const rows = rptCriticalItems({ machine: m20, outwardLog: state.outward, auditLog, items, pendingItems: state.pending });
  assert.deepEqual(rows.flatMap((r) => r.serials).filter((s) => /^(GB140|KM3)/.test(s)), ["GB140-88213", "GB140-88241", "KM3-240917", "KM3-240989"]);
});

test("correct serial: wiring — pencil only through onCorrect, which MachinePage passes for admins only (Super Admin + Admin, 2026-12-14)", () => {
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.ok(mp.includes('onCorrect={(isAdminUser || canStorePartSerials) ? onCorrectCriticalSerial : null}'));
  assert.ok(mp.includes('const isAdminUser = currentUser?.role === "super_admin" || currentUser?.role === "Admin";'));
  assert.ok(readSrc("src/app/App.jsx").includes("onCorrectCriticalSerial={handleCorrectCriticalSerial}"));
  const v = readSrc("src/modules/machine-tracker/RackCriticalSerials.jsx");
  assert.match(v, /\{onCorrect && \(locateSerial\(/, "pencil drawn only when onCorrect is given and the source is editable");
  assert.match(readSrc("src/stores/outwardStore.js"), /c\.rpc\("correct_critical_serial"/);
});

test("migration 084: Super-Admin-only SECURITY DEFINER function, additive, audited", () => {
  const raw = readSrc("supabase/migrations/084_correct_critical_serial.sql");
  const sql = raw.replace(/--.*$/gm, "");
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.correct_critical_serial\(/);
  assert.match(sql, /SECURITY DEFINER/); assert.match(sql, /SET search_path = public, pg_temp/);
  assert.match(sql, /role_key IS DISTINCT FROM 'super_admin'/); assert.match(sql, /status IS DISTINCT FROM 'active'/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.correct_critical_serial\([^)]*\) FROM PUBLIC, anon/);
  assert.match(sql, /'critical_serial_corrected'/);
  assert.match(sql, /ERRCODE = '23505'/, "duplicate refused");
  assert.doesNotMatch(sql, /\b(CREATE|ALTER|DROP)\s+(POLICY|TABLE|TRIGGER)\b/i, "no policy, table or trigger change");
  assert.doesNotMatch(sql, /\b(DELETE FROM|TRUNCATE|INSERT INTO public\.(?!audit_log))/i, "writes only the audit row besides the one serial");
  assert.doesNotMatch(sql, /stock_movements|public\.items\b|\bstock\s*=/i, "never touches stock");
  assert.match(readSrc("supabase/migrations/084_correct_critical_serial_rollback.sql"), /DROP FUNCTION IF EXISTS public\.correct_critical_serial\(/);
});

// ── 2026-12-10 15:09 IST (owner) — any machine, any stage (on hold too), quick reasons ──
// "सुपर एडमिन ... मशीन प्रोडक्शन लाइन में से भी किधर भी ... सीरियल नंबर को चेंज कर सकना चाहिए आसानी से".
const { SERIAL_FIX_REASONS, composeSerialReason } = await import("../src/modules/machine-tracker/rackSerials.js");

test("quick reasons: Typing mistake / Part replaced, plus own words", () => {
  assert.deepEqual(SERIAL_FIX_REASONS.map((r) => r.label), ["Typing mistake", "Part replaced (new part fitted)"]);
  assert.equal(composeSerialReason("typo", ""), "Typing mistake");
  assert.equal(composeSerialReason("replaced", " old motor burnt "), "Part replaced (new part fitted) — old motor burnt");
  assert.equal(composeSerialReason("", "label read wrong"), "label read wrong");
  assert.equal(composeSerialReason("", ""), "");
  assert.equal(serialCorrectionError({ oldSerial: "A1", newSerial: "A2", reason: composeSerialReason("typo", "") }), "", "a quick reason alone is enough");
});

test("handler: a Mechanical-stage machine and a held machine are corrected the same way; audit keeps stage + reason kind", async () => {
  const m204 = { id: 204, bomKey: "M-20", serialNo: "SN-M20-0444", issueId: 9104, stage: "Mechanical" };
  const m205 = { id: 205, bomKey: "R-20", serialNo: "SN-R20-0441", issueId: 9105, stage: "Electrical", holdActive: true };
  const ow = [{ id: 9104, ref: "M-20", serialNo: "SN-M20-0444", items: [{ code: "MTR-3HP", name: "Main motor 3 HP", issueQty: 1, criticalInput: { type: "serial", serials: ["KM3-250001"] } }] },
              { id: 9105, ref: "R-20", serialNo: "SN-R20-0441", items: [{ code: "CTL-24V", name: "Controller card 24V", issueQty: 1, criticalInput: { type: "serial", serials: ["CTL24-2612-901"] } }] }];
  const log = []; const state = { outward: ow };
  const h = createSerialCorrectionHandler({ currentUser: { role: "super_admin" }, machineLog: [m204, m205], outwardLog: ow, pendingHandoverItems: [],
    setOutwardLog: (f) => { state.outward = f(state.outward); }, setPendingHandoverItems: () => {}, logAudit: (e) => log.push(e) }).handleCorrectCriticalSerial;
  assert.equal((await h({ machineId: 204, itemCode: "MTR-3HP", oldSerial: "KM3-250001", newSerial: "KM3-250777", reason: composeSerialReason("replaced", "old motor burnt"), reasonKind: "replaced" })).success, true);
  assert.equal((await h({ machineId: 205, itemCode: "CTL-24V", oldSerial: "CTL24-2612-901", newSerial: "CTL24-2612-910", reason: composeSerialReason("typo", ""), reasonKind: "typo" })).success, true);
  assert.deepEqual(state.outward.map((e) => e.items[0].criticalInput.serials[0]), ["KM3-250777", "CTL24-2612-910"]);
  assert.deepEqual(log.map((a) => [a.details.stage, a.details.reasonKind, a.details.reason]),
    [["Mechanical", "replaced", "Part replaced (new part fitted) — old motor burnt"], ["Electrical", "typo", "Typing mistake"]]);
});

test("wiring: a Serials button on every Machine Tracker board card (any stage), same admin-only pencil (Super Admin + Admin, 2026-12-14)", () => {
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.ok(mp.includes('<MachineSerialsButton machine={machine} data={{ outwardLog, auditLog, items, pendingItems: pendingHandoverItems, allUsers, machineLog }} onCorrect={(isAdminUser || canStorePartSerials) ? onCorrectCriticalSerial : null} onAdd={(isAdminUser || canStorePartSerials) ? onAddCriticalSerial : null} onChangeMain={isAdminUser ? onChangeMachineSerial : null} />'));
  const v = readSrc("src/modules/machine-tracker/RackCriticalSerials.jsx");
  assert.match(v, /export function MachineSerialsButton\(/);
  assert.match(v, /createPortal\(/, "the sheet is portalled to <body> (a moving card never clips it)");
  assert.match(v, /<button type="button" data-rack-serials-chip=/, "the rack chip is a real button (keyboard)");
  const css = readSrc("src/modules/machine-tracker/rackSerials.css");
  assert.doesNotMatch(css.match(/\.rcs-sn-text \{[^}]*\}/)[0], /ellipsis|nowrap|overflow:\s*hidden/, "a serial is never cut");
  assert.match(css, /\.rcs-fix \{ width: 44px; height: 44px; \}/, "44 px pencil on a phone");
});
