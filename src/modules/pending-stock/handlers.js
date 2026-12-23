// SHANTAZ ERP — Pending Stock writes (folder-replace, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/modules/inventory/handlers.js (modules/pending-stock); App.jsx calls
// createPendingStockHandlers(shell) every render, right after it builds the shell object, and
// wires the returned handlers into the pages exactly as before.
import { isSupabaseEnabled } from "../../config/env.js";
import { roundQty } from "../../shared/format.js";
import { updatePending as pendingUpdate, deletePending as pendingDelete, clearAllPending } from "../../stores/pendingStore.js";
import { makeInFlight } from "../../utils/inFlight.js";
import { settle } from "../../utils/settle.js";
import { loadAtomicStock } from "../../stores/atomicStockLoad.js";

// Used only when the shell has no inFlightRef (unit-test harnesses); App.jsx always passes one.
const FALLBACK_IN_FLIGHT = makeInFlight();
// settle() (src/utils/settle.js): a store call that throws counts as a failed save, never an unhandled rejection.
// One key per pending row: its database id, or (not saved yet) the fields that name it.
const rowKey = (p) => (p.id != null ? `id:${p.id}` : `k:${p.issueId ?? ""}::${p.code}::${p.bomKey ?? ""}::${p.date ?? ""}`);

export function createPendingStockHandlers(shell) {
  const { canDo, flashStockError, handleUpdateStock, inFlightRef, items, logAudit, notSaved, notifyMachineComplete, pendingLog, setPendingLog,
    applyServerStock, reconcileItems, saveFailed } = shell;
  // Hardening B #4/#9 — in-flight locks freed when the call finishes (never on a timer).
  const locked = (key, fn) => (inFlightRef?.current || FALLBACK_IN_FLIGHT).run(key, fn);

  // 2026-12-21 (migration 116, weak point 1) — Give Material on one SAVED pending row in ONE
  // database save with a retry key (pending_fulfil_atomic): stock out + the row reduced / removed
  // together, compare-and-set on the qty this screen read. Before, the stock moved first and the row
  // was a second request; a dropped network between them left stock gone with the shortfall still
  // open (the app then had to put the stock back). Answers { missing } (no 116 yet → old path),
  // { success } or { success:false, conflict?, error } — the red toast is already shown.
  const fulfilRowAtomic = async (row, qty, label) => {
    const name = row.name || row.code;
    let atomic;
    try { atomic = await loadAtomicStock(); } catch { return { missing: true }; }   // not loaded: nothing was sent
    let r;
    try {
      r = await atomic.pendingFulfilOnce({ pendingId: row.id, qty, expectedPendingQty: Number(row.pendingQty), label });
    } catch (e) { r = { success: false, error: e?.message || String(e), unknown: true }; }
    if (r && r.missing) return { missing: true };
    if (!r || !r.success) {
      if (r && r.conflict) {
        flashStockError(`${name}: Already given on another device — no stock was taken. Refresh and check the line.`);
        return { success: false, conflict: true, error: "Already given on another device" };
      }
      const err = (r && r.error) || "not saved";
      if (typeof saveFailed === "function") saveFailed("Pending fulfil", err);
      flashStockError(`${name}: ${err}`);
      if (typeof reconcileItems === "function") reconcileItems();   // show the database stock
      return { success: false, error: err };
    }
    // duplicate (2026-12-23): given by an earlier press whose answer was lost — nothing moved now;
    // r.after_stock is then the stock read fresh from the database (stockSaveAttempt.js saveOnce).
    if (typeof applyServerStock === "function") applyServerStock(row.category, row.code, -qty, label, r.after_stock);
    return { success: true, remaining: Number(r.remaining) || 0, duplicate: r.duplicate };
  };

  // Hardening B #9: the permission is checked here as well as on the button, one clear at a time,
  // and the delete is awaited — if the database refuses, every line comes back on screen with the
  // red "Not saved" toast, and the audit row is written only after the database said yes.
  const handleClearPending = () => locked("pending-clear", clearPending);
  const clearPending = async () => {
    if (typeof canDo !== "function" || !canDo("pending", "clear")) {
      flashStockError("You do not have permission to clear pending stock.");
      return { success: false, error: "not allowed" };
    }
    // One tap wiped every machine's shortfall with no way back — and on the
    // Outward page the button just says "Clear", which reads like "hide this
    // banner". Both entry points now ask first.
    const n = pendingLog.length;
    if (n === 0) return { success: false, error: "nothing to clear" };
    if (!window.confirm(`Delete ALL ${n} pending stock line${n === 1 ? "" : "s"} for every machine?\n\nThis cannot be undone. The shortfalls will no longer be tracked.`)) return { success: false, cancelled: true };
    const snapshot = pendingLog;
    setPendingLog([]);
    if (isSupabaseEnabled()) {
      const r = await settle(clearAllPending());
      if (!r.success) {
        setPendingLog((prev) => {
          const have = new Set(prev.map(rowKey));
          return [...snapshot.filter((p) => !have.has(rowKey(p))), ...prev];
        });
        notSaved("Pending clear", r.error);
        return { success: false, error: r.error };
      }
    }
    logAudit({ type: "pending_cleared", module: "Pending", action: `All pending stock cleared (${n} line${n === 1 ? "" : "s"})`, ref: "",
               details: { lines: snapshot.map((p) => `${p.bomKey || ""}${p.serialNo ? ` [${p.serialNo}]` : ""} ${p.code}×${p.pendingQty}`) } });
    return { success: true };
  };

  // handleFulfillPending is the single-row Pending-Stock fulfillment handler.
  // Owns the full mutation: stock move → pending-row reduction → audit event.
  // Matches handleFulfillGroup's contract so the two handlers are symmetric.
  //
  // criticalInput (migration 026) carries the operator's checkbox/serial
  // confirmation when the item is flagged Critical — null for non-critical
  // outward and for the system auto-fulfill paths (inward / receive-PO,
  // which call their own reducer inline and never route through here).
  const handleFulfillPending = async (entry, issuedQty, criticalInput = null) => {
    const sameLine = (p) => entry.issueId
      ? (p.issueId === entry.issueId && p.code === entry.code)
      : (p.code === entry.code && p.bomKey === entry.bomKey && p.date === entry.date);
    // Bug hunt 2026-12-07 — the line's OWN row first (by id), like handleFulfillGroup: two lines of
    // one machine with the same item code matched the first one, which was saved instead, and both
    // were reduced on screen. A saved row is then matched by its id only.
    const matchedRow = (entry.id != null && pendingLog.find((p) => p.id === entry.id)) || pendingLog.find(sameLine);
    const matched = (p) => (matchedRow && matchedRow.id != null ? p.id === matchedRow.id : sameLine(p));
    // Hardening B #4: with Supabase a row that is not saved yet (no id) cannot be reduced in the
    // database — issuing against it took the stock while the shortfall stayed open there.
    if (isSupabaseEnabled() && matchedRow && matchedRow.id == null) {
      flashStockError(`${entry.name || entry.code}: this pending line is still being saved — try again in a moment`);
      return { success: false, issuedQty: 0, error: "Pending line not saved yet" };
    }
    // Clamp to what is actually on hand AND to what is still short (hardening B #4: never issue
    // more than the shortfall needs). Without the stock clamp, issuing more than the stock available
    // reduces the pending row by the full amount while handleUpdateStock only moves what exists —
    // the shortfall silently disappears. qty === issuedQty whenever stock and shortfall are
    // sufficient (the normal case), so this only changes the over-issue edges.
    const onHand = items[entry.category]?.find((i) => i.code === entry.code)?.stock ?? 0;
    const short  = matchedRow ? Math.max(0, Number(matchedRow.pendingQty) || 0) : 0;
    const qty = roundQty(Math.max(0, Math.min(Number(issuedQty) || 0, onHand, short)));
    if (qty <= 0) {
      const error = !matchedRow || short <= 0 ? "Nothing is pending on this line any more" : "No stock on hand to issue";
      flashStockError(`${entry.name || entry.code}: ${error.toLowerCase()}`);
      return { success: false, issuedQty: 0, error };
    }
    // Move stock first and WAIT. On a Supabase failure handleUpdateStock reverts
    // the optimistic UI to DB truth, so we must not touch pending_log — otherwise
    // the stock comes back but the shortfall is already gone. Local mode always
    // resolves success, so this is a no-op delay there.
    // 116 — one atomic database save for a saved row (old two-step path below when 116 is not installed).
    let atomicDone = false;
    if (isSupabaseEnabled() && matchedRow && matchedRow.id != null) {
      const ar = await fulfilRowAtomic({ ...matchedRow, category: matchedRow.category || entry.category, name: entry.name || matchedRow.name }, qty, `Fulfill: ${entry.bomKey}`);
      if (!ar.missing) {
        if (!ar.success) return { success: false, issuedQty: 0, ...(ar.conflict ? { conflict: true } : {}), error: ar.error };
        atomicDone = ar;   // 2026-12-23: the answer (truthy), so .duplicate reaches the page
      }
    }
    const moveRes = atomicDone ? null : await handleUpdateStock(entry.category, entry.code, -qty, `Fulfill: ${entry.bomKey}`);
    if (moveRes && moveRes.success === false) return { success: false, issuedQty: 0, error: moveRes.error || "Stock move failed" };

    const issuedQtyApplied = qty;
    // Hardening B #4: save the pending row and WAIT. If it fails, the stock goes back (the shortfall
    // is still open in the database, so the material must not leave the store) and the screen keeps
    // the line as it was, with the red "Not saved" toast.
    if (isSupabaseEnabled() && matchedRow && matchedRow.id != null && !atomicDone) {
      const rem = roundQty(matchedRow.pendingQty - issuedQtyApplied);
      // 2026-12-07 (data-safety C-6) — compare-and-set on the qty this screen read: a second
      // device giving against the same line gets zero rows (conflict) instead of both writing.
      const cas = { expectedPendingQty: Number(matchedRow.pendingQty) };
      const r = rem > 0
        ? await settle(pendingUpdate(matchedRow.id, { pendingQty: rem, issueQty: roundQty((matchedRow.issueQty || 0) + issuedQtyApplied) }, cas))
        : await settle(pendingDelete(matchedRow.id, cas));
      if (!r.success) {
        await handleUpdateStock(entry.category, entry.code, qty, `Fulfill undone (not saved): ${entry.bomKey}`);
        if (r.conflict) {
          flashStockError(`${entry.name || entry.code}: Already given on another device — the stock was put back. Refresh and check the line.`);
          return { success: false, issuedQty: 0, conflict: true, error: "Already given on another device" };
        }
        notSaved(rem > 0 ? "Pending update" : "Pending delete", r.error);
        return { success: false, issuedQty: 0, error: r.error || "Pending line not saved" };
      }
    }
    // 2b71bbc — functional-form setPendingLog + hoisted reducer so successive
    // Give Material clicks on different rows stack correctly even inside the
    // same React batch.
    const applyFulfill = (list) => list.reduce((acc, p) => {
      if (matched(p)) {
        const rem = roundQty(p.pendingQty - issuedQtyApplied);
        if (rem > 0) acc.push({ ...p, pendingQty: rem, issueQty: roundQty((p.issueQty || 0) + issuedQtyApplied) });
      } else { acc.push(p); }
      return acc;
    }, []);
    const newLog = applyFulfill(pendingLog);
    setPendingLog((prev) => applyFulfill(prev));
    notifyMachineComplete(entry.issueId, newLog);
    logAudit({
      type: "pending_fulfilled", module: "Pending",
      action: `Fulfilled: ${entry.name || entry.code} × ${issuedQtyApplied}`,
      ref: entry.issueId || entry.code,
      itemCode: entry.code, itemName: entry.name || entry.code,
      qty: issuedQtyApplied, serialNo: entry.serialNo || "",
      details: {
        bomKey: entry.bomKey,
        criticalInput: criticalInput || undefined,
      },
    });
    return { success: true, issuedQty: issuedQtyApplied, remaining: matchedRow ? Math.max(0, roundQty(matchedRow.pendingQty - issuedQtyApplied)) : undefined, duplicate: atomicDone.duplicate };
  };

  // Atomic batch fulfillment for "Give All" — avoids stale-closure issues.
  // itemsToFulfill may carry a per-line `criticalInput` from the PendingPage
  // confirmation modal (migration 026); it's forwarded into the audit payload
  // so compliance queries can see which serials / checkboxes closed the row.
  // Hardening B #4: one "Issue All Available" per machine at a time (App.jsx wires this prop without
  // a guard, so a double tap issued everything twice).
  const handleFulfillGroup = (issueId, itemsToFulfill) => locked(`fulfill-group:${issueId}`, () => fulfillGroup(issueId, itemsToFulfill));
  const fulfillGroup = async (issueId, itemsToFulfill) => {
    // Same guards as handleFulfillPending: never take more than is on hand (an over-issue floored
    // stock at 0 while the pending row dropped by the full amount — the shortfall just disappeared),
    // never more than the row is still short (hardening B #4), and only reduce the pending rows whose
    // stock move actually went through. Lines are matched to their OWN pending row (by id), so two
    // lines with the same item code are no longer both reduced by one line's qty.
    const findRow = (e) => pendingLog.find((p) => p.issueId === issueId && (e.id != null ? p.id === e.id : rowKey(p) === rowKey({ ...e, issueId })));
    const onHandLeft = {};
    const shortLeft = {};
    const clamped = (itemsToFulfill || []).map((e) => {
      const row = findRow(e);
      if (!row || (isSupabaseEnabled() && row.id == null)) return { ...e, canIssue: 0 };
      const k = rowKey(row);
      if (!(k in shortLeft)) shortLeft[k] = Math.max(0, Number(row.pendingQty) || 0);
      if (!(e.code in onHandLeft)) onHandLeft[e.code] = items[e.category]?.find((i) => i.code === e.code)?.stock ?? 0;
      const can = roundQty(Math.max(0, Math.min(Number(e.canIssue) || 0, onHandLeft[e.code], shortLeft[k])));
      onHandLeft[e.code] = roundQty(onHandLeft[e.code] - can);
      shortLeft[k] = roundQty(shortLeft[k] - can);
      return { ...e, canIssue: can, row };
    }).filter((e) => e.canIssue > 0);
    const requested = (itemsToFulfill || []).length;
    if (clamped.length === 0) { flashStockError("No stock on hand to issue"); return { success: false, issuedLines: 0, failedLines: requested, issuedQty: 0, error: "No stock on hand to issue" }; }
    // 116 — Supabase: one atomic save per pending row (stock + row together; a row that fails moves
    // nothing, the others still go — the same partial result as before). The first row tells whether
    // 116 is installed; without it the old two-step path below runs for every line.
    let atomicIssued = null, duplicate;
    if (isSupabaseEnabled()) {
      const groups = [];
      for (const e of clamped) {
        const g = groups.find((x) => rowKey(x.row) === rowKey(e.row));
        if (g) { g.qty = roundQty(g.qty + e.canIssue); g.lines.push(e); } else groups.push({ row: e.row, qty: e.canIssue, lines: [e], bomKey: e.bomKey, category: e.category, name: e.name });
      }
      const run = (g) => fulfilRowAtomic({ ...g.row, category: g.row.category || g.category, name: g.name || g.row.name }, g.qty, `Fulfill: ${g.bomKey}`);
      const first = groups.length ? await run(groups[0]) : { missing: true };
      if (!first.missing) {
        const rest = await Promise.all(groups.slice(1).map((g) => run(g).catch((e) => ({ success: false, error: e?.message || String(e) }))));
        const answers = [first, ...rest];
        atomicIssued = groups.filter((g, i) => answers[i] && answers[i].success).flatMap((g) => g.lines);
        duplicate = answers.some((a) => a.duplicate);   // 2026-12-23: a row an earlier press already gave
        if (atomicIssued.length === 0) return { success: false, issuedLines: 0, failedLines: requested, issuedQty: 0, error: answers.some((a) => a && a.conflict) ? "Already given on another device" : "Stock move failed" };
      }
    }
    const moves = atomicIssued ? [] : await Promise.all(clamped.map((e) =>
      Promise.resolve(handleUpdateStock(e.category, e.code, -e.canIssue, `Fulfill: ${e.bomKey}`))
        .then((r) => ({ e, ok: !(r && r.success === false) }), () => ({ e, ok: false }))
    ));
    let issued = atomicIssued || moves.filter((m) => m.ok).map((m) => m.e);
    if (issued.length === 0) return { success: false, issuedLines: 0, failedLines: requested, issuedQty: 0, error: "Stock move failed" };
    // qty per pending row (a row can only appear once per call, but add up to be safe).
    const sumByRow = (list) => list.reduce((m, e) => { const k = rowKey(e.row); m[k] = roundQty((m[k] || 0) + e.canIssue); return m; }, {});
    if (isSupabaseEnabled() && !atomicIssued) {
      // Save each affected row and WAIT. A row whose save failed gets its stock back and stays as it
      // was on screen (red "Not saved" toast) — the shortfall is still open in the database.
      const byRow = sumByRow(issued);
      const rows = Object.keys(byRow).map((k) => issued.find((e) => rowKey(e.row) === k).row);
      const saved = await Promise.all(rows.map(async (p) => {
        const can = byRow[rowKey(p)];
        const rem = roundQty(p.pendingQty - can);
        const cas = { expectedPendingQty: Number(p.pendingQty) };   // data-safety C-6, as above
        const r = rem > 0
          ? await settle(pendingUpdate(p.id, { pendingQty: rem, issueQty: roundQty((p.issueQty || 0) + can) }, cas))
          : await settle(pendingDelete(p.id, cas));
        if (!r.success && r.conflict) flashStockError(`${p.name || p.code}: Already given on another device — the stock was put back. Refresh and check the line.`);
        else if (!r.success) notSaved(rem > 0 ? "Pending group-update" : "Pending group-delete", r.error);
        return { k: rowKey(p), ok: r.success };
      }));
      const failedRows = new Set(saved.filter((x) => !x.ok).map((x) => x.k));
      if (failedRows.size) {
        const undo = issued.filter((e) => failedRows.has(rowKey(e.row)));
        await Promise.all(undo.map((e) => Promise.resolve(handleUpdateStock(e.category, e.code, e.canIssue, `Fulfill undone (not saved): ${e.bomKey}`)).catch(() => null)));
        issued = issued.filter((e) => !failedRows.has(rowKey(e.row)));
        if (issued.length === 0) return { success: false, issuedLines: 0, failedLines: requested, issuedQty: 0, error: "Pending lines not saved" };
      }
    }
    itemsToFulfill = issued.map(({ row: _row, ...e }) => e);
    const canByRow = sumByRow(issued);
    // 2b71bbc — functional-form setPendingLog + hoisted reducer so Fulfill All
    // on multiple groups stacks instead of overwriting earlier updates.
    const applyFulfill = (list) => list.reduce((acc, p) => {
      if (p.issueId !== issueId) { acc.push(p); return acc; }
      const can = canByRow[rowKey(p)];
      if (!can) { acc.push(p); return acc; }
      const rem = roundQty(p.pendingQty - can);
      if (rem > 0) acc.push({ ...p, pendingQty: rem, issueQty: roundQty((p.issueQty || 0) + can) });
      return acc;
    }, []);
    const newLog = applyFulfill(pendingLog);
    setPendingLog((prev) => applyFulfill(prev));
    notifyMachineComplete(issueId, newLog);
    const criticalConfirmations = itemsToFulfill
      .filter((e) => e && e.criticalInput)
      .map((e) => ({ code: e.code, name: e.name, qty: e.canIssue, input: e.criticalInput }));
    logAudit({
      type: "pending_fulfilled", module: "Pending",
      action: `Batch Fulfilled: ${itemsToFulfill.length} items for Issue #${issueId}`,
      ref: String(issueId),
      qty: roundQty(itemsToFulfill.reduce((s, e) => s + e.canIssue, 0)),
      details: {
        items: itemsToFulfill.map((e) => `${e.code}×${e.canIssue}`),
        criticalConfirmations: criticalConfirmations.length ? criticalConfirmations : undefined,
      },
    });
    return {
      success: true,
      issuedLines: itemsToFulfill.length,
      failedLines: requested - itemsToFulfill.length,
      issuedQty: roundQty(itemsToFulfill.reduce((s, e) => s + e.canIssue, 0)),
      duplicate,
    };
  };

  return { handleClearPending, handleFulfillPending, handleFulfillGroup };
}
