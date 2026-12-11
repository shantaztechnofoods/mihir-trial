// SHANTAZ ERP — order-pipeline: pure math for PO receive / Reverse Receive (no React, no stores).
// Unit-tested in tests/pipelineReceiveMath.test.mjs.
//
// * Pending auto-fill is planned PER ITEM CODE (an item can sit on two lines of one PO): the
//   received qty of all its lines is added up once, filled into open Pending Stock once, and the
//   net (received − filled) goes to stock once.
// * Inward rows on screen = the qty that ARRIVED per line (owner rule, 075), shared out over the PO lines
//   of that code (each line at most its ordered qty), lines without a code or with 0 qty get no row.
// * The "Received" activity-log entry keeps what the receive added and which pending rows it
//   filled, so Reverse Receive takes back only that and reopens / restores those rows.

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round3 = (n) => Math.round(n * 1000) / 1000;

/** Same key the pending handlers use to identify one shortfall row. */
export const pendingKey = (p) => (p.issueId ? `${p.issueId}::${p.code}` : `${p.code}::${p.bomKey}::${p.date}`);

/** { code: total received } over all PO lines (qtyAt(li, i) = what arrived on line i). */
export function receivedByCode(lineItems = [], qtyAt = (li) => li.qty) {
  const out = {};
  (lineItems || []).forEach((li, i) => {
    if (!li || !li.code) return;
    out[li.code] = round3((out[li.code] || 0) + Math.max(0, num(qtyAt(li, i))));
  });
  return out;
}

/**
 * Plan the pending auto-fill once per code.
 * Returns { code: { received, deduct, fMap: Map(key → qty), fills: [{ id, key, code, qty, row }] } }
 * for the codes that fill at least one open pending row.
 */
export function planPendingFill(lineItems = [], qtyAt, pendingLog = []) {
  const got = receivedByCode(lineItems, qtyAt);
  const out = {};
  for (const [code, total] of Object.entries(got)) {
    const open = (pendingLog || []).filter((p) => p.code === code && num(p.pendingQty) > 0);
    if (!open.length || total <= 0) continue;
    let rem = total;
    const fMap = new Map();
    const fills = [];
    for (const p of open) {
      if (rem <= 0) break;
      const can = round3(Math.min(num(p.pendingQty), rem));
      if (can <= 0) continue;
      rem = round3(rem - can);
      const key = pendingKey(p);
      fMap.set(key, round3((fMap.get(key) || 0) + can));
      fills.push({ id: p.id ?? null, key, code, qty: can, row: { ...p } });
    }
    if (fMap.size) out[code] = { received: total, deduct: round3(total - rem), fMap, fills };
  }
  return out;
}

/** { code: qty that goes into stock } = received − filled into pending (never below 0). */
export function netByCode(lineItems = [], qtyAt, plan = {}) {
  const got = receivedByCode(lineItems, qtyAt);
  const out = {};
  for (const [code, total] of Object.entries(got)) out[code] = round3(Math.max(0, total - (plan[code]?.deduct || 0)));
  return out;
}

/**
 * Share a { code: qty } total over the PO lines of each code (each line at most its ordered qty), like
 * receive_po (075). With the received qty it gives the on-screen inward rows; with the net qty it gives
 * the lines the DB wrote a row for (to map inward_ids). Returns [{ index, li, qty }], only qty > 0.
 */
export function inwardRowsAfterFill(lineItems = [], net = {}) {
  const left = { ...net };
  const rows = [];
  (lineItems || []).forEach((li, index) => {
    if (!li || !li.code) return;
    const qty = round3(Math.min(Math.max(0, num(li.qty)), num(left[li.code])));
    left[li.code] = round3(num(left[li.code]) - qty);
    if (qty <= 0) return;
    rows.push({ index, li, qty });
  });
  return rows;
}

/** What the receive saved on its "Received" activity entry (null for POs received before this fix). */
export function lastReceiveRecord(activityLog = []) {
  const list = Array.isArray(activityLog) ? activityLog : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (e && e.action === "Received") return e.added && typeof e.added === "object" ? e : null;
  }
  return null;
}

/**
 * Reverse plan for the pending rows a receive filled.
 * reopen:  rows still open → give the qty back ({ row, pendingQty, issueQty, qty }).
 * restore: rows the receive closed (gone now) → recreate them as they were ({ row, qty }).
 * skipped: rows the receive left open that are gone now (issued / cleared by hand later) → not brought back.
 */
export function planPendingRestore(fills = [], pendingLog = []) {
  const reopen = [];
  const restore = [];
  const skipped = [];
  const used = new Set();
  for (const f of fills || []) {
    const qty = num(f.qty);
    if (qty <= 0) continue;
    const cur = (pendingLog || []).find((p) => !used.has(p) && (f.id != null ? p.id === f.id : pendingKey(p) === f.key));
    if (cur) {
      used.add(cur);
      reopen.push({ row: cur, qty, pendingQty: round3(num(cur.pendingQty) + qty), issueQty: round3(Math.max(0, num(cur.issueQty) - qty)) });
    } else if (f.row && num(f.row.pendingQty) <= qty) {
      // The receive itself closed this row (it filled all of it), so it is made again.
      restore.push({ row: { ...f.row, pendingQty: qty, issueQty: round3(Math.max(0, num(f.row.issueQty))) }, qty });
    } else if (f.row) {
      // The receive left this row open, and it is gone now: someone issued or cleared it by hand
      // after the receive. Bringing it back would re-open a shortfall that was already dealt with.
      skipped.push({ row: f.row, qty });
    }
  }
  return { reopen, restore, skipped };
}

/**
 * Partly received POs (owner yes 2026-12-11): a PO can be received in several receipts, each with its own
 * "Received" entry. Reverse Receive must take back ALL of them since the last "Receive Reversed", not only
 * the last one. Returns { added: { code: qty }, fills } summed over those receipts (fills of the same
 * pending row are merged, keeping the row as the FIRST receipt saw it), or null when none of them carries
 * the record (POs received before the record existed → the caller falls back to the received qty).
 */
export function receiveRecordSinceReverse(activityLog = []) {
  const list = Array.isArray(activityLog) ? activityLog : [];
  let start = 0;
  for (let i = list.length - 1; i >= 0; i--) if (list[i] && list[i].action === "Receive Reversed") { start = i + 1; break; }
  const recs = list.slice(start).filter((e) => e && e.action === "Received" && e.added && typeof e.added === "object");
  if (!recs.length) return null;
  const added = {};
  const byKey = new Map();
  for (const r of recs) {
    for (const [c, q] of Object.entries(r.added)) added[c] = round3((added[c] || 0) + num(q));
    for (const f of Array.isArray(r.fills) ? r.fills : []) {
      if (!f) continue;
      const k = f.id != null ? `id:${f.id}` : `key:${f.key}`;
      const prev = byKey.get(k);
      if (prev) prev.qty = round3(num(prev.qty) + num(f.qty));
      else byKey.set(k, { ...f, qty: num(f.qty) });
    }
  }
  return { ...recs[recs.length - 1], added, fills: [...byKey.values()] };
}
