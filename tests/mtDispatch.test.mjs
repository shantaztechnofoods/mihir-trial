// Owner 2026-12-18 11:18 IST (item 11): Dispatch step after Ready + gate pass. Pure rules, gate pass numbers,
// validation, reducer, undo, permissions, print HTML and the wiring. Every check fails on main before this change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MACHINE_DISPATCHED, MACHINE_DISPATCH_UNDONE, isDispatched, canBeDispatched, canDispatch, canUndoDispatch,
  normalizeVehicle, typingVehicle, vehicleLooksValid, validateDispatch, formatGatePassNo, nextLocalGatePassNo, dispatchReduce,
  dispatchSearchHit, dispatchedMachines, dispatchPrefill, DISPATCH_LOCAL_SEQ_KEY,
} from "../src/modules/machine-tracker/dispatch.js";
import { gatePassHtml } from "../src/modules/machine-tracker/gatePassPrint.js";
import { DEFAULT_ROLES, resolveCanDo } from "../src/auth/authStore.js";
import { ROLE_MODULE_ACTIONS, ACTION_LABELS } from "../src/utils/roleEditor.js";

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const ready = (o = {}) => ({ id: 1, bomKey: "M-10", bomLabel: "Kneader", serialNo: "SN-1", stage: "Ready", status: "completed", ...o });
const good = { customer: "ACME Foods", dispatchDate: "2026-12-18", vehicleNo: "gj05ab1234", signatureSvg: "<svg/>" };
const rec = (n = 1, o = {}) => ({ id: n, gatePassNo: formatGatePassNo(2026, n), vehicleNo: "GJ05AB1234", customer: "ACME Foods", dispatchedAt: `2026-12-18T0${n}:00:00Z`, ...o });

test("gate pass number format GP-<year>-NNNN", () => {
  assert.equal(formatGatePassNo(2026, 1), "GP-2026-0001");
  assert.equal(formatGatePassNo(2026, 123), "GP-2026-0123");
  assert.equal(formatGatePassNo(2027, 10000), "GP-2027-10000");
});

test("local gate pass numbers: sequential per year, no duplicates under concurrent calls", async () => {
  const s = memStore();
  const nos = await Promise.all(Array.from({ length: 50 }, () => Promise.resolve().then(() => nextLocalGatePassNo(s, 2026))));
  assert.equal(new Set(nos).size, 50);
  assert.deepEqual([...nos].sort(), Array.from({ length: 50 }, (_, i) => formatGatePassNo(2026, i + 1)));
  assert.equal(nextLocalGatePassNo(s, 2027), "GP-2027-0001", "a new year starts again at 0001");
  assert.equal(nextLocalGatePassNo(s, 2026), "GP-2026-0051");
  assert.deepEqual(JSON.parse(s.getItem(DISPATCH_LOCAL_SEQ_KEY)), { 2026: 51, 2027: 1 });
  const bad = memStore(); bad.setItem(DISPATCH_LOCAL_SEQ_KEY, "{oops");
  assert.equal(nextLocalGatePassNo(bad, 2026), "GP-2026-0001", "a broken counter never throws");
});

test("vehicle number: upper case, plain spaces, Indian plates + temporary plates", () => {
  assert.equal(normalizeVehicle("  gj05ab   1234 "), "GJ05AB 1234");
  assert.equal(normalizeVehicle("mh-12/de#4321"), "MH-12DE4321");
  // typing: a space can be typed after "GJ" (review of #714: trimming on every key made spaces impossible)
  assert.equal(typingVehicle("gj "), "GJ ");
  assert.equal(typingVehicle("gj 05  ab"), "GJ 05 AB");
  assert.equal(typingVehicle(" gj"), "GJ");
  for (const v of ["GJ05AB1234", "MH 12 DE 4321", "DL 1C 0001", "22 BH 1234 AA", "KA01 1234", "TEMP123"]) assert.ok(vehicleLooksValid(v), v);
  for (const v of ["", "1234", "ABCDE", "GJ"]) assert.ok(!vehicleLooksValid(v), v);
});

test("validation: first wrong box, required fields, future date, phone, signature", () => {
  assert.equal(validateDispatch(good, { todayIso: "2026-12-18" }).ok, true);
  assert.equal(validateDispatch({}, { todayIso: "2026-12-18" }).first, "customer");
  assert.deepEqual(validateDispatch({}, { todayIso: "2026-12-18" }).errors, ["customer", "dispatchDate", "vehicleNo", "signature"]);
  assert.equal(validateDispatch({ ...good, customer: "" }, { todayIso: "2026-12-18", customerRequired: false }).ok, true, "customer known from the machine → not asked");
  assert.equal(validateDispatch({ ...good, vehicleNo: "" }, { todayIso: "2026-12-18" }).first, "vehicleNo");
  assert.equal(validateDispatch({ ...good, dispatchDate: "2026-12-19" }, { todayIso: "2026-12-18" }).first, "dispatchDate", "no future dispatch date");
  assert.equal(validateDispatch({ ...good, driverPhone: "123" }, { todayIso: "2026-12-18" }).first, "driverPhone");
  assert.equal(validateDispatch({ ...good, driverPhone: "+91 98250 12345" }, { todayIso: "2026-12-18" }).ok, true);
  assert.equal(validateDispatch({ ...good, signatureSvg: "" }, { todayIso: "2026-12-18" }).first, "signature");
  assert.equal(validateDispatch(good, { todayIso: "2026-12-18" }).value.vehicleNo, "GJ05AB1234");
});

test("reducer: only a Ready machine, only once; stage and status never change", () => {
  const r1 = dispatchReduce(ready(), { type: "dispatch", record: rec(1) });
  assert.equal(r1.error, null);
  assert.equal(r1.machine.dispatch.gatePassNo, "GP-2026-0001");
  assert.equal(r1.machine.stage, "Ready"); assert.equal(r1.machine.status, "completed");
  assert.ok(isDispatched(r1.machine));
  assert.match(dispatchReduce(r1.machine, { type: "dispatch", record: rec(2) }).error, /Already dispatched/);
  assert.match(dispatchReduce(ready({ status: "active", stage: "Trial" }), { type: "dispatch", record: rec(1) }).error, /Only a Ready machine/);
  assert.match(dispatchReduce(ready(), { type: "dispatch", record: {} }).error, /Gate pass number/);
  assert.equal(canBeDispatched(ready()), true);
  assert.equal(canBeDispatched(r1.machine), false);
  assert.equal(canBeDispatched(ready({ status: "active" })), false);
});

test("undo: needs a reason, back to Ready (not dispatched), refused when not dispatched", () => {
  const d = dispatchReduce(ready(), { type: "dispatch", record: rec(1) }).machine;
  assert.match(dispatchReduce(d, { type: "undo", reason: " " }).error, /reason/);
  const u = dispatchReduce(d, { type: "undo", reason: "wrong truck" });
  assert.equal(u.error, null);
  assert.equal(u.machine.dispatch, null);
  assert.equal(isDispatched(u.machine), false);
  assert.equal(canBeDispatched(u.machine), true, "can be dispatched again (a NEW number)");
  assert.match(dispatchReduce(ready(), { type: "undo", reason: "x y z" }).error, /not dispatched/);
  assert.equal(isDispatched(ready({ dispatch: { ...rec(1), undoneAt: "2026-12-18" } })), false);
});

test("permissions: Dispatch default on for Super Admin, Admin, Production Head; off for staff; undo admin only", () => {
  const can = (role) => (m, a) => resolveCanDo({ id: "u", role }, DEFAULT_ROLES, m, a);
  assert.equal(canDispatch(can("super_admin")), true);
  assert.equal(canDispatch(can("Admin")), true);
  assert.equal(canDispatch(can("Production Head")), true);
  for (const role of Object.keys(DEFAULT_ROLES).filter((r) => !["Admin", "Production Head"].includes(r))) assert.equal(canDispatch(can(role)), false, role);
  assert.equal(canDispatch(can("dept_staff")), false);
  assert.equal(canUndoDispatch({ role: "super_admin" }), true);
  assert.equal(canUndoDispatch({ role: "Admin" }), true);
  assert.equal(canUndoDispatch({ role: "Production Head" }), false);
  assert.equal(canUndoDispatch(null), false);
  assert.ok(ROLE_MODULE_ACTIONS.machines.includes("dispatch"), "Role Management shows the Dispatch switch");
  assert.equal(ACTION_LABELS.dispatch, "Dispatch");
});

test("Dispatched list: newest first, search by customer, serial, vehicle (with or without spaces), gate pass", () => {
  const log = [ready({ id: 1, dispatch: rec(1) }), ready({ id: 2, serialNo: "SN-2", dispatch: rec(2, { customer: "Bharat Snacks", vehicleNo: "MH 12 DE 4321" }) }), ready({ id: 3 })];
  assert.deepEqual(dispatchedMachines(log).map((m) => m.id), [2, 1]);
  const hit = (q) => log.filter((m) => isDispatched(m) && dispatchSearchHit(m, q)).map((m) => m.id);
  assert.deepEqual(hit("bharat"), [2]);
  assert.deepEqual(hit("sn-1"), [1]);
  assert.deepEqual(hit("MH12DE"), [2]);
  assert.deepEqual(hit("gp-2026-0001"), [1]);
  assert.deepEqual(hit(""), [1, 2]);
});

test("prefill: customer and address from the Trial Certificate when known; date = today", () => {
  const p = dispatchPrefill(ready({ trialCertificate: { customer: "ACME", location: "Rajkot" } }), "2026-12-18");
  assert.equal(p.customer, "ACME"); assert.equal(p.customerKnown, true); assert.equal(p.address, "Rajkot"); assert.equal(p.dispatchDate, "2026-12-18");
  const q = dispatchPrefill(ready(), "2026-12-18");
  assert.equal(q.customerKnown, false); assert.equal(q.customer, "");
});

test("gate pass print: number, date, customer, model, serials, vehicle, driver, transporter, invoice, signature, prepared by; escaped", () => {
  const html = gatePassHtml({
    machine: ready(), company: { name: "SHANTA G TECHNOFOODS LLP", address: "Rajkot" },
    record: { ...rec(7), dispatchDate: "2026-12-18", driverName: "Ravi", driverPhone: "9825012345", transporter: "VRL", invoiceNo: "INV-9", address: "Plot <5>", signatureSvg: "<svg>s</svg>", dispatchedByName: "Head" },
  });
  for (const s of ["GATE PASS", "GP-2026-0007", "18 Dec 2026", "ACME Foods", "M-10 · Kneader", "SN-1", "GJ05AB1234", "Ravi · 9825012345", "VRL", "INV-9", "Prepared by: <b>Head</b>", "alt='Signature'", "SHANTA G TECHNOFOODS LLP", "Plot &lt;5&gt;"]) assert.ok(html.includes(s), s);
  assert.ok(!html.includes("Plot <5>"), "user text is escaped");
  const two = gatePassHtml({ machine: ready(), record: rec(1), members: [ready(), ready({ serialNo: "SN-9" })] });
  assert.ok(two.includes("Serial numbers") && two.includes("SN-1, SN-9"));
});

test("audit event types and wiring", () => {
  assert.equal(MACHINE_DISPATCHED, "machine_dispatched");
  assert.equal(MACHINE_DISPATCH_UNDONE, "machine_dispatch_undone");
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /<DispatchButton machine=\{machine\} api=\{dispatchApi\} \/>/, "Dispatch on the Ready card");
  assert.match(page, /startedAll = machineLog\.filter\(\(m\) => m\.stage !== "BOM Issued" && !isDispatched\(m\)\)/, "dispatched machines leave Active / Ready");
  assert.match(page, /staffMode && <DispatchPanel machineLog=\{machineLog\} api=\{dispatchApi\} staff onReport=\{canOpenRep\("company"\) \? [^}]*\} onCertificate=\{\(m\) => setTrialCertViewModal\(m\)\} \/>/);   // 2027-01-02 (owner 13:32): + View report (Report Master gate) / View trial certificate for the Ready to dispatch sheet
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /dispatchApi=\{dispatchApi\}/);
  const store = readFileSync(new URL("../src/stores/machinesStore.js", import.meta.url), "utf8");
  assert.match(store, /dispatch: +\(r\.dispatch && typeof r\.dispatch === "object"\) \? r\.dispatch : null/);
  const mig = readFileSync(new URL("../supabase/migrations/114_mt_dispatch.sql", import.meta.url), "utf8");
  for (const s of ["ON CONFLICT (year) DO UPDATE SET last_no = g.last_no + 1", "FOR UPDATE", "has_permission('machines', 'dispatch')", "'machine_dispatched'", "'machine_dispatch_undone'", "ENABLE ROW LEVEL SECURITY"]) assert.ok(mig.includes(s), s);
});
