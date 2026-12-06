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
    } else {
      if (typeof console !== "undefined") {
        console.info("[audit→supabase] insert OK", { status, data });
      }
    }
  }).catch((err) => {
    if (typeof console !== "undefined") {
      console.error("[audit→supabase] insert threw", err);
    }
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

function persistAndNotify(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {}
  listeners.forEach((cb) => { try { cb(list); } catch {} });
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
