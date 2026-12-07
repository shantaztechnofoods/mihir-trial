// Inward Log display + export helpers (pure, no React) — 2026-12-06.
// One date format on screen ("6 Dec 2026"); ISO yyyy-mm-dd in the Excel export
// so the column sorts correctly. Export carries a Status column for undone rows.
import { fmtDate } from "../../shared/format.js";
import { localIsoDate } from "../../stores/localDate.js";
import { entryTimeMs, undoneInfo } from "../../utils/stockEntryUndo.js";

// yyyy-mm-dd for an inward row: the stored date ("2026-12-06" from the DB or
// "6 Dec 2026" from a local row), else its creation time. "" when unknown.
export function inwardIsoDate(entry) {
  const s = entry && entry.date;
  if (s) {
    if (/^\d{4}-\d{2}-\d{2}/.test(String(s))) return String(s).slice(0, 10);
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return localIsoDate(d);
  }
  const t = entryTimeMs(entry);
  return t != null ? localIsoDate(new Date(t)) : "";
}

// The one display format for the Date column.
export function inwardDisplayDate(entry) {
  const iso = inwardIsoDate(entry);
  if (!iso) return (entry && entry.date) || "";
  const [y, m, d] = iso.split("-").map(Number);
  return fmtDate(new Date(y, m - 1, d));
}

export function inwardStatusText(entry, undoneMap) {
  const info = undoneInfo("inward", entry, undoneMap);
  if (!info) return "";
  return `Undone by ${info.undoneBy || "admin"}${info.reason ? ` · ${info.reason}` : ""}`;
}

// 2026-12-07 — rows added locally by a PO receive carry the DB id but no
// createdAt (order-pipeline adds them before any refetch), so they sorted by
// their small id and sank to the bottom of the log/export. Give such a row a
// createdAt the first time the log sees it (the moment it arrived on screen);
// the object is kept in a WeakMap so the time stays the same on every render.
// Only PO rows dated today; a refetch brings the real created_at.
const firstSeenMs = new WeakMap();
export function withInwardCreatedAt(entry, now = Date.now()) {
  if (!entry || typeof entry !== "object" || !entry.fromPO) return entry;
  if (entryTimeMs(entry) != null) return entry;
  if (inwardIsoDate(entry) !== localIsoDate(new Date(now))) return entry;
  let t = firstSeenMs.get(entry);
  if (t == null) { t = now; firstSeenMs.set(entry, t); }
  return { ...entry, createdAt: new Date(t).toISOString() };
}

// Newest first: creation time when known, else id.
export function sortInwardNewestFirst(list, now = Date.now()) {
  const key = (e) => entryTimeMs(e) ?? (Number(e && e.id) || 0);
  return (Array.isArray(list) ? list : []).map((e) => withInwardCreatedAt(e, now)).sort((a, b) => key(b) - key(a));
}

export function inwardExportRows(list, undoneMap) {
  return (Array.isArray(list) ? list : []).map((e) => ({
    Date: inwardIsoDate(e), Code: e.code, Item: e.item, Qty: e.qty, Unit: e.unit, Vendor: e.vendor, Notes: e.notes,
    PO: e.fromPO || "", Status: inwardStatusText(e, undoneMap),
  }));
}
