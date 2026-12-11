// SHANTAZ ERP — partial PO receive ("Receive only what actually arrived", owner 5 Dec).
// Pure helpers shared by the Receive goods sheet (order-pipeline) and handleReceivePO.
// No React, no stores — unit-tested in tests/poReceive.test.mjs.

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round3 = (n) => Math.round(n * 1000) / 1000;

/** Clamp a typed received qty to 0..ordered. Blank / junk → 0. */
export function clampReceived(value, ordered) {
  const max = Math.max(0, num(ordered));
  const v = num(value);
  return round3(Math.min(max, Math.max(0, v)));
}

/**
 * Merge the PO lines with what the store person entered.
 * `received` is an array aligned with lineItems (index → qty); a missing
 * entry means "everything arrived" (backward compatible with one-tap receive).
 * Returns one row per line: { index, code, name, unit, ordered, received, short }.
 */
export function buildReceiveRows(lineItems = [], received) {
  return (lineItems || []).map((li, index) => {
    const ordered = Math.max(0, num(li?.qty));
    const has = Array.isArray(received) && received[index] !== undefined && received[index] !== null && received[index] !== "";
    const got = has ? clampReceived(received[index], ordered) : ordered;
    return { index, code: li?.code, name: li?.name || li?.code || "", unit: li?.unit || "", ordered, received: got, short: round3(ordered - got) };
  });
}

/** Totals for the sheet's primary button: "Receive 80 of 100". */
export function receiveTotals(rows = []) {
  const ordered = round3(rows.reduce((s, r) => s + r.ordered, 0));
  const received = round3(rows.reduce((s, r) => s + r.received, 0));
  return { ordered, received, short: round3(ordered - received), anyShort: rows.some((r) => r.short > 0) };
}

/** Live note under a row: "Short by 20 Nos" or "Full". */
export function shortNote(row) {
  if (!row || row.short <= 0) return { kind: "full", text: "Full" };
  return { kind: "short", text: `Short by ${row.short}${row.unit ? ` ${row.unit}` : ""}` };
}

/** Activity-log / audit text for one short line. */
export function shortLineText(row) {
  return `Short received: ${row.name || row.code} — ${row.received} of ${row.ordered} (short ${row.short})`;
}

/**
 * The PO's line items after receive: each line keeps its ordered qty and gets
 * `receivedQty` (what actually came in). Lines are otherwise untouched.
 */
export function withReceivedQty(lineItems = [], rows = []) {
  return (lineItems || []).map((li, i) => (rows[i] ? { ...li, receivedQty: rows[i].received } : li));
}

/** "80 / 100 received" for View PO, or null when the line came in full / was never received. */
export function receivedLabel(li) {
  if (!li || li.receivedQty === undefined || li.receivedQty === null) return null;
  const got = num(li.receivedQty);
  const ordered = num(li.qty);
  if (got >= ordered) return null;
  return `${got} / ${ordered} received`;
}

// ── Partly received POs (owner yes 2026-12-11 11:47, item 2) ──
// A short receive keeps the PO open ("partial") so the rest can be received later. li.receivedQty is the
// total that arrived over ALL receipts; the next receive works only on what is still to come.

/** What is still to come on a line: ordered − received so far (no receivedQty yet = nothing received). */
export function remainingQty(li) {
  const ordered = Math.max(0, num(li?.qty));
  if (!li || li.receivedQty === undefined || li.receivedQty === null) return ordered;
  return round3(Math.max(0, ordered - Math.max(0, num(li.receivedQty))));
}

/** The PO lines with qty = what is still to come (the receive sheet and receive maths use this). */
export function openLines(lineItems = []) {
  return (lineItems || []).map((li) => {
    if (!li) return li;
    const { receivedQty: _got, ...rest } = li;
    return { ...rest, qty: remainingQty(li) };
  });
}

/** True when any line already got goods on an earlier receipt. */
export function hasEarlierReceipt(lineItems = []) {
  return (lineItems || []).some((li) => li && li.receivedQty !== undefined && li.receivedQty !== null);
}

/** Line items after this receipt: receivedQty = received before + this receipt (rows from buildReceiveRows on openLines). */
export function addReceivedQty(lineItems = [], rows = []) {
  return (lineItems || []).map((li, i) => {
    if (!li || !rows[i]) return li;
    const before = li.receivedQty === undefined || li.receivedQty === null ? 0 : Math.max(0, num(li.receivedQty));
    return { ...li, receivedQty: round3(Math.min(Math.max(0, num(li.qty)), before + rows[i].received)) };
  });
}

/** "received" when every item line has all its qty, otherwise "partial" (lines without an item code do not count). */
export function statusAfterReceive(lineItems = []) {
  return (lineItems || []).every((li) => !li || !li.code || remainingQty(li) <= 0) ? "received" : "partial";
}

/** Received card: what actually arrived on a line — "6 of 10" when short, else the qty ("10"). */
export function arrivedText(li) {
  if (!li) return "";
  const ordered = num(li.qty);
  if (li.receivedQty === undefined || li.receivedQty === null) return String(ordered);
  const got = num(li.receivedQty);
  return got < ordered ? `${got} of ${ordered}` : String(got);
}
