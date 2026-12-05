// Admin "Undo" of a wrong Inward or Manual Outward entry (owner approved 5 Dec 2026).
//
// Pure rules only — no React, no Supabase. The handler lives in
// src/modules/inward/handlers.js (handleUndoStockEntry); the pages only show
// the Undo action when canUndoEntry() says yes.
//
// Where the "undone" marker lives: inward_log / outward_log have no UPDATE
// policy (migration 006, "historical record"), so the row itself cannot be
// changed in Supabase without an RLS change. The durable marker is the
// append-only audit event `stock_entry_undone` (ref = "inward:<id>" or
// "outward:<id>"); undoneMapFromAudit() rebuilds it on any device. Locally the
// entry also gets undoneAt / undoneBy / undoReason.
import { localIsoDate } from "../stores/localDate.js";

export const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
export const UNDO_AUDIT_TYPE = "stock_entry_undone";

export function isAdminUser(user) {
  return !!user && (user.role === "super_admin" || user.role === "Admin");
}

export function undoKey(kind, entry) {
  return `${kind}:${entry && entry.id}`;
}

// Exact creation time in ms, or null when only a calendar date is known.
// Local rows use id = Date.now(); Supabase rows carry created_at.
export function entryTimeMs(entry) {
  if (!entry) return null;
  if (entry.createdAt) { const t = Date.parse(entry.createdAt); if (Number.isFinite(t)) return t; }
  const id = Number(entry.id);
  if (Number.isFinite(id) && id > 1e12 && id < 1e14) return id;   // Date.now()-style id
  return null;
}

function entryDayIso(entry) {
  const s = entry && entry.date;
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : localIsoDate(d);
}

// Inside the last 24 hours. With only a date (no time), the entry counts when its
// local (IST) calendar day is not older than the day 24 hours ago.
export function isWithinUndoWindow(entry, now = Date.now()) {
  const t = entryTimeMs(entry);
  if (t != null) return now - t <= UNDO_WINDOW_MS && t - now <= 5 * 60 * 1000;
  const day = entryDayIso(entry);
  if (!day) return false;
  return day >= localIsoDate(new Date(now - UNDO_WINDOW_MS)) && day <= localIsoDate(new Date(now));
}

export function isEntryUndone(kind, entry, undoneMap) {
  if (!entry) return false;
  if (entry.undoneAt) return true;
  return !!(undoneMap && undoneMap.has && undoneMap.has(undoKey(kind, entry)));
}

// Manual Outward only: not a BOM issue and not tied to a machine (serial / issue / rack).
export function isPlainManualOutward(entry) {
  if (!entry || entry.type !== "manual") return false;
  if (entry.serialNo || entry.issueId || entry.machineId || entry.rackCrate) return false;
  if (entry.ref && entry.ref !== "MANUAL") return false;
  const items = Array.isArray(entry.items) ? entry.items : [];
  return items.length === 1 && Number(items[0].issueQty) > 0;
}

// { ok, reason } — reason is the plain English why-not (used by tests and tooltips).
export function canUndoEntry(kind, entry, { isAdmin = false, canAdjust = false, undoneMap = null, now = Date.now() } = {}) {
  if (!isAdmin || !canAdjust) return { ok: false, reason: "Only an admin can undo an entry." };
  if (!entry) return { ok: false, reason: "Entry not found." };
  if (isEntryUndone(kind, entry, undoneMap)) return { ok: false, reason: "This entry is already undone." };
  if (kind === "inward") {
    if (entry.fromPO) return { ok: false, reason: "This entry came from a PO receive — use Reverse Receive in Order Pipeline." };
    if (!(Number(entry.qty) > 0)) return { ok: false, reason: "This entry has no quantity to undo." };
  } else if (kind === "outward") {
    if (!isPlainManualOutward(entry)) return { ok: false, reason: "BOM and machine issues are undone from the machine flows, not here." };
  } else {
    return { ok: false, reason: "Unknown entry type." };
  }
  if (!isWithinUndoWindow(entry, now)) return { ok: false, reason: "Only entries from the last 24 hours can be undone." };
  return { ok: true, reason: "" };
}

// Undoing an inward takes the qty back out — refuse if that would go below zero
// (the stock was already used).
export function checkInwardUndoStock(currentStock, qty) {
  const s = Number(currentStock) || 0;
  const q = Number(qty) || 0;
  if (q <= 0) return { ok: false, error: "Nothing to undo." };
  if (s < q) return { ok: false, error: `Cannot undo: only ${s} in stock but this inward added ${q}. Part of it was already used — correct the stock instead.` };
  return { ok: true, error: "" };
}

// What the undo moves: { code, name, unit, delta } (inward → −qty, outward → +qty).
export function undoMovementFor(kind, entry) {
  if (kind === "inward") return { code: entry.code, name: entry.item || entry.code, unit: entry.unit || "", delta: -(Number(entry.qty) || 0) };
  const it = (entry.items || [])[0] || {};
  return { code: it.code, name: it.name || it.code, unit: it.unit || "", delta: Number(it.issueQty) || 0 };
}

// Rebuild the undone markers from audit entries (local list or Supabase rows).
export function undoneMapFromAudit(list) {
  const map = new Map();
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || a.type !== UNDO_AUDIT_TYPE || !a.ref) continue;
    if (map.has(a.ref)) continue;
    const d = a.details || {};
    map.set(a.ref, { undoneAt: d.undoneAt || a.ts || a.created_at || "", undoneBy: d.undoneBy || a.user || a.user_name || "", reason: d.reason || "" });
  }
  return map;
}

export function undoneInfo(kind, entry, undoneMap) {
  if (entry && entry.undoneAt) return { undoneAt: entry.undoneAt, undoneBy: entry.undoneBy || "", reason: entry.undoReason || "" };
  return (undoneMap && undoneMap.get && undoneMap.get(undoKey(kind, entry))) || null;
}
