// One on-screen date format for log rows (2026-12-15, display only). Rows read back
// from the database carry their day as ISO "2026-12-15"; rows added on this device
// carry fmtDate's "15 Dec 2026". Outward History and the Pending Stock group header
// printed the raw value, so one list showed both. displayDay() shows every one of
// them the way fmtDate does (the Inward Log's format, inward/inwardLog.js). Nothing
// is saved or compared with it — display only.
import { fmtDate } from "./format.js";
import { istIsoDate, localIsoDate } from "../stores/localDate.js";

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_STAMP = /^\d{4}-\d{2}-\d{2}[T\s]/;

export function displayDay(raw) {
  if (raw == null || raw === "") return "";
  const s = String(raw).trim();
  let day = null;
  if (ISO_DAY.test(s)) day = s;                                   // a calendar day, read as written
  else if (ISO_STAMP.test(s)) {                                   // an instant → its IST day
    const ms = Date.parse(s);
    if (!Number.isNaN(ms)) day = istIsoDate(ms);
  }
  if (!day) return s;                                             // "15 Dec 2026" etc. — shown as is
  const [, y, m, d] = ISO_DAY.exec(day).map(Number);
  const date = new Date(y, m - 1, d);
  if (localIsoDate(date) !== day) return s;                        // "2026-02-31" rolled over — left alone
  return fmtDate(date);
}
