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

export async function tryAtomicIssue({ onIssueAtomic, moves, payload, createdMachine = null, onAbortMachine = null, onSaved, onFailed }) {
  if (typeof onIssueAtomic !== "function") return false;
  let ar = null;
  try { ar = await onIssueAtomic(moves, payload); }
  catch (err) { ar = { handled: true, success: false, error: err?.message || String(err) }; }
  if (!ar || !ar.handled) return false;
  if (ar.success) { onSaved(ar.saved); return true; }
  if (createdMachine && onAbortMachine && !ar.unknown) {
    try { await onAbortMachine(createdMachine.id, `stock movement refused: ${ar.error || "rejected"}`, createdMachine); } catch (err) { console.error("[BOMDrawer] abort machine failed", err); }
  }
  onFailed(atomicIssueFailMessage(ar), `${ar.error || "rejected"}`);
  return true;
}
