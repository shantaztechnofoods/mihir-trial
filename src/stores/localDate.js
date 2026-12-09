// Calendar date (YYYY-MM-DD) in the browser's own timezone.
//
// Every store used to build this with toISOString().slice(0, 10). That is the
// UTC date, and India is UTC+5:30 — so "30 Oct 2026" parsed as local midnight
// became 2026-10-29T18:30Z and was saved as the 29th. Every machine, inward,
// outward, pending and PO row dated after midnight landed a day early in the
// database and in every report that reads it. Found 2026-10-30 when a machine
// card flipped from "Started 30 Oct 2026" to "Started 2026-10-29" on refetch.
export function localIsoDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ── India Standard Time, fixed (2026-12-06) ──────────────────────────────
// The factory works in IST (UTC+5:30, no daylight saving). The working
// calendar (Tuesday off, holidays, day boundaries) must give the same answer
// on a phone whose clock is set to another time zone, so these helpers never
// read the browser's zone.
export const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const istShift = (ms) => new Date(Number(ms) + IST_OFFSET_MS);
// "YYYY-MM-DD" of the IST calendar day that contains the instant ms.
export function istIsoDate(ms) {
  const d = istShift(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
// Day of week in IST, JS numbering: 0 = Sunday … 2 = Tuesday … 6 = Saturday.
export function istWeekday(ms) { return istShift(ms).getUTCDay(); }
// The instant of the next IST midnight strictly after ms.
export function istNextMidnight(ms) {
  const shifted = Number(ms) + IST_OFFSET_MS;
  return (Math.floor(shifted / DAY_MS) + 1) * DAY_MS - IST_OFFSET_MS;
}

// ── Display formatting in IST (2026-12-06) ───────────────────────────────
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// "2026-12-06" → "06 Dec 2026". Pure string work, so no time zone can shift
// the day. Anything that is not a valid yyyy-mm-dd day → null.
export function isoDayToDisplay(iso) {
  const m = ISO_DAY_RE.exec(String(iso ?? "").trim());
  if (!m) return null;
  const mi = +m[2] - 1;
  if (mi < 0 || mi > 11 || +m[3] < 1 || +m[3] > 31) return null;
  return `${m[3]} ${MONTH_ABBR[mi]} ${m[1]}`;
}
// "2026-12-06" → "Dec-2026" (month bucket key). Invalid → null.
export function isoDayMonthKey(iso) {
  const m = ISO_DAY_RE.exec(String(iso ?? "").trim());
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  return `${MONTH_ABBR[+m[2] - 1]}-${m[1]}`;
}
// Instant → "06 Dec 2026" for the IST calendar day that contains it.
export function istDisplayDate(ms) { return isoDayToDisplay(istIsoDate(ms)); }

// ── Date-input values (2026-12-09, hardening H2) ─────────────────────────
// An <input type="date"> gives "YYYY-MM-DD". new Date("2026-12-09") is UTC
// midnight, which is 05:30 in India, so a "From" filter built that way left
// out everything between 00:00 and 05:30 on the From day. These read the day
// as LOCAL midnight / local end of day, the same way "T23:59:59" already did
// for "To". Anything that is not a valid yyyy-mm-dd day → null.
export function parseLocalDay(iso) {
  const m = ISO_DAY_RE.exec(String(iso ?? "").trim());
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}
export function parseLocalDayEnd(iso) {
  const d = parseLocalDay(iso);
  if (!d) return null;
  d.setHours(23, 59, 59, 0);
  return d;
}
