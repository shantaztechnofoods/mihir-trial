// SHANTAZ ERP — Item Master history merge (pure, unit-tested).
// The detail popup shows rows added this session (item.history, no DB id yet)
// plus rows fetched from item_history. A movement made this session is ALSO in
// the DB fetch, so the two lists overlap: de-duplicate by DB id, and only for
// rows with no id fall back to item code + qty change + stock after + date.
import { displayItemDate } from "./itemDates.js";

const fallbackKey = (code, h) =>
  `${code || ""}|${Number(h?.change) || 0}|${Number(h?.qty) || 0}|${displayItemDate(h?.ts || h?.date)}`;

export function mergeItemHistory(sessionRows, dbRows, code = "") {
  const db = Array.isArray(dbRows) ? dbRows : [];
  const seenIds = new Set();
  const dbFallback = new Map();               // key → count of DB rows still unmatched
  const dbUnique = [];
  for (const r of db) {
    if (!r) continue;
    if (r.id != null) {
      if (seenIds.has(r.id)) continue;
      seenIds.add(r.id);
    }
    dbUnique.push(r);
    const k = fallbackKey(code, r);
    dbFallback.set(k, (dbFallback.get(k) || 0) + 1);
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
    const k = fallbackKey(code, r);
    const left = dbFallback.get(k) || 0;
    if (left > 0) { dbFallback.set(k, left - 1); continue; }   // already in the DB fetch
    fresh.push(r);
  }
  return [...fresh, ...dbUnique];
}
