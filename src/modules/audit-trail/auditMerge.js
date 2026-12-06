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

// Supabase mode: show the DB rows, plus only those local rows that are NEWER than
// the newest DB row and are not yet in the DB (an action that is still syncing,
// or whose insert failed). Older local rows are already in the DB (or were
// written by an older session) and showing them again doubled every line.
export function mergeAuditRows(remote, local) {
  const db = Array.isArray(remote) ? remote : [];
  const mine = Array.isArray(local) ? local : [];
  let newest = null;
  for (const r of db) {
    const t = tsMs(r.ts);
    if (t != null && (newest == null || t > newest)) newest = t;
  }
  const pending = mine.filter((l) => {
    const t = tsMs(l.ts);
    if (t == null) return false;
    if (newest != null && t <= newest) return false;
    // Compare only with DB rows near this entry's time (newest rows first).
    return !db.some((r) => isSameAction(l, r));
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
