// SHANTAZ ERP — BOM issue as ONE atomic database save (migration 116, weak point 1, owner
// 2026-12-21 18:36). BOMDrawer calls tryAtomicIssue BEFORE its one-by-one stock moves.
// onIssueAtomic (OutwardPage → App → handleAddOutwardAtomic) answers:
//   { handled:false }                        local mode / no 116 yet → false: the drawer's old moves run
//   { handled:true, success:true, saved }    every line + outward row + shortfall rows saved → onSaved
//   { handled:true, success:false, error }   NOTHING moved (one transaction): no rollback needed; the
//                                            new machine is taken back out (as before) and onFailed
//                                            shows the same "Issue aborted — stock movement failed" box.
//                                            After a lost answer (unknown) the save may have landed, so
//                                            the machine is kept and the operator is asked to reload.
// Returns true when the atomic path handled the issue (the drawer stops), false otherwise.
export const ATOMIC_UNKNOWN_HINT = "No answer from the database — reload the page and check the stock before issuing again.";

export function atomicIssueFailMessage(ar) {
  const err = (ar && ar.error) || "rejected";
  return `Issue aborted — stock movement failed:\n${err}` + (ar && ar.unknown ? `\n\n${ATOMIC_UNKNOWN_HINT}` : "");
}

// fix/stock-retry-keys-1224 (2026-12-24) — the retry key of one BOM issue ATTEMPT. Built from stable
// inputs only: the drawer's attempt id (new each time the drawer opens, and after a confirmed save),
// the BOM, units, serial, destination / rack slot and the user's chosen lines (code, required qty,
// ticked, skipped, the qty the user TYPED). The issue / pending qty the drawer works out from live
// stock is left out: after a lost answer the stock is reloaded, and a stock-derived qty would make a
// NEW key on the next press and issue the stock twice (when stock < 2 × requirement).
// The drawer's attempt id (ref = BOMDrawer issueAttemptRef): made on the first press and kept for
// every retry of that attempt. Watcher 2026-12-24: it is ALSO kept in localStorage per user + BOM +
// serial + destination (target), because the lost-answer hint (ATOMIC_UNKNOWN_HINT) tells the user to
// reload — after a reload / reopen the SAME unsaved attempt must send the SAME key. A day-old record is
// ignored (same as the Inward attempt). Another target = another attempt. clearBomAttempt (a confirmed
// save, also "Already saved") drops it, so the next issue is a new attempt.
export const BOM_ATTEMPT_PREFIX = "erp_bom_attempt:";
// 2026-12-24 (owner 10:07, leftovers 4): kept 30 minutes (was 24 h). Risk it narrows: no serial, a lost answer that
// really saved, the user gives up → a genuine identical issue later was treated as "Already saved". 30 minutes still
// covers "reload and press again" (the ATOMIC_UNKNOWN_HINT path); see also closeBomAttempt below.
export const BOM_ATTEMPT_MAX_AGE_MS = 30 * 60 * 1000;
const localStore = () => { try { return globalThis.localStorage || null; } catch { return null; } };
export const bomAttemptKey = ({ userKey = "", bomKey = "", serialNo = "", destination = "" } = {}) => `${BOM_ATTEMPT_PREFIX}${userKey}:${bomKey}:${serialNo}:${destination}`;
export function bomAttemptId(ref, target = null, { storage = localStore(), now = Date.now() } = {}) {
  const scope = target ? bomAttemptKey(target) : "";
  if (ref.current && (ref.scope || "") === scope) return ref.current;
  let id = "";
  if (scope) { try { const d = JSON.parse(storage.getItem(scope)); if (now - d.at <= BOM_ATTEMPT_MAX_AGE_MS && typeof d.attempt === "string") id = d.attempt; } catch { id = ""; } }
  if (!id) id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  ref.current = id; ref.scope = scope;
  if (scope) { try { storage.setItem(scope, JSON.stringify({ attempt: id, at: now })); } catch { /* memory keeps it */ } }
  return id;
}
export function clearBomAttempt(ref, { storage = localStore() } = {}) {
  if (ref.scope) { try { storage.removeItem(ref.scope); } catch { /* ignore */ } }
  ref.current = null; ref.scope = "";
}

// 2026-12-24 (owner 10:07, leftovers 4): the user closes the drawer normally (✕ Close / Cancel / phone Back → Discard).
// With NO serial nothing tells two machines of the same BOM apart, so the stored attempt is dropped and the next issue
// is a new attempt. With a serial it is kept (the serial already makes a second machine another attempt). A page
// reload never runs this, so the reload-retry protection stays.
export function closeBomAttempt(ref, serialNo = "", opts = {}) {
  if (!ref || String(serialNo || "").trim()) return false;
  clearBomAttempt(ref, opts);
  return true;
}

export function bomSaveAttempt({ attemptId, bomKey, units, serialNo = "", destination = "", rackSlot = null, lines = [], issueQtys = {}, isChecked = () => true, skipped = new Set() }) {
  return {
    attemptId: String(attemptId || ""), bomKey: String(bomKey || ""), units: Number(units) || 0,
    serialNo: String(serialNo || ""), destination: String(destination || ""), rackSlot: rackSlot == null ? null : String(rackSlot),
    lines: (lines || []).map((l) => ({
      code: l.code, required: Number(l.required) || 0, ticked: isChecked(l.code) !== false, skipped: skipped.has(l.code),
      typed: issueQtys[l.code] === undefined ? null : Number(issueQtys[l.code]),
    })),
  };
}

// attemptRef (fix/stock-retry-keys-1224): the drawer's attempt-id ref; a confirmed save (also "Already
// saved") clears it, so the next issue is a new attempt with a new key.
export async function tryAtomicIssue({ onIssueAtomic, moves, payload, attempt = null, attemptRef = null, createdMachine = null, onAbortMachine = null, onSaved, onFailed }) {
  if (typeof onIssueAtomic !== "function") return false;
  let ar = null;
  try { ar = await onIssueAtomic(moves, payload, attempt); }
  catch (err) { ar = { handled: true, success: false, error: err?.message || String(err) }; }
  if (!ar || !ar.handled) return false;
  if (ar.success) { if (attemptRef) clearBomAttempt(attemptRef); onSaved(ar.saved); return true; }
  if (createdMachine && onAbortMachine && !ar.unknown) {
    try { await onAbortMachine(createdMachine.id, `stock movement refused: ${ar.error || "rejected"}`, createdMachine); } catch (err) { console.error("[BOMDrawer] abort machine failed", err); }
  }
  onFailed(atomicIssueFailMessage(ar), `${ar.error || "rejected"}`);
  return true;
}
