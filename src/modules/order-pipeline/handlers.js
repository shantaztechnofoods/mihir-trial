// SHANTAZ ERP — order-pipeline module writes (POs, receive, follow-ups) (folder-replace Phase C, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/app/App.jsx (via the former modules/purchase/handlers.js); App.jsx calls
// createOrderPipelineHandlers(shell) every render, right after it builds the shell object, and wires the
// returned handlers into the pages exactly as before.
import { isSupabaseEnabled } from "../../config/env.js";
import { fmtDate, recomputeStatus, roundQty } from "../../shared/format.js";
import { deleteFollowUpsByPO, createFollowUp as followupCreate, updateFollowUp as followupUpdate } from "../../stores/followupsStore.js";
import { deleteInwardByPO } from "../../stores/inwardStore.js";
import { updateStockAndHistory } from "../../stores/itemsStore.js";
import { updatePending as pendingUpdate, deletePending as pendingDelete, bulkCreatePending } from "../../stores/pendingStore.js";
import { buildReceiveRows, receiveTotals, shortLineText, withReceivedQty } from "../../utils/poReceive.js";
import { inwardRowsAfterFill, lastReceiveRecord, netByCode, pendingKey, planPendingFill, planPendingRestore, receivedByCode } from "./receiveMath.js";
import { createPO as poCreate, isUniqueViolation, updatePO as poUpdate, fetchPOStatus, deletePO as poDelete, nextPONumber, receivePO as poReceive } from "../../stores/posStore.js";

export function createOrderPipelineHandlers(shell) {
  const { currentUser, flashStockError, followUps, items, logAudit, notSaved, saveFailed, notifyMachineComplete, pendingLog, pos, receivingRef, reconcileItems, setFollowUps, setInwardLog, setItems, setPendingLog, setPos } = shell;

  // ── PO handlers ──
  // dev-audit #4 — the PO number comes from the database (migration 074:
  // next_po_number(), a sequence), so two buyers at the same moment never get
  // the same PO-N. Fallbacks, kept from #347: when the RPC is unavailable the
  // browser's max+1 is used, and a number taken by another buyer (23505) is
  // retried with the next number, up to PO_CREATE_RETRIES times; any other
  // failure, or running out of retries, shows the red "Not saved" toast. The
  // PO stays on screen either way — never dropped silently. Local mode awaits
  // nothing before the PO is added.
  const PO_CREATE_RETRIES = 3;
  const handleCreatePO = async (data) => {
    const maxNum = pos.reduce((mx, p) => {
      const n = parseInt(p.id.replace("PO-", ""), 10);
      return isNaN(n) ? mx : Math.max(mx, n);
    }, 0);
    let newId = `PO-${maxNum + 1}`;
    if (isSupabaseEnabled()) {
      const n = await nextPONumber();
      if (n.success) newId = n.id;
      else console.info("[App] next_po_number unavailable — using max+1 (23505 retry below):", n.error);
    }
    const dateStr = fmtDate(new Date());
    const count   = (data.lineItems || []).length;
    const newPO   = {
      ...data,
      id: newId, date: dateStr, receivedDate: null,
      status: data.status || "pending",
      activityLog: [
        { action: "Created PO", date: dateStr, note: `${count} item${count !== 1 ? "s" : ""} · ₹${(data.amount || 0).toLocaleString("en-IN")}` },
      ],
    };
    setPos((prev) => [newPO, ...prev]);
    let po = newPO;
    if (isSupabaseEnabled()) {
      for (let attempt = 0; ; attempt++) {
        const r = await poCreate(po);
        if (r.success) break;
        if (!isUniqueViolation(r) || attempt >= PO_CREATE_RETRIES) {
          notSaved(`PO create (${po.id})`, attempt > 0 ? `${r.error || "unknown error"} — after ${attempt} retr${attempt === 1 ? "y" : "ies"} with a new number` : r.error);
          return { success: false, error: r.error, id: po.id };
        }
        const again = await nextPONumber();
        const nextId = again.success ? again.id : `PO-${maxNum + 2 + attempt}`;
        const fromId = po.id;
        console.info("[App] PO number taken — retrying", { fromId, nextId });
        po = { ...po, id: nextId };
        setPos((prev) => prev.map((p) => (p.id === fromId ? { ...p, id: nextId } : p)));
      }
    }
    logAudit({ type: "po_created", module: "Purchase", action: `PO Created: ${po.id}`, ref: po.id, vendor: data.vendor, amount: data.amount || 0, details: { items: count, status: "pending" } });
    return { success: true, id: po.id };
  };

  const handleUpdatePO = (id, updates) => {
    const dateStr = fmtDate(new Date());
    const po = pos.find((p) => p.id === id);
    let supabaseUpdates = { ...updates };
    setPos((prev) => prev.map((p) => {
      if (p.id !== id) return p;
      const log    = p.activityLog || [];
      const newLog = [...log];
      if (updates.status === "approved" && p.status !== "approved")
        newLog.push({ action: "Approved", date: dateStr });
      if (updates.status === "rejected" && p.status !== "rejected")
        newLog.push({ action: "Rejected", date: dateStr, note: updates.rejectReason || "No reason given" });
      supabaseUpdates.activityLog = newLog;
      return { ...p, ...updates, activityLog: newLog };
    }));
    if (isSupabaseEnabled()) poUpdate(id, supabaseUpdates).then((r) => { if (!r?.success) notSaved("PO update", r?.error); }, (e) => notSaved("PO update", e));
    if (updates.status === "approved" && po?.status !== "approved")
      logAudit({ type: "po_approved", module: "Purchase", action: `PO Approved: ${id}`, ref: id, vendor: po?.vendor, amount: po?.amount || 0 });
    else if (updates.status === "rejected" && po?.status !== "rejected")
      logAudit({ type: "po_rejected", module: "Purchase", action: `PO Rejected: ${id}`, ref: id, vendor: po?.vendor, amount: po?.amount || 0, details: { reason: updates.rejectReason } });
    else if (po) {
      // Generic edit (priority, notes, line items, etc.) — log diff of changed fields only
      const ignored = new Set(["activityLog"]);
      const changed = {};
      const oldSnap = {};
      Object.keys(updates).forEach((k) => {
        if (ignored.has(k)) return;
        if (JSON.stringify(po[k]) !== JSON.stringify(updates[k])) {
          changed[k] = updates[k];
          oldSnap[k] = po[k];
        }
      });
      if (Object.keys(changed).length > 0) {
        logAudit({
          type: "po_edited", module: "Purchase",
          action: `PO Edited: ${id} (${Object.keys(changed).join(", ")})`,
          ref: id, vendor: po.vendor, amount: po.amount || 0,
          oldValue: oldSnap, newValue: changed,
        });
      }
    }
  };

  // receivedLines (optional, owner 5 Dec "Receive only what actually arrived"): one qty per PO line,
  // same order as po.lineItems, from the Receive goods sheet. Without it every line comes in full (as before).
  const handleReceivePO = async (id, receivedLines) => {
    const po = pos.find((p) => p.id === id);
    if (!po) return { success: false, error: "PO not found" };
    const rcvRows = Array.isArray(receivedLines) ? buildReceiveRows(po.lineItems || [], receivedLines) : null;
    const rcvQty  = (li, i) => (rcvRows ? rcvRows[i].received : li.qty);
    const shortRows = rcvRows ? rcvRows.filter((r) => r.short > 0) : [];
    // Duplicate-write guard: already received, or a receive for this PO is already in flight.
    if (po.status === "received") { console.warn("[App] handleReceivePO: PO already received, ignoring", id); return { success: false, error: "already received" }; }
    if (receivingRef.current.has(id)) { console.warn("[App] handleReceivePO: receive already in flight, ignoring", id); return { success: false, error: "already in flight" }; }
    receivingRef.current.add(id);
    setTimeout(() => receivingRef.current.delete(id), 2000);  // self-heal so a later reverse→re-receive works
    // Cross-user race guard: another operator may have received this PO moments
    // ago on another device — the DB already shows "received" while our copy is
    // stale. A fresh status read stops a double receive (which would double the
    // stock). Null (local mode / read error) falls through to the check above.
    const freshStatus = await fetchPOStatus(id);
    if (freshStatus === "received") {
      receivingRef.current.delete(id);
      flashStockError(`${id}: already received by another operator. Refresh to see current status.`);
      return { success: false, error: "already received" };
    }
    const dateStr = fmtDate(new Date());
    const rcvTot = rcvRows ? receiveTotals(rcvRows) : null;
    const receivedLineItems = rcvRows ? withReceivedQty(po.lineItems || [], rcvRows) : null;

    // Pending auto-fill, planned ONCE PER ITEM CODE (receiveMath.js): an item on two lines of the
    // same PO is added up first, so the fill is neither overwritten nor subtracted once per line.
    const lineDeductions = planPendingFill(po.lineItems || [], rcvQty, pendingLog); // code -> { received, deduct, fMap, fills }
    const netAdded = netByCode(po.lineItems || [], rcvQty, lineDeductions);          // code -> qty that goes into stock
    const arrivedByCode = receivedByCode(po.lineItems || [], rcvQty);                // code -> qty that actually arrived
    const fills = Object.values(lineDeductions).flatMap((d) => d.fills.map(({ id: pid, key, code, qty, row }) => ({ id: pid, key, code, qty, row })));
    const newLog = [
      ...(po.activityLog || []),
      // `added` / `fills` let Reverse Receive take back only what this receive put into stock
      // and reopen the pending rows it filled.
      { action: "Received", date: dateStr, note: rcvTot && rcvTot.anyShort ? `Stock updated with what arrived: ${rcvTot.received} of ${rcvTot.ordered}` : "Stock updated automatically", added: netAdded, fills },
      ...shortRows.map((r) => ({ action: "Short received", date: dateStr, note: shortLineText(r) })),
    ];

    // 074 — with Supabase, receive in ONE database transaction BEFORE touching
    // the screen: status → received (only if not received yet), stock in for
    // each line, inward rows. A second receive anywhere is refused and adds
    // nothing. The pending auto-fulfil below stays in the client as before.
    let rpcRes = null;
    if (isSupabaseEnabled()) {
      // One line per item code: qty = received − filled into pending (the stock to add; receive_po adds the
      // lines up per code anyway), received = what arrived (079: the inward row is written with this).
      const lines = Object.entries(netAdded).map(([code, qty]) => ({ code, qty: roundQty(qty), received: roundQty(arrivedByCode[code] ?? qty) }));
      rpcRes = await poReceive(id, { lines, receivedDate: dateStr, activityLog: newLog });
      if (!rpcRes.success) {
        receivingRef.current.delete(id);
        if (rpcRes.alreadyReceived) {
          setPos((prev) => prev.map((p) => p.id !== id ? p : { ...p, status: "received" }));
          flashStockError(`${id} was already received — stock was NOT added again. Refresh to see the current status.`);
        } else {
          flashStockError(`${id}: receive failed — ${rpcRes.error || "unknown error"}. No stock was added; try again.`);
        }
        return { success: false, error: rpcRes.error || (rpcRes.alreadyReceived ? "already received" : "receive failed") };
      }
      if ((rpcRes.skipped || []).length) {
        flashStockError(`${id}: received, but ${rpcRes.skipped.map((x) => x.code).join(", ")} ${rpcRes.skipped.length === 1 ? "is" : "are"} not in the Item Master — no stock added for ${rpcRes.skipped.length === 1 ? "it" : "them"}.`);
        reconcileItems();
      }
    }

    // Update inventory: per item code, received qty minus auto-fulfilled pending qty (applied once per code).
    const codeInfo = {};
    (po.lineItems || []).forEach((li) => {
      if (!li || !li.code) return;
      const c = codeInfo[li.code] || (codeInfo[li.code] = { category: li.category, rate: 0 });
      if (!c.category) c.category = li.category;
      if (li.rate) c.rate = li.rate;
    });
    setItems((prev) => {
      const next = { ...prev };
      Object.entries(netAdded).forEach(([code, added]) => {
        const { category, rate } = codeInfo[code] || {};
        if (!next[category]) return;
        next[category] = next[category].map((item) => {
          if (item.code !== code) return item;
          const newStock    = Math.max(0, item.stock + added);
          const actualDelta = newStock - item.stock;
          return {
            ...item,
            stock:            newStock,
            status:           recomputeStatus(newStock, item.min),
            trend:            [...item.trend.slice(1), newStock],
            lastPurchaseRate: rate || item.lastPurchaseRate,
            history: [{ date: dateStr, event: `PO: ${id}`, change: actualDelta, qty: newStock }, ...(item.history || [])],
          };
        });
      });
      return next;
    });

    // (074: the stock change was already saved by receive_po above.)

    // Batch-update pendingLog for all auto-fulfilled items
    if (Object.keys(lineDeductions).length > 0) {
      // 2b71bbc — reducer hoisted so we can both compute `newPendingLog` for the
      // downstream notifyMachineComplete reads AND feed setPendingLog with the
      // functional form (apply against the LATEST state, not the stale closure
      // snapshot). Fixes the batched-fulfillment overwrite bug.
      const applyFulfill = (list) => list.reduce((acc, p) => {
        const ld = lineDeductions[p.code];
        if (!ld) { acc.push(p); return acc; }
        const can = ld.fMap.get(pendingKey(p)) || 0;
        if (can) {
          const rem = p.pendingQty - can;
          if (rem > 0) acc.push({ ...p, pendingQty: rem, issueQty: (p.issueQty || 0) + can });
        } else { acc.push(p); }
        return acc;
      }, []);
      const newPendingLog = applyFulfill(pendingLog);
      setPendingLog((prev) => applyFulfill(prev));
      // Mirror to Supabase: for each pending row touched, decide update vs delete
      if (isSupabaseEnabled()) {
        pendingLog.forEach((p) => {
          const ld = lineDeductions[p.code];
          if (!ld) return;
          const can = ld.fMap.get(pendingKey(p)) || 0;
          if (!can || !p.id) return;
          const rem = p.pendingQty - can;
          if (rem > 0) {
            pendingUpdate(p.id, { pendingQty: rem, issueQty: (p.issueQty || 0) + can })
              .then((r) => { if (!r?.success) notSaved("PO receive: pending update", r?.error); }, (e) => notSaved("PO receive: pending update", e));
          } else {
            pendingDelete(p.id).then((r) => { if (!r?.success) notSaved("PO receive: pending delete", r?.error); }, (e) => notSaved("PO receive: pending delete", e));
          }
        });
      }
      // Notify Machine Tracker for any issueIds that are now fully cleared
      const affectedIds = [...new Set(
        [...Object.values(lineDeductions)].flatMap(({ fMap }) =>
          [...fMap.keys()].map((key) => {
            const p = pendingLog.find((p) => pendingKey(p) === key);
            return p?.issueId;
          }).filter(Boolean)
        )
      )];
      affectedIds.forEach((issueId) => notifyMachineComplete(issueId, newPendingLog.filter((p) => p.issueId === issueId)));
      // The received stock went straight out to these shortfalls — record it
      // (same as Inward), or the Audit Trail shows a receipt with no trace of
      // where the stock went.
      Object.entries(lineDeductions).forEach(([code, { deduct, fMap }]) => {
        const li = (po.lineItems || []).find((l) => l.code === code);
        logAudit({
          type: "pending_fulfilled", module: "Pending",
          action: `Auto-fulfilled on PO receive ${id}: ${li?.name || code} × ${roundQty(deduct)}`,
          ref: code, itemCode: code, itemName: li?.name || code,
          qty: roundQty(deduct), vendor: po.vendor,
          details: { auto: "po", po: id, items: [...fMap.entries()].map(([k, q]) => `${k}×${q}`) },
        });
      });
    }

    // (074: status, received date and activity log were saved by receive_po.)
    setPos((prev) => prev.map((p) => p.id !== id ? p : { ...p, status: "received", receivedDate: dateStr, activityLog: newLog, ...(receivedLineItems ? { lineItems: receivedLineItems } : {}) }));
    // receive_po does not touch line_items — save what arrived per line (li.receivedQty) so View PO shows "80 / 100 received".
    if (receivedLineItems && isSupabaseEnabled()) poUpdate(id, { lineItems: receivedLineItems }).then((r) => { if (!r?.success) notSaved("PO receive: received qty", r?.error); }, (e) => notSaved("PO receive: received qty", e));
    setFollowUps((prev) => prev.filter((f) => f.poId !== id));
    if (isSupabaseEnabled()) deleteFollowUpsByPO(id).then((r) => { if (!r?.success) notSaved("FollowUp delete", r?.error); }, (e) => notSaved("FollowUp delete", e));
    logAudit({ type: "po_received", module: "Purchase", action: `PO Received: ${id}${rcvTot && rcvTot.anyShort ? ` (${rcvTot.received} of ${rcvTot.ordered})` : ""}`, ref: id, vendor: po.vendor, amount: po.amount || 0, details: { items: (po.lineItems || []).length, ...(rcvTot ? { received: rcvTot.received, ordered: rcvTot.ordered } : {}) } });
    shortRows.forEach((r) => logAudit({
      type: "po_short_received", module: "Purchase", action: shortLineText(r), ref: id, vendor: po.vendor,
      itemCode: r.code, itemName: r.name, qty: r.received,
      details: { po: id, ordered: r.ordered, received: r.received, short: r.short },
    }));
    // Owner rule (075, 5 Dec): an inward row = the qty that ACTUALLY ARRIVED on that line (shared over
    // the PO lines of one code, at most each line's ordered qty); a line where nothing arrived gets no row.
    // receive_po returns inward_ids only for the lines it wrote a row for, so ids are matched to those
    // lines by index, not by position. 079 writes rows from the arrived qty (inward_qty: "arrived");
    // a database still on 075 writes them from the net qty (after the pending fill).
    const inwardIds = Array.isArray(rpcRes?.inward_ids) ? rpcRes.inward_ids : [];
    const dbRowIndex = new Map(inwardRowsAfterFill(po.lineItems || [], rpcRes?.inward_qty === "arrived" ? arrivedByCode : netAdded).map(({ index }, n) => [index, n]));
    const inwardEntries = inwardRowsAfterFill(po.lineItems || [], arrivedByCode).map(({ index, li, qty }) => ({
      id:     dbRowIndex.has(index) && dbRowIndex.get(index) < inwardIds.length ? inwardIds[dbRowIndex.get(index)] : Date.now() + index,
      date:   dateStr,
      vendor: po.vendor,
      item:   li.name,
      code:   li.code,
      unit:   li.unit,
      qty,
      notes:  qty < (Number(li.qty) || 0) ? `Auto-received via ${id} (short: ${qty} of ${li.qty})` : `Auto-received via ${id}`,
      fromPO: id,
    }));
    setInwardLog((prev) => [...inwardEntries, ...prev]);
    // (074: the inward rows were written by receive_po in the same transaction.)
    return { success: true };
  };

  const handleDeletePO = (id) => {
    const po = pos.find((p) => p.id === id);
    const isSuperAdmin = currentUser?.role === "super_admin";
    const wasReceived  = po?.status === "received";
    setPos((prev) => prev.filter((p) => p.id !== id));
    if (isSupabaseEnabled()) poDelete(id).then((r) => { if (!r?.success) notSaved("PO delete", r?.error); }, (e) => notSaved("PO delete", e));
    // Its follow-ups go too (same as Receive): left behind they kept showing
    // on Order Pipeline and in notifications for a PO that no longer exists.
    setFollowUps((prev) => prev.filter((f) => f.poId !== id));
    if (isSupabaseEnabled()) deleteFollowUpsByPO(id).then((r) => { if (!r?.success) notSaved("FollowUp delete", r?.error); }, (e) => notSaved("FollowUp delete", e));
    logAudit({
      type: wasReceived ? "po_deleted_received" : "po_deleted",
      module: "Purchase",
      action: wasReceived
        ? `PO Deleted (was received) by ${isSuperAdmin ? "Super Admin" : "Admin"}: ${id}`
        : `PO Deleted: ${id}`,
      ref: id, vendor: po?.vendor, amount: po?.amount || 0,
      oldValue: po ? { status: po.status, amount: po.amount, items: (po.lineItems||[]).length } : null,
      newValue: null,
    });
  };

  // ── Super Admin corrections ──
  const handleReverseReceive = (id, reason = "") => {
    if (currentUser?.role !== "super_admin") return { success: false, error: "Only Super Admin can reverse received POs" };
    const po = pos.find((p) => p.id === id);
    if (!po || po.status !== "received") return { success: false, error: "PO is not in 'received' state" };

    const dateStr = fmtDate(new Date());
    // Partial receive (5 Dec): take back only what came in (li.receivedQty), not the ordered qty.
    const gotQty = (li) => (li.receivedQty !== undefined && li.receivedQty !== null ? Number(li.receivedQty) || 0 : li.qty);
    const clearedLines = (po.lineItems || []).map(({ receivedQty, ...li }) => li);
    const hadReceivedQty = (po.lineItems || []).some((li) => li.receivedQty !== undefined);

    // Take back only what the receive ADDED to stock (received − filled into Pending Stock), per item
    // code. POs received before this was recorded fall back to the received qty (old behaviour).
    const rec = lastReceiveRecord(po.activityLog);
    const takeBack = rec ? Object.fromEntries(Object.entries(rec.added).map(([c, q]) => [c, Number(q) || 0])) : receivedByCode(po.lineItems || [], gotQty);
    const codeCat = {};
    (po.lineItems || []).forEach((li) => { if (li && li.code && !codeCat[li.code]) codeCat[li.code] = li.category; });

    setItems((prev) => {
      const next = { ...prev };
      Object.entries(takeBack).forEach(([code, qty]) => {
        const category = codeCat[code];
        if (!qty || !next[category]) return;
        next[category] = next[category].map((item) => {
          if (item.code !== code) return item;
          const newStock = Math.max(0, item.stock - qty);
          return {
            ...item,
            stock:  newStock,
            status: recomputeStatus(newStock, item.min),
            trend:  [...item.trend.slice(1), newStock],
            history: [{ date: dateStr, event: `PO Receive Reversed: ${id}`, change: -qty, qty: newStock }, ...(item.history || [])],
          };
        });
      });
      return next;
    });

    // Persist each code's reversal to Supabase (with item_history rows)
    if (isSupabaseEnabled()) {
      Promise.all(Object.entries(takeBack).filter(([code, qty]) => qty !== 0 && codeCat[code]).map(([code, qty]) =>
        updateStockAndHistory(codeCat[code], code, -qty, `PO Receive Reversed: ${id}`)
      )).then((results) => {
        const failed = results.filter((r) => !r.success);
        if (failed.length) {
          saveFailed("PO reverse stock", failed);
          flashStockError(`Reverse ${id}: ${failed.length} line item(s) failed — ${failed[0]?.error || "movement rejected"}`);
          reconcileItems();
        }
      });
    }

    // Give the pending shortfalls back what the receive filled: still-open rows get the qty back,
    // rows the receive closed are created again as they were.
    const { reopen, restore } = planPendingRestore(rec?.fills || [], pendingLog);
    const restoredRows = restore.map(({ row }, n) => ({ ...row, id: `rr-${Date.now()}-${n}` }));
    if (reopen.length || restoredRows.length) {
      setPendingLog((prev) => [
        ...restoredRows,
        ...prev.map((p) => {
          const hit = reopen.find((r) => (r.row.id != null ? r.row.id === p.id : pendingKey(r.row) === pendingKey(p)));
          return hit ? { ...p, pendingQty: hit.pendingQty, issueQty: hit.issueQty } : p;
        }),
      ]);
      if (isSupabaseEnabled()) {
        reopen.filter((r) => r.row.id != null).forEach((r) => {
          pendingUpdate(r.row.id, { pendingQty: r.pendingQty, issueQty: r.issueQty })
            .then((x) => { if (!x?.success) notSaved("PO reverse: pending reopen", x?.error); }, (e) => notSaved("PO reverse: pending reopen", e));
        });
      }
      if (restoredRows.length) {
        bulkCreatePending(restoredRows.map(({ id: _tmp, ...row }) => row)).then((x) => {
          if (!x?.success) { notSaved("PO reverse: pending restore", x?.error); return; }
          if (Array.isArray(x.entries) && x.entries.length === restoredRows.length) {
            const idMap = new Map(restoredRows.map((r, n) => [r.id, x.entries[n].id]));
            setPendingLog((prev) => prev.map((p) => (idMap.has(p.id) ? { ...p, id: idMap.get(p.id) } : p)));
          }
        }, (e) => notSaved("PO reverse: pending restore", e));
      }
    }

    // Revert PO status to "ordered" (or "pending" if no orderedDate)
    const revertStatus = po.orderedDate ? "ordered" : "pending";
    const newLog = [...(po.activityLog || []), { action: "Receive Reversed", date: dateStr, note: reason || "Reversed by Super Admin" }];
    setPos((prev) => prev.map((p) => p.id !== id ? p : { ...p, status: revertStatus, receivedDate: null, activityLog: newLog, ...(hadReceivedQty ? { lineItems: clearedLines } : {}) }));
    if (isSupabaseEnabled()) poUpdate(id, { status: revertStatus, receivedDate: null, activityLog: newLog, ...(hadReceivedQty ? { lineItems: clearedLines } : {}) }).then((r) => { if (!r?.success) notSaved("PO reverse", r?.error); }, (e) => notSaved("PO reverse", e));

    // Remove inward entries linked to this PO
    setInwardLog((prev) => prev.filter((e) => e.fromPO !== id));
    if (isSupabaseEnabled()) deleteInwardByPO(id).then((r) => { if (!r?.success) notSaved("Inward delete", r?.error); }, (e) => notSaved("Inward delete", e));

    logAudit({
      type: "po_receive_reversed", module: "Purchase",
      action: `Receive Reversed: ${id}${reason ? ` — ${reason}` : ""}`,
      ref: id, vendor: po.vendor, amount: po.amount || 0,
      oldValue: { status: "received", receivedDate: po.receivedDate },
      newValue: { status: revertStatus, receivedDate: null },
      details: {
        reason, lineItems: (po.lineItems || []).length,
        stockTakenBack: takeBack,
        ...(rec ? {} : { legacy: "no receive record — took back the received qty" }),
        pendingReopened: reopen.map((r) => ({ id: r.row.id ?? null, code: r.row.code, issueId: r.row.issueId || null, qty: r.qty })),
        pendingRestored: restore.map((r) => ({ code: r.row.code, issueId: r.row.issueId || null, bomKey: r.row.bomKey || null, qty: r.qty })),
      },
    });
    return { success: true };
  };

  // ── Pipeline / follow-up handlers ──
  const handleConfirmOrder = (poId, etaStr) => {
    const po = pos.find((p) => p.id === poId);
    if (!po) return;
    const dateStr  = fmtDate(new Date());
    const nextDate = new Date(); nextDate.setDate(nextDate.getDate() + 1);
    const newLog   = [...(po.activityLog || []), { action: "Order Placed", date: dateStr, note: `ETA: ${etaStr}` }];
    setPos((prev) => prev.map((p) => p.id !== poId ? p : { ...p, status: "ordered", orderedDate: dateStr, eta: etaStr, activityLog: newLog }));
    if (isSupabaseEnabled()) poUpdate(poId, { status: "ordered", orderedDate: dateStr, eta: etaStr, activityLog: newLog }).then((r) => { if (!r?.success) notSaved("PO confirm", r?.error); }, (e) => notSaved("PO confirm", e));
    logAudit({ type: "po_ordered", module: "Purchase", action: `Order Placed: ${poId}`, ref: poId, vendor: po.vendor, amount: po.amount || 0, details: { eta: etaStr } });
    const newFU = {
      id: Date.now(),
      poId,
      vendor:       po.vendor,
      itemNames:    (po.lineItems || []).map((li) => li.name),
      eta:          etaStr,
      confirmedDate: dateStr,
      nextFollowUp:  fmtDate(nextDate),
      lastFollowUp:  null,
      frequency:     1,
    };
    setFollowUps((prev) => [...prev, newFU]);
    if (isSupabaseEnabled()) followupCreate(newFU).then((r) => { if (!r?.success) notSaved("FollowUp create", r?.error); }, (e) => notSaved("FollowUp create", e));
  };

  const handleFollowUpDone = (id, freq, nextDateStr) => {
    const dateStr = fmtDate(new Date());
    const fu      = followUps.find((f) => f.id === id);
    if (fu) {
      setPos((prev) => prev.map((p) => {
        if (p.id !== fu.poId) return p;
        const log = p.activityLog || [];
        return { ...p, activityLog: [...log, { action: "Follow Up Done", date: dateStr, note: `Next: ${nextDateStr}` }] };
      }));
      logAudit({
        type: "followup_done", module: "Purchase",
        action: `Follow-Up: ${fu.poId} — Next: ${nextDateStr}`,
        ref: fu.poId, vendor: fu.vendor,
        oldValue: { lastFollowUp: fu.lastFollowUp, nextFollowUp: fu.nextFollowUp, frequency: fu.frequency },
        newValue: { lastFollowUp: dateStr, nextFollowUp: nextDateStr, frequency: freq },
      });
    }
    setFollowUps((prev) => prev.map((f) =>
      f.id !== id ? f : { ...f, lastFollowUp: dateStr, nextFollowUp: nextDateStr, frequency: freq }
    ));
    if (isSupabaseEnabled()) followupUpdate(id, { lastFollowUp: dateStr, nextFollowUp: nextDateStr, frequency: freq }).then((r) => { if (!r?.success) notSaved("FollowUp update", r?.error); }, (e) => notSaved("FollowUp update", e));
  };

  return { handleCreatePO, handleUpdatePO, handleReceivePO, handleDeletePO, handleReverseReceive, handleConfirmOrder, handleFollowUpDone };
}
