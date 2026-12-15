// 2026-12-05 (audit #3) — History filters compare the row's LOCAL (IST)
// calendar day with the From/To inputs. They used toISOString().slice(0, 10),
// the UTC day, so in India "5 Dec 2026" (local midnight = 4 Dec 18:30 UTC)
// fell outside From=To=2026-12-05, and anything done 00:00-05:30 showed on
// the previous day.
//
// 2026-12-15 (bug hunt) — a plain "2026-12-05" (a Supabase date column) is a
// calendar day already and is read as written. new Date("2026-12-05") is UTC
// midnight, so on a device west of UTC it became 4 Dec and the row fell out of
// From=To=2026-12-05 (same rule as itemDates.js: plain days never shift).
import { localIsoDate, parseLocalDay } from "../../stores/localDate.js";

export function matchDateRange(dateStr, from, to) {
  if (!from && !to) return true;
  if (!dateStr) return false;
  const plain = parseLocalDay(dateStr);
  const d = plain || new Date(dateStr);
  if (isNaN(d.getTime())) return false;
  const day = localIsoDate(d);
  if (from && day < from) return false;
  if (to   && day > to)   return false;
  return true;
}

// 2026-12-10 (fix batch #3) — Vendor History and the fulfilled rows of Pending
// History ignored From/To. Both now keep only rows whose date is in the range,
// the same check every other History tab uses (screen + CSV/Excel/PDF).
// A PO is dated by p.date; an audit row by its ts (falls back to date).
export function posInDateRange(pos, from, to) {
  return (pos || []).filter((p) => p && matchDateRange(p.date, from, to));
}
export function auditInDateRange(entries, from, to) {
  return (entries || []).filter((a) => a && matchDateRange(a.ts || a.date, from, to));
}
