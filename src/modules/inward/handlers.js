// SHANTAZ ERP — Inward writes (folder-replace, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/modules/inventory/handlers.js (modules/inward); App.jsx calls
// createInwardHandlers(shell) every render, right after it builds the shell object, and
// wires the returned handlers into the pages exactly as before.
import { isSupabaseEnabled } from "../../config/env.js";
import { roundQty } from "../../shared/format.js";
import { fulfilPendingOnInward } from "../../stores/pendingStore.js";
import { canUndoEntry, checkInwardUndoStock, isAdminUser, undoKey, undoMovementFor, entryTimeMs, isEntryUndone, undoneInfo, undoneMapFromAudit, UNDO_AUDIT_TYPE } from "../../utils/stockEntryUndo.js";
import { fetchRecentAuditByTypeChecked } from "../../auth/auditStore.js";
import { makeInFlight } from "../../utils/inFlight.js";
import { applySavedInwardRow } from "../../utils/stockEntryUndo.js";
import { createInward, latestInwardId, findInwardRowAfter } from "../../stores/inwardStore.js";
import { saveWithRetry, idempotentSave } from "../../utils/handoverLogic.js";
import { settle } from "../../utils/settle.js";
import { loadAtomicStock } from "../../stores/atomicStockLoad.js";
import { inwardToRow, inwardFromRow } from "../../stores/inwardStore.js";

// Used only when the shell has no inFlightRef (unit-test harnesses); App.jsx always passes one.
const FALLBACK_IN_FLIGHT = makeInFlight();

export function createInwardHandlers(shell) {
  const { handleUpdateStock, items, logAudit, notSaved, notifyMachineComplete, pendingLog, reconcileItems, setPendingLog,
    canDo, currentUser, inFlightRef, setInwardLog, setOutwardLog, undoneEntryMap, applyServerStock, flashStockError, saveFailed } = shell;
  // Hardening H3 (2026-12-09): one write per record at a time, the same lock as vendors / order-pipeline.
  // A second tap while the first save is still running gets { success:false, busy:true } (no second write);
  // the key is freed when the first call finishes (success, failure or throw), never on a timer.
  const locked = (key, fn) => (inFlightRef?.current || FALLBACK_IN_FLIGHT).run(key, fn);

  // 2026-12-17 (data-safety hunt #4, owner 16:40) — the manual inward row (moved from the inline
  // onAddInward in App.jsx, same behaviour on screen). The stock has ALREADY moved when this runs,
  // and this row is the only record of where it came from: before, createInward was called once
  // and a dropped answer lost the row for good. Now it is the same pattern as Outward
  // (outward/handlers.js saveOutwardRow): saveWithRetry (3 tries with backoff) + idempotentSave, so a
  // retry first looks for the row an earlier try may have written (id above the one read before the
  // first try) and adopts it — never a second row.
  const saveInwardRow = async (entry) => {
    const base = await settle(latestInwardId());
    const before = base.success ? base.id : null;
    const save = idempotentSave({
      find: () => (before == null ? { success: false, error: "could not check what was already saved" } : findInwardRowAfter(entry, before)),
      create: () => createInward(entry),
    });
    return saveWithRetry(save, { attempts: 3 });
  };
  // 2026-12-21 (migration 116, weak point 1) — the Inward page's stock + register row in ONE
  // database save with a retry key (inward_save_atomic). Before, the stock moved first
  // (handleUpdateStock) and the inward_log row was a second request; a dropped network between
  // the two left stock added with no inward row. Answers like handleUpdateStock
  // ({ success:false } = nothing saved, the red toast is already shown) plus `saved`, the stored
  // row, which the page hands to handleAddInward so the row is not inserted a second time.
  // Local mode, or a database without 116: exactly the old handleUpdateStock call.
  // attempt (fix/stock-retry-keys-1224, 2026-12-24): the Inward page's form-fill attempt id. The key is
  // reused only for retries of that unsaved attempt; a new entry (new attempt) gets a new key, so a
  // genuine second identical inward is never skipped as "Already saved".
  const handleInwardSave = async ({ category, code, qty, entry, attempt = null }) => {
    const oldPath = () => handleUpdateStock(category, code, qty, "Inward");
    if (!isSupabaseEnabled()) return oldPath();
    const name = entry?.item || code;
    let atomic;
    try { atomic = await loadAtomicStock(); } catch { return oldPath(); }   // not loaded: nothing was sent
    let r;
    try {
      // 2026-12-23 (fix/atomic-retry-key): one key per logical save (stockSaveAttempt.js), reused on
      // every retry / repeated Save press / reload until the save is confirmed.
      r = await atomic.inwardSaveOnce({ itemCode: code, qty: Number(qty), row: inwardToRow({ ...(entry || {}), code, qty }), attempt });
    } catch (e) { r = { success: false, error: e?.message || String(e), unknown: true }; }
    if (r && r.missing) return oldPath();
    if (!r || !r.success) {
      const err = (r && r.error) || "not saved";
      if (typeof saveFailed === "function") saveFailed("Inward", err);
      if (typeof flashStockError === "function") flashStockError(`${name}: ${err}`);
      reconcileItems();   // show the database stock (after a lost answer it may already include this inward)
      return { success: false, error: err };
    }
    // duplicate (2026-12-23): the first press already saved it (its answer was lost) and nothing moved
    // now — r.after_stock is then the stock read fresh from the database (stockSaveAttempt.js saveOnce).
    applyServerStock(category, code, Number(qty), "Inward", r.after_stock);
    return { success: true, saved: r.row ? inwardFromRow(r.row) : null, duplicate: !!r.duplicate };
  };

  const handleAddInward = (entry, savedRow = null) => {
    // 116 — the row is already stored by handleInwardSave (same transaction as the stock):
    // show it with its database id, write the same audit row, and do NOT insert it again.
    if (savedRow && savedRow.id != null && isSupabaseEnabled()) {
      setInwardLog((prev) => [{ ...entry, id: savedRow.id, createdAt: savedRow.createdAt || entry.createdAt || "" }, ...prev]);
      logAudit({ type: "inward_manual", module: "Inward", action: `Manual Inward: ${entry.item} × ${entry.qty}`, ref: entry.code, itemCode: entry.code, itemName: entry.item, vendor: entry.vendor, qty: entry.qty, details: { unit: entry.unit, notes: entry.notes } });
      return Promise.resolve({ success: true, entry: savedRow });
    }
    const sb = isSupabaseEnabled();
    setInwardLog((prev) => [sb ? { ...entry, savePending: true } : entry, ...prev]);
    const saved = sb
      ? saveInwardRow(entry).then((r) => {
          setInwardLog((prev) => applySavedInwardRow(prev, entry.id, r?.success ? (r.entry || r.found || null) : null));
          if (!r?.success) notSaved("Manual inward", r?.error);
          return r;
        }, (e) => { setInwardLog((prev) => applySavedInwardRow(prev, entry.id, null)); notSaved("Manual inward", e); return { success: false, error: e?.message || String(e) }; })
      : Promise.resolve({ success: true });
    logAudit({ type: "inward_manual", module: "Inward", action: `Manual Inward: ${entry.item} × ${entry.qty}`, ref: entry.code, itemCode: entry.code, itemName: entry.item, vendor: entry.vendor, qty: entry.qty, details: { unit: entry.unit, notes: entry.notes } });
    return saved;
  };

  const handleInwardComplete = async (code, category, inwardQty) => {
    // Auto-fulfill pending entries for this item with the newly received stock
    if (category && inwardQty > 0) {
      // 074 — with Supabase only saved rows (with an id) can be fulfilled in
      // the database transaction; a row still being saved is left for later.
      const pendingForCode = pendingLog.filter((p) => p.code === code && p.pendingQty > 0 && (p.id || !isSupabaseEnabled()));
      if (pendingForCode.length > 0) {
        let remaining = inwardQty;
        let totalToDeduct = 0;
        const fulfillments = [];
        for (const p of pendingForCode) {
          if (remaining <= 0) break;
          // 2026-12-17 (hunt #13): every qty here rounded with roundQty, the same helper Pending Stock uses.
          const canFulfill = roundQty(Math.min(p.pendingQty, remaining));
          // Bug hunt 2026-12-07 — rounded: 0.7 - 0.4 is 0.29999999999999993 in JS, which left a
          // ghost 5e-17 shortfall on the next row (on screen and in pending_log via the RPC).
          remaining = roundQty(remaining - canFulfill);
          totalToDeduct = roundQty(totalToDeduct + canFulfill);
          fulfillments.push({ entry: p, canFulfill });
        }
        if (totalToDeduct > 0) {
          // Wait for the move: if it is refused (Supabase), the stock stays in
          // the store, so the shortfalls must stay open too.
          if (isSupabaseEnabled()) {
            // 074 — stock out + pending rows in ONE database transaction
            // (fulfil_pending_on_inward): before, the stock left first and the
            // pending update could then be refused, leaving the shortfall open.
            // Bug hunt 2026-12-07 — a network throw becomes the same red toast (InwardPage does not
            // await this handler, so a throw was an unhandled rejection with no message).
            let fr;
            try {
              fr = await fulfilPendingOnInward(code, fulfillments.map(({ entry, canFulfill }) => ({ id: entry.id, qty: canFulfill })));
            } catch (e) { fr = { success: false, error: e?.message || String(e) }; }
            fr = fr || { success: false, error: "no result" };
            if (!fr.success) {
              // Nothing moved (one transaction): stock stays in the store, the
              // shortfall stays open — say so (red "Not saved" toast, #347).
              notSaved("Inward: pending fulfil", `${fulfillments[0].entry.name || code}: ${fr.error || "refused"} — fulfil it from Pending Stock`);
              return;
            }
            reconcileItems();   // pull the stock the database just moved
          } else {
            const mv = await handleUpdateStock(category, code, -totalToDeduct, "Auto-fulfill pending");
            if (mv && mv.success === false) return;
          }
          // Batch all fulfillments in one setPendingLog to avoid stale-closure overwrites
          // Bug hunt 2026-12-07 — a saved row is keyed by its own id: two lines of one machine with
          // the same item code shared the issueId::code key, so one line's qty came off both.
          const fulfilKey = (p) => (p.id != null ? `id:${p.id}` : p.issueId ? `${p.issueId}::${p.code}` : `${p.code}::${p.bomKey}::${p.date}`);
          const fulfillMap = new Map(fulfillments.map(({ entry, canFulfill }) => [fulfilKey(entry), canFulfill]));
          // 2b71bbc — functional-form setPendingLog + hoisted reducer so this call
          // stacks correctly when queued alongside other pending-fulfillment updates.
          const applyFulfill = (list) => list.reduce((acc, p) => {
            const key = fulfilKey(p);
            const can = fulfillMap.get(key);
            if (can) {
              const rem = roundQty(p.pendingQty - can);   // hunt #13: rounded like Pending Stock
              if (rem > 0) acc.push({ ...p, pendingQty: rem, issueQty: roundQty((p.issueQty || 0) + can) });
            } else { acc.push(p); }
            return acc;
          }, []);
          const newPendingLog = applyFulfill(pendingLog);
          setPendingLog((prev) => applyFulfill(prev));
          // (074: with Supabase the pending rows were already updated / removed
          // by fulfil_pending_on_inward above — no separate mirror writes.)
          // notify Machine Tracker for each issueId that is now fully cleared
          const affectedIds = [...new Set(fulfillments.map((f) => f.entry.issueId).filter(Boolean))];
          affectedIds.forEach((id) => {
            notifyMachineComplete(id, newPendingLog.filter((p) => p.issueId === id));
          });
          // The received stock went straight back out to these machines — record
          // it, or the Audit Trail shows an inward with no trace of where it went.
          logAudit({
            type: "pending_fulfilled", module: "Pending",
            action: `Auto-fulfilled on Inward: ${fulfillments[0].entry.name || code} × ${roundQty(totalToDeduct)}`,
            ref: code, itemCode: code, itemName: fulfillments[0].entry.name || code,
            qty: roundQty(totalToDeduct),
            details: { auto: "inward", items: fulfillments.map(({ entry, canFulfill }) => `${entry.bomKey || ""}${entry.serialNo ? ` [${entry.serialNo}]` : ""}×${canFulfill}`) },
          });
        }
      }
    }
  };

  // 2026-12-05 — admin Undo of a wrong Inward or Manual Outward entry (owner approved).
  // Stock goes back through handleUpdateStock (record_stock_movement); the event text
  // contains "adjust" so it is a manual_adjustment (inventory.adjust, migration 074).
  // The undone marker is the append-only audit event (inward_log / outward_log have
  // no UPDATE policy), plus undoneAt / undoneBy / undoReason on the local entry.
  const handleUndoStockEntry = (kind, entry, reason) => locked(`undo:${undoKey(kind, entry)}`, () => undoStockEntry(kind, entry, reason));
  const undoStockEntry = async (kind, entry, reason) => {
    const why = String(reason || "").trim();
    if (!why) return { success: false, error: "Enter a reason for the undo." };
    const check = canUndoEntry(kind, entry, {
      isAdmin: isAdminUser(currentUser), canAdjust: !!(canDo && canDo("inventory", "adjust")), undoneMap: undoneEntryMap,
    });
    if (!check.ok) return { success: false, error: check.reason };
    const mv = undoMovementFor(kind, entry);
    const cat = Object.keys(items || {}).find((c) => Array.isArray(items[c]) && items[c].some((i) => i.code === mv.code));
    const item = cat ? items[cat].find((i) => i.code === mv.code) : null;
    if (!item) return { success: false, error: `Item ${mv.code || ""} is not in the item list — nothing was changed.` };
    if (kind === "inward") {
      const guard = checkInwardUndoStock(item.stock, -mv.delta);
      if (!guard.ok) return { success: false, error: guard.error };
    }
    // 2026-12-07 (data-safety C-1) — the undo markers on screen were fetched once at login, so a
    // second admin device still offered Undo after the first had undone the entry and moved the
    // stock back a second time. Read the markers fresh from the database right before moving stock.
    if (isSupabaseEnabled()) {
      const t = entryTimeMs(entry);
      const since = new Date((t != null ? t : Date.now() - 2 * 24 * 60 * 60 * 1000) - 5 * 60 * 1000).toISOString();
      const fresh = await fetchRecentAuditByTypeChecked(UNDO_AUDIT_TYPE, since);
      if (!fresh || !fresh.ok) return { success: false, error: `Could not check whether this entry was already undone on another device (${(fresh && fresh.error) || "no answer"}) — nothing was changed. Try again.` };
      const freshMap = undoneMapFromAudit(fresh.rows);
      if (isEntryUndone(kind, entry, freshMap)) {
        const info = undoneInfo(kind, entry, freshMap) || {};
        const when = info.undoneAt ? new Date(info.undoneAt).toLocaleString("en-IN") : "";
        return { success: false, alreadyUndone: true, error: `Already undone${info.undoneBy ? ` by ${info.undoneBy}` : ""}${when ? ` at ${when}` : ""} on another device — nothing was changed. Refresh the page.` };
      }
    }
    const label = kind === "inward" ? "Inward" : "Manual Outward";
    const res = await handleUpdateStock(cat, mv.code, mv.delta, `Undo ${label} entry (stock adjust)`);
    if (res && res.success === false) return { success: false, error: res.error || "The stock movement was refused — nothing was changed." };
    const undoneAt = new Date().toISOString();
    const undoneBy = currentUser?.fullName || currentUser?.username || "Admin";
    const mark = (list) => list.map((e) => (String(e.id) === String(entry.id) ? { ...e, undoneAt, undoneBy, undoReason: why } : e));
    if (kind === "inward") setInwardLog((prev) => mark(prev)); else setOutwardLog((prev) => mark(prev));
    logAudit({
      type: "stock_entry_undone", module: kind === "inward" ? "Inward" : "Outward",
      action: `Undo ${label}: ${mv.name} × ${Math.abs(mv.delta)} — ${why}`,
      ref: undoKey(kind, entry), itemCode: mv.code, itemName: mv.name, qty: Math.abs(mv.delta),
      // idFinal: entry.id is the stored id (undo waits for the DB id), so the marker
      // matches by id only. code / qty / entryCreatedAt are kept for the record.
      details: { kind, entryId: entry.id, idFinal: true, code: mv.code, qty: Math.abs(mv.delta), entryCreatedAt: entryTimeMs(entry) != null ? new Date(entryTimeMs(entry)).toISOString() : "", delta: mv.delta, unit: mv.unit, undoneAt, undoneBy, reason: why },
    });
    return { success: true };
  };

  return { handleAddInward, handleInwardComplete, handleUndoStockEntry, handleInwardSave };
}
