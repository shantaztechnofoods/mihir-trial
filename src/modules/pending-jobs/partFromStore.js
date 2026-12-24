// src/modules/pending-jobs/partFromStore.js — "Part received" when the part is already in the store
// (2026-12-24, owner chat ~15:40: "fix the mistakes as you go"; MT-25 pending-jobs finding 1).
// The Part arrived bell says "collect from Store" once Item Master stock covers an owed part. The worker
// then pressed "Part received", which books the part INTO stock a second time (receive_pending_part →
// purchase_in, migration 058) although it was already counted there. Client-side fix, no migration:
//   "issue"   — the part is in stock and this user may issue BOM stock → the dialog uses the existing
//               Issue now handler (handleIssuePendingPart: stock −qty once, outward row, job completed).
//   "stores"  — the part is in stock but this user cannot issue stock → refused with a plain message
//               (ask Stores to press Issue now), so stock is never added twice.
//   "receive" — not in stock (or the user said it came straight from the supplier) → Part received as before.
// The button itself is never hidden for any role.

/** Item Master stock of code (first category that has it), or null when the code is not in the Item Master. */
export function stockOfCode(items, code) {
  if (!code) return null;
  for (const list of Object.values(items || {})) {
    const it = (Array.isArray(list) ? list : []).find((i) => i && i.code === code);
    if (it) return Number(it.stock) || 0;
  }
  return null;
}

export function partReceiveRoute({ job, stock = null, canIssue = false, fromSupplier = false } = {}) {
  const p = job || {};
  const qty = Number(p.qty) || 0;
  if (fromSupplier) return "receive";
  if (!p.itemCode || qty <= 0 || p.receivedAt || (Number(p.receivedQty) || 0) > 0) return "receive";
  if (stock == null || Number(stock) < qty) return "receive";
  return canIssue ? "issue" : "stores";
}

export const partInStoreText = (qty, stock, name) =>
  `${qty} × ${name} ${Number(qty) === 1 ? "is" : "are"} already in the store (${stock} in stock). Receiving it again would add it to stock twice — ask Stores to press "Issue now" for this machine, or tick "Came straight from the supplier" if this is a new delivery.`;
