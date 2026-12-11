// src/utils/monthGaps.js — 2026-12-11 (numbers audit 10 #12, WP4). Display only.
// A monthly chart built only from months that HAVE data skipped the empty ones: the Reports area
// chart drew a straight line from Jul to Oct over Aug and Sep. These helpers list every year-month
// between the first and the last one, so the chart can show the empty months as 0.
// Pure, no React. Keys are "YYYY-MM".

const KEY_RE = /^(\d{4})-(\d{2})$/;

/** Every "YYYY-MM" key from `fromKey` to `toKey`, both included. [] for bad input or from > to.
 *  More than `max` months (default 60) → null: the caller then keeps its rows as they are, so a
 *  stray date years away never draws hundreds of empty bars. */
export function monthKeysBetween(fromKey, toKey, max = 60) {
  const a = KEY_RE.exec(String(fromKey || "")), b = KEY_RE.exec(String(toKey || ""));
  if (!a || !b) return [];
  let y = Number(a[1]), m = Number(a[2]);
  const ey = Number(b[1]), em = Number(b[2]);
  if (m < 1 || m > 12 || em < 1 || em > 12) return [];
  const span = (ey - y) * 12 + (em - m) + 1;
  if (span <= 0) return [];
  if (span > max) return null;
  const out = [];
  for (let i = 0; i < span; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** Rows sorted by `key` ("YYYY-MM") with the missing months added as `makeEmpty(key, year, month0)`.
 *  Rows that already exist are returned unchanged and in the same order. */
export function fillMonthGaps(rows, makeEmpty) {
  const list = Array.isArray(rows) ? rows.filter((r) => r && KEY_RE.test(String(r.key || ""))) : [];
  if (list.length < 2 || typeof makeEmpty !== "function") return Array.isArray(rows) ? rows : [];
  const keys = monthKeysBetween(list[0].key, list[list.length - 1].key);
  if (!keys) return rows;
  const byKey = new Map(list.map((r) => [r.key, r]));
  return keys.map((k) => byKey.get(k) || makeEmpty(k, Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1));
}
