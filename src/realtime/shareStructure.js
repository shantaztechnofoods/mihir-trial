// perf/smooth-ops (2026-12-14) — keep what did not change.
//
// Every realtime event (and the catch-up refetch when a phone screen wakes or
// Wi-Fi comes back) refetches a WHOLE table and hands React a brand-new array
// or map, even when not one row changed. A new reference re-renders the whole
// App shell, the open page, and every useMemo that depends on that list (Item
// Master filters, the bell, the data-health check, ...). On a cheap phone the
// catch-up alone was up to 17 full re-renders in a row: the "not smooth" feel.
//
// shareStructure(prev, next) returns data EQUAL to `next` (same rows, same
// values, same order) but reuses every part of `prev` that is unchanged:
//   - nothing changed  -> `prev` itself (React skips the re-render);
//   - some rows changed -> a new list whose unchanged rows are the old row
//     objects (React.memo rows such as ItemMasterRow skip them).
// Pure speed: the values on screen are exactly the values of `next`.

const hasOwn = Object.prototype.hasOwnProperty;

function isPlain(v) {
  if (v === null || typeof v !== "object") return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

// Rows are matched by id when every row of both lists is an object with a
// unique id (a moved / inserted / deleted row then keeps the others shared);
// otherwise by position.
function idIndex(list) {
  const map = new Map();
  for (const r of list) {
    const k = idKey(r);
    if (k === null) return null;
    if (map.has(k)) return null;
    map.set(k, r);
  }
  return map;
}
function idKey(r) {
  if (!r || typeof r !== "object") return null;
  const id = r.id;
  return id === undefined || id === null ? null : typeof id + ":" + String(id);
}

function share(a, b) {
  if (Object.is(a, b)) return a;
  if (Array.isArray(a) && Array.isArray(b)) {
    const byId = idIndex(a);
    const useId = byId !== null && idIndex(b) !== null;
    let same = a.length === b.length;
    const out = new Array(b.length);
    for (let i = 0; i < b.length; i++) {
      let old;
      if (useId) old = byId.get(idKey(b[i]));
      else if (i < a.length) old = a[i];
      const v = old === undefined ? b[i] : share(old, b[i]);
      out[i] = v;
      if (same && !Object.is(v, a[i])) same = false;
    }
    return same ? a : out;
  }
  if (isPlain(a) && isPlain(b)) {
    const kb = Object.keys(b);
    let same = Object.keys(a).length === kb.length;
    const out = {};
    for (const k of kb) {
      const had = hasOwn.call(a, k);
      const v = had ? share(a[k], b[k]) : b[k];
      out[k] = v;
      if (same && (!had || !Object.is(v, a[k]))) same = false;
    }
    return same ? a : out;
  }
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime() ? a : b;
  return b;
}

export function shareStructure(prev, next) {
  if (prev === next) return prev;
  if (prev === null || prev === undefined || next === null || next === undefined) return next;
  // A list kept from the offline cache carries a non-enumerable `stale` flag
  // (utils/fetchAll.js markStaleList). Never keep the flagged object: adopt the
  // fresh one so the flag goes away exactly as before.
  if (prev.stale === true || next.stale === true) return next;
  return share(prev, next);
}

// setState helper: setX(adopt(next)) keeps `prev` when nothing changed.
export const adoptShared = (next) => (prev) => shareStructure(prev, next);
