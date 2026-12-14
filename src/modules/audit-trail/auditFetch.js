// SHANTAZ ERP — audit-trail module: read the audit history from Supabase.
// Moved verbatim from src/auth/auditStore.js (modules/fold-audit-trail, 2026-11-27): only the
// Audit Trail page reads it. The write path (appendAudit*, getAuditLog, subscribeAudit) stays
// in src/auth/auditStore.js — every module writes audit entries.
import { isSupabaseEnabled } from "../../config/env.js";
import { getSupabase } from "../../supabase/client.js";

export const AUDIT_PAGE_SIZE = 1000;

// Fetch ONE page of audit history from Supabase (when enabled), newest first.
// Returns null on failure / local mode; the caller then keeps the local log.
// 2026-12-06 — server-side paging: `offset` + `limit` map to .range(), so the
// page's "Load older" button reads the next 1000 rows instead of the list being
// silently cut at 1000. Ordered by ts then id so pages never overlap or skip.
export async function fetchAuditFromSupabase({ limit = AUDIT_PAGE_SIZE, offset = 0 } = {}) {
  if (!isSupabaseEnabled()) return null;
  const c = getSupabase();
  if (!c) return null;
  const from = Math.max(0, Number(offset) || 0);
  const { data, error } = await c
    .from("audit_log")
    .select("*")
    .order("ts", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + limit - 1);
  if (error) {
    if (typeof console !== "undefined") {
      // eslint-disable-next-line no-console
      console.warn("[audit] Supabase read failed:", error.message);
    }
    return null;
  }
  // Map snake_case → camelCase
  return (data || []).map((r) => ({
    id:       r.id,
    ts:       r.ts,
    date:     r.ts ? new Date(r.ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "",
    user:     r.user_name || "System",
    userId:   r.user_id   || "",
    role:     r.user_role || "",
    type:     r.type,
    module:   r.module,
    action:   r.action,
    ref:      r.ref       || "",
    vendor:   r.vendor    || "",
    itemCode: r.item_code || "",
    itemName: r.item_name || "",
    serialNo: r.serial_no || "",
    qty:      r.qty       || 0,
    amount:   r.amount    || 0,
    oldValue: r.old_value,
    newValue: r.new_value,
    details:  r.details,
  }));
}

// Hardening 2026-12-14 — the same read, but a THROWN error (a network drop inside
// supabase-js, a bad row) counts as a failed read (null), like an error reply does.
// Before, a throw left "Load older" stuck on loading forever with no message.
export async function fetchAuditPageSafe(opts) {
  try {
    return await fetchAuditFromSupabase(opts);
  } catch (e) {
    if (typeof console !== "undefined") {
      // eslint-disable-next-line no-console
      console.warn("[audit] Supabase read threw:", (e && e.message) || e);
    }
    return null;
  }
}
