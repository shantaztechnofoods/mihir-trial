// src/modules/audit-trail/auditMerge.js — pure helpers for the Audit Trail page.
// No React, no Supabase, so tests/aiAnalyticsAudit.test.mjs can run them in node.
import { localIsoDate } from "../../stores/localDate.js";

// A local entry and its DB copy never share ts (the DB stamps its own time) or
// user (the DB stamps the profile name, migration 074). They are the same action
// when type + ref + action match and the times are within ±2 minutes.
export const SAME_ACTION_WINDOW_MS = 2 * 60 * 1000;

const tsMs = (ts) => {
  const n = Date.parse(ts || "");
  return Number.isNaN(n) ? null : n;
};

export function isSameAction(a, b, windowMs = SAME_ACTION_WINDOW_MS) {
  if (!a || !b) return false;
  if ((a.type || "") !== (b.type || "")) return false;
  if ((a.ref || "") !== (b.ref || "")) return false;
  if ((a.action || "") !== (b.action || "")) return false;
  const ta = tsMs(a.ts), tb = tsMs(b.ts);
  if (ta == null || tb == null) return false;
  return Math.abs(ta - tb) <= windowMs;
}

// Supabase mode: show the DB rows, plus every local row that is not in the DB
// (an action that is still syncing, or whose DB insert failed). A local row is
// "in the DB" when a DB row is the same action (type + ref + action, ±2 min) —
// that match is what stops the doubled lines.
// 2026-12-07 — #406 also dropped every local row older than the newest DB row,
// so a failed save vanished as soon as anyone logged a newer action. Restored:
// a local-only row stays visible whatever its age.
// opts.complete=false (more DB pages exist, not loaded yet): a local row older
// than the oldest loaded DB row is not shown — its DB copy may simply be on an
// older page, and showing it would put a stale row below the loaded window.
export function mergeAuditRows(remote, local, opts = {}) {
  const db = Array.isArray(remote) ? remote : [];
  const mine = Array.isArray(local) ? local : [];
  let oldest = null;
  if (opts.complete === false) {
    for (const r of db) {
      const t = tsMs(r.ts);
      if (t != null && (oldest == null || t < oldest)) oldest = t;
    }
  }
  // Index DB rows by type|ref|action so each local row compares with a few rows only.
  const byKey = new Map();
  for (const r of db) {
    const k = `${r.type || ""}|${r.ref || ""}|${r.action || ""}`;
    const list = byKey.get(k);
    if (list) list.push(r); else byKey.set(k, [r]);
  }
  const pending = mine.filter((l) => {
    if (!l) return false;
    if (oldest != null) {
      const t = tsMs(l.ts);
      if (t == null || t < oldest - SAME_ACTION_WINDOW_MS) return false;
    }
    const near = byKey.get(`${l.type || ""}|${l.ref || ""}|${l.action || ""}`);
    return !(near && near.some((r) => isSameAction(l, r)));
  });
  return [...db, ...pending].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
}

// Join a freshly read newest page with older pages already loaded, by id.
export function combinePages(newestPage, olderRows) {
  const byId = new Map();
  for (const r of olderRows || []) byId.set(r.id ?? `${r.ts}|${r.type}|${r.ref}`, r);
  for (const r of newestPage || []) byId.set(r.id ?? `${r.ts}|${r.type}|${r.ref}`, r);
  return [...byId.values()].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
}

// Calendar date of an audit row in India time (the browser's own timezone, as
// every other ERP date — stores/localDate.js). ts.slice(0, 10) is the UTC date:
// an action at 2:00 AM IST on the 6th used to filter as the 5th.
export function auditRowDate(ts) {
  const t = tsMs(ts);
  return t == null ? "" : localIsoDate(new Date(t));
}
