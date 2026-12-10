// 2026-12-10 — small mandatory bug batch, the fixes whose tests need mocked modules
// (runs under --experimental-test-module-mocks). Each test fails on main before the fix.
//   #6  Order Pipeline "Follow Up Done" history entry is saved (poUpdate), audited, guarded.
//   #9  updateUserDepartments: 0 updated rows is a failure; the Settings handler then
//       leaves the screen alone, writes no success audit row and shows "Not saved".
//   #11 rptCriticalItems: a pending-part fit is one part (qty 1, serial from the receipt).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const mem = new Map();
globalThis.localStorage ??= { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const calls = [];
let usersReply = { data: [{ id: "u1" }], error: null };
mock.module(new URL("../src/config/env.js", import.meta.url).href, { namedExports: {
  isSupabaseEnabled: () => true, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: {
  getSupabase: () => ({
    from: (t) => ({ update: (payload) => ({ eq: (k, v) => {
      const done = () => { calls.push(["users.update", t, payload, k, v]); return usersReply; };
      // Thenable for a bare .eq() (the old code) and .select() for the fixed code.
      return { select: async () => done(), then: (res, rej) => Promise.resolve(done()).then(res, rej) };
    } }) }),
  }),
  probeSupabase: async () => ({ ok: false }),
} });
mock.module(new URL("../src/utils/brandLogo.js", import.meta.url).href, { namedExports: { BRAND_LOGO_DATA_URI: "data:," } });
const realPos = await import("../src/stores/posStore.js");
mock.module(new URL("../src/stores/posStore.js", import.meta.url).href, { namedExports: {
  ...realPos, updatePO: async (id, u) => { calls.push(["updatePO", id, u]); return { success: true }; },
} });
const realFu = await import("../src/stores/followupsStore.js");
mock.module(new URL("../src/stores/followupsStore.js", import.meta.url).href, { namedExports: {
  ...realFu, updateFollowUp: async (id, u) => { calls.push(["updateFollowUp", id, u]); return { success: true }; },
} });

const { createOrderPipelineHandlers } = await import("../src/modules/order-pipeline/handlers.js");
const { createSettingsHandlers } = await import("../src/modules/settings/handlers.js");
const { updateUserDepartments } = await import("../src/auth/authStore.js");
const { NO_ROW_UPDATED_ERROR } = await import("../src/auth/userEditLogic.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");
const { rptCriticalItems } = await import("../src/modules/reports/reportFormat.js");
const { rackCriticalView } = await import("../src/modules/machine-tracker/rackSerials.js");
const tick = () => new Promise((r) => setTimeout(r, 0));

// ── #6 ──
test("#6 Follow Up Done: the PO history entry is saved through poUpdate and audited", async () => {
  calls.length = 0;
  const st = { pos: [{ id: "PO-9", status: "ordered", vendor: "V", activityLog: [{ action: "Order Placed", date: "8 Dec 2026" }] }],
    followUps: [{ id: 5, poId: "PO-9", vendor: "V", lastFollowUp: null, nextFollowUp: "9 Dec 2026", frequency: 1 }] };
  const audits = [], toasts = [];
  const set = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = { canDo: () => true, currentUser: { id: "u", role: "super_admin" }, followUps: st.followUps, pos: st.pos,
    inFlightRef: { current: makeInFlight() }, items: {}, logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]),
    saveFailed: () => {}, flashStockError: () => {}, notifyMachineComplete: () => {}, pendingLog: [], receivingRef: { current: new Set() },
    reconcileItems: () => {}, setFollowUps: set("followUps"), setInwardLog: () => {}, setItems: () => {}, setPendingLog: () => {}, setPos: set("pos"),
    handleUpdateStock: async () => ({ success: true }) };
  createOrderPipelineHandlers(shell).handleFollowUpDone(5, 2, "12 Dec 2026");
  await tick(); await tick();
  const saved = calls.filter((c) => c[0] === "updatePO");
  assert.equal(saved.length, 1, "the Follow Up Done history entry must be written to the PO");
  assert.equal(saved[0][1], "PO-9");
  const log = saved[0][2].activityLog;
  assert.equal(log.length, 2, "the old history is kept");
  assert.equal(log[1].action, "Follow Up Done");
  assert.equal(log[1].note, "Next: 12 Dec 2026");
  assert.equal(st.pos[0].activityLog.length, 2);
  assert.equal(audits.filter((a) => a.type === "followup_done").length, 1);
  assert.equal(toasts.length, 0);
});

test("#6 Follow Up Done buttons and modal are guarded by canDo(pipeline, ordered)", () => {
  const page = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(page, /\{canDo\("pipeline","ordered"\) && \(\s*<button onClick=\{\(\) => \{ setFuModal\(f\)/);
  assert.match(page, /return fu && canDo\("pipeline","ordered"\) \? \(/);
  assert.match(page, /\{fuModal && canDo\("pipeline","ordered"\) && \(/);
});

// ── #9 ──
test("#9 updateUserDepartments: 0 updated rows (RLS) is a failure", async () => {
  calls.length = 0;
  usersReply = { data: [{ id: "u1" }], error: null };
  assert.equal((await updateUserDepartments("u1", ["Assembly"])).success, true);
  usersReply = { data: [], error: null };
  const none = await updateUserDepartments("u1", ["Assembly"]);
  assert.equal(none.success, false, "a write the database ignored must not look saved");
  assert.equal(none.error, NO_ROW_UPDATED_ERROR);
});

test("#9 Settings: a refused department save leaves the screen alone, writes no audit row, shows Not saved", async () => {
  usersReply = { data: [], error: null };
  let users = [{ id: "u1", fullName: "Ram", departments: ["Electrical"] }];
  const audits = [], failed = [];
  const shell = { allUsers: users, currentUser: { id: "a", role: "admin" }, logAudit: (a) => audits.push(a),
    saveFailed: (w, e) => failed.push([w, e]), setAllUsers: (fn) => { users = typeof fn === "function" ? fn(users) : fn; },
    inFlightRef: { current: makeInFlight() } };
  const res = await createSettingsHandlers(shell).handleSaveUserDepartments("u1", ["Electrical", "Assembly"]);
  assert.equal(res.success, false);
  assert.equal(res.error, "Only Super Admin can change departments");
  assert.deepEqual(users[0].departments, ["Electrical"], "screen not updated");
  assert.equal(audits.filter((a) => a.type === "user_departments_updated").length, 0, "no success audit row");
  assert.equal(failed.length, 1, "red Not saved toast");

  usersReply = { data: [{ id: "u1" }], error: null };
  const ok = await createSettingsHandlers({ ...shell, allUsers: users }).handleSaveUserDepartments("u1", ["Electrical", "Assembly"]);
  assert.equal(ok.success, true);
  assert.deepEqual(users[0].departments, ["Electrical", "Assembly"]);
  assert.equal(audits.filter((a) => a.type === "user_departments_updated").length, 1);
});

// ── #11 ──
test("#11 rptCriticalItems: the fit's BOM outward row is not counted again (qty 1, serial from receipt)", () => {
  const machine = { id: 7, bomKey: "BOM-A", serialNo: "SN-7", issueId: 100 };
  const items = { Electrical: [{ code: "MOT", name: "Motor", isCritical: true }] };
  const outwardLog = [
    // BOM Outward: the motor was short and not issued.
    { id: 100, ref: "BOM-A", serialNo: "SN-7", label: "BOM-A", items: [{ code: "MOT", name: "Motor", issueQty: 0, criticalInput: { notIssued: true, remark: "short" } }] },
    // Written by the pending-part fit (migration 078:215 / pending-jobs handlers): no criticalInput.
    { id: 200, ref: "BOM-A", serialNo: "SN-7", label: "Pending part fitted", items: [{ code: "MOT", name: "Motor", issueQty: 1, pendingQty: 0 }] },
  ];
  const pendingItems = [{ id: 1, machineId: 7, itemCode: "MOT", itemName: "Motor", qty: 1, critical: true, status: "resolved",
    receivedAt: "2026-12-09T10:00:00Z", receipts: [{ receivedAt: "2026-12-09T10:00:00Z", receivedByName: "Store", verification: { serials: ["M-123"] } }] }];
  const rows = rptCriticalItems({ machine, outwardLog, items, pendingItems });
  assert.equal(rows.length, 1, `one record for one motor, got ${JSON.stringify(rows.map((r) => [r.via, r.qty, r.status]))}`);
  assert.equal(rows[0].qty, 1);
  assert.equal(rows[0].status, "serial");
  assert.deepEqual(rows[0].serials, ["M-123"]);
  const view = rackCriticalView(rows);
  assert.equal(view.rows[0].qty, 1, "rack card shows qty 1, not 2");
  assert.equal(view.rows[0].tone, "ok", "verified, not 'Not verified'");

  // Without a pending-job record the fit row still prints (nothing lost).
  const alone = rptCriticalItems({ machine, outwardLog, items, pendingItems: [] });
  assert.equal(alone.filter((r) => r.code === "MOT" && r.qty === 1).length, 1);
});
