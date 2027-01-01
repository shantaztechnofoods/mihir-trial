// 2026-12-14 11:49 IST (owner, chat): "मैं रेडी मशीन में भी सीरियल नंबर डाल सकता हूँ या फिर चेंज कर
// सकता हूँ, एडमिन, राइट। एडमिन मेन सीरियल नंबर जो है ना मशीन का, वो भी चेंज कर सकना चाहिए".
// Admin (and Super Admin) correct a critical serial, ADD a missing one, and change the machine's
// MAIN serial — at any stage, Ready too. Pins rackSerials.js helpers, the three handlers in
// serialCorrection.js (local mode), the wiring, and migration 103 (static). The SQL behaviour
// is proven in tests/db/103_mt_admin_serial_edit_tests.sql (local Postgres, 43 checks; 33 fail on a 102 build).
// Run:  node --experimental-test-module-mocks --test tests/mtAdminSerialEdit103.test.mjs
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

const { canEditMachineSerials, serialAddTarget, applyOutwardSerialAdd, serialAddError, machineSerialError, machineSerialClash, applyMachineSerialChange } = await import("../src/modules/machine-tracker/rackSerials.js");
const { createSerialCorrectionHandler } = await import("../src/modules/machine-tracker/serialCorrection.js");
const { rptCriticalItems } = await import("../src/modules/reports/reportFormat.js");

const items = { Electrical: [{ code: "PLC-1", name: "PLC unit", isCritical: true }], Mechanical: [{ code: "GBX-140", name: "Gearbox", isCritical: true }, { code: "SEAL-45", name: "Oil seal", isCritical: true }, { code: "BLT-M10", name: "Bolt", isCritical: false }] };
const ready = { id: 301, bomKey: "M-20", serialNo: "SN-M20-0901", stage: "Ready", status: "completed", issueId: 9301 };
const rack = { id: 302, bomKey: "M-20", serialNo: "SN-M20-0902", stage: "Assembly", status: "active", issueId: 9302, rackSlot: "M-20-1#1" };
const r20 = { id: 303, bomKey: "R-20", serialNo: "SN-R20-0903", stage: "BOM Issued", status: "active", issueId: 9303, rackSlot: "R-20-1#2" };
const mech = { id: 304, bomKey: "M-20", serialNo: "SN-M20-0904", stage: "Mechanical", status: "active", issueId: 9304 };
const machines = [ready, rack, r20, mech];
const outward = [
  { id: 9301, ref: "M-20", serialNo: "SN-M20-0901", items: [
    { code: "GBX-140", name: "Gearbox", issueQty: 2, criticalInput: { type: "serial", serials: ["GB140-50001"] } },
    { code: "PLC-1", name: "PLC unit", issueQty: 1 },
    { code: "SEAL-45", name: "Oil seal", issueQty: 2, criticalInput: { type: "checkbox", confirmed: true } },
    { code: "BLT-M10", name: "Bolt", issueQty: 24 } ] },
  { id: 9302, ref: "M-20", serialNo: "SN-M20-0902", items: [{ code: "GBX-140", name: "Gearbox", issueQty: 1, criticalInput: { type: "serial", serials: ["GB140-50002"] } }] },
  { id: 9304, ref: "M-20", serialNo: "SN-M20-0904", items: [{ code: "GBX-140", name: "Gearbox", issueQty: 1, criticalInput: { type: "serial", serials: ["GB140-50004"] } }] },
];
const pendingLog = [{ code: "BLT-M10", issueId: 9301, serialNo: "SN-M20-0901", pendingQty: 4 }, { code: "BLT-M10", issueId: 9302, serialNo: "SN-M20-0902", pendingQty: 1 }];

test("only Super Admin and Admin may edit serials", () => {
  assert.equal(canEditMachineSerials({ role: "super_admin" }), true);
  assert.equal(canEditMachineSerials({ role: "Admin" }), true);
  for (const role of ["Production", "Production Head", "Store Manager", "Purchase Manager", "dept_staff", ""]) assert.equal(canEditMachineSerials({ role }), false, role);
  assert.equal(canEditMachineSerials(null), false);
});

test("add target: a part with fewer serials than its qty, a critical part without criticalInput; never a Confirmed or non-critical part", () => {
  const ctx = { machine: ready, outwardLog: outward, items };
  assert.deepEqual(serialAddTarget(ctx, "GBX-140"), { source: "outward", recordId: 9301, have: 1, qty: 2 });
  assert.deepEqual(serialAddTarget(ctx, "PLC-1"), { source: "outward", recordId: 9301, have: 0, qty: 1 });
  assert.equal(serialAddTarget(ctx, "SEAL-45"), null);
  assert.equal(serialAddTarget(ctx, "BLT-M10"), null);
  assert.equal(serialAddTarget({ machine: rack, outwardLog: outward, items }, "GBX-140"), null, "every serial recorded");
  const next = applyOutwardSerialAdd(outward, 9301, "GBX-140", " GB140-50031 ", items);
  assert.deepEqual(next[0].items[0].criticalInput, { type: "serial", serials: ["GB140-50001", "GB140-50031"] });
  assert.equal(next[0].items[0].issueQty, 2); assert.equal(next[1], outward[1]);
  const plc = applyOutwardSerialAdd(outward, 9301, "PLC-1", "PLC-7788", items);
  assert.deepEqual(plc[0].items[1].criticalInput, { type: "serial", serials: ["PLC-7788"] });
  assert.equal(serialAddError({ newSerial: " ", reason: "missing" }), "Type the serial number");
  assert.equal(serialAddError({ newSerial: "A1", reason: "x" }), "Write the reason (3 letters or more)");
  assert.equal(serialAddError({ newSerial: "A1", reason: "missing at issue" }), "");
});

test("main serial: form rules and clash (same model any stage; other rack set of the same size)", () => {
  assert.equal(machineSerialError({ oldSerial: "S1", newSerial: "", reason: "plate" }), "Type the new machine serial number");
  assert.equal(machineSerialError({ oldSerial: "S1", newSerial: "S1", reason: "plate" }), "The new serial number is the same as the old one");
  assert.equal(machineSerialError({ oldSerial: "S1", newSerial: "S2", reason: "" }), "Write the reason for the change (3 letters or more)");
  assert.equal(machineSerialError({ oldSerial: "S1", newSerial: "x".repeat(81), reason: "plate" }), "Serial number is too long (80 characters at most)");
  assert.match(machineSerialClash(machines, ready, "sn-m20-0904").label, /another M-20 machine \(Mechanical\)/);
  assert.match(machineSerialClash(machines, mech, "SN-M20-0901").label, /\(Ready\)/);
  assert.match(machineSerialClash(machines, rack, "SN-R20-0903").label, /rack set M-20-1#2/);
  assert.equal(machineSerialClash(machines, mech, "SN-R20-0903"), null, "a different model off the rack may share it");
  assert.equal(machineSerialClash(machines, ready, "sn-m20-0901"), null, "case-only change of its own serial");
  const n = applyMachineSerialChange({ machineLog: machines, outwardLog: outward, pendingLog }, ready, "SN-M20-0991");
  assert.equal(n.machineLog[0].serialNo, "SN-M20-0991"); assert.equal(n.machineLog[0].stage, "Ready"); assert.equal(n.machineLog[1], rack);
  assert.equal(n.outwardLog[0].serialNo, "SN-M20-0991"); assert.equal(n.outwardLog[1], outward[1]);
  assert.equal(n.pendingLog[0].serialNo, "SN-M20-0991"); assert.equal(n.pendingLog[1], pendingLog[1]);
  // the machine report still finds its critical parts after the change (BOM issue row followed the serial)
  const rows = rptCriticalItems({ machine: n.machineLog[0], outwardLog: n.outwardLog, auditLog: [], items, pendingItems: [] });
  assert.ok(rows.some((r) => r.code === "GBX-140" && r.serials.includes("GB140-50001")));
});

const shellFor = (role, log) => {
  const state = { machines, outward, pending: pendingLog };
  return { state, shell: {
    currentUser: { role, fullName: "Office Admin" }, machineLog: machines, outwardLog: outward, pendingHandoverItems: [], items, pendingLog,
    setOutwardLog: (f) => { state.outward = f(state.outward); }, setPendingHandoverItems: () => {},
    setMachineLog: (f) => { state.machines = f(state.machines); }, setPendingLog: (f) => { state.pending = f(state.pending); },
    logAudit: (e) => log.push(e),
  } };
};

test("handlers refuse every role but Admin / Super Admin; nothing changes", async () => {
  for (const role of ["Production", "Production Head", "Store Manager", "dept_staff"]) {
    const log = []; const { state, shell } = shellFor(role, log);
    const h = createSerialCorrectionHandler(shell);
    const a = await h.handleAddCriticalSerial({ machineId: 301, itemCode: "GBX-140", newSerial: "GB140-50031", reason: "missing at issue" });
    const m = await h.handleChangeMachineSerial({ machineId: 301, newSerial: "SN-M20-0991", reason: "plate stamped wrong" });
    const c = await h.handleCorrectCriticalSerial({ machineId: 301, itemCode: "GBX-140", oldSerial: "GB140-50001", newSerial: "GB140-50011", reason: "typo by staff" });
    for (const r of [a, m, c]) { assert.equal(r.success, false, role); assert.match(r.error, /Admin or Super Admin/); }
    assert.equal(state.outward, outward); assert.equal(state.machines, machines); assert.equal(log.length, 0);
  }
});

test("Admin (local mode) on a READY machine: corrects, adds a missing serial, changes the main serial — each audited", async () => {
  const log = []; const { state, shell } = shellFor("Admin", log);
  const h = createSerialCorrectionHandler(shell);
  const c = await h.handleCorrectCriticalSerial({ machineId: 301, itemCode: "GBX-140", oldSerial: "GB140-50001", newSerial: "GB140-50011", reason: "typo by staff" });
  assert.deepEqual(c, { success: true, source: "outward" });
  assert.match(log[0].action, /^Serial corrected by Admin:/);
  const dup = await h.handleAddCriticalSerial({ machineId: 301, itemCode: "GBX-140", newSerial: "GB140-50004", reason: "missing at issue" });
  assert.equal(dup.success, false); assert.match(dup.error, /SN-M20-0904/);
  const a = await h.handleAddCriticalSerial({ machineId: 301, itemCode: "GBX-140", itemName: "Gearbox", newSerial: "GB140-50031", reason: "missing at issue" });
  assert.deepEqual(a, { success: true, source: "outward" });
  assert.deepEqual(state.outward[0].items[0].criticalInput.serials, ["GB140-50011", "GB140-50031"]);
  const add = log.find((e) => e.type === "critical_serial_added");
  assert.ok(add && add.newValue.serial === "GB140-50031" && add.details.reason === "missing at issue" && add.details.stage === "Ready" && add.serialNo === "SN-M20-0901" && /^Serial added by Admin:/.test(add.action));
  const full = await h.handleAddCriticalSerial({ machineId: 302, itemCode: "GBX-140", newSerial: "GB140-59999", reason: "missing at issue" });
  assert.equal(full.success, false); assert.match(full.error, /already recorded/);
  const clash = await h.handleChangeMachineSerial({ machineId: 301, newSerial: "SN-M20-0904", reason: "plate stamped wrong" });
  assert.equal(clash.success, false); assert.match(clash.error, /another M-20 machine/);
  const noWhy = await h.handleChangeMachineSerial({ machineId: 301, newSerial: "SN-M20-0991", reason: "" });
  assert.equal(noWhy.success, false); assert.equal(noWhy.field, "reason");
  const m = await h.handleChangeMachineSerial({ machineId: 301, newSerial: " SN-M20-0991 ", reason: "plate stamped wrong" });
  assert.equal(m.success, true); assert.equal(m.machine.serialNo, "SN-M20-0991");
  assert.equal(state.machines.find((x) => x.id === 301).serialNo, "SN-M20-0991");
  assert.equal(state.machines.find((x) => x.id === 301).stage, "Ready");
  assert.equal(state.pending[0].serialNo, "SN-M20-0991");
  const ch = log.find((e) => e.type === "machine_serial_changed");
  assert.ok(ch && ch.oldValue.serialNo === "SN-M20-0901" && ch.newValue.serialNo === "SN-M20-0991" && ch.details.reason === "plate stamped wrong" && ch.details.machineId === 301 && /^Machine serial changed by Admin:/.test(ch.action));
});

test("wiring: App passes the three handlers; MachinePage gives them to admins only; the sheet has the three modes", () => {
  const app = readSrc("src/app/App.jsx");
  assert.ok(app.includes("onCorrectCriticalSerial={handleCorrectCriticalSerial} onAddCriticalSerial={handleAddCriticalSerial} onChangeMachineSerial={handleChangeMachineSerial}"));
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  // 2027-01-01 (owner 13:04): the store may also correct / add PART serials; the main machine serial stays admin only
  assert.equal(mp.split("onAdd={(isAdminUser || canStorePartSerials) ? onAddCriticalSerial : null} onChangeMain={isAdminUser ? onChangeMachineSerial : null}").length - 1, 2, "card button and rack panel");
  const v = readSrc("src/modules/machine-tracker/RackCriticalSerials.jsx");
  for (const t of ["Edit serial numbers", "Machine serial number", "+ Add serial", "Change machine serial number", "Add serial number", "Save new serial", "Save serial", "data-machine-serial-change", "data-serial-add"]) assert.ok(v.includes(t), t);
  assert.match(v, /\{onAdd && r\.status !== "not_issued" && serialAddTarget\(/, "+ Add serial only for admins and only where a serial is missing");
  assert.match(v, /const mainRow = onChangeMain \?/, "main serial row only for admins");
  const st = readSrc("src/stores/outwardStore.js");
  assert.match(st, /c\.rpc\("add_critical_serial"/); assert.match(st, /c\.rpc\("change_machine_serial"/);
  assert.match(readSrc("src/modules/machine-tracker/rackSerials.css"), /@media \(max-width: 767px\) \{ \.rcs-add \{ min-height: 44px;/, "44 px tap target on a phone");
});

test("migration 103: Admin + Super Admin, SECURITY DEFINER, search_path pinned, audited, additive, no stock", () => {
  const raw = readSrc("supabase/migrations/103_mt_admin_serial_edit.sql");
  const sql = raw.replace(/--.*$/gm, "");
  for (const fn of ["correct_critical_serial", "add_critical_serial", "change_machine_serial"]) {
    assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`));
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon;`));
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated;`));
  }
  assert.equal((sql.match(/SECURITY DEFINER\s+SET search_path = public, pg_temp/g) || []).length, 3);
  assert.equal((sql.match(/role_key NOT IN \('super_admin', 'Admin'\)/g) || []).length, 3);
  assert.equal((sql.match(/status IS DISTINCT FROM 'active'/g) || []).length, 3);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.critical_serial_holder\(text, text\) FROM PUBLIC, anon, authenticated;/);
  for (const t of ["critical_serial_corrected", "critical_serial_added", "machine_serial_changed"]) assert.match(sql, new RegExp(`'${t}'`));
  assert.equal((sql.match(/ERRCODE = '23505'/g) || []).length >= 4, true, "duplicates refused");
  assert.deepEqual(sql.match(/\bALTER\s+TABLE[^;]*;/gi), ["ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS former_serials text[] NOT NULL DEFAULT '{}';"], "one additive column only");
  assert.doesNotMatch(sql, /\b(CREATE|DROP)\s+(POLICY|TABLE|TRIGGER)\b|\bDROP\s+COLUMN\b/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.machine_log_update_guard\(\)/, "053 guard re-created");
  assert.match(sql, /NEW\.dept_durations IS DISTINCT FROM OLD\.dept_durations OR\s+NEW\.former_serials IS DISTINCT FROM OLD\.former_serials THEN/, "former_serials is an identity column for staff");
  assert.match(sql, /IF NEW\.former_serials IS DISTINCT FROM OLD\.former_serials\s+AND NOT public\.is_service_caller\(\)\s+AND NOT EXISTS \(SELECT 1 FROM public\.users u WHERE u\.id = auth\.uid\(\) AND u\.status = 'active' AND u\.role_key IN \('super_admin', 'Admin'\)\)/, "only an admin (via change_machine_serial) may change it");
  assert.match(sql, /former_serials = CASE WHEN v_old = '' OR v_old = ANY \(former_serials\) THEN former_serials ELSE former_serials \|\| v_old END/);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b|\bTRUNCATE\b|INSERT INTO public\.(?!audit_log)/i);
  assert.doesNotMatch(sql, /stock_movements|\bstock\s*=/i);
  assert.doesNotMatch(sql, /UPDATE public\.(handover_events|audit_log)/, "history is never rewritten (audit_log is immutable, 074)");
  assert.match(readSrc("src/stores/machinesStore.js"), /formerSerials: {7}Array\.isArray\(r\.former_serials\) \? r\.former_serials : \[\],/);
  const rb = readSrc("supabase/migrations/103_mt_admin_serial_edit_rollback.sql");
  assert.match(rb, /documentation only — never applied/);
});

// Coordinator / owner 2026-12-14 11:54 IST: after a change every report shows the NEW serials,
// and no part written under the old main serial drops off (audit rows are immutable).
test("a machine report built AFTER the changes shows the new main serial and the new component serials; nothing drops off", async () => {
  const audit = [
    { type: "outward_bom", ref: "M-20", serialNo: "SN-M20-0901", user: "Sunil (Stores)", ts: "2026-12-01T10:00:00Z" },
    { type: "pending_fulfilled", ref: 9301, itemCode: "ENC-9", itemName: "Encoder", qty: 1, serialNo: "SN-M20-0901", user: "Mahesh", ts: "2026-12-02T10:00:00Z", details: { bomKey: "M-20", criticalInput: { type: "serial", serials: ["ENC9-001"] } } },
  ];
  const before = rptCriticalItems({ machine: ready, outwardLog: outward, auditLog: audit, items, pendingItems: [] });
  assert.ok(before.some((r) => r.code === "ENC-9"));
  const log = []; const { state, shell } = shellFor("Admin", log);
  const h = createSerialCorrectionHandler(shell);
  assert.equal((await h.handleCorrectCriticalSerial({ machineId: 301, itemCode: "GBX-140", oldSerial: "GB140-50001", newSerial: "GB140-50011", reason: "typo by staff" })).success, true);
  assert.equal((await h.handleAddCriticalSerial({ machineId: 301, itemCode: "GBX-140", newSerial: "GB140-50031", reason: "missing at issue" })).success, true);
  assert.equal((await h.handleChangeMachineSerial({ machineId: 301, newSerial: "SN-M20-0991", reason: "plate stamped wrong" })).success, true);
  const m = state.machines.find((x) => x.id === 301);
  assert.equal(m.serialNo, "SN-M20-0991"); assert.deepEqual(m.formerSerials, ["SN-M20-0901"]);
  // the BOM issue row now carries the new serial, so a match by serial (no issueId) finds it too
  const noId = { ...m, issueId: null };
  for (const mm of [m, noId]) {
    const rows = rptCriticalItems({ machine: mm, outwardLog: state.outward, auditLog: audit, items, pendingItems: [] });
    const gbx = rows.find((r) => r.code === "GBX-140");
    assert.deepEqual(gbx.serials, ["GB140-50011", "GB140-50031"], "new component serials, the old one gone");
    assert.equal(gbx.by, "Sunil (Stores)", "issuer line kept (audit row under the old serial)");
    assert.ok(rows.some((r) => r.code === "ENC-9" && r.serials.includes("ENC9-001")), "part given later from Pending Stock still on the report");
    assert.ok(!JSON.stringify(rows).includes("GB140-50001"));
  }
  assert.equal(state.outward.find((e) => e.id === 9301).serialNo, "SN-M20-0991");
  // a new serial that another M-20 used before is refused
  const s2 = shellFor("Admin", []); s2.shell.machineLog = state.machines;
  const again = await createSerialCorrectionHandler(s2.shell).handleChangeMachineSerial({ machineId: 302, newSerial: "SN-M20-0901", reason: "plate stamped wrong" });
  assert.equal(again.success, false); assert.match(again.error, /earlier serial/);
});
