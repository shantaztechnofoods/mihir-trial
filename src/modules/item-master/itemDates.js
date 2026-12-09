// SHANTAZ ERP — Item Master date helpers (pure, unit-tested).
// Outward rows come in two shapes: local/legacy "06 Dec 2026" display strings
// and Supabase ISO "2026-12-06" (or a full timestamp). Both must land in the
// same month bucket and sort by the real date.
// Calendar days are worked out in IST (stores/localDate.js), never from the
// device's own time zone, so a phone set to another zone shows the same day.
import { parseDisplayDate } from "../../utils/parseDate.js";
import { localIsoDate, istIsoDate, isoDayToDisplay, isoDayMonthKey, parseLocalDay, parseLocalDayEnd } from "../../stores/localDate.js";

// "2026-12-06" / "2026-12-06T10:00:00Z" / "06 Dec 2026" / "6 Sept 2026" → Date, else null.
export function parseItemDate(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  const s = String(value).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(s);
  if (iso) {
    // Plain yyyy-mm-dd → local calendar date (new Date("2026-12-06") is UTC midnight).
    if (s.length === 10) {
      const d = new Date(+iso[1], +iso[2] - 1, +iso[3]);
      return d.getMonth() === +iso[2] - 1 ? d : null;
    }
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }
  return parseDisplayDate(s.replace(/[-/]/g, " "));
}

// Date-like → "YYYY-MM-DD" calendar day. A plain day or a display string is
// already a calendar day (read as written); a full timestamp is an instant and
// takes the IST day that contains it. null when unparseable.
export function itemCalendarDay(value) {
  if (value == null || value === "") return null;
  const s = value instanceof Date ? null : String(value).trim();
  if (s && /^\d{4}-\d{2}-\d{2}$/.test(s)) return parseItemDate(s) ? s : null;
  const d = parseItemDate(value);
  if (!d) return null;
  // Display strings / plain days were built as local-midnight dates from their
  // own y/m/d, so localIsoDate gives those numbers back; instants go via IST.
  const isInstant = value instanceof Date || /^\d{4}-\d{2}-\d{2}[T\s]/.test(s || "");
  return isInstant ? istIsoDate(d.getTime()) : localIsoDate(d);
}

// Date-like → "Dec-2026" (null when unparseable).
export function monthKeyOf(value) {
  const day = itemCalendarDay(value);
  return day ? isoDayMonthKey(day) : null;
}

// Newest first by real date; unparseable dates go last.
export function compareDateDesc(a, b) {
  const da = parseItemDate(a), db = parseItemDate(b);
  if (!da && !db) return 0;
  if (!da) return 1;
  if (!db) return -1;
  return db.getTime() - da.getTime();
}

// Show any supported date as "06 Dec 2026" (IST day for timestamps).
export function displayItemDate(value) {
  const day = itemCalendarDay(value);
  if (!day) return value ? String(value) : "";
  return isoDayToDisplay(day) || String(value);
}

// Movement filter, custom range (2026-12-09, hardening H2). fromIso / toIso are
// <input type="date"> values ("" = open end). Both ends are LOCAL days: From
// starts at local midnight, To ends at 23:59:59 local. From used to be
// new Date(fromIso) = UTC midnight (05:30 IST), which dropped every movement
// between 00:00 and 05:30 on the From day.
export function inCustomDayRange(d, fromIso, toIso) {
  const from = fromIso ? parseLocalDay(fromIso) : null;
  const to   = toIso   ? parseLocalDayEnd(toIso) : null;
  if (from && d < from) return false;
  if (to   && d > to)   return false;
  return true;
}
