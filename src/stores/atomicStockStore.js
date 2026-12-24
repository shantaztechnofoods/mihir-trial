// SHANTAZ ERP — atomic stock saves with a retry key (migration 116, weak point 1, 2026-12-21).
//
// Inward, BOM issue and Pending fulfil used to move the stock in one request and write
// their register row in a second one; a dropped network between the two left stock
// moved with no record, and a "Save" pressed again moved it twice. Each function here
// calls ONE database function that does both in one transaction and takes a client key:
// the same key again returns the first answer ("duplicate") and moves nothing.
//
// Every function answers one of:
//   { missing: true }                         the database has no migration 116 yet → the
//                                             caller uses its old path, unchanged
//   { success: true, ...data }                saved (or the first save, replayed)
//   { success: false, error, code, conflict } refused — NOTHING was saved
//   { success: false, error, unknown: true }  no answer after the retries: the save may or
//                                             may not have landed (the caller reloads stock)
// A lost answer is retried with the SAME key (3 tries), so it can never save twice.
// Local mode (no Supabase) never reaches these functions: the callers keep their
// localStorage path.
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { isMissingRpcError } from "./pendingItemsStore.js";

export const ATOMIC_RETRY_DELAYS_MS = [400, 1200];
// SQLSTATE PT409 (HTTP 409) — another device already gave against the line.
export const ATOMIC_CONFLICT_CODE = "PT409";

// A fresh key. The screens do not call this per press: the *Once calls below keep one key per logical
// save (stockSaveAttempt.js) and makes a new one only for a new save.
export function newStockSaveKey(kind = "save") {
  const k = String(kind || "save").replace(/[^a-z0-9-]/gi, "").slice(0, 12) || "save";
  try { if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return `${k}-${globalThis.crypto.randomUUID()}`; } catch { /* fall through */ }
  return `${k}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// An answer the database really gave (HTTP 1xx-4xx: a refusal such as not enough stock,
// no permission, already given) is final: retrying gives the same refusal. A thrown
// fetch (status 0) or a 5xx (gateway / timeout) may be a lost answer and is retried
// with the same key — safe, because the key makes a second try a replay.
export function isFinalRpcError(error, status) {
  if (!error) return false;
  const st = Number(status) || 0;
  return st > 0 && st < 500;
}

let missingCache = null;   // set once the database says the functions are not installed
export function __resetAtomicMissingForTest() { missingCache = null; }

async function callAtomic(fn, args, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), delays = ATOMIC_RETRY_DELAYS_MS } = {}) {
  if (!isSupabaseEnabled()) return { missing: true, local: true };
  if (missingCache && missingCache.has(fn)) return { missing: true };
  // No client: the old path runs and reports its own error, exactly as before 116.
  const c = getSupabase(); if (!c || typeof c.rpc !== "function") return { missing: true, noClient: true };
  const tries = delays.length + 1;
  let last = { success: false, error: "not attempted", unknown: true };
  for (let i = 0; i < tries; i++) {
    let data = null, error = null, status = 0;
    try { ({ data, error, status } = await c.rpc(fn, args)); }
    catch (e) { error = { message: (e && e.message) || String(e), code: "" }; status = 0; }
    if (!error) {
      console.info(`[atomic:${fn}] ok`, { attempt: i + 1, duplicate: !!(data && data.duplicate) });
      return { success: true, ...(data || {}), attempts: i + 1 };
    }
    if (isMissingRpcError(error, fn)) {
      console.warn(`[atomic:${fn}] migration 116 not applied yet — using the old path`);
      missingCache = missingCache || new Set(); missingCache.add(fn);
      return { missing: true };
    }
    if (isFinalRpcError(error, status)) {
      console.error(`[atomic:${fn}] refused`, { code: error.code, message: error.message });
      return { success: false, error: error.message || "refused", code: String(error.code || ""),
               conflict: String(error.code || "") === ATOMIC_CONFLICT_CODE, attempts: i + 1 };
    }
    console.warn(`[atomic:${fn}] no answer (try ${i + 1} of ${tries}) — retrying with the same key`, error.message);
    last = { success: false, error: error.message || "no answer from the database", unknown: true, attempts: i + 1 };
    if (i < tries - 1) await sleep(delays[i] || 0);
  }
  return last;
}

// The arguments of each database function, without the key (shared by the plain call and the
// "once" call below).
const inwardArgs = ({ itemCode, qty, row }) => ({ p_item_code: itemCode, p_qty: Number(qty), p_row: row || {} });
const bomArgs = ({ moves, outward, pending = [] }) => ({
  p_moves: (moves || []).map((m) => ({ code: m.code, qty: Number(m.qty) })),
  p_outward: outward || {},
  p_pending: pending || [],
});
const fulfilArgs = ({ pendingId, qty, expectedPendingQty = null, label = null }) => ({
  p_pending_id: Number(pendingId), p_qty: Number(qty),
  p_expected_pending_qty: expectedPendingQty == null ? null : Number(expectedPendingQty),
  p_label: label || null,
});

// Inward page: +qty to stock AND the inward_log row. row = inwardStore toRow(entry).
export function inwardSaveAtomic(clientRef, payload, opts) {
  return callAtomic("inward_save_atomic", { p_client_ref: clientRef, ...inwardArgs(payload) }, opts);
}

// BOM issue: every line out of stock AND the outward_log row AND the Pending Stock
// shortfall rows. moves = [{ code, qty > 0 }]; outward = outwardStore toRow(entry);
// pending = pendingStore toRow(row)[].
export function bomIssueAtomic(clientRef, payload, opts) {
  return callAtomic("bom_issue_atomic", { p_client_ref: clientRef, ...bomArgs(payload) }, opts);
}

// Give Material on one Pending Stock line: stock out AND the pending row reduced /
// removed. expectedPendingQty = the qty this screen read (compare-and-set).
export function pendingFulfilAtomic(clientRef, payload, opts) {
  return callAtomic("pending_fulfil_atomic", { p_client_ref: clientRef, ...fulfilArgs(payload) }, opts);
}

// ── One key per LOGICAL save (fix/atomic-retry-key, 2026-12-23) ─────────────────────────────
// The screens call these. The key is NOT made per press any more: stockSaveAttempt.js keeps one
// key per form and fingerprint of what is saved, in localStorage, so a Save pressed again after a
// lost answer — or after a page reload — sends the SAME key and the database replays the first
// answer ({ duplicate: true }) instead of moving the stock a second time. A changed qty / item is a
// new fingerprint → a new key; a confirmed answer drops the record, so the next save is new.
// stockSaveAttempt.js is loaded on first use (its own small chunk; the Inward page's Clear loads it
// too), so neither the App chunk nor this one grows (speed guard, owner 2026-12-17 16:32).
const once = (fn, kind, sub, args, opts, stable = null) => import("./stockSaveAttempt.js")
  .then((m) => m.saveOnce({ call: callAtomic, newKey: newStockSaveKey, fn, kind, sub, args, opts, stable }));
// fix/stock-retry-keys-1224 (2026-12-24): payload.attempt (optional) ties the key to ONE attempt —
// Inward: the form-fill attempt id (+ what is saved); BOM issue: the drawer's attempt, which replaces
// the stock-derived qty in the fingerprint. No attempt → the old fingerprint (unchanged).
const inwardStable = (payload, args) => (payload && payload.attempt ? { attempt: payload.attempt, args } : null);
const bomStable = (payload) => (payload && payload.attempt ? { attempt: payload.attempt } : null);
export const inwardSaveOnce = (payload, opts) => { const args = inwardArgs(payload); return once("inward_save_atomic", "inward", "", args, opts, inwardStable(payload, args)); };
export const bomIssueOnce = (payload, opts) => once("bom_issue_atomic", "bom", (payload && payload.outward && payload.outward.ref) || "", bomArgs(payload), opts, bomStable(payload));
export const pendingFulfilOnce = (payload, opts) => once("pending_fulfil_atomic", "fulfil", (payload && payload.pendingId) ?? "", fulfilArgs(payload), opts);
