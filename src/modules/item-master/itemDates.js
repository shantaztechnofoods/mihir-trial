// SHANTAZ ERP — Item Master date helpers (pure, unit-tested).
// Outward rows come in two shapes: local/legacy "06 Dec 2026" display strings
// and Supabase ISO "2026-12-06" (or a full timestamp). Both must land in the
// same month bucket and sort by the real date.
import { parseDisplayDate } from "../../utils/parseDate.js";

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

// Date-like → "Dec-2026" (null when unparseable).
export function monthKeyOf(value) {
  const d = parseItemDate(value);
  return d ? `${MONTH_ABBR[d.getMonth()]}-${d.getFullYear()}` : null;
}

// Newest first by real date; unparseable dates go last.
export function compareDateDesc(a, b) {
  const da = parseItemDate(a), db = parseItemDate(b);
  if (!da && !db) return 0;
  if (!da) return 1;
  if (!db) return -1;
  return db.getTime() - da.getTime();
}

// Show any supported date as "06 Dec 2026".
export function displayItemDate(value) {
  const d = parseItemDate(value);
  if (!d) return value ? String(value) : "";
  return `${String(d.getDate()).padStart(2, "0")} ${MONTH_ABBR[d.getMonth()]} ${d.getFullYear()}`;
}
