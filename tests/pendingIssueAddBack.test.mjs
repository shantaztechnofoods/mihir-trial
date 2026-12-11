// 2026-12-11 — owner approval 10:36 IST ("एच वाले में स्मार्ट डिसीजन ले लो अभी"), bug hunt E2.
// "Issue now" takes the part out of stock, then records the receipt. When the
// receipt is refused (already received on another device) the stock is put
// back. That add-back was unchecked: a refused / thrown add-back lost the
// stock silently. Now: exactly one try (no blind retry that could add the
// stock twice), and a failure is reported, logged and saved as a failed save.
// The refused receipt only happens with the database, so the store is mocked.
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";

mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });
const storeUrl = new URL("../src/stores/pendingItemsStore.js", import.meta.url).href;
const realStore = await import(`${storeUrl}?real`);
mock.module(storeUrl, { namedExports: { ...realStore,
  receivePendingItem: async () => ({ success: false, error: "This part was already received on another device" }) } });
const { createPendingJobsHandlers } = await import("../src/modules/pending-jobs/handlers.js");

const ADMIN = { id: "u-admin", role: "Admin", username: "admin" };
const MACHINE = { id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [] };
const JOB = { id: 31, machineId: 7, status: "open", itemCode: "P-1", itemName: "Bolt", qty: 2, receivedQty: 0, assignedDepartment: "Stores", reason: "short" };

function issue(stock) {
  const state = { audit: [], stockCalls: [], saveFailed: [], outward: [] };
  const shell = {
    authCanDo: () => true, call: (n, e) => { state.outward.push(e); return { success: true }; }, currentUser: ADMIN,
    handleUpdateStock: async (cat, code, delta) => { state.stockCalls.push(delta); return stock(delta); },
    issuePendingRef: { current: new Set() }, items: { Spares: [{ code: "P-1", name: "Bolt", unit: "pcs", stock: 10 }] },
    logAudit: (e) => state.audit.push(e), saveFailed: (w, e) => state.saveFailed.push([w, e]), machineLog: [MACHINE],
    pendingHandoverItems: [JOB], receivePartRef: { current: new Set() }, reconcileItems: () => {}, sendWhatsApp: () => {},
    setOutwardLog: () => {}, setPendingHandoverItems: () => {}, settings: {},
  };
  return { run: () => createPendingJobsHandlers(shell).handleIssuePendingPart(JOB.id), state };
}

test("E2: add-back refused → said plainly, logged, never retried (stock not created twice)", async () => {
  const { run, state } = issue((d) => (d > 0 ? { success: false, error: "network down" } : { success: true }));
  const r = await run();
  assert.equal(r.success, false);
  assert.equal(r.stockNotReturned, true);
  assert.match(r.error, /could NOT be put back into stock\. Ask Stores to add 2 back\./);
  assert.deepEqual(state.stockCalls, [-2, 2], "one take-out, exactly one add-back try");
  assert.equal(state.saveFailed.length, 1);
  const a = state.audit.find((e) => e.type === "pending_item_issue_undo_failed");
  assert.ok(a, "failure is in the audit log");
  assert.equal(a.details.qty, 2); assert.equal(a.details.itemCode, "P-1"); assert.equal(a.details.undoError, "network down");
  assert.equal(state.outward.length, 0, "no outward row");
});
test("E2: add-back that throws is caught and reported the same way", async () => {
  const { run, state } = issue((d) => { if (d > 0) throw new Error("boom"); return { success: true }; });
  const r = await run();
  assert.equal(r.success, false);
  assert.equal(r.stockNotReturned, true);
  assert.deepEqual(state.stockCalls, [-2, 2]);
  assert.equal(state.audit.find((e) => e.type === "pending_item_issue_undo_failed").details.undoError, "boom");
});
test("E2: add-back that works keeps today's message, nothing extra logged", async () => {
  const { run, state } = issue(() => ({ success: true }));
  const r = await run();
  assert.equal(r.success, false);
  assert.equal(r.stockNotReturned, undefined);
  assert.equal(r.error, "This part was already received on another device");
  assert.deepEqual(state.stockCalls, [-2, 2]);
  assert.equal(state.audit.filter((e) => e.type === "pending_item_issue_undo_failed").length, 0);
  assert.equal(state.saveFailed.length, 0);
});
