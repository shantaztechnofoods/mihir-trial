// 2026-12-18 (watcher FAIL on #716, pending-part-or-comment "Accept: Comment saved as WORK pending job")
// Root cause: in local (offline) mode createPendingItem used id = Date.now(). Accept / Finish & Transfer
// with a Comment row AND a Part row saves both in the same millisecond → same id → the second
// save's setPendingHandoverItems((prev) => [item, ...prev.filter((x) => !sameId(x.id, item.id))])
// dropped the first job. These tests fail on the old code.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});
const { createPendingItem, freshLocalId } = await import("../src/stores/pendingItemsStore.js");

test("two jobs saved in the same millisecond get different ids (local mode)", async () => {
  mem.clear();
  const realNow = Date.now;
  Date.now = () => 1797589069557;
  try {
    const a = await createPendingItem({ machineId: 2, description: "Wiring loose on motor", kind: "fault", assignedDepartment: "Assembly" });
    const b = await createPendingItem({ machineId: 2, description: "Missing part: Lamp holder × 2", itemName: "Lamp holder", qty: 2, kind: "fault", assignedDepartment: "Assembly" });
    assert.equal(a.success && b.success, true);
    assert.notEqual(String(a.item.id), String(b.item.id));
    // the MachinePage / handler update pattern keeps BOTH jobs
    let state = [];
    for (const it of [a.item, b.item]) state = [it, ...state.filter((x) => String(x.id) !== String(it.id))];
    assert.deepEqual(state.map((x) => x.description).sort(), ["Missing part: Lamp holder × 2", "Wiring loose on motor"]);
    const saved = JSON.parse(mem.get("erp_pending_handover_items"));
    assert.equal(new Set(saved.map((x) => String(x.id))).size, saved.length, "no duplicate ids in storage");
  } finally { Date.now = realNow; }
});

test("freshLocalId: Date.now() when free, the next free number when taken", () => {
  assert.equal(freshLocalId([], 100), 100);
  assert.equal(freshLocalId([{ id: 100 }, { id: "101" }, { id: 103 }], 100), 102);
  assert.equal(freshLocalId(null, 5), 5);
});
