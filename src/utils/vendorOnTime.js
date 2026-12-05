// Vendor on-time delivery score, computed from real POs instead of the
// hand-typed rating / performance fields.
//
// Counts only received POs that have both an `eta` (Expected Delivery) and a
// `receivedDate`. A PO is on time when its received date is on or before its
// ETA, compared as IST calendar dates (yyyy-mm-dd).
//
// Stars: >=95% 5, >=85% 4, >=70% 3, >=50% 2, else 1 (whole stars only).
// Returns null when no PO can be counted.

import { parseDisplayDate } from "./parseDate.js";
import { localIsoDate } from "../stores/localDate.js";

const IST_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

// Any date the ERP stores ("2026-11-20", "20 Nov 2026", an ISO timestamp or a
// Date) → "2026-11-20" in IST. Unknown → null.
export function toIstIsoDate(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : IST_FMT.format(value);
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : IST_FMT.format(d);
  }
  const d = parseDisplayDate(s);
  return d && !isNaN(d.getTime()) ? localIsoDate(d) : null;
}

export function starsForPct(pct) {
  if (pct >= 95) return 5;
  if (pct >= 85) return 4;
  if (pct >= 70) return 3;
  if (pct >= 50) return 2;
  return 1;
}

export function vendorOnTime(vendorName, pos) {
  if (!vendorName || !Array.isArray(pos)) return null;
  let counted = 0;
  let onTime = 0;
  for (const p of pos) {
    if (!p || p.vendor !== vendorName || p.status !== "received") continue;
    const eta = toIstIsoDate(p.eta);
    const got = toIstIsoDate(p.receivedDate);
    if (!eta || !got) continue;
    counted += 1;
    if (got <= eta) onTime += 1;
  }
  if (counted === 0) return null;
  const pct = Math.round((onTime / counted) * 100);
  return { counted, onTime, pct, stars: starsForPct((onTime / counted) * 100) };
}
