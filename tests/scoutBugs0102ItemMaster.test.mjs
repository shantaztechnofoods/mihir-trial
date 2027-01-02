// fix/scout-bugs-0102 (2027-01-02, scout A items 2 + 3) — Item Master edit vs archive.
//  * REPRO 3: a THROWN updateItem (network drop) must give { success:false } + saveFailed (the red "Not saved"
//    path the Item Master drawer shows), not an unhandled rejection. Failed on main (the promise rejected).
//  * REPRO 2: an Edit whose save is still running while an Archive of the same item runs (two taps / two tabs)
//    put the archived item back on screen: both writes ran (different lock keys) and the edit's setItems re-added
//    the row after the archive removed it. Failed on main (item back in the list).
import { test, mock } from "node:test";
import assert from "node:assert/strict";

const calls = { update: [], del: [] };
let updateImpl = async () => ({ success: true, item: {} });
let deleteImpl = async () => ({ success: true });
mock.module(new URL("../src/stores/itemsStore.js", import.meta.url).href, {
  namedExports: {
    createItem: async () => ({ success: true, item: {} }),
    updateItem: (...a) => { calls.update.push(a); return updateImpl(...a); },
    deleteItem: (...a) => { calls.del.push(a); return deleteImpl(...a); },
    restoreItem: async () => ({ success: true }),
    updateStockAndHistory: async () => ({ success: true }),
    fetchItemStock: async () => ({ success: true }),
    fetchItems: async () => ({ success: true, items: {} }),
  },
});
const { createItemMasterHandlers } = await import("../src/modules/item-master/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");

function harness(initial) {
  let items = structuredClone(initial);
  let archived = [];
  const failed = [];
  const shell = {
    items, currentUser: { fullName: "T" }, inFlightRef: { current: makeInFlight() },
    canDo: () => true, logAudit: () => {}, notSaved: (w, e) => failed.push([w, e]), saveFailed: (w, e) => failed.push([w, e]),
    setItems: (f) => { items = typeof f === "function" ? f(items) : f; },
    setArchivedItems: (f) => { archived = typeof f === "function" ? f(archived) : f; },
  };
  return { h: createItemMasterHandlers(shell), get items() { return items; }, failed };
}
const ITEM = { code: "BOLT-1", name: "Bolt", unit: "Nos", stock: 5, min: 1, max: 10 };

test("item edit: a thrown updateItem gives success:false + saveFailed (red Not saved), never a rejection", async () => {
  updateImpl = async () => { throw new Error("Failed to fetch"); };
  const t = harness({ Hardware: [ITEM] });
  const res = await t.h.handleUpdateItemRow("BOLT-1", "Hardware", { ...ITEM, name: "Bolt M6" }, "Hardware");
  assert.equal(res.success, false);
  assert.match(res.error, /Failed to fetch/);
  assert.deepEqual(t.failed.map((f) => f[0]), ["Item update"]);
  assert.equal(t.items.Hardware[0].name, "Bolt", "nothing changed on screen");
  updateImpl = async () => ({ success: true, item: {} });
});

test("item edit still saves normally (lock: valid edit unchanged)", async () => {
  updateImpl = async (code, cat, upd) => ({ success: true, item: { ...upd } });
  const t = harness({ Hardware: [ITEM] });
  const res = await t.h.handleUpdateItemRow("BOLT-1", "Hardware", { ...ITEM, name: "Bolt M6" }, "Hardware");
  assert.equal(res.success, true);
  assert.equal(t.items.Hardware[0].name, "Bolt M6");
  assert.equal(t.failed.length, 0);
});

test("item edit racing an archive of the same item: the archived item does not come back on screen", async () => {
  let releaseArchive, releaseUpdate;
  deleteImpl = () => new Promise((r) => { releaseArchive = () => r({ success: true }); });
  updateImpl = (code, cat, upd) => new Promise((r) => { releaseUpdate = () => r({ success: true, item: { ...upd } }); });
  const t = harness({ Hardware: [ITEM] });
  calls.update.length = 0;
  const a = t.h.handleDeleteItemRow("Hardware", "BOLT-1");
  const u = t.h.handleUpdateItemRow("BOLT-1", "Hardware", { ...ITEM, name: "Bolt M6" }, "Hardware");
  await new Promise((r) => setImmediate(r));
  releaseArchive?.();
  releaseUpdate?.();
  const [ra, ru] = await Promise.all([a, u]);
  assert.equal(ra.success, true, "archive saved");
  assert.equal(ru.success, false, "the edit is refused while the archive of the same item is saving");
  assert.equal(ru.busy, true);
  assert.equal(calls.update.length, 0, "no second write reached the database");
  assert.equal((t.items.Hardware || []).some((i) => i.code === "BOLT-1"), false, "archived item stays off the list");
  deleteImpl = async () => ({ success: true });
  updateImpl = async () => ({ success: true, item: {} });
});
