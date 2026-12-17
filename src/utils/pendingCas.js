import { settle } from "./settle.js";

// 2026-12-17 (data-safety hunt, owner 16:40) — ONE compare-and-set write for "take qty off a
// pending shortfall row". Pending Stock already did this inline (data-safety C-6); the PO receive
// auto-fill did a blind write: two devices filling the same row both wrote, and the second one
// overwrote the first — the shortfall dropped once on the row while stock had gone out twice.
//
// casPendingTake(row, take, { update, del, fetchRow }):
//   * writes { pendingQty: row.pendingQty − take, issueQty: + take } (or deletes the row when it
//     reaches 0) ONLY while the database still holds the qty this screen read
//     (opts.expectedPendingQty, pendingStore.whereExpected);
//   * on a conflict (another device changed the row) it re-reads the row and tries again with the
//     FRESH qty, taking at most what is still short — never more, so nothing is deducted twice;
//   * answers { success, applied, remaining, conflict?, gone?, error? }. `applied` is what really
//     came off the row; the caller must put (take − applied) back where it came from.
//
// Pure: the store calls come in as arguments, so tests/pendingCasGuard.test.mjs runs it with fakes.
// Same 4-decimal rounding as shared/format.js roundQty (kept local: utils do not import shared/).
const roundQty = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

export const PENDING_CAS_TRIES = 3;

export async function casPendingTake(row, take, { update, del, fetchRow, tries = PENDING_CAS_TRIES } = {}) {
  const want = roundQty(Math.max(0, Number(take) || 0));
  if (!row || row.id == null) return { success: false, applied: 0, error: "pending row has no id" };
  if (want <= 0) return { success: true, applied: 0, remaining: roundQty(row.pendingQty) };
  let cur = row;
  let sawConflict = false;
  for (let i = 0; i < Math.max(1, tries); i++) {
    const have = roundQty(Math.max(0, Number(cur.pendingQty) || 0));
    const apply = roundQty(Math.min(want, have));
    if (apply <= 0) return { success: false, applied: 0, remaining: have, conflict: sawConflict, gone: have <= 0, error: "Nothing is pending on this line any more" };
    const rem = roundQty(have - apply);
    const cas = { expectedPendingQty: Number(cur.pendingQty) };
    const r = rem > 0
      ? await settle(update(cur.id, { pendingQty: rem, issueQty: roundQty((Number(cur.issueQty) || 0) + apply) }, cas))
      : await settle(del(cur.id, cas));
    if (r.success) return { success: true, applied: apply, remaining: rem, conflict: sawConflict };
    if (!r.conflict || typeof fetchRow !== "function") return { success: false, applied: 0, remaining: have, conflict: !!r.conflict, error: r.error };
    sawConflict = true;
    // Another device changed the row: read what the database holds NOW and recompute.
    const fresh = await settle(fetchRow(cur.id));
    if (!fresh.success) return { success: false, applied: 0, remaining: have, conflict: true, error: fresh.error || "could not re-read the pending line" };
    if (!fresh.row) return { success: false, applied: 0, remaining: 0, conflict: true, gone: true, error: "The pending line was closed on another device" };
    // Watcher #699 (4): the line did NOT change — the database refused the write for this user (e.g. a
    // delete without pending.clear that the zero-first path could not finish). Not a conflict: report it.
    if (Math.abs((Number(fresh.row.pendingQty) || 0) - (Number(cur.pendingQty) || 0)) < 0.00005) {
      return { success: false, applied: 0, remaining: have, conflict: false, error: "The database did not accept this pending change for this user" };
    }
    cur = fresh.row;
  }
  return { success: false, applied: 0, remaining: roundQty(cur.pendingQty), conflict: true, error: "The pending line kept changing on another device — refresh and check it" };
}
