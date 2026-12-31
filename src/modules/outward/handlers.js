// SHANTAZ ERP — inventory module writes (folder-replace Phase C, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/app/App.jsx; App.jsx calls createInventoryHandlers(shell) every
// render, right after it builds the shell object, and wires the returned
// handlers into the pages exactly as before.
import { isSupabaseEnabled } from "../../config/env.js";
import { recomputeStatus, fmtDate } from "../../shared/format.js";
import { deletePending as pendingDelete, bulkCreatePending } from "../../stores/pendingStore.js";
import { createOutward, deleteOutwardByIssueId, findOutwardRow } from "../../stores/outwardStore.js";
import { createPendingItem } from "../../stores/pendingItemsStore.js";
import { createMachine as machineCreate, deleteMachine as machineDelete, appendMachineHistory } from "../../stores/machinesStore.js";
import { abortPathFor, machineLabelOf, abortHoldReason, abortAskAdminMessage } from "./abortMachine.js";
import { rackOfBom, firstFreeSlot, slotLabel, rackKeyNorm, rackViewLog } from "../../utils/rackSlots.js";
import { getSupabase } from "../../supabase/client.js";
import { holdBlockMsg } from "../../utils/holdRule.js";
import { saveWithRetry, idempotentSave } from "../../utils/handoverLogic.js";
import { sendDirectToAssembly, isDirectIssueHandover } from "./directIssue.js";   // 2026-12-31 (owner 16:56, migration 118): Direct Production waits in Assembly's "To accept"
import { adoptSavedPendingIds } from "./pendingIdAdopt.js";
// Hardening 2026-12-14: settle() turns a thrown store call into { success:false } so the
// existing "not saved" toast shows instead of an unhandled rejection that hid the failure.
import { settle } from "../../utils/settle.js";
import { loadAtomicStock } from "../../stores/atomicStockLoad.js";
import { outwardToRow, outwardFromRow } from "../../stores/outwardStore.js";
import { pendingToRow, pendingFromRow } from "../../stores/pendingStore.js";

export function createOutwardHandlers(shell) {
  const { authCanDo, currentUser, flashSaveError, handleUpdateStock, handovers, items, logAudit, machineLog, notSaved, outwardLog, pendingLog, rackSlotReservationRef, reconcileItems, saveFailed, setItems, setMachineLog, setOutwardLog, setPendingHandoverItems, setPendingLog,
    applyServerStock, flashStockError, settings, setHandovers } = shell;

  // 2026-12-21 (migration 116, weak point 1) — a BOM issue in ONE database save with a retry key
  // (bom_issue_atomic): every line out of stock + the outward_log row + the Pending Stock shortfall
  // rows, all or nothing. Before, the lines moved one by one (handleUpdateStock), then the outward
  // row and the shortfall rows were saved separately; a dropped network in between left stock gone
  // with no outward record. BOMDrawer calls this (through OutwardPage) INSTEAD of its own moves:
  //   { handled:false }                       local mode or no 116 yet → the drawer's old path runs
  //   { handled:true, success:false, error }  NOTHING moved (the drawer aborts the machine as before)
  //   { handled:true, success:true, saved }   saved; `saved` goes to handleAddOutward as preSaved
  // moves: [{ category, code, qty, name }] — the same list the drawer moved one by one.
  // attempt (fix/stock-retry-keys-1224, 2026-12-24): the drawer's save attempt (bomSaveAttempt in
  // bom/atomicIssue.js). It — not the issue / pending qty worked out from live stock — builds the retry
  // key, so a press after a lost answer and a stock reload sends the SAME key (stock never issued twice).
  const handleAddOutwardAtomic = async (entry, pending, moves, attempt = null) => {
    if (!isSupabaseEnabled() || !entry) return { handled: false };
    const rows = (pending || []).map((p) => ({ ...p, bomKey: entry.ref, bomLabel: entry.label, date: entry.date, issueId: entry.id, serialNo: entry.serialNo || "" }));
    let atomic;
    try { atomic = await loadAtomicStock(); } catch { return { handled: false }; }   // not loaded: nothing was sent
    let r;
    try {
      // 2026-12-23 (fix/atomic-retry-key): one key per logical save (stockSaveAttempt.js).
      r = await atomic.bomIssueOnce({ moves: (moves || []).map((m) => ({ code: m.code, qty: Number(m.qty) })), outward: outwardToRow(entry), pending: rows.map(pendingToRow), attempt });
    } catch (e) { r = { success: false, error: e?.message || String(e), unknown: true }; }
    if (r && r.missing) return { handled: false };
    if (!r || !r.success) {
      const err = (r && r.error) || "not saved";
      if (typeof saveFailed === "function") saveFailed("BOM issue", err);
      if (typeof flashStockError === "function") flashStockError(`${entry.ref}${entry.serialNo ? ` · ${entry.serialNo}` : ""}: ${err}`);
      reconcileItems();   // show the database stock
      return { handled: true, success: false, error: err, unknown: !!(r && r.unknown) };
    }
    const after = new Map((Array.isArray(r.moves) ? r.moves : []).map((m) => [m.code, m.after_stock]));
    // duplicate (2026-12-23): saved by an earlier press whose answer was lost — nothing moved now;
    // r.moves[].after_stock is then the stock read fresh from the database (stockSaveAttempt.js saveOnce).
    for (const m of (moves || [])) {
      if (typeof applyServerStock === "function") applyServerStock(m.category, m.code, -Number(m.qty), `BOM: ${entry.ref}`, after.has(m.code) ? after.get(m.code) : undefined);
    }
    return { handled: true, success: true, duplicate: !!r.duplicate,
             saved: { outward: r.outward ? outwardFromRow(r.outward) : null, pending: (Array.isArray(r.pending) ? r.pending : []).map(pendingFromRow) } };
  };

  const handleAddOutward = (entry, pending, preSaved = null) => {
    setOutwardLog((prev) => [entry, ...prev]);
    if (entry && entry.rackCrate) {
      logAudit({
        type: "rack_crate_filled", module: "Machine",
        action: `R crate filled on ${slotLabel(entry.rackCrate.slotId)}: ${entry.ref} [${entry.serialNo}] — same serial as ${slotLabel(entry.rackCrate.setId)}`,
        ref: entry.ref, serialNo: entry.serialNo || "",
        details: { slotId: entry.rackCrate.slotId, setId: entry.rackCrate.setId, machineId: entry.rackCrate.machineId, issueId: entry.id },
      });
    }
    // The stock has already left by the time we get here, and this row is the
    // only record of where it went. Lose it and inventory shows an unexplained
    // drop that nothing in the ERP can account for.
    // 2026-12-07 (guard, audit finding 1) — the save is retried (3 tries with
    // backoff) and its answer is RETURNED, so the BOM drawer can wait for it
    // and stay open with "Not saved — retry" until it succeeds. Local mode
    // returns a plain { success: true } at once (no change in timing).
    // 116 — preSaved: the outward row and the shortfall rows are already stored by
    // handleAddOutwardAtomic (same transaction as the stock); nothing is inserted again.
    const outwardSaved = preSaved ? { success: true, entry: preSaved.outward } : isSupabaseEnabled() ? saveOutwardRow(entry) : { success: true };
    if (pending && pending.length > 0) {
      const issueId = entry.id;
      const rows = pending.map((p) => ({ ...p, bomKey: entry.ref, bomLabel: entry.label, date: entry.date, issueId, serialNo: entry.serialNo || "" }));
      setPendingLog((prev) => [...rows, ...prev]);
      // Losing these leaves the Pending Stock page empty after a reload, so the
      // shortfall is never chased and the machine sits blocked with no visible
      // reason why.
      if (isSupabaseEnabled()) settle(preSaved ? { success: true, entries: preSaved.pending } : bulkCreatePending(rows)).then((r) => {
        if (!r.success) {
          saveFailed("Pending bulk-create", r.error);
          flashSaveError("Pending Stock shortfall",
            `${entry.ref}: ${rows.length} shortfall line${rows.length === 1 ? "" : "s"} were not saved — ${r.error || "unknown error"}`);
          return;
        }
        // Adopt the ids Postgres assigned — the same trap as handleCreateMachine.
        //
        // These rows are built client-side and have no `id` at all. Every later
        // write addresses a pending row by id, and both fulfil paths guard with
        // `if (matchedRow && matchedRow.id)` — so fulfilling a shortfall created
        // in this same session skipped Postgres entirely and logged nothing. The
        // row came back on the next reload and could be issued a second time.
        //
        // It looked intermittent for the same reason the machine bug did:
        // pending_log has a realtime subscription, so if a refetch landed first
        // the id-less rows had already been replaced by real ones.
        const saved = Array.isArray(r.entries) ? r.entries : [];
        if (saved.length > 0) {
          // 2026-12-17 (hunt #3): matched by a stable per-line key (issueId + code + occurrence),
          // not `${issueId}|${code}` — two lines of one BOM with the same code got the same id.
          setPendingLog((prev) => adoptSavedPendingIds(prev, issueId, saved));
        }
        if (saved.length !== rows.length) {
          saveFailed("Pending bulk-create", `saved ${saved.length} of ${rows.length}`);
          flashSaveError("Pending Stock shortfall",
            `${entry.ref}: only ${saved.length} of ${rows.length} shortfall lines came back from the database. Reload before issuing against them.`);
        }
      });
    }
    if (entry.type === "bom") {
      // Migration 026 — surface critical-item confirmations in the audit so a
      // compliance review can read what the operator ticked / entered without
      // joining into outward_log.items jsonb. One line per critical component,
      // carrying either { confirmed: true } or { serials: [...] }.
      const criticalConfirmations = (entry.items || [])
        .filter((it) => it && it.criticalInput)
        .map((it) => ({ code: it.code, name: it.name, qty: it.issueQty, input: it.criticalInput }));
      logAudit({
        type: "outward_bom", module: "Outward",
        action: `BOM Issued: ${entry.ref} × ${entry.units}`,
        ref: entry.ref, serialNo: entry.serialNo || "", qty: entry.units,
        details: {
          label: entry.label,
          issued: (entry.items || []).filter((it) => Number(it.issueQty) > 0).length,
          pending: (pending || []).length,
          // Critical items deliberately left out at issue, with the reason.
          notIssued: (entry.items || []).filter((it) => it?.criticalInput?.notIssued)
            .map((it) => ({ code: it.code, name: it.name, qty: it.criticalInput.requiredQty, remark: it.criticalInput.remark })),
          criticalConfirmations: criticalConfirmations.length ? criticalConfirmations : undefined,
        },
      });
    } else {
      const it = (entry.items || [])[0] || {};
      logAudit({ type: "outward_manual", module: "Outward", action: `Manual Outward: ${it.name || ""} × ${it.issueQty || 0}`, ref: it.code || "", itemCode: it.code || "", itemName: it.name || "", qty: it.issueQty || 0, details: { dept: entry.dept } });
    }
    return outwardSaved;
  };

  // 2026-12-07 (guard, audit finding 1) — save one outward row, retried up to
  // 3 times with backoff (saveWithRetry). Every try after the first — and the
  // drawer's Retry button, which reuses the same `save` — first looks for the
  // row an earlier try may have committed (answer lost) and adopts it, so a
  // retry never inserts a second row (idempotentSave). On failure the answer
  // carries `retry`; the local row, the pending rows and the audit entry are
  // never written twice.
  const saveOutwardRow = async (entry, save = idempotentSave({ find: () => findOutwardRow(entry), create: () => createOutward(entry) })) => {
    const r = await saveWithRetry(save, { attempts: 3 });
    if (r.success) return r;
    saveFailed("Outward", r.error);
    flashSaveError("Outward record",
      `${entry.ref}${entry.serialNo ? ` · ${entry.serialNo}` : ""}: stock was issued but the outward entry was not saved — ${r.error || "unknown error"}`);
    return { success: false, error: r.error || "unknown error", retry: () => saveOutwardRow(entry, save) };
  };

  // 2026-10-30 / 2026-10-31 — every critical item not issued at BOM Outward
  // (Not verified + reason) becomes an open pending job on its machine: item,
  // quantity still owed, reason, the machine (serial) and — for a rack
  // machine — the rack it sits on. No stock moves for it. Used by a new
  // machine (M BOM / direct) and by an R crate filled for an existing one.
  const raiseNotIssuedJobs = ({ machineId, notIssued = [], bomKey, serialNo, issueId = null, rackSlot = null, extraPending = [] }) => {
    for (const it of (Array.isArray(notIssued) ? notIssued : [])) {
      if (!it || !it.code) continue;
      const qtyTxt = it.qty ? ` × ${it.qty}${it.unit ? ` ${it.unit}` : ""}` : "";
      const rackTxt = rackSlot ? ` · rack ${slotLabel(rackSlot)}` : "";
      settle(createPendingItem({
        machineId,
        raisedInHandoverId: null,
        raisedInDepartment: "Stores",
        assignedDepartment: "Stores",
        raisedBy: currentUser?.id || null,
        description: `Part not issued at BOM Outward: ${it.name || it.code}${qtyTxt} (${bomKey}${serialNo ? ` · S/N ${serialNo}` : ""}${rackTxt})`,
        kind: "owed",
        itemCode: it.code, itemName: it.name || "", qty: it.qty || null, reason: it.remark || "",
        // "Not verified" critical lines are critical jobs; lines simply left
        // unselected carry their Item Master flag (migration 052 `source`).
        critical: it.critical !== false && !(it.criticalInput && it.criticalInput.unselected && !it.criticalInput.critical), source: "not_issued",
      })).then((pr) => {
        if (!pr.success) {
          saveFailed("Not-issued pending job", pr.error);
          flashSaveError("Pending job not saved", `${bomKey}${serialNo ? ` · ${serialNo}` : ""}: part not issued ${it.name || it.code}${qtyTxt} — ${pr.error || "unknown error"}. Raise it from the machine card.`);
          return;
        }
        setPendingHandoverItems((prev) => [pr.item, ...prev]);
        logAudit({
          type: "pending_item_raised", module: "Machine",
          action: `Part not issued at Outward: ${it.name || it.code}${qtyTxt} — ${bomKey}${serialNo ? ` [${serialNo}]` : ""}${rackTxt}`,
          ref: bomKey, serialNo: serialNo || "",
          details: { machineId, itemId: pr.item?.id, kind: "owed", assignedDepartment: "Stores", itemCode: it.code, itemName: it.name || "", qty: it.qty || null, reason: it.remark || "", issueId, slotId: rackSlot || null },
        });
      });
    }
    // 2026-11-01 (migration 052) — items the operator added at BOM Outward.
    // Same pending-job record as everything else, so they move with the
    // machine across departments and keep their own history; they carry the
    // Critical / Normal call, the part's serial and source 'bom_outward'.
    // No stock is deducted and no Item Master row is created for them.
    for (const j of (Array.isArray(extraPending) ? extraPending : [])) {
      if (!j || (!j.description && !j.itemCode && !j.itemName)) continue;
      const partName = j.itemName || j.itemCode || "part";
      const qtyTxt   = j.qty ? ` × ${j.qty}` : "";
      const snTxt    = j.partSerialNo ? ` · part S/N ${j.partSerialNo}` : "";
      settle(createPendingItem({
        machineId,
        raisedInHandoverId: null,
        raisedInDepartment: "Stores",
        assignedDepartment: "Stores",
        raisedBy: currentUser?.id || null,
        description: j.description || `Pending item added at BOM Outward: ${partName}${qtyTxt}`,
        kind: "owed",
        itemCode: j.itemCode || "", itemName: j.itemName || "", qty: j.qty ?? null, reason: j.reason || "",
        critical: !!j.critical, partSerialNo: j.partSerialNo || "", source: "bom_outward",
        criticalChecks: j.criticalChecks || null,
      })).then((pr) => {
        if (!pr.success) {
          saveFailed("Outward pending item", pr.error);
          flashSaveError("Pending item not saved", `${bomKey}${serialNo ? ` · ${serialNo}` : ""}: ${partName}${qtyTxt} — ${pr.error || "unknown error"}. Raise it from the machine card.`);
          return;
        }
        setPendingHandoverItems((prev) => [pr.item, ...prev]);
        logAudit({
          type: "pending_item_raised", module: "Machine",
          action: `${j.critical ? "Critical" : "Normal"} pending item added at Outward: ${partName}${qtyTxt}${snTxt} — ${bomKey}${serialNo ? ` [${serialNo}]` : ""}`,
          ref: bomKey, serialNo: serialNo || "",
          details: { machineId, itemId: pr.item?.id, kind: "owed", assignedDepartment: "Stores", source: "bom_outward",
                     itemCode: j.itemCode || "", itemName: j.itemName || "", qty: j.qty ?? null, reason: j.reason || "",
                     critical: !!j.critical, partSerialNo: j.partSerialNo || "", issueId },
        });
      });
    }
  };

  // BOM Issue order (2026-11-02, go-live): in Supabase mode the machine row is
  // created and AWAITED here before any stock moves — BOMDrawer calls this
  // through onCreateMachineFirst, then runs the stock movements, then writes
  // the outward row. If the insert fails nothing else happens: no stock
  // deduction, no outward row, and the operator sees the error. The audit
  // entry is written only after the row exists. Local mode is unchanged
  // (immediate). Returns { success, machine } so the caller can abort the
  // issue (handleAbortMachineCreate) if a later stock movement is refused.
  const handleCreateMachine = async (bomKey, bomLabel, serialNo, date, issueId, destination = "rack", deptDurations = null, notIssued = [], preferredSlot = null, extraPending = []) => {
    const dateStr = date || fmtDate(new Date());
    // Feature 1: direct production lands the machine in Assembly immediately,
    // skipping the BOM Issued / rack waiting stage. Used for R&D, prototypes,
    // one-off / custom builds where there's no batch to wait for.
    const directMode = destination === "direct";
    const initialStage = directMode ? "Assembly" : "BOM Issued";
    const initialNote  = directMode ? "BOM issued — direct production" : "BOM issued";
    const auditCreated = (machineId) => logAudit({
      type: "machine_created", module: "Machine",
      action: `Machine Created: ${bomKey}${directMode ? " (direct production)" : ""}`,
      ref: bomKey, serialNo: serialNo || "",
      details: { bomLabel, issueId, destination, initialStage, deptDurations: deptDurations || undefined, machineId },
    });
    const history = [{ stage: initialStage, date: dateStr, note: initialNote }];
    // If we skipped the rack, also record the implicit BOM Issued → Assembly
    // transition so the machine's history is honest about what happened.
    if (directMode) history.unshift({ stage: "BOM Issued", date: dateStr, note: "BOM issued (auto-promoted)" });
    // Phase A: track department ownership. Direct machines start the Assembly
    // clock immediately; rack-bound machines stay at "BOM Issued" until Start
    // Production (handleStartProduction below) resets the clock to Assembly.
    const nowIso = new Date().toISOString();
    // 2026-10-31 — rack slot (brief §14): the reserved slot from a Fill action
    // when it is for this model and still empty, else the first free slot.
    // Direct production never takes a slot.
    let rackSlot = null;
    if (!directMode) {
      const awaiting = new Set((handovers || []).filter((h) => h && h.status === "pending" && h.releaseRequired && !h.releasedAt).map((h) => String(h.machineId)));
      const reserved = rackSlotReservationRef.current;
      // The rack the operator picked (BOM Outward) wins; else a Fill reservation.
      const preferred = preferredSlot || (reserved && (!reserved.bomKey || rackKeyNorm(reserved.bomKey) === rackKeyNorm(bomKey)) ? reserved.slotId : null);
      rackSlot = firstFreeSlot(bomKey, rackViewLog(machineLog, handovers), awaiting, preferred);
      // 2026-12-07 (guard, audit finding 9) — the rack unit the operator picked
      // is the one he physically loads: never swap it for another unit or for
      // none. Refused before the insert, so nothing has moved yet.
      if (preferredSlot && rackSlot !== preferredSlot) {
        return { success: false, error: `This rack unit was just taken — pick another (${slotLabel(preferredSlot)}).` };
      }
      if (rackSlot) rackSlotReservationRef.current = null;
    }
    const newMachine = {
      id:          Date.now(),
      issueId:     issueId || null,
      bomKey,
      bomLabel,
      serialNo,
      rackSlot,
      stage:       initialStage,
      status:      "active",
      createdDate: dateStr,
      completedDate: null,
      history,
      currentDepartment:   initialStage,
      departmentEnteredAt: nowIso,
      pendingHandoverId:   null,
      // Migration 027 — per-machine duration overrides captured at Outward.
      // Null when the operator skipped the popup (should not happen for serial
      // path, but allow it so legacy paths and tests don't break).
      deptDurations:       deptDurations || null,
    };
    const auditSlot = () => {
      if (!rackSlot) return;
      logAudit({
        type: "rack_slot_assigned", module: "Machine",
        action: `Placed on rack ${slotLabel(rackSlot)}: ${bomKey}${serialNo ? ` [${serialNo}]` : ""}`,
        ref: bomKey, serialNo: serialNo || "",
        details: { slotId: rackSlot, how: "bom_outward", issueId },
      });
    };
    // 2026-10-30 — every critical item not issued at Outward becomes a pending
    // job on this machine: part missing, owed by Stores, with the reason the
    // store operator wrote. Kind 'owed': the machine may move through the
    // departments but cannot be marked Ready until the part is received and
    // the work completed. Raised once the machine's real id is known.
    const raiseNotIssued = (machineId) => raiseNotIssuedJobs({ machineId, notIssued, bomKey, serialNo, issueId, rackSlot, extraPending });
    if (!isSupabaseEnabled()) {
      setMachineLog((prev) => [newMachine, ...prev]);
      auditCreated(newMachine.id);
      auditSlot();
      raiseNotIssued(newMachine.id);
      if (directMode) await sendDirectToAssembly({ machine: newMachine, currentUser, settings, setHandovers, setMachineLog, logAudit });
      return { success: true, machine: newMachine };
    }
    // Adopt the id Postgres assigned.
    //
    // `machine_log.id` is a bigserial. The `Date.now()` above is a placeholder
    // so the row has a React key, nothing more — the database picks its own id
    // on insert. machineCreate has always returned that row, and we used to
    // throw it away. Every later write addressed the machine by the
    // placeholder: `.eq("id", 1761700000000)` is type-valid and matches nothing,
    // and a zero-row UPDATE reports no error, so Start Production, stage
    // changes, Accept and Finish & Transfer could all "succeed" against a row
    // that does not exist. Found 2026-10-29. The insert is awaited now, so the
    // local row is only ever added with the real id.
    const r = await machineCreate(newMachine);
    if (!r.success) {
      saveFailed("Machine create", r.error);
      flashSaveError("Machine not saved", `${bomKey}${serialNo ? ` · ${serialNo}` : ""}: ${r.error || "unknown error"}`);
      return { success: false, error: r.error || "Machine not saved" };
    }
    const realId = r.machine && r.machine.id != null ? r.machine.id : newMachine.id;
    const saved = { ...newMachine, id: realId };
    // A realtime refetch may already have landed the row — never duplicate it.
    setMachineLog((prev) => [saved, ...prev.filter((m) => String(m.id) !== String(realId))]);
    auditCreated(realId);
    auditSlot();
    raiseNotIssued(realId);
    if (directMode) await sendDirectToAssembly({ machine: saved, currentUser, settings, setHandovers, setMachineLog, logAudit });
    return { success: true, machine: saved };
  };

  // Compensation for the order above: the machine row exists but a stock
  // movement for its BOM was refused, so the issue is aborted. The lines that
  // did move have already been reversed by the caller (BOMDrawer). Nothing in
  // this path touches stock.
  // 2026-12-06 — machineDelete() is refused by the database since migration
  // 070 (no hard delete), so it always failed here. Now (abortMachine.js):
  // a rack machine goes through rack_remove_machine (the sanctioned removal);
  // a Direct production machine — or a rack one the RPC refused — is put ON
  // HOLD with "ask Super Admin to delete <serial>" through
  // machine_append_history; if that is refused too, the operator is told to
  // ask Super Admin. Local state changes only after the database confirms.
  // `hint` is the machine the caller just created (this closure's machineLog
  // can be older than the create).
  const handleAbortMachineCreate = async (machineId, why, hint = null) => {
    const machine = machineLog.find((m) => String(m.id) === String(machineId)) || hint || null;
    const label = machineLabelOf(machine, machineId);
    const dropLocal = () => {
      setMachineLog((prev) => prev.filter((m) => String(m.id) !== String(machineId)));
      setPendingHandoverItems((prev) => prev.filter((p) => String(p.machineId) !== String(machineId)));
      if (!isSupabaseEnabled() && setHandovers) setHandovers((prev) => prev.filter((h) => !(String(h.machineId) === String(machineId) && isDirectIssueHandover(h))));   // 2026-12-31: the Direct Production hand-over of a dropped local machine goes with it
    };
    let persisted = false, how = "", error = "";
    if (!isSupabaseEnabled()) {
      dropLocal();
      machineDelete(machineId);
      persisted = true; how = "local_delete";
    } else {
      const path = abortPathFor(machine);
      if (path === "rack") {
        const c = getSupabase();
        let data = null, rpcErr = null;
        if (!c) rpcErr = { message: "Not connected to the database." };
        else {
          try { ({ data, error: rpcErr } = await c.rpc("rack_remove_machine", { p_machine_id: Number(machineId) })); } catch (e) { rpcErr = e; }
        }
        if (!rpcErr) {
          const res = data || {};
          const outIds = new Set((res.outward_ids || []).map(String));
          const pendIds = new Set((res.pending_ids || []).map(String));
          dropLocal();
          if (outIds.size) setOutwardLog((prev) => prev.filter((e) => !outIds.has(String(e.id))));
          if (pendIds.size) setPendingLog((prev) => prev.filter((p) => !pendIds.has(String(p.id))));
          if (Array.isArray(res.returned) && res.returned.length) reconcileItems();
          persisted = true; how = "rack_remove";
        } else {
          error = rpcErr.message || String(rpcErr);
          saveFailed("Abort machine create: rack remove", error);
        }
      }
      if (!persisted && machine) {
        const reason = abortHoldReason(label);
        const r = await appendMachineHistory(machineId, {
          entries: [{ stage: machine.stage || "", date: fmtDate(new Date()), note: `BOM issue aborted — ${why || "stock movement refused"}` }],
          updates: { holdActive: true, holdReason: reason },
          expectedStage: machine.stage || null,
          fullHistory: [...(machine.history || []), { stage: machine.stage || "", date: fmtDate(new Date()), note: `BOM issue aborted — ${why || "stock movement refused"}` }],
        });
        if (r && r.success) {
          setMachineLog((prev) => prev.map((m) => String(m.id) === String(machineId) ? { ...m, holdActive: true, holdReason: reason } : m));
          persisted = true; how = "hold";
          flashSaveError("Issue aborted — machine put on hold",
            `${machine.bomKey || ""}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: the stock was not issued. ${reason}`);
        } else {
          error = (r && r.error) || error || "unknown error";
          saveFailed("Abort machine create: hold", error);
        }
      }
      if (!persisted) {
        how = "ask_super_admin";
        flashSaveError("Issue aborted — machine not removed",
          `${machine?.bomKey || ""}${machine?.serialNo ? ` · ${machine.serialNo}` : ""}: ${abortAskAdminMessage(label)}${error ? ` (${error})` : ""}`);
      }
    }
    logAudit({
      type: "machine_issue_aborted", module: "Machine",
      action: `BOM issue aborted: ${machine?.bomKey || ""}${machine?.serialNo ? ` [${machine.serialNo}]` : ""} — ${why || "stock movement refused"}${how === "hold" ? " (machine put on hold — ask Super Admin to delete)" : how === "ask_super_admin" ? " (machine NOT removed — ask Super Admin to delete)" : ""}`,
      ref: machine?.bomKey || "", serialNo: machine?.serialNo || "",
      details: { machineId, why: why || "", issueId: machine?.issueId || null, persisted, how, error: error || undefined },
    });
    return { success: persisted && how !== "hold", how, error: error || undefined };
  };

  // Feature 3: remove a machine from the rack. Restores the materials that
  // were issued to inventory, deletes the outward + pending rows for the
  // issue, and removes the machine. Refuses if the machine isn't on the rack
  // anymore — anything past Assembly is already being built and reversing
  // would break stock integrity.
  const handleRemoveRackMachine = async (machineId) => {
    if (!authCanDo("outward", "delete")) return { success: false, error: "You do not have permission to remove a set from the rack (Outward → Delete)." };
    const machine = machineLog.find((m) => String(m.id) === String(machineId));
    if (!machine) return { success: false, error: "Machine not found" };
    if (holdBlockMsg(machine)) return { success: false, error: holdBlockMsg(machine) };   // 2026-12-09 (owner): only Release while held
    if (machine.stage !== "BOM Issued") {
      return { success: false, error: `Cannot remove — machine is in ${machine.stage}, not on rack` };
    }
    // Find the matching outward entry by issueId — plus, for an M/R rack set,
    // the R crate's own outward (R BOM under the same serial). Both racks are
    // emptied and both BOMs' stock is returned.
    const outwardEntry = outwardLog.find((e) => String(e.id) === String(machine.issueId));
    const famR = rackOfBom(machine.bomKey);
    const sn = String(machine.serialNo || "").trim().toLowerCase();
    // Units are independent: only this machine's own BOM outwards (same BOM
    // key and serial — e.g. pending parts issued to it later) are returned.
    const crateEntries = famR && sn ? outwardLog.filter((e) => e && e.type === "bom" && String(e.id) !== String(machine.issueId)
      && String(e.serialNo || "").trim().toLowerCase() === sn && rackKeyNorm(e.ref) === rackKeyNorm(machine.bomKey)) : [];
    const entries = [outwardEntry, ...crateEntries].filter(Boolean);
    const issueIds = [...new Set([machine.issueId, ...crateEntries.map((e) => e.id)].filter((x) => x != null).map(String))];
    const issuedLines  = entries.flatMap((e) => (e.items || []).filter((it) => Number(it.issueQty) > 0));

    // Supabase mode (migration 053): one atomic, idempotent call —
    // rack_remove_machine returns the stock for the machine's outward lines,
    // deletes the outward + pending rows and the machine, in one transaction.
    // The old four-step client sequence could stop half way (stock back,
    // machine still on the rack). The result is applied to local state only:
    // the stock has already moved in the database, so no second movement is
    // recorded here. The audit entry is written after the call succeeds.
    if (isSupabaseEnabled()) {
      const c = getSupabase();
      if (!c) return { success: false, error: "Not connected to the database." };
      let data, error;
      try {
        ({ data, error } = await c.rpc("rack_remove_machine", { p_machine_id: Number(machineId) }));
      } catch (e) { error = e; }
      if (error) {
        console.error("[App] handleRemoveRackMachine: rack_remove_machine failed", error);
        return { success: false, error: `${error.message || "Remove failed"}. Nothing was removed — the set is still on the rack.` };
      }
      const res = data || {};
      const outIds = new Set((res.outward_ids || []).map(String));
      const pendIds = new Set((res.pending_ids || []).map(String));
      const returned = Array.isArray(res.returned) ? res.returned : [];
      setMachineLog((prev) => prev.filter((m) => String(m.id) !== String(machineId)));
      setPendingHandoverItems((prev) => prev.filter((p) => String(p.machineId) !== String(machineId)));
      if (outIds.size || issueIds.length) {
        setOutwardLog((prev) => prev.filter((e) => !outIds.has(String(e.id)) && !issueIds.includes(String(e.id))));
      }
      if (pendIds.size) setPendingLog((prev) => prev.filter((p) => !pendIds.has(String(p.id))));
      if (!res.already_removed && returned.length) {
        // Local stock only — the movement rows were written by the function.
        setItems((prev) => {
          const next = { ...prev };
          for (const line of returned) {
            const code = line && line.code; if (!code) continue;
            for (const cat of Object.keys(next)) {
              if (!(next[cat] || []).some((i) => i && i.code === code)) continue;
              next[cat] = next[cat].map((i) => {
                if (i.code !== code) return i;
                const newStock = line.after_stock != null ? Number(line.after_stock) : (Number(i.stock) || 0) + (Number(line.qty) || 0);
                return { ...i, stock: newStock, status: recomputeStatus(newStock, i.min), trend: [...(i.trend || []).slice(1), newStock] };
              });
            }
          }
          return next;
        });
        reconcileItems();   // and pull the DB truth (history rows) behind it
      }
      logAudit({
        type: "machine_rack_removed", module: "Machine",
        action: `Rack build removed${machine.rackSlot ? ` from ${slotLabel(machine.rackSlot)}` : ""}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""} — ${res.already_removed ? "already removed (state synced)" : `${returned.length} component(s) returned to stock`}`,
        ref: machine.bomKey, serialNo: machine.serialNo || "",
        details: { rackSlot: machine.rackSlot || null, slotId: machine.rackSlot || null, issueId: machine.issueId, crateIssueIds: crateEntries.map((e) => e.id), alreadyRemoved: !!res.already_removed, restored: returned.map((l) => ({ code: l.code, qty: l.qty })), outwardIds: res.outward_ids || [], pendingIds: res.pending_ids || [] },
      });
      return { success: true, restored: returned.length, alreadyRemoved: !!res.already_removed };
    }

    // Local mode — the client-side sequence below is unchanged.
    // 1) Reverse stock for each issued component. Fire one stock movement
    //    per line via the canonical engine so the audit trail mentions the
    //    machine's serial number.
    // All-or-nothing (2026-10-31): if any line cannot be returned, the lines
    // already returned are deducted again and nothing else is removed — the
    // set stays on the rack and the operator is told which item failed.
    if (issuedLines.length > 0) {
      const reversalRef = `Rack remove: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`;
      const done = []; const failed = [];
      for (const li of issuedLines) {
        const cat = li.category || Object.keys(items).find((c) => (items[c] || []).some((i) => i.code === li.code));
        const qty = Number(li.issueQty) || 0;
        if (!cat) { failed.push({ code: li.code, error: "not in the Item Master" }); break; }
        try {
          const res = await handleUpdateStock(cat, li.code, +qty, reversalRef);
          if (res && res.success === false) { failed.push({ code: li.code, error: res.error || "rejected" }); break; }
          done.push({ cat, code: li.code, qty });
        } catch (e) {
          console.error("[App] handleRemoveRackMachine: stock reversal failed", e);
          failed.push({ code: li.code, error: e?.message || "failed" }); break;
        }
      }
      if (failed.length) {
        for (const d of done) {
          try { await handleUpdateStock(d.cat, d.code, -d.qty, `${reversalRef} — undo (remove aborted)`); } catch (e) { console.error("[App] handleRemoveRackMachine: undo failed", e); }
        }
        return { success: false, error: `Stock could not be returned for ${failed.map((f) => `${f.code} (${f.error})`).join(", ")}. Nothing was removed — the set is still on the rack.` };
      }
    }

    // 2) Remove pending entries for these issues (these were waiting on inward)
    if (issueIds.length) {
      const orphans = pendingLog.filter((p) => issueIds.includes(String(p.issueId)));
      if (orphans.length > 0) {
        setPendingLog((prev) => prev.filter((p) => !issueIds.includes(String(p.issueId))));
        if (isSupabaseEnabled()) {
          orphans.forEach((p) => {
            // pending-write-ok: the machine is taken off the rack, so ALL of its shortfall rows go, whatever their qty (stock was already reversed above).
            if (p.id) pendingDelete(p.id).then((r) => { if (!r?.success) notSaved("Remove from rack: pending delete", r?.error); }, (e) => notSaved("Remove from rack: pending delete", e));
          });
        }
      }
    }

    // 3) Remove the outward entries so reports don't double-count
    if (issueIds.length) {
      setOutwardLog((prev) => prev.filter((e) => !issueIds.includes(String(e.id))));
      if (isSupabaseEnabled()) {
        issueIds.forEach((iid) => deleteOutwardByIssueId(iid).then((r) => { if (!r?.success) notSaved("Remove from rack: outward delete", r?.error); }, (e) => notSaved("Remove from rack: outward delete", e)));
      }
    }

    // 4) Remove the machine itself
    setMachineLog((prev) => prev.filter((m) => String(m.id) !== String(machineId)));
    if (isSupabaseEnabled()) {
      machineDelete(machineId).then((r) => { if (!r?.success) notSaved("Remove from rack: machine delete", r?.error); }, (e) => notSaved("Remove from rack: machine delete", e));
    }

    logAudit({
      type: "machine_rack_removed", module: "Machine",
      action: `Rack build removed${machine.rackSlot ? ` from ${slotLabel(machine.rackSlot)}` : ""}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""} — ${issuedLines.length} component(s) returned to stock`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: { rackSlot: machine.rackSlot || null, slotId: machine.rackSlot || null, issueId: machine.issueId, crateIssueIds: crateEntries.map((e) => e.id), restored: issuedLines.map((l) => ({ code: l.code, qty: l.issueQty })) },
    });

    return { success: true, restored: issuedLines.length };
  };

  return { handleAddOutward, raiseNotIssuedJobs, handleCreateMachine, handleAbortMachineCreate, handleRemoveRackMachine, handleAddOutwardAtomic };
}
