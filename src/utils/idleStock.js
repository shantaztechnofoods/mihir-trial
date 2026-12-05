// Idle stock — items holding stock that has not moved (in or out) for a long time.
//
// Show-only (owner approval, 5 Dec 2026): Item Master marks idle items with a
// "No movement 90d+" chip and counts them on an "Idle stock" card. Nothing is
// ever blocked by it.
//
// Movement source: the inward and outward logs App already holds (every Inward
// row and every Outward issue line, Supabase or localStorage). Item history is
// loaded on demand only, so it is not used here. An item that has never moved
// counts from its created date; with neither, it is never called idle.
import { parseDisplayDate } from "./parseDate.js";

export const IDLE_DAYS = 90;

// "2026-12-05" / "2026-12-05T10:00:00Z" / "5 Dec 2026" → "2026-12-05". Unknown → null.
export function toDayKey(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  const s = String(value).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const d = parseDisplayDate(s);
  return d ? toDayKey(d) : null;
}

// Whole calendar days from day key a to day key b (b - a).
function daysBetween(a, b) {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

// code → latest movement day key, from inward rows ({ code, date }) and
// outward issues ({ date, items: [{ code }] }).
export function lastMovementByCode(inwardLog = [], outwardLog = []) {
  const out = new Map();
  const note = (code, date) => {
    if (!code) return;
    const key = toDayKey(date);
    if (!key) return;
    const prev = out.get(code);
    if (!prev || key > prev) out.set(code, key);
  };
  for (const r of inwardLog || []) note(r?.code, r?.date);
  for (const r of outwardLog || []) {
    for (const li of (Array.isArray(r?.items) ? r.items : [])) note(li?.code, r?.date);
  }
  return out;
}

// { idle, days }: idle when stock > 0 and no movement for ≥ IDLE_DAYS days.
// days = days since the last movement (or since created when it never moved);
// null when neither date is known.
export function idleStatus(item, lastMovement, today, threshold = IDLE_DAYS) {
  const todayKey = toDayKey(today);
  const fromKey = toDayKey(lastMovement) || toDayKey(item?.createdAt);
  if (!todayKey || !fromKey) return { idle: false, days: null };
  const days = Math.max(0, daysBetween(fromKey, todayKey));
  const stock = Number(item?.stock) || 0;
  return { idle: stock > 0 && days >= threshold, days };
}

// Rate used to value idle stock: last purchase rate, else the default rate, else null.
export function idleRate(item) {
  const last = Number(item?.lastPurchaseRate) || 0;
  if (last > 0) return last;
  const def = Number(item?.defaultPurchaseRate) || 0;
  return def > 0 ? def : null;
}

// Count and value of the idle items. value is null when no idle item has a rate.
export function idleSummary(idleItems = []) {
  let value = 0, priced = 0;
  for (const it of idleItems) {
    const r = idleRate(it);
    if (r == null) continue;
    value += (Number(it.stock) || 0) * r;
    priced++;
  }
  return { count: idleItems.length, value: priced ? Math.round(value * 100) / 100 : null };
}
