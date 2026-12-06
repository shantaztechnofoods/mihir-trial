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

// Newest first: creation time when known, else id.
export function sortInwardNewestFirst(list) {
  const key = (e) => entryTimeMs(e) ?? (Number(e && e.id) || 0);
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => key(b) - key(a));
}

export function inwardExportRows(list, undoneMap) {
  return (Array.isArray(list) ? list : []).map((e) => ({
    Date: inwardIsoDate(e), Code: e.code, Item: e.item, Qty: e.qty, Unit: e.unit, Vendor: e.vendor, Notes: e.notes,
    PO: e.fromPO || "", Status: inwardStatusText(e, undoneMap),
  }));
}
