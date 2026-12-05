// Dev audit 2026-12-05 — migration 074 (receive_po, next_po_number,
// fulfil_pending_on_inward, stock permissions). Store behaviour with module
// mocks (like adminSettingsStore.test.mjs) + migration / handler wiring.
// The SQL logic itself is proven in tests/db/074_dev_audit_safety_tests.sql.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let CLIENT = null;
let ENABLED = true;
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };

mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => ENABLED, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "k", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});
const { receivePO, nextPONumber } = await import("../src/stores/posStore.js");
const { fulfilPendingOnInward } = await import("../src/stores/pendingStore.js");
const { inferMovementType } = await import("../src/stores/stockMovementsStore.js");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MIG = read("supabase/migrations/074_dev_audit_safety.sql");

test("local mode: no RPC is called", async () => {
  ENABLED = false; CLIENT = { rpc: () => { throw new Error("must not call"); } };
  assert.equal((await receivePO("PO-1", { lines: [] })).localOnly, true);
  assert.equal((await nextPONumber()).success, false);
  assert.equal((await fulfilPendingOnInward("X", [{ id: 1, qty: 1 }])).localOnly, true);
});

test("receivePO calls receive_po with ISO date and reports 'already received'", async () => {
  ENABLED = true;
  const calls = [];
  CLIENT = { rpc: async (fn, args) => { calls.push([fn, args]); return { data: null, error: { code: "P0001", message: "already received: PO-7 was already received", hint: "already_received" } }; } };
  const r = await receivePO("PO-7", { lines: [{ code: "A", qty: 2 }], receivedDate: "05 Dec 2026", activityLog: [] });
  assert.equal(calls[0][0], "receive_po");
  assert.equal(calls[0][1].p_po_id, "PO-7");
  assert.deepEqual(calls[0][1].p_lines, [{ code: "A", qty: 2 }]);
  assert.match(String(calls[0][1].p_received_date), /^2026-12-05$/);
  assert.equal(r.success, false);
  assert.equal(r.alreadyReceived, true);
});

test("receivePO success passes the RPC result through", async () => {
  CLIENT = { rpc: async () => ({ data: { success: true, inward_ids: [11, 12], skipped: [] }, error: null }) };
  const r = await receivePO("PO-8", { lines: [] });
  assert.equal(r.success, true);
  assert.deepEqual(r.inward_ids, [11, 12]);
});

test("nextPONumber returns the database number", async () => {
  CLIENT = { rpc: async (fn) => ({ data: fn === "next_po_number" ? "PO-42" : null, error: null }) };
  assert.deepEqual(await nextPONumber(), { success: true, id: "PO-42" });
});

test("fulfilPendingOnInward sends ids + qty in one call", async () => {
  const calls = [];
  CLIENT = { rpc: async (fn, args) => { calls.push([fn, args]); return { data: { success: true, total: 5 }, error: null }; } };
  const r = await fulfilPendingOnInward("IT-2", [{ id: 7001, qty: 3 }, { id: 7002, qty: 2 }]);
  assert.equal(r.success, true);
  assert.deepEqual(calls, [["fulfil_pending_on_inward", { p_item_code: "IT-2", p_fulfilments: [{ id: 7001, qty: 3 }, { id: 7002, qty: 2 }] }]]);
});

test("movement types: a BOM key containing 'po' stays an issue; undo is a return", () => {
  assert.equal(inferMovementType("PO: PO-7", 5), "purchase_in");
  assert.equal(inferMovementType("Pending part issued: POUCH-1 [S1]", -1), "production_issue");
  assert.equal(inferMovementType("Pending part issued: POUCH-1 [S1] — undo (already received elsewhere)", 1), "return_in");
  assert.equal(inferMovementType("Fulfill: POUCH-1", -1), "production_issue");
  assert.equal(inferMovementType("Inward", 4), "purchase_in");
  assert.equal(inferMovementType("Correction: count", -2), "manual_adjustment");
  assert.equal(inferMovementType("Restock", 2), "purchase_in");
  assert.equal(inferMovementType("Usage", -2), "production_issue");
});

test("migration 074: additive, permission-checked, receive-once, RLS guard", () => {
  assert.doesNotMatch(MIG, /\bDROP\s+(TABLE|COLUMN)\b/i);
  assert.doesNotMatch(MIG, /\bDELETE\s+FROM\s+public\.(?!pending_log)/i);
  assert.match(MIG, /stock_movement_allowed\(p_movement_type, p_qty\)/);
  assert.match(MIG, /WHERE id = p_po_id AND status <> 'received'/);
  assert.match(MIG, /HINT = 'already_received'/);
  assert.match(MIG, /CREATE SEQUENCE IF NOT EXISTS public\.po_number_seq/);
  assert.match(MIG, /CREATE TRIGGER audit_log_stamp_user/);
  assert.match(MIG, /CREATE TRIGGER items_stock_guard/);
  assert.match(MIG, /WITH \(security_invoker = true\)/);
  assert.match(MIG, /074 aborted: policy/);
  assert.equal((MIG.match(/^ALTER POLICY /gm) || []).length, 16);
  for (const fn of ["receive_po(text, jsonb, date, jsonb)", "next_po_number()", "fulfil_pending_on_inward(text, jsonb)"]) {
    assert.ok(MIG.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon;`), fn);
  }
});

test("handlers: Supabase receive goes through receive_po; local path keeps its stock update", () => {
  const h = read("src/modules/order-pipeline/handlers.js");
  assert.match(h, /rpcRes = await poReceive\(id,/);
  assert.match(h, /already received — stock was NOT added again/);
  assert.doesNotMatch(h, /updateStockAndHistory\(li\.category, li\.code, netDelta/);
  assert.doesNotMatch(h, /bulkCreateInward\(inwardEntries\)/);
  // PO number: database first, #347's max+1 + 23505 retry kept as the fallback.
  assert.match(h, /const n = await nextPONumber\(\);/);
  assert.match(h, /isUniqueViolation\(r\)/);
  assert.match(h, /const again = await nextPONumber\(\);/);
  const i = read("src/modules/inward/handlers.js");
  assert.match(i, /await fulfilPendingOnInward\(code,/);
  assert.match(i, /handleUpdateStock\(category, code, -totalToDeduct, "Auto-fulfill pending"\)/);
});
