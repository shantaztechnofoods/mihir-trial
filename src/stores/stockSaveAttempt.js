// SHANTAZ ERP — one retry key per LOGICAL stock save (fix/atomic-retry-key, 2026-12-23; owner
// approval 2026-12-21 18:36 for the weak-points work, migration 116).
//
// The atomic saves (Inward, BOM issue, Pending "Give material") send a client key; the database
// answers the SAME key again with the first answer ("duplicate") and moves nothing. Before this
// file a NEW key was made on every Save press, so when the first answer was lost and the user
// pressed Save again, the stock moved twice. Now the key belongs to the form attempt:
//   * one record per form ("scope": inward:<user>, bom:<user>:<BOM>, fulfil:<user>:<pending id>),
//     kept in localStorage (memory when there is none), so it survives a page reload;
//   * the record holds a fingerprint of what is being saved (item, qty, vendor, notes … — never
//     the per-press id / time / date): the same fingerprint gets the SAME key on every retry and
//     every repeated Save press until the save is confirmed;
//   * a changed fingerprint (other qty, other item …) is a new logical save → a new key;
//   * a confirmed success (also a "duplicate" answer) or a cleared form drops the record, so the
//     next save gets a new key;
//   * a record older than a day is ignored (the same age as the Inward draft).
// The helpers above are pure (no React, no network). saveOnce (below) runs one atomic save with the
// form's key; atomicStockStore.js loads this file on first use and passes in its call. Read and
// written only by stores/atomicStockStore.js and the Inward page's Clear button.

import { getSupabase } from "../supabase/client.js";

export const STOCK_SAVE_ATTEMPT_PREFIX = "erp_stock_save_attempt:";
export const STOCK_SAVE_ATTEMPT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const memory = new Map();
export function __resetStockSaveAttemptMemoryForTest() { memory.clear(); }

const defaultStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

// inward:<user> · bom:<user>:<BOM key> · fulfil:<user>:<pending id>
export const stockSaveScope = (kind, userKey, sub = "") =>
  `${kind}:${userKey == null ? "" : userKey}${sub == null || sub === "" ? "" : `:${sub}`}`;

// Stable text of what is saved. Keys sorted; the per-press fields (the key itself, the temporary
// issue id, the date) left out, so pressing Save again builds the same fingerprint.
// Also left out: the live stock snapshot BOMDrawer puts on each issued line (`inv` = the whole item
// with its stock, `available`, `status` = green/orange/red from that stock). After a lost answer the
// handler reloads the stock, so the next press carries a NEW snapshot of the SAME issue; keeping it in
// would make a new key and move the stock twice. What moves (p_moves, issueQty, pendingQty) stays in.
const VOLATILE = new Set(["p_client_ref", "issue_id", "event_date", "inv", "available", "status"]);
export function stockSaveFingerprint(v) {
  if (Array.isArray(v)) return `[${v.map(stockSaveFingerprint).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).filter((k) => !VOLATILE.has(k) && v[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${stockSaveFingerprint(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v === undefined ? null : v);
}

function read(scope, storage, now) {
  let rec = null;
  try { rec = storage ? JSON.parse(storage.getItem(STOCK_SAVE_ATTEMPT_PREFIX + scope) || "null") : null; } catch { rec = null; }
  if (!rec) rec = memory.get(scope) || null;
  if (!rec || typeof rec.key !== "string" || !(now - Number(rec.at) <= STOCK_SAVE_ATTEMPT_MAX_AGE_MS)) return null;
  return rec;
}

// The key for this save: the remembered one when the fingerprint matches, else a new one (remembered).
export function stockSaveKeyFor(scope, fingerprint, makeKey, { storage = defaultStorage(), now = Date.now() } = {}) {
  const fp = typeof fingerprint === "string" ? fingerprint : stockSaveFingerprint(fingerprint);
  const prior = read(scope, storage, now);
  if (prior && prior.fp === fp) return prior.key;
  const rec = { v: 1, key: makeKey(), fp, at: now };
  memory.set(scope, rec);
  try { storage && storage.setItem(STOCK_SAVE_ATTEMPT_PREFIX + scope, JSON.stringify(rec)); } catch { /* memory keeps it */ }
  return rec.key;
}

// Form cleared: the next save is a new one.
export function clearStockSaveAttempt(scope, { storage = defaultStorage() } = {}) {
  memory.delete(scope);
  try { storage && storage.removeItem(STOCK_SAVE_ATTEMPT_PREFIX + scope); } catch { /* ignore */ }
}

// Save confirmed (saved, or the database replayed the first answer): drop the record, but only if
// it is still this key (a newer attempt of the same form is kept).
export function confirmStockSave(scope, key, { storage = defaultStorage(), now = Date.now() } = {}) {
  const prior = read(scope, storage, now);
  if (!prior || prior.key === key) clearStockSaveAttempt(scope, { storage });
}

// The signed-in user's id (the database ties a key to the user who made it; a shared phone must
// never send another user's key). Read from the local session — no network.
export async function sessionUserId(client = getSupabase) {
  try { const c = client(); const { data } = await c.auth.getSession(); return (data && data.session && data.session.user && data.session.user.id) || ""; }
  catch { return ""; }
}

// One atomic save with the form's key (see the top of this file). call = atomicStockStore's
// callAtomic. A confirmed answer (saved or duplicate) drops the record; a refusal keeps it (nothing
// was saved and the database rolled the key back too); local mode / no 116 ({ missing }) leaves
// nothing behind.
// stable (fix/stock-retry-keys-1224, 2026-12-24): when the screen passes it, the fingerprint is built
// from it instead of from args. The BOM drawer passes its attempt (attempt id + BOM, serial, target and
// the user's chosen lines — never the issue / pending qty worked out from live stock), so a stock
// reload between two presses of the SAME attempt keeps the SAME key. The Inward page passes its
// form-fill attempt id with the args, so a new entry with the same values is a new key even when an
// older attempt's answer was lost. Without stable: exactly the old fingerprint of args.
export async function saveOnce({ call, newKey, client = getSupabase, fn, kind, sub, args, opts = {}, stable = null }) {
  const scope = stockSaveScope(kind, await sessionUserId(client), sub);
  const store = opts.storage === undefined ? {} : { storage: opts.storage };
  const key = stockSaveKeyFor(scope, stockSaveFingerprint(stable == null ? args : stable), () => newKey(kind), store);
  const r = await call(fn, { p_client_ref: key, ...args }, opts);
  if (r.missing) clearStockSaveAttempt(scope, store);
  else if (r.success) confirmStockSave(scope, key, store);
  if (r.success && r.duplicate) await freshStockForReplay(r, client);
  return r;
}

// A replayed answer carries the stock as it was right after the FIRST save; other moves may have
// happened since. The screens show after_stock as the new stock, so it is replaced with the stock
// the database holds now (one read; nothing is written). If the read fails the replayed value stays.
async function freshStockForReplay(r, client) {
  const codes = [...new Set([r.item_code, ...(Array.isArray(r.moves) ? r.moves.map((m) => m && m.code) : [])].filter(Boolean))];
  if (!codes.length) return;
  try {
    const { data, error } = await client().from("items").select("code,stock,is_active").in("code", codes);
    if (error || !Array.isArray(data)) return;
    const now = new Map();
    for (const it of data) if (!now.has(it.code) || it.is_active !== false) now.set(it.code, Number(it.stock));
    if (now.has(r.item_code)) r.after_stock = now.get(r.item_code);
    if (Array.isArray(r.moves)) r.moves = r.moves.map((m) => (m && now.has(m.code) ? { ...m, after_stock: now.get(m.code) } : m));
  } catch { /* keep the replayed value */ }
}

// Inward page "Clear": the next Submit is a new save → a new key.
export async function clearInwardSaveKey(client = getSupabase) { clearStockSaveAttempt(stockSaveScope("inward", await sessionUserId(client))); }
