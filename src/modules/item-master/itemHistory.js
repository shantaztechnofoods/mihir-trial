// SHANTAZ ERP — Item Master history merge (pure, unit-tested).
// The detail popup shows rows added this session (item.history, no DB id yet)
// plus rows fetched from item_history. A movement made this session is ALSO in
// the DB fetch, so the two lists overlap: de-duplicate by DB id, and only for
// rows with no id fall back to item code + qty change, on a nearby day.
// 2026-12-07 — the fallback no longer compares stock-after or the exact day:
// a session row carries the client's stock-after and the device-local day,
// the DB row the server stock_after and the IST day. Another user's change in
// between, or a non-IST device near midnight, made the keys differ and the
// movement showed twice. Days may now differ by one.
import { itemCalendarDay } from "./itemDates.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const fallbackKey = (code, h) => `${code || ""}|${Number(h?.change) || 0}`;
const dayNum = (h) => {
  const d = itemCalendarDay(h?.ts || h?.date);
  if (!d) return null;
  const [y, m, dd] = d.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, dd) / DAY_MS);
};

export function mergeItemHistory(sessionRows, dbRows, code = "") {
  const db = Array.isArray(dbRows) ? dbRows : [];
  const seenIds = new Set();
  const dbFallback = new Map();               // key → days of DB rows still unmatched
  const dbUnique = [];
  for (const r of db) {
    if (!r) continue;
    if (r.id != null) {
      if (seenIds.has(r.id)) continue;
      seenIds.add(r.id);
    }
    dbUnique.push(r);
    const k = fallbackKey(code, r);
    if (!dbFallback.has(k)) dbFallback.set(k, []);
    dbFallback.get(k).push(dayNum(r));
  }
  const fresh = [];
  for (const r of Array.isArray(sessionRows) ? sessionRows : []) {
    if (!r) continue;
    if (r.id != null) {
      if (seenIds.has(r.id)) continue;        // same DB row → keep the DB copy
      seenIds.add(r.id);
      fresh.push(r);
      continue;
    }
    const days = dbFallback.get(fallbackKey(code, r)) || [];
    const d = dayNum(r);
    const at = days.findIndex((x) => x == null || d == null || Math.abs(x - d) <= 1);
    if (at >= 0) { days.splice(at, 1); continue; }   // already in the DB fetch
    fresh.push(r);
  }
  return [...fresh, ...dbUnique];
}
