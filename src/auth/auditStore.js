// Central audit log store — both App.jsx (business actions) and AuthContext (auth events)
// write through here. Persists to localStorage immediately and, when Supabase is enabled,
// also writes to public.audit_log (fire-and-forget — local path is the source of truth
// for the UI; Supabase is the durable multi-user record).

import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";

const KEY = "erp_audit";
const listeners = new Set();

// Map our camelCase entry to the snake_case audit_log schema
function toSupabaseRow(full) {
  const isUuid = (v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  return {
    user_id:   isUuid(full.userId) ? full.userId : null, // public.audit_log.user_id is uuid; older local ids won't match
    user_name: full.user || "System",
    user_role: full.role || null,
    type:      full.type   || "",
    module:    full.module || "",
    action:    full.action || "",
    ref:       full.ref       || null,
    vendor:    full.vendor    || null,
    item_code: full.itemCode  || null,
    item_name: full.itemName  || null,
    serial_no: full.serialNo  || null,
    qty:       (typeof full.qty    === "number" && full.qty)    ? full.qty    : null,
    amount:    (typeof full.amount === "number" && full.amount) ? full.amount : null,
    old_value: full.oldValue ?? null,
    new_value: full.newValue ?? null,
    details:   full.details  ?? null,
  };
}

// Fire-and-forget Supabase write. Never throws; never blocks local flow.
// Verbose logging at every branch — find the exact link where audit insert breaks.
function tryWriteToSupabase(full) {
  if (typeof console !== "undefined") {
    // eslint-disable-next-line no-console
    console.info("[audit→supabase] attempt", { type: full.type, action: full.action, userId: full.userId, isUuid: /^[0-9a-f]{8}-/.test(full.userId || "") });
  }
  if (!isSupabaseEnabled()) {
    if (typeof console !== "undefined") {
      console.warn("[audit→supabase] SKIPPED — isSupabaseEnabled() returned false");
    }
    return;
  }
  const c = getSupabase();
  if (!c) {
    if (typeof console !== "undefined") {
      console.warn("[audit→supabase] SKIPPED — getSupabase() returned null");
    }
    return;
  }
  const row = toSupabaseRow(full);
  if (typeof console !== "undefined") {
    console.info("[audit→supabase] inserting row", row);
  }
  c.from("audit_log").insert(row).then(({ data, error, status, statusText }) => {
    if (error) {
      if (typeof console !== "undefined") {
        console.error("[audit→supabase] INSERT FAILED", {
          message: error.message,
          code: error.code,
          details: error.details,
          hint: error.hint,
          status, statusText,
        });
      }
      // 2026-12-07 (data-safety C-4) — tell the operator (red "Not saved" toast via App).
      reportAuditFail(full, error.message || "audit row was refused");
    } else {
      if (typeof console !== "undefined") {
        console.info("[audit→supabase] insert OK", { status, data });
      }
      markAuditSynced(full.id);
    }
  }).catch((err) => {
    if (typeof console !== "undefined") {
      console.error("[audit→supabase] insert threw", err);
    }
    reportAuditFail(full, (err && err.message) || String(err));
  });
}

function fmtDate(d) {
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function getAuditLog() {
  try {
    const s = localStorage.getItem(KEY);
    // A corrupted/hand-edited value (e.g. "{}") used to reach `.filter` in
    // the Audit Trail and white-screen it. Only an array is a log.
    if (s) { const v = JSON.parse(s); if (Array.isArray(v)) return v; }
  } catch {}
  return [];
}

// 2026-12-07 (data-safety C-4) — an audit row the database did not save, or a
// local copy the browser could not store, is no longer silent: App registers a
// listener that shows the existing red "Not saved" toast. Never throws.
let auditFailListener = null;
export function setAuditFailListener(cb) {
  auditFailListener = typeof cb === "function" ? cb : null;
  return () => { if (auditFailListener === cb) auditFailListener = null; };
}
function reportAuditFail(full, message) {
  if (!auditFailListener) return;
  try { auditFailListener({ entry: full || null, message: String(message || "unknown error") }); } catch { /* ignore */ }
}
export const AUDIT_QUOTA_MSG = "The audit history on this device is full — new audit rows are not kept on this device. Tell the admin.";

// 2026-12-07 (data-safety C-4) — with Supabase the database is the record, so the
// local copy keeps only the newest AUDIT_LOCAL_CAP rows. A row whose database save
// has not been confirmed (syncPending) is never dropped. Local mode: localStorage IS
// the record — no cap.
export const AUDIT_LOCAL_CAP = 2000;
export function capAuditList(list, cap = AUDIT_LOCAL_CAP) {
  if (!Array.isArray(list) || list.length <= cap) return list;
  return [...list.slice(0, cap), ...list.slice(cap).filter((a) => a && a.syncPending)];
}

function persistLocal(list) {
  if (isSupabaseEnabled()) list = capAuditList(list);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {
    // Was a silent `catch {}`: at the ~5 MB quota new entries vanished from the
    // local list with no message.
    if (typeof console !== "undefined") console.error("[audit] local save failed", e);
    reportAuditFail(list[0], AUDIT_QUOTA_MSG);
  }
  return list;
}

function persistAndNotify(list) {
  list = persistLocal(list);
  listeners.forEach((cb) => { try { cb(list); } catch {} });
}

// The database confirmed the row: clear its syncPending flag so the cap may drop it later.
function markAuditSynced(id) {
  const cur = getAuditLog();
  if (!cur.some((a) => a && a.id === id && a.syncPending)) return;
  // Storage only: the flag is bookkeeping, the screens need no re-render for it.
  persistLocal(cur.map((a) => {
    if (!a || a.id !== id) return a;
    const { syncPending: _drop, ...rest } = a;
    return rest;
  }));
}

// opts.mirror=false: local entry only (used when the DB already wrote the
// authoritative audit row inside a transaction, e.g. admin_cleanup_machines).
export function appendAudit(entry, opts = {}) {
  const now = new Date();
  const full = {
    id:        Date.now() + Math.random(),
    ts:        now.toISOString(),
    date:      fmtDate(now),
    user:      "",
    userId:    "",
    role:      "",
    type:      "",
    module:    "",
    action:    "",
    ref:       "",
    vendor:    "",
    itemCode:  "",
    itemName:  "",
    serialNo:  "",
    qty:       0,
    amount:    0,
    oldValue:  null,
    newValue:  null,
    details:   null,
    ...entry,
  };
  // 2026-12-07 (data-safety C-4) — not yet confirmed by the database: the local cap keeps it.
  const mirrored = opts.mirror !== false && isSupabaseEnabled();
  if (mirrored) full.syncPending = true;
  const next = [full, ...getAuditLog()];
  persistAndNotify(next);
  if (opts.mirror !== false) tryWriteToSupabase(full);
  return full;
}

export function subscribeAudit(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Capture current user context for auth-context-driven audit entries
let _currentUserCtx = null;
export function setAuditUserCtx(user, roleLabel) {
  _currentUserCtx = user ? { id: user.id, fullName: user.fullName, username: user.username, role: roleLabel || user.role } : null;
}
export function getAuditUserCtx() { return _currentUserCtx; }

export function appendAuditWithUser(entry, opts) {
  const ctx = getAuditUserCtx();
  return appendAudit({
    user:   ctx?.fullName || entry.user || "System",
    userId: ctx?.id       || entry.userId || "",
    role:   ctx?.role     || entry.role   || "",
    ...entry,
  }, opts);
}

// 2026-12-05 — recent audit rows of one type from public.audit_log, so a marker
// written on another device (e.g. stock_entry_undone) is seen here too.
// Local mode: the local audit list. Never throws; [] on any failure.
export async function fetchRecentAuditByType(type, sinceIso) {
  if (!isSupabaseEnabled()) return getAuditLog().filter((a) => a && a.type === type && (!sinceIso || String(a.ts || "") >= sinceIso));
  const c = getSupabase(); if (!c) return [];
  try {
    // public.audit_log has no created_at column — its timestamp column is ts.
    let q = c.from("audit_log").select("type, ref, user_name, ts, details").eq("type", type);
    if (sinceIso) q = q.gte("ts", sinceIso);
    const { data, error } = await q.order("ts", { ascending: false }).limit(500);
    if (error) { console.warn("[audit:fetchByType] failed", error.message); return []; }
    return Array.isArray(data) ? data : [];
  } catch (e) { console.warn("[audit:fetchByType] threw", e); return []; }
}

// 2026-12-07 (data-safety C-1) — same read as fetchRecentAuditByType, but it SAYS when the
// read failed ({ ok: false, error }) instead of returning [] — a guard that must decide
// "already done on another device?" may not treat a failed read as "no marker".
export async function fetchRecentAuditByTypeChecked(type, sinceIso) {
  if (!isSupabaseEnabled()) return { ok: true, rows: getAuditLog().filter((a) => a && a.type === type && (!sinceIso || String(a.ts || "") >= sinceIso)) };
  const c = getSupabase(); if (!c) return { ok: false, error: "no database connection" };
  try {
    let q = c.from("audit_log").select("type, ref, user_name, ts, details").eq("type", type);
    if (sinceIso) q = q.gte("ts", sinceIso);
    const { data, error } = await q.order("ts", { ascending: false }).limit(500);
    if (error) { console.warn("[audit:fetchByTypeChecked] failed", error.message); return { ok: false, error: error.message }; }
    return { ok: true, rows: Array.isArray(data) ? data : [] };
  } catch (e) { console.warn("[audit:fetchByTypeChecked] threw", e); return { ok: false, error: (e && e.message) || String(e) }; }
}
