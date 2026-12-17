// dev-audit 2026-12-05, pack B — #4 PO number collision retry, #5 no silent
// save failures. (#13 pull-back is covered in tests/historyAppend.test.mjs.)
// Runs under --experimental-test-module-mocks (second node --test group).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { appSource } from "./helpers/source.mjs";

const HANDLER_FILES = ["bom", "inward", "item-master", "machine-tracker", "order-pipeline", "outward",
  "pending-jobs", "pending-stock", "settings", "vendors"].map((m) => `src/modules/${m}/handlers.js`);
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("#5: no write failure in a handler is only console.warn'd", () => {
  for (const f of HANDLER_FILES) {
    const src = read(f);
    const bad = src.split("\n").filter((l) => /console\.warn\(/.test(l) && !/^\s*\/\//.test(l)
      && !/already received|already in flight|re-hydrate after cleanup/.test(l));
    assert.deepEqual(bad, [], `${f} still has console.warn-only failures`);
  }
  const app = appSource();
  assert.match(app, /const notSaved = useCallback\(\(where, err\) => \{\s*saveFailed\(where, err\);\s*flashSaveError\(where, `Not saved — check the network and try again\./);
  assert.match(app, /goToPage, flashSaveError, flashStockError, notSaved,/, "notSaved is on the shell");
});

test("#5: every handler that calls notSaved / saveFailed takes it from the shell", () => {
  for (const f of HANDLER_FILES) {
    const src = read(f);
    const shellLine = (src.match(/const \{[^}]*\} = shell;/) || [""])[0];
    for (const fn of ["notSaved", "saveFailed"]) {
      if (new RegExp(`\\b${fn}\\(`).test(src)) assert.match(shellLine, new RegExp(`\\b${fn}\\b`), `${f}: ${fn} not destructured`);
    }
  }
});

test("#5: the worst fire-and-forget mirrors now surface", () => {
  const bom = read("src/modules/bom/handlers.js");
  for (const l of ["BOM update", "BOM create", "BOM duplicate", "BOM rename", "BOM label update",
                   "BOM rename: machine cascade", "BOM rename: outward cascade", "BOM rename: pending cascade"])
    assert.ok(bom.includes(`notSaved("${l}", r?.error)`), l);
  const op = read("src/modules/order-pipeline/handlers.js");
  // hardening B: these saves are now awaited (settle() → r.error); they still surface through notSaved.
  assert.ok(op.includes('notSaved("PO update", r.error)'));
  // 2026-12-17 (hunt #2): the write is a compare-and-set (casPendingTake); a non-conflict failure still surfaces here.
  assert.ok(op.includes('notSaved(roundQty(p.pendingQty - can) > 0 ? "PO receive: pending update" : "PO receive: pending delete", r.error)'));
  const inw = read("src/modules/inward/handlers.js");
  // 074: with Supabase the inward pending update/delete mirrors are replaced by ONE
  // fulfil_pending_on_inward() transaction; its failure surfaces the same way.
  assert.ok(inw.includes('notSaved("Inward: pending fulfil",') && inw.includes("await fulfilPendingOnInward(code,"));
});

// ── #4 behaviour: handleCreatePO retries a taken number, never drops the PO ──
const createCalls = [];
let createScript = [];
mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => true, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
const realPos = await import("../src/stores/posStore.js");
mock.module("../src/stores/posStore.js", { namedExports: {
  ...realPos,
  createPO: async (po) => { createCalls.push(po.id); return createScript.shift() || { success: true, po }; },
} });
const { createOrderPipelineHandlers } = await import("../src/modules/order-pipeline/handlers.js");

function harness(existing = [{ id: "PO-7" }]) {
  let pos = existing.slice();
  const toasts = [], audits = [];
  const shell = {
    currentUser: { id: "u" }, flashStockError: () => {}, followUps: [], items: {}, pendingLog: [], pos,
    logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]), saveFailed: () => {},
    notifyMachineComplete: () => {}, receivingRef: { current: new Set() }, reconcileItems: () => {},
    setFollowUps: () => {}, setInwardLog: () => {}, setItems: () => {}, setPendingLog: () => {},
    setPos: (fn) => { pos = typeof fn === "function" ? fn(pos) : fn; },
  };
  return { h: createOrderPipelineHandlers(shell), toasts, audits, list: () => pos };
}
const dup = { success: false, error: 'duplicate key value violates unique constraint "purchase_orders_pkey"', code: "23505" };

test("#4: isUniqueViolation", () => {
  assert.equal(realPos.isUniqueViolation(dup), true);
  assert.equal(realPos.isUniqueViolation({ success: false, error: "x", code: "23505" }), true);
  assert.equal(realPos.isUniqueViolation({ success: false, error: "permission denied", code: "42501" }), false);
  assert.equal(realPos.isUniqueViolation({ success: true }), false);
});

test("#4: a taken PO number is retried with the next one", async () => {
  createCalls.length = 0; createScript = [dup, dup];
  const { h, toasts, audits, list } = harness();
  const r = await h.handleCreatePO({ vendor: "V", amount: 10, lineItems: [] });
  assert.deepEqual(createCalls, ["PO-8", "PO-9", "PO-10"]);
  assert.equal(r.success, true); assert.equal(r.id, "PO-10");
  assert.deepEqual(list().map((p) => p.id), ["PO-10", "PO-7"], "the local row carries the saved number");
  assert.equal(toasts.length, 0);
  assert.equal(audits[0].ref, "PO-10");
});

test("#4: after 3 retries (or any other error) the toast shows and the PO stays on screen", async () => {
  createCalls.length = 0; createScript = [dup, dup, dup, dup];
  let t = harness();
  let r = await t.h.handleCreatePO({ vendor: "V", lineItems: [] });
  assert.equal(createCalls.length, 4, "first try + 3 retries");
  assert.equal(r.success, false); assert.equal(t.toasts.length, 1);
  assert.equal(t.list().length, 2, "never silently dropped");
  assert.equal(t.audits.length, 0);

  createCalls.length = 0; createScript = [{ success: false, error: "network down" }];
  t = harness();
  r = await t.h.handleCreatePO({ vendor: "V", lineItems: [] });
  assert.equal(createCalls.length, 1, "no retry for a non-unique error");
  assert.equal(r.success, false); assert.match(t.toasts[0][0], /PO create \(PO-8\)/);
});
