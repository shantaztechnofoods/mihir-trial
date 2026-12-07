// Pending Stock helpers. Pure functions — no React, no Supabase — so they can be
// unit-tested from Node (tests/vendorsPending.test.mjs).
import { roundQty } from "../../shared/format.js";

// Share each item's live stock across the pending lines in the order they are
// shown (lines that come first get stock first). Before this, every line was
// checked against the FULL stock, so every machine short of the same part
// showed "Ready" at once. `lines` must already be in display order; each line
// needs { code, pendingQty, liveStock }. Returns new objects with canIssue and
// avail ("full" | "partial" | "none").
export function allocateStock(lines) {
  const left = {};
  return (lines || []).map((e) => {
    if (!(e.code in left)) left[e.code] = Math.max(0, Number(e.liveStock) || 0);
    const pending = roundQty(Number(e.pendingQty) || 0);
    const can = roundQty(Math.max(0, Math.min(pending, left[e.code])));
    left[e.code] = roundQty(left[e.code] - can);
    const avail = can > 0 && can >= pending ? "full" : can > 0 ? "partial" : "none";
    // ownCanIssue = this line against the WHOLE live stock, ignoring earlier lines. The per-line
    // "Give Material" button uses it so the operator can still choose which machine gets a scarce
    // part (the behaviour before #413); the badges, the counts and "Issue All" use the shared canIssue.
    const own = roundQty(Math.max(0, Math.min(pending, Math.max(0, Number(e.liveStock) || 0))));
    return { ...e, canIssue: can, ownCanIssue: own, avail };
  });
}

// One key per pending line for the confirmation inputs (serials / checkbox).
// Two machines short of the same item code must not share one input.
export function pendingLineKey(e) {
  if (!e) return "";
  if (e.id != null && e.id !== "") return `id:${e.id}`;
  return `${e.issueId ?? `${e.bomKey || ""}@${e.date || ""}`}::${e.code}`;
}

// A serial-entry item is issued in whole units only (one serial per unit).
// Floors canIssue and returns a message when a fraction was dropped.
export function wholeUnitsForSerial(entry) {
  const isSerial = !!entry?.isCritical && entry.outwardInputType === "serial";
  const can = Number(entry?.canIssue) || 0;
  if (!isSerial || Number.isInteger(can)) return { entry, note: "" };
  const whole = Math.floor(can);
  const note = whole > 0
    ? `${entry.name || entry.code}: serial numbers are per whole unit, so ${whole} ${entry.unit || ""} will be issued instead of ${can}; the rest stays pending.`.replace(/\s+;/, ";")
    : `${entry.name || entry.code}: serial numbers are per whole unit, and only ${can} ${entry.unit || ""} is available — nothing can be issued yet.`.replace(/\s+—/, " —");
  return { entry: { ...entry, canIssue: whole }, note };
}
