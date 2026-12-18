// src/modules/machine-tracker/partsBlockingGate.js — who sees "Parts machines are waiting for"
// (owner 2026-12-18 11:14, item 7): admin, a department head / production head, or Stores (can receive
// parts). Kept apart from partsBlocking.js so the panel itself can load in its own chunk. Pure.
export function canSeePartsBlocking({ isAdmin = false, isHead = false, canReceiveParts = false } = {}) {
  return !!(isAdmin || isHead || canReceiveParts);
}
