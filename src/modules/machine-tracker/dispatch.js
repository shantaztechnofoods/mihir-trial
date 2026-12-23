// src/modules/machine-tracker/dispatch.js — 2026-12-18 (owner 11:18 IST, item 11): Dispatch step after Ready.
// "Dispatch slip: after a machine is Ready there is a 'Sent' step — vehicle number, date, photo; a gate pass prints."
// Pure rules only (unit tested in tests/mtDispatch.test.mjs). A dispatched machine keeps status "completed" and
// stage "Ready" — nothing in the existing stage logic changes; the dispatch is an extra record on top
// (machine.dispatch, migration 114). Undo (Admin / Super Admin, reason) clears it; the gate pass number is never reused.

import { isAdminUser } from "../../utils/stockEntryUndo.js";
import { isMachineDispatched as isDispatched } from "../../utils/readyRule.js";

export const MACHINE_DISPATCHED = "machine_dispatched";
export const MACHINE_DISPATCH_UNDONE = "machine_dispatch_undone";
export const DISPATCH_ACTION = "dispatch";   // canDo("machines", "dispatch")
export const DISPATCH_LOCAL_SEQ_KEY = "erp_gate_pass_seq";
export const DISPATCH_LOCAL_LOG_KEY = "erp_machine_dispatches";
export const VEHICLE_HINT = "e.g. GJ 05 AB 1234";
export const DISPATCH_PHOTO_MAX_EDGE = 1280;
export const DISPATCH_PHOTO_MAX_CHARS = 1_400_000;   // ≈ 1 MB of JPEG as a data URL (DB CHECK matches)

/** A machine counts as dispatched when it carries an active dispatch record. */
export { isMachineDispatched as isDispatched } from "../../utils/readyRule.js";   // 2026-12-23 (owner 18:22, MT audit fix 6): the ONE rule (utils/readyRule.js)

/** Ready (Trial Certificate accepted) and not yet dispatched. */
export const canBeDispatched = (m) => !!(m && m.status === "completed" && !isDispatched(m));

export const canDispatch = (canDo) => typeof canDo === "function" && !!canDo("machines", DISPATCH_ACTION);
export const canUndoDispatch = (user) => isAdminUser(user);

/** "gj05ab 1234" → "GJ05AB 1234": upper case, single spaces, no stray symbols. */
export function normalizeVehicle(v) {
  return String(v || "").toUpperCase().replace(/[^A-Z0-9 -]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Indian registration plates: state (2 letters) + RTO (1-2 digits) + series (0-3 letters) + 1-4 digits, e.g.
 * GJ05AB1234, MH 12 DE 4321, DL 1C 0001; BH series 22 BH 1234 AA. A typed plate that does not match is still
 * accepted when it has 5+ letters/digits (temporary / trade plates), so the form never blocks a real truck.
 */
export function vehicleLooksValid(v) {
  const s = normalizeVehicle(v).replace(/[ -]/g, "");
  if (/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/.test(s)) return true;
  if (/^\d{2}BH\d{4}[A-Z]{1,2}$/.test(s)) return true;
  return s.length >= 5 && /[A-Z]/.test(s) && /\d/.test(s);
}

/** While typing: upper case, no stray symbols, single spaces — but a trailing space is kept, so "GJ 05" can be typed
 *  (normalizeVehicle trims; it runs on save). */
export const typingVehicle = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9 -]/g, "").replace(/\s+/g, " ").replace(/^ /, "");

const phoneDigits = (p) => String(p || "").replace(/\D/g, "");

/** The details as they are saved (trimmed; vehicle normalized). */
export function cleanDispatchForm(f = {}) {
  const t = (k) => String(f[k] == null ? "" : f[k]).trim();
  return {
    customer: t("customer"),
    dispatchDate: t("dispatchDate"),
    vehicleNo: normalizeVehicle(f.vehicleNo),
    driverName: t("driverName"),
    driverPhone: t("driverPhone"),
    transporter: t("transporter"),
    invoiceNo: t("invoiceNo"),
    address: t("address"),
    notes: t("notes"),
    signatureSvg: f.signatureSvg || "",
  };
}

/**
 * Validation for the Dispatch sheet. Returns the FIRST wrong field (the sheet turns only that box red, shakes it and
 * scrolls to it — owner rule "only the red box") plus the whole list.
 */
export function validateDispatch(form = {}, { todayIso = "", customerRequired = true } = {}) {
  const f = cleanDispatchForm(form);
  const errors = [];
  if (customerRequired && !f.customer) errors.push("customer");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dispatchDate) || (todayIso && f.dispatchDate > todayIso)) errors.push("dispatchDate");
  if (!f.vehicleNo || !vehicleLooksValid(f.vehicleNo)) errors.push("vehicleNo");
  const ph = phoneDigits(f.driverPhone);
  if (f.driverPhone && (ph.length < 10 || ph.length > 13)) errors.push("driverPhone");
  if (!f.signatureSvg) errors.push("signature");
  return { ok: errors.length === 0, first: errors[0] || null, errors, value: f };
}

/** GP-2026-0001 */
export const formatGatePassNo = (year, seq) => `GP-${year}-${String(Math.max(1, Number(seq) || 1)).padStart(4, "0")}`;

/**
 * Local (no database) gate pass number. Read-increment-write happens in ONE synchronous step on the given storage, so
 * two dispatches started at the same moment in this tab can never get the same number. Supabase mode does the same
 * under a row lock in dispatch_machine() (migration 114): INSERT … ON CONFLICT DO UPDATE … RETURNING.
 */
export function nextLocalGatePassNo(storage, year) {
  let seqs = {};
  try { seqs = JSON.parse(storage.getItem(DISPATCH_LOCAL_SEQ_KEY) || "{}") || {}; } catch { seqs = {}; }
  const n = (Number(seqs[year]) || 0) + 1;
  seqs[year] = n;
  storage.setItem(DISPATCH_LOCAL_SEQ_KEY, JSON.stringify(seqs));
  return formatGatePassNo(year, n);
}

/**
 * The machine record after a dispatch event. Pure reducer:
 *   { type: "dispatch", record }   → machine.dispatch = record (refused when not Ready or already dispatched)
 *   { type: "undo", at, by, reason } → machine.dispatch = null (refused when not dispatched)
 * Returns { machine, error }.
 */
export function dispatchReduce(machine, ev = {}) {
  if (!machine) return { machine, error: "Machine not found" };
  if (ev.type === "dispatch") {
    if (machine.status !== "completed") return { machine, error: "Only a Ready machine can be dispatched." };
    if (isDispatched(machine)) return { machine, error: `Already dispatched (${machine.dispatch.gatePassNo}).` };
    if (!ev.record || !ev.record.gatePassNo) return { machine, error: "Gate pass number missing." };
    return { machine: { ...machine, dispatch: { ...ev.record } }, error: null };
  }
  if (ev.type === "undo") {
    if (!isDispatched(machine)) return { machine, error: "This machine is not dispatched." };
    if (String(ev.reason || "").trim().length < 3) return { machine, error: "Write the reason for undoing the dispatch." };
    return { machine: { ...machine, dispatch: null }, error: null };
  }
  return { machine, error: "Unknown dispatch action" };
}

/** Search the Dispatched list by customer, serial, vehicle, gate pass no. or model. */
export function dispatchSearchHit(m, q) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return true;
  const d = (m && m.dispatch) || {};
  return [d.customer, m.serialNo, d.vehicleNo, String(d.vehicleNo || "").replace(/\s/g, ""), d.gatePassNo, m.bomKey, m.bomLabel, d.transporter, d.invoiceNo]
    .some((x) => String(x || "").toLowerCase().includes(s));
}

/** Newest dispatch first. */
export const dispatchedMachines = (machineLog) => (machineLog || []).filter(isDispatched)
  .sort((a, b) => String(b.dispatch.dispatchedAt || "").localeCompare(String(a.dispatch.dispatchedAt || "")));

/** Prefill: customer and delivery address are known only from the Trial Certificate (SRM form: customer / location). */
export function dispatchPrefill(machine, todayIso) {
  const c = (machine && machine.trialCertificate) || {};
  const customer = String(c.customer || c.customerName || "").trim();
  return {
    customer, customerKnown: !!customer,
    dispatchDate: todayIso, vehicleNo: "", driverName: "", driverPhone: "", transporter: "", invoiceNo: "",
    address: String(c.deliveryAddress || c.location || "").trim(), notes: "", signatureSvg: "",
  };
}
