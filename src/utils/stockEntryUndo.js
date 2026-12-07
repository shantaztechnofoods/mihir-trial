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

// 2026-12-06 — the undo marker must survive a reload. The exact id key is the
// rule: a new entry is undoable only after its temp id (Date.now()) has been
// swapped for the DB id, and the undo event records that stored id with
// details.idFinal = true. Such events match ONLY by id, so two identical
// inwards made close together stay apart (one undone, one not).
// Fallback for OLDER undo events (no idFinal — they may carry a temp id the
// reloaded row no longer has): natural key kind + item code + qty + creation
// time, within NATURAL_MATCH_MS.
export const NATURAL_MATCH_MS = 2 * 60 * 1000;

function timeLikeMs(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (Number.isFinite(n)) return n > 1e12 && n < 1e14 ? n : null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

// The natural key of one undo audit event, or null when it has no usable time.
export function naturalKeyFromAudit(a) {
  if (!a || a.type !== UNDO_AUDIT_TYPE) return null;
  const d = a.details || {};
  if (d.idFinal) return null;                 // recorded the stored id — exact match only
  const kind = d.kind || String(a.ref || "").split(":")[0];
  const timeMs = timeLikeMs(d.entryCreatedAt) ?? timeLikeMs(d.entryId) ?? timeLikeMs(String(a.ref || "").split(":")[1]);
  const qty = Math.abs(Number(d.qty ?? d.delta ?? a.qty) || 0);
  if (!kind || timeMs == null || !(qty > 0)) return null;
  return { kind, code: d.code || a.itemCode || a.item_code || "", qty, timeMs };
}

function naturalMatch(kind, entry, undoneMap) {
  const list = undoneMap && undoneMap.naturals;
  if (!Array.isArray(list) || !list.length || !entry) return null;
  const t = entryTimeMs(entry);
  if (t == null) return null;
  let mv; try { mv = undoMovementFor(kind, entry); } catch { return null; }
  const qty = Math.abs(Number(mv.delta) || 0);
  for (const n of list) {
    if (n.kind !== kind || n.qty !== qty) continue;
    if (n.code && mv.code && n.code !== mv.code) continue;
    // 2026-12-07 — an entry made at or after the undo cannot be the entry that
    // was undone (e.g. the correct re-entry right after undoing a wrong one).
    if (n.undoneAtMs != null && t >= n.undoneAtMs) continue;
    if (Math.abs(n.timeMs - t) <= NATURAL_MATCH_MS) return n;
  }
  return null;
}

export function isEntryUndone(kind, entry, undoneMap) {
  if (!entry) return false;
  if (entry.undoneAt) return true;
  if (undoneMap && undoneMap.has && undoneMap.has(undoKey(kind, entry))) return true;
  return !!naturalMatch(kind, entry, undoneMap);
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
  if (entry.savePending) return { ok: false, reason: "This entry is still saving — try again in a moment." };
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
// The map also carries `naturals` (see naturalKeyFromAudit) for reload-safe matching.
export function undoneMapFromAudit(list) {
  const map = new Map();
  map.naturals = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || a.type !== UNDO_AUDIT_TYPE || !a.ref) continue;
    if (map.has(a.ref)) continue;
    const d = a.details || {};
    const info = { undoneAt: d.undoneAt || a.ts || a.created_at || "", undoneBy: d.undoneBy || a.user || a.user_name || "", reason: d.reason || "" };
    map.set(a.ref, info);
    const nk = naturalKeyFromAudit(a);
    if (nk) { const u = Date.parse(info.undoneAt); map.naturals.push({ ...nk, undoneAtMs: Number.isFinite(u) ? u : null, info }); }
  }
  return map;
}

// After createInward returns, swap the temporary id for the DB row's id and
// created_at (keeps any local undo marker). saved = null just clears savePending.
export function applySavedInwardRow(list, tempId, saved) {
  if (!Array.isArray(list)) return list;
  let hit = false;
  const out = list.map((e) => {
    if (!e || String(e.id) !== String(tempId)) return e;
    hit = true;
    const { savePending, ...rest } = e;
    if (!saved || saved.id == null) return rest;
    return { ...rest, id: saved.id, createdAt: saved.createdAt || rest.createdAt || "" };
  });
  return hit ? out : list;
}

export function undoneInfo(kind, entry, undoneMap) {
  if (entry && entry.undoneAt) return { undoneAt: entry.undoneAt, undoneBy: entry.undoneBy || "", reason: entry.undoReason || "" };
  const exact = undoneMap && undoneMap.get && undoneMap.get(undoKey(kind, entry));
  if (exact) return exact;
  const n = naturalMatch(kind, entry, undoneMap);
  return n ? n.info : null;
}
