// 2026-12-05 (audit #3) — History filters compare the row's LOCAL (IST)
// calendar day with the From/To inputs. They used toISOString().slice(0, 10),
// the UTC day, so in India "5 Dec 2026" (local midnight = 4 Dec 18:30 UTC)
// fell outside From=To=2026-12-05, and anything done 00:00-05:30 showed on
// the previous day.
import { localIsoDate } from "../../stores/localDate.js";

export function matchDateRange(dateStr, from, to) {
  if (!from && !to) return true;
  if (!dateStr) return false;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return false;
  const day = localIsoDate(d);
  if (from && day < from) return false;
  if (to   && day > to)   return false;
  return true;
}
