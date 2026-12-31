// Bug-hunt batch 31 Dec, item D (owner 2026-12-31 15:08). BOM edit / create with Supabase ON:
//   * a failed save puts the previous BOM back on screen (functional setState) and leaves NO success audit row;
//   * a successful save writes the audit row once, after the save landed;
//   * the Outward → Edit BOM permission is checked inside the handler too (same gate as the Edit button).
// Fails on origin/main 5278d66c: the BOM stayed edited and "BOM Updated" / "BOM Created" was logged before the save.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

let updateResult = { success: true };
let createResult = { success: true };
mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => true, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
mock.module("../src/stores/bomsStore.js", { namedExports: {
  createBOM: async () => createResult,
  updateBOM: async () => updateResult,
  renameBOM: async () => ({ success: true }), deleteBOM: async () => ({ success: true }), restoreBOM: async () => ({ success: true }),
} });
mock.module("../src/stores/machinesStore.js", { namedExports: { updateMachineBomKey: async () => ({ success: true }) } });
mock.module("../src/stores/outwardStore.js", { namedExports: { updateOutwardRef: async () => ({ success: true }) } });
mock.module("../src/stores/pendingStore.js", { namedExports: { updatePendingBomKey: async () => ({ success: true }) } });
mock.module("../src/stores/checklistsStore.js", { namedExports: { createTemplate: async () => ({ success: true }), updateTemplate: async () => ({ success: true }) } });
const { createBomHandlers } = await import("../src/modules/bom/handlers.js");

function harness(bomDefs, canDo) {
  let defs = { ...bomDefs };
  const audits = [], notes = [];
  const shell = {
    bomDefs: defs, machineLog: [], call: async () => ({ success: true }),
    logAudit: (a) => audits.push(a), notSaved: (w, e) => notes.push([w, e]), saveFailed: (w, e) => notes.push([w, e]),
    setBomDefs: (fn) => { defs = typeof fn === "function" ? fn(defs) : fn; },
    setChecklistTemplates: () => {}, setMachineLog: () => {}, setOutwardLog: () => {}, setPendingLog: () => {},
  };
  if (canDo) shell.canDo = canDo;
  return { h: createBomHandlers(shell), audits, notes, defs: () => defs };
}
const settle = () => new Promise((r) => setTimeout(r, 10));
const B1 = { label: "One", items: [{ code: "A", qty: 1 }] };

test("D: failed BOM edit rolls the screen back and writes no 'BOM Updated' row", async () => {
  updateResult = { success: false, error: "rls" };
  const t = harness({ B1 });
  const res = await t.h.handleUpdateBOM("B1", { label: "One", items: [{ code: "A", qty: 9 }] });
  assert.equal(res.success, false);
  assert.deepEqual(t.defs().B1, B1, "previous BOM is back");
  assert.ok(!t.audits.some((a) => a.type === "bom_updated"), "no success audit for a failed save");
  assert.equal(t.notes.length, 1, "the person is told it was not saved");
});

test("D: successful BOM edit keeps the change and writes the audit once, after the save", async () => {
  updateResult = { success: true };
  const t = harness({ B1 });
  const next = { label: "One", items: [{ code: "A", qty: 9 }] };
  const res = await t.h.handleUpdateBOM("B1", next);
  assert.equal(res.success, true);
  assert.equal(t.defs().B1, next);
  assert.equal(t.audits.filter((a) => a.type === "bom_updated").length, 1);
});

test("D: a newer edit is never overwritten by the roll-back of an older failed one", async () => {
  const t = harness({ B1 });
  updateResult = { success: false, error: "net" };
  const p = t.h.handleUpdateBOM("B1", { label: "One", items: [{ code: "A", qty: 2 }] });
  updateResult = { success: true };
  const newer = { label: "One", items: [{ code: "A", qty: 3 }] };
  const q = t.h.handleUpdateBOM("B1", newer);   // replaces it before the first save answers
  await p; await q; await settle();
  assert.equal(t.defs().B1, newer);
});

test("D: failed BOM create takes the new BOM off the screen and writes no 'BOM Created' row", async () => {
  createResult = { success: false, error: "dup" };
  const t = harness({ B1 });
  const res = t.h.handleCreateBOM("N1", { label: "New", items: [{ code: "A", qty: 1 }] });
  assert.equal(res.success, true, "the form closes as before; the save result comes later");
  assert.ok(t.defs().N1, "shown at once");
  await settle();
  assert.equal(t.defs().N1, undefined, "removed again after the failed save");
  assert.ok(!t.audits.some((a) => a.type === "bom_created"));
  assert.equal(t.notes.length, 1);
});

test("D: successful BOM create keeps it and writes 'BOM Created' after the save", async () => {
  createResult = { success: true };
  const t = harness({ B1 });
  t.h.handleCreateBOM("N2", { label: "New", items: [{ code: "A", qty: 1 }] });
  assert.equal(t.audits.length, 0, "not before the save landed");
  await settle();
  assert.ok(t.defs().N2);
  assert.equal(t.audits.filter((a) => a.type === "bom_created").length, 1);
});

test("D: the handler refuses without Outward → Edit BOM (same gate as the button)", async () => {
  updateResult = { success: true }; createResult = { success: true };
  const t = harness({ B1 }, (mod, act) => !(mod === "outward" && act === "editBOM"));
  const u = await t.h.handleUpdateBOM("B1", { label: "X", items: [] });
  assert.equal(u.success, false);
  assert.equal(t.defs().B1, B1);
  const c = t.h.handleCreateBOM("N3", { label: "New", items: [{ code: "A", qty: 1 }] });
  assert.equal(c.success, false);
  assert.equal(t.defs().N3, undefined);
  assert.equal(t.audits.length, 0);
  const ok = harness({ B1 }, () => true);
  assert.equal((await ok.h.handleUpdateBOM("B1", { label: "Y", items: [{ code: "A", qty: 1 }] })).success, true);
});
