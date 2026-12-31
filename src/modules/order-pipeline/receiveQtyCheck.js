// src/modules/order-pipeline/receiveQtyCheck.js — 2026-12-31 (bug hunt C, owner 15:08). The Receive goods sheet
// refuses a decimal received qty for an item counted in "Nos" (src/shared/qtyRules.js, the same rule Inward /
// Outward / BOM issue use): the row shows the message and Confirm stays off until it is fixed. What the person
// typed is never changed. Pure: rows = buildReceiveRows(...) (src/utils/poReceive.js).
import { qtyProblem } from "../../shared/qtyRules.js";

/** One message per row ("" when the row is fine). A row with 0 received is fine (nothing is booked for it). */
export function receiveRowProblems(rows = []) {
  return (Array.isArray(rows) ? rows : []).map((r) => (r && Number(r.received) > 0 ? qtyProblem(r.received, r.unit) : ""));
}
