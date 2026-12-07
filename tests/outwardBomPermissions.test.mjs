// Outward / BOM permission + BOM write-order fixes (fix/outward-bom-permissions).
// Runs under --experimental-test-module-mocks (second node --test group).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const outward = read("src/modules/outward/OutwardPage.jsx");
const drawer  = read("src/modules/bom/BOMDrawer.jsx");

// ── 1. Manual Outward: Enter key and the handler itself are gated ──
test("#1 manual outward: Enter key and handleManualSubmit need outward.manual", () => {
  assert.match(outward, /e\.key === "Enter" && canDo\("outward","manual"\) && handleManualSubmit\(\)/);
  const body = outward.slice(outward.indexOf("const handleManualSubmit = async () => {"), outward.indexOf("const res = await handleUpdateStock(findCat(manualCode)"));
  assert.match(body, /if \(!canDo\("outward","manual"\)\) return;/);
});

// ── 2. Edit BOM menu + BOMDrawer gates ──
// 2026-12-07 (owner yes 17:29, restore PR): the menu entry is shown again to
// outward.bom logins (as "View BOM" when they lack editBOM); editing inside the
// drawer still needs editBOM. Issue Stock needs outward.bom only (kit issue
// without a serial is back, as before ce54936).
test("#2 Edit/View BOM menu item for editBOM or outward.bom; drawer gets canDo", () => {
  assert.match(outward, /\{\(canDo\("outward","editBOM"\) \|\| canDo\("outward","bom"\)\) && \(\s*<button onClick=\{\(\) => \{ setActionsKey\(null\); setActiveSerial\(""\); setFillTarget\(null\); setOpenBOM\(bomKey\); \}\}/);
  assert.match(outward, /canDo=\{canDo\}\s*\/>/);
});
test("#2 BOMDrawer: Edit needs editBOM, Issue needs outward.bom (serial optional)", () => {
  assert.match(drawer, /canDo = \(\) => false \}\) \{/, "default must deny");
  assert.match(drawer, /const canEditBOM\s+= canDo\("outward", "editBOM"\);/);
  assert.match(drawer, /const canIssueStock = canDo\("outward", "bom"\);/);
  assert.match(drawer, /\{!rackSet && canEditBOM && \(/);
  assert.match(drawer, /if \(!canIssueStock\) return;\s+\/\/ no outward\.bom permission/);
  assert.match(drawer, /if \(!canEditBOM \|\| editSaving\) return;/);
  assert.match(drawer, /\{!canIssueStock \? \(\s*<span data-issue-locked/);
});

// ── 4. Duplicate / Archive: shown to outward.bom again (owner yes 2026-12-07);
// the write still needs editBOM (handler refusal, see "handlers refuse" below + RLS).
test("#4 Duplicate and Archive shown for editBOM or outward.bom; failed Duplicate toasts", () => {
  assert.match(outward, /onDuplicateBOM && \(canDo\("outward","editBOM"\) \|\| canDo\("outward","bom"\)\)/);
  assert.match(outward, /onDeleteBOM && computeBOMDeletionInfo && \(canDo\("outward","editBOM"\) \|\| canDo\("outward","bom"\)\)/);
  assert.match(outward, /Could not duplicate \$\{bomKey\}/);
});

// ── 6. History Qty never adds mixed units ──
test("#6 historyQtyLabel: one unit totals, mixed units → N items", async () => {
  const { historyQtyLabel } = await import("../src/modules/outward/historyQty.js");
  assert.equal(historyQtyLabel(null), null);
  assert.equal(historyQtyLabel([]), null);
  assert.deepEqual(historyQtyLabel([{ unit: "pcs", issueQty: 2 }, { unit: "pcs", issueQty: 3 }]), { text: "5 pcs", title: "5 pcs" });
  const mixed = historyQtyLabel([{ unit: "pcs", issueQty: 2 }, { unit: "kg", issueQty: 1.5 }, { unit: "pcs", issueQty: 1 }]);
  assert.equal(mixed.text, "3 items");
  assert.equal(mixed.title, "3 pcs · 1.5 kg");
  assert.match(outward, /historyQtyLabel\(entry\.items\)/);
  assert.ok(!outward.includes("s + (i.issueQty || 0), 0)} units"), "old mixed-unit sum is gone");
});

// ── Behaviour of the BOM handlers with Supabase ON (stores mocked) ──
const calls = [];
let updateResult = { success: true };
let renameResult = { success: true };
mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => true, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
const tick = () => new Promise((r) => setTimeout(r, 5));
mock.module("../src/stores/bomsStore.js", { namedExports: {
  createBOM: async (k, d) => { calls.push(["create", k, d]); return { success: true }; },
  updateBOM: async (k, d) => { calls.push(["update:start", k, d]); await tick(); calls.push(["update:end", k]); return updateResult; },
  renameBOM: async (o, n, l) => { calls.push(["rename", o, n, l]); return renameResult; },
  deleteBOM: async (k) => { calls.push(["archive", k]); return { success: true }; },
  restoreBOM: async () => ({ success: true }),
} });
mock.module("../src/stores/machinesStore.js", { namedExports: { updateMachineBomKey: async () => { calls.push(["cascade:machine"]); return { success: true }; } } });
mock.module("../src/stores/outwardStore.js", { namedExports: { updateOutwardRef: async () => { calls.push(["cascade:outward"]); return { success: true }; } } });
mock.module("../src/stores/pendingStore.js", { namedExports: { updatePendingBomKey: async () => { calls.push(["cascade:pending"]); return { success: true }; } } });
mock.module("../src/stores/checklistsStore.js", { namedExports: { createTemplate: async () => ({ success: true }), updateTemplate: async () => ({ success: true }) } });
const { createBomHandlers } = await import("../src/modules/bom/handlers.js");

function harness({ bomDefs, machineLog = [], removeResults = {}, canDo }) {
  let defs = { ...bomDefs };
  const audits = [], notes = [];
  const shell = {
    bomDefs: defs, machineLog, canDo,
    call: async (name, id) => { assert.equal(name, "inventory.removeRackMachine"); calls.push(["remove", id]); const r = removeResults[id]; if (r instanceof Error) throw r; return r || { success: true, restored: 2 }; },
    logAudit: (a) => audits.push(a), notSaved: (w, e) => notes.push([w, e]), saveFailed: (w, e) => notes.push([w, e]),
    setBomDefs: (fn) => { defs = typeof fn === "function" ? fn(defs) : fn; },
    setChecklistTemplates: () => {}, setMachineLog: () => {}, setOutwardLog: () => {}, setPendingLog: () => {},
  };
  return { h: createBomHandlers(shell), audits, notes, defs: () => defs };
}

test("#3 archive STOPS when a rack removal fails and names the machines left", async () => {
  calls.length = 0;
  const machineLog = [
    { id: 1, bomKey: "B1", stage: "BOM Issued", serialNo: "S-1" },
    { id: 2, bomKey: "B1", stage: "BOM Issued", serialNo: "S-2" },
    { id: 3, bomKey: "B1", stage: "BOM Issued", serialNo: "S-3" },
  ];
  const t = harness({ bomDefs: { B1: { label: "One", items: [] } }, machineLog,
                      removeResults: { 2: { success: false, error: "rls" }, 3: new Error("boom") } });
  const res = await t.h.handleDeleteBOM("B1");
  assert.equal(res.success, false);
  assert.equal(res.stopped, true);
  assert.deepEqual(res.remaining, ["S-2", "S-3"]);
  assert.equal(res.rackCount, 1, "only the removal that succeeded is counted");
  assert.match(res.error, /S-2, S-3/);
  assert.ok(!calls.some((c) => c[0] === "archive"), "BOM must not be archived");
  assert.ok(!t.defs().B1.retiredAt, "BOM stays live locally");
  assert.ok(!t.audits.some((a) => a.type === "bom_archived"));
});

test("#3 archive success counts only removals that actually succeeded", async () => {
  calls.length = 0;
  const machineLog = [{ id: 1, bomKey: "B1", stage: "BOM Issued", serialNo: "S-1" }, { id: 2, bomKey: "B1", stage: "BOM Issued", serialNo: "S-2" }];
  const t = harness({ bomDefs: { B1: { label: "One", items: [] } }, machineLog });
  const res = await t.h.handleDeleteBOM("B1");
  assert.equal(res.success, true);
  assert.equal(res.rackCount, 2);
  assert.equal(res.restored, 4);
  assert.ok(calls.some((c) => c[0] === "archive"));
});

test("#4 duplicate keeps each line's check points", () => {
  calls.length = 0;
  const t = harness({ bomDefs: { B1: { label: "One", items: [{ code: "A", qty: 2, checkPoints: ["torque", "", "seal"] }, { code: "B", qty: 1 }] } } });
  const res = t.h.handleDuplicateBOM("B1");
  assert.equal(res.success, true);
  assert.deepEqual(t.defs()[res.newKey].items, [{ code: "A", qty: 2, checkPoints: ["torque", "seal"] }, { code: "B", qty: 1, checkPoints: [] }]);
});

test("#5 edit + rename in one Save: rename uses the saved BOM and runs after the update", async () => {
  calls.length = 0; updateResult = { success: true }; renameResult = { success: true };
  const t = harness({ bomDefs: { B1: { label: "One", items: [{ code: "A", qty: 1 }] } } });
  const saved = { label: "One", items: [{ code: "A", qty: 5 }, { code: "C", qty: 2 }] };
  // Same order BOMDrawer.saveBOMEdit uses: await update, then await rename.
  const u = await t.h.handleUpdateBOM("B1", saved);
  assert.equal(u.success, true);
  const r = await t.h.handleRenameBOM("B1", "B2", "Two", saved);
  assert.equal(r.success, true);
  assert.deepEqual(calls.map((c) => c[0]), ["update:start", "update:end", "rename", "cascade:machine", "cascade:outward", "cascade:pending"]);
  assert.equal(t.defs().B1, undefined);
  assert.deepEqual(t.defs().B2.items, saved.items, "edits survive the rename");
  assert.equal(t.defs().B2.label, "Two");
});

test("#5 label-only rename writes the freshly saved lines, not the stale ones", async () => {
  calls.length = 0;
  const t = harness({ bomDefs: { B1: { label: "One", items: [{ code: "A", qty: 1 }] } } });
  const saved = { label: "One", items: [{ code: "A", qty: 9 }] };
  await t.h.handleUpdateBOM("B1", saved);
  await t.h.handleRenameBOM("B1", "B1", "One New", saved);
  const labelWrite = calls.filter((c) => c[0] === "update:start")[1];
  assert.deepEqual(labelWrite[2].items, saved.items);
  assert.equal(labelWrite[2].label, "One New");
});

test("#5 a failed rename does not cascade and leaves the BOM under its old key", async () => {
  calls.length = 0; renameResult = { success: false, error: "denied" };
  const t = harness({ bomDefs: { B1: { label: "One", items: [] } } });
  const r = await t.h.handleRenameBOM("B1", "B2", "Two", { label: "One", items: [] });
  assert.equal(r.success, false);
  assert.ok(t.defs().B1 && !t.defs().B2);
  assert.ok(!calls.some((c) => c[0].startsWith("cascade")));
  renameResult = { success: true };
});

test("#5 drawer awaits update before rename and passes the saved BOM", () => {
  const body = drawer.slice(drawer.indexOf("const saveBOMEdit = async () => {"), drawer.indexOf("const resetEditState = () => {"));
  const iu = body.indexOf("await onUpdateBOM(bomKey, saved)");
  const ir = body.indexOf("await onRenameBOM(bomKey, newKey, newLabel, saved)");
  assert.ok(iu > 0 && ir > iu);
});

// 2026-12-07 restore PR — the ⋮ menu shows Duplicate / Archive to outward.bom
// logins again, but the write still needs outward.editBOM (same rule as RLS
// bom_insert / bom_update): refused BEFORE any local copy or rack removal.
test("handlers refuse Duplicate / Archive without outward.editBOM (nothing written, no rack removal)", async () => {
  calls.length = 0;
  const storeManager = (m, a) => m === "outward" && a === "bom";
  const machineLog = [{ id: 7, bomKey: "B1", stage: "BOM Issued", serialNo: "S-7" }];
  const t = harness({ bomDefs: { B1: { label: "One", items: [{ code: "A", qty: 1 }] } }, machineLog, canDo: storeManager });
  const d = t.h.handleDuplicateBOM("B1");
  assert.equal(d.success, false);
  assert.match(d.error, /Edit BOM permission/);
  assert.deepEqual(Object.keys(t.defs()), ["B1"], "no local copy");
  const a = await t.h.handleDeleteBOM("B1");
  assert.equal(a.success, false);
  assert.match(a.error, /Edit BOM permission/);
  assert.ok(!a.stopped);
  assert.equal(calls.length, 0, "no store write and no rack-machine removal");
  assert.ok(!t.defs().B1.retiredAt);
  // With editBOM the same calls work.
  const admin = harness({ bomDefs: { B1: { label: "One", items: [{ code: "A", qty: 1 }] } }, canDo: () => true });
  assert.equal(admin.h.handleDuplicateBOM("B1").success, true);
  assert.equal((await admin.h.handleDeleteBOM("B1")).success, true);
});
