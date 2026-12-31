// 2026-12-14 — "Call department" (Report Issue) must reach every login that has to see it.
// Owner, 2026-12-14 11:57: "कॉल डिपार्टमेंट में भी सबके लॉगिन में और एडमिन के लॉगिन में भी
// अच्छे से वर्किंग, मेरे को कुछ नहीं दिख रहा है, सब चेक कर लो".
// Root causes pinned here:
//   1. the Machine Tracker "Departments called" bell + panel filtered by the "My departments"
//      view, so an Admin picked as a department head saw 0 for calls to other departments;
//   2. the main app bell had no "Department called" alert at all;
//   3. handleRaisePendingItem looked the machine up with a strict id compare (7 vs "7").
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

const C = await import("../src/modules/pending-jobs/calledJobs.js");
const { createPendingJobsHandlers } = await import("../src/modules/pending-jobs/handlers.js");
const { visibleNotifications, notifPage } = await import("../src/app/layout/notifAccess.js");

const call = (o = {}) => ({ id: 1, machineId: 7, status: "open", kind: "fault", description: "Gearbox noise", assignedDepartment: "Electrical", raisedInDepartment: "Mechanical", ...o });
const ITEMS = [
  call({ id: 1, assignedDepartment: "Electrical" }),
  call({ id: 2, assignedDepartment: "Mechanical" }),
  call({ id: 3, assignedDepartment: "Trial" }),
  call({ id: 4, assignedDepartment: "Stores", kind: "owed", description: "Part not issued at BOM Outward" }),
  call({ id: 5, assignedDepartment: "Electrical", status: "resolved" }),
];
const SUPER = { id: "u-sa", role: "super_admin" };
const ADMIN_HEAD = { id: "u-admin", role: "Admin" };                         // picked as Mechanical head in Settings
const SETTINGS = { departmentHeads: { Mechanical: { userId: "u-admin", name: "Admin" }, Trial: { userId: "u-th", name: "Trial head" } } };
const ELEC_STAFF = { id: "u-e", role: "dept_staff", departments: ["Electrical"] };
const PRODUCTION = { id: "u-p", role: "Production", departments: ["Electrical", "Trial"] };
const TRIAL_HEAD_NO_DEPT = { id: "u-th", role: "Production Head" };          // head by Settings only
const STORE = { id: "u-s", role: "Store Manager" };
const ids = (rows) => rows.map((p) => p.id).sort();

test("Admin picked as a head sees EVERY open call, even with the My departments view (root cause 1)", () => {
  assert.deepEqual(ids(C.calledJobsFor({ items: ITEMS, user: ADMIN_HEAD, departments: ["Mechanical"] })), [1, 2, 3, 4]);
  assert.deepEqual(ids(C.calledJobsFor({ items: ITEMS, user: SUPER, departments: ["Trial"] })), [1, 2, 3, 4]);
});

test("department users see the calls to their own departments only", () => {
  assert.deepEqual(ids(C.calledJobsFor({ items: ITEMS, user: ELEC_STAFF, departments: C.callDepartmentsFor(ELEC_STAFF, SETTINGS) })), [1]);
  assert.deepEqual(ids(C.calledJobsFor({ items: ITEMS, user: PRODUCTION, departments: C.callDepartmentsFor(PRODUCTION, SETTINGS) })), [1, 3]);
  assert.deepEqual(C.calledJobsFor({ items: ITEMS, user: STORE, departments: C.callDepartmentsFor(STORE, SETTINGS) }), []);
});

test("a department head (Settings → Department heads) sees his department's calls without an assignment", () => {
  assert.deepEqual(C.callDepartmentsFor(TRIAL_HEAD_NO_DEPT, SETTINGS), ["Trial"]);
  assert.deepEqual(ids(C.calledJobsFor({ items: ITEMS, user: TRIAL_HEAD_NO_DEPT, departments: C.callDepartmentsFor(TRIAL_HEAD_NO_DEPT, SETTINGS) })), [3]);
});

test("main bell: a 'Department called' row per open call, per role (root cause 2)", () => {
  const machines = [{ id: "7", bomKey: "M-10", serialNo: "SN-7" }];
  const forUser = (user) => C.calledBellNotifications({ items: ITEMS, user, settings: SETTINGS, machines });
  const sa = forUser(SUPER);
  assert.deepEqual(sa.map((n) => n.id), ["dept_called-1", "dept_called-2", "dept_called-3"], "BOM Outward parts (on the store To give list) and closed jobs are not calls");
  assert.ok(sa.every((n) => n.type === "dept_called"));
  assert.equal(sa[0].title, "Electrical called: M-10 · S/N SN-7", "machine found although its id is a string");
  assert.match(sa[0].desc, /Gearbox noise · From Mechanical/);   // 2026-12-31 (owner 17:23): who / from / when
  assert.equal(forUser(ADMIN_HEAD).length, 3, "Admin head: every department");
  assert.deepEqual(forUser(ELEC_STAFF).map((n) => n.id), ["dept_called-1"]);
  assert.deepEqual(forUser(TRIAL_HEAD_NO_DEPT).map((n) => n.id), ["dept_called-3"]);
  assert.deepEqual(forUser(STORE), []);
  assert.equal(notifPage("dept_called"), "machines");
  assert.equal(visibleNotifications(sa, (p) => p !== "machines").length, 0, "a login without Machine Tracker never gets the alert");
});

test("Report Issue finds the machine whatever the id type (root cause 3)", async () => {
  const state = { items: [], audit: [] };
  const h = createPendingJobsHandlers({
    authCanDo: () => true, call: () => ({ success: true }), currentUser: { id: "u-m", role: "dept_staff", departments: ["Mechanical"] },
    handleUpdateStock: () => ({ success: true }), issuePendingRef: { current: new Set() }, items: {}, logAudit: (e) => state.audit.push(e),
    saveFailed: () => {}, machineLog: [{ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [] }],
    pendingHandoverItems: [], receivePartRef: { current: new Set() }, reconcileItems: () => {}, sendWhatsApp: () => {}, setOutwardLog: () => {},
    setPendingHandoverItems: (fn) => { state.items = typeof fn === "function" ? fn(state.items) : fn; }, settings: {},
  });
  const r = await h.handleRaisePendingItem({ machineId: "7", description: "Gearbox noise", assignedDepartment: "Electrical", raisedInDepartment: "Mechanical" });
  assert.equal(r.success, true, r.error);
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].assignedDepartment, "Electrical");
  assert.equal(state.audit[0].type, "pending_item_raised");
});

test("wiring: MT bell + panel, staff list and main bell use the shared rule", () => {
  const mt = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mt, /const calledN = calledJobsFor\(/, "MT bell count: Admin is never limited by the My departments view");
  assert.match(mt, /const openAssigned = calledJobsFor\(/, "MT Departments called panel: same rule as the bell");
  assert.match(mt, /const myJobs\s+= calledJobsFor\(/, "staff list: assigned + headed departments");
  assert.ok((mt.match(/calledJobsFor\(/g) || []).length >= 3);
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /calledBellNotifications\(\{ items: pendingHandoverItems, user: currentUser, settings, machines: safeMachines, users: allUsers, isStore: [^}]+\}\)/);   // 2026-12-31: raiser names + Stores audience
  assert.match(readSrc("src/app/layout/NotificationPanel.jsx"), /dept_called:\s+\{ label: "Department called"/);
});
