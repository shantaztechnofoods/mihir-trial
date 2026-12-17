// 2026-12-17 (data-safety hunt #3, owner 16:40) — after bulkCreatePending, give each BOM-issue
// shortfall row on screen the id Postgres assigned to IT.
//
// Before, rows were matched by `${issueId}|${code}`. A BOM that lists the same item code on two
// lines makes two shortfall rows with the same key, so both got the SAME id: issuing against one
// line then reduced / deleted the other line's database row, and the second line's real row was
// never touched (it came back on reload and could be issued again).
//
// Now a line is matched by a stable per-line key: issueId + code + its occurrence number among the
// lines of that issue with that code (1st, 2nd, …), in the order they were inserted. Postgres
// returns an INSERT … RETURNING in insert order, so the n-th saved row with a key is the n-th line
// with that key. An id that is already on screen (a realtime refetch landed first) is never given
// to a second row. Pure, unit-tested (tests/dataSafetyHunt17Pure.test.mjs).
const baseKey = (p) => `${p?.issueId ?? ""}|${p?.code ?? ""}`;

function withOccurrence(list) {
  const seen = new Map();
  return list.map((p) => {
    const k = baseKey(p);
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return `${k}#${n}`;
  });
}

// prev: the pending list on screen; issueId: the issue these rows belong to; saved: rows the
// database returned (with ids). Returns a new list (or prev unchanged when nothing matched).
export function adoptSavedPendingIds(prev, issueId, saved) {
  if (!Array.isArray(prev) || !Array.isArray(saved) || !saved.length) return prev;
  const taken = new Set(prev.filter((p) => p && p.id != null).map((p) => String(p.id)));
  const savedKeys = withOccurrence(saved);
  const idByKey = new Map();
  saved.forEach((e, i) => { if (e && e.id != null && !taken.has(String(e.id))) idByKey.set(savedKeys[i], e.id); });
  // The id-less rows of this issue, in screen order (they were added together, in insert order).
  const mine = prev.filter((p) => p && p.id == null && String(p.issueId) === String(issueId));
  const mineKeys = withOccurrence(mine);
  const idFor = new Map();
  mine.forEach((p, i) => { if (idByKey.has(mineKeys[i])) idFor.set(p, idByKey.get(mineKeys[i])); });
  if (!idFor.size) return prev;
  return prev.map((p) => (idFor.has(p) ? { ...p, id: idFor.get(p) } : p));
}
