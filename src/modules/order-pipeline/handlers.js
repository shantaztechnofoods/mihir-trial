// SHANTAZ ERP — order-pipeline module writes (POs, receive, follow-ups) (folder-replace Phase C, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/app/App.jsx (via the former modules/purchase/handlers.js); App.jsx calls
// createOrderPipelineHandlers(shell) every render, right after it builds the shell object, and wires the
// returned handlers into the pages exactly as before.
import { isSupabaseEnabled } from "../../config/env.js";
import { fmtDate, recomputeStatus, roundQty } from "../../shared/format.js";
import { deleteFollowUpsByPO, createFollowUp as followupCreate, updateFollowUp as followupUpdate } from "../../stores/followupsStore.js";
import { deleteInwardByPO } from "../../stores/inwardStore.js";
import { updateStockAndHistory } from "../../stores/itemsStore.js";
import { updatePending as pendingUpdate, deletePending as pendingDelete, bulkCreatePending, fetchPendingRow } from "../../stores/pendingStore.js";
import { casPendingTake } from "../../utils/pendingCas.js";
import { buildReceiveRows, receiveTotals, shortLineText, withReceivedQty, openLines, hasEarlierReceipt, addReceivedQty, statusAfterReceive } from "../../utils/poReceive.js";
import { inwardRowsAfterFill, lastReceiveRecord, netByCode, pendingKey, planPendingFill, planPendingRestore, receivedByCode, receiveRecordSinceReverse } from "./receiveMath.js";
import { createPO as poCreate, isUniqueViolation, updatePO as poUpdate, fetchPOStatus, deletePO as poDelete, nextPONumber, receivePO as poReceive } from "../../stores/posStore.js";
import { makeInFlight } from "../../utils/inFlight.js";
import { settle } from "../../utils/settle.js";
import { sameId } from "../../utils/sameId.js";
import { checkPOReceive, checkPOStatusChange, followUpForReversedPO, permissionForStatus, PARTIAL_STATUS } from "./poStatus.js";

// Used only when the shell has no inFlightRef (unit-test harnesses); App.jsx always passes one.
const FALLBACK_IN_FLIGHT = makeInFlight();
// settle() (src/utils/settle.js): a store call that throws counts as a failed save, never an unhandled rejection.
// Hunt (po-vendors): the item row the receive / reverse updates, with a numeric stock and a trend array.
// A normal row (number stock, array trend) comes back unchanged.
const asStockRow = (row) => (typeof row.stock === "number" && Array.isArray(row.trend) ? row : { ...row, stock: Number(row.stock) || 0, trend: Array.isArray(row.trend) ? row.trend : [] });

export function createOrderPipelineHandlers(shell) {
  const { canDo, currentUser, flashStockError, followUps, inFlightRef, items, logAudit, notSaved, saveFailed, notifyMachineComplete, pendingLog, pos, receivingRef, reconcileItems, setFollowUps, setInwardLog, setItems, setPendingLog, setPos } = shell;
  // Hardening B #2/#7/#8 — in-flight locks keyed by the record. A second tap while the first write
  // is still running gets { success:false, busy:true } instead of a second write; the key is freed
  // when the first call finishes (success, failure or throw) — never on a timer.
  const locked = (key, fn) => (inFlightRef?.current || FALLBACK_IN_FLIGHT).run(key, fn);
  const allowed = (action) => typeof canDo === "function" && canDo("pipeline", action);
  const refuse = (error) => { flashStockError(error); return { success: false, error }; };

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
  const handleCreatePO = (data) => locked("po-create", () => createPO(data));
  const createPO = async (data) => {
    const maxNum = pos.reduce((mx, p) => {
      const n = parseInt(String(p?.id ?? "").replace("PO-", ""), 10);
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
    // 08-po #6 (owner yes 2026-12-11): the audit says the status the PO was really saved with ("draft" for a draft).
    logAudit({ type: "po_created", module: "Purchase", action: `PO Created: ${po.id}${po.status === "draft" ? " (draft)" : ""}`, ref: po.id, vendor: data.vendor, amount: data.amount || 0, details: { items: count, status: po.status } });
    return { success: true, id: po.id };
  };

  // Hardening B #7: status changes are checked (a received PO never goes back), the permission for an
  // approve / reject / ordered is checked here as well as on the button, the activity entry is built
  // from the PO before setPos (it used to be filled inside the updater, which React may run after
  // poUpdate was already called), and the save is awaited — on failure the PO is put back + red toast.
  const handleUpdatePO = (id, updates) => locked(`po-update:${id}`, () => updatePO(id, updates || {}));
  const updatePO = async (id, updates) => {
    const dateStr = fmtDate(new Date());
    const po = pos.find((p) => p.id === id);
    if (po && updates.status !== undefined && updates.status !== po.status) {
      const chk = checkPOStatusChange(po.status, updates.status);
      if (!chk.ok) return refuse(`${id}: ${chk.error}`);
      const need = permissionForStatus(updates.status);
      if (need && !allowed(need)) return refuse(`${id}: you do not have permission to mark this PO ${updates.status}.`);
    }
    const newLog = [...(po?.activityLog || [])];
    if (updates.status === "approved" && po?.status !== "approved")
      newLog.push({ action: "Approved", date: dateStr });
    if (updates.status === "rejected" && po?.status !== "rejected")
      newLog.push({ action: "Rejected", date: dateStr, note: updates.rejectReason || "No reason given" });
    // Owner yes 2026-12-11 (item 3): a draft sent for approval ("Send for approval") gets its own history entry + audit.
    const submitted = updates.status === "pending" && po?.status === "draft";
    if (submitted) newLog.push({ action: "Sent for approval", date: dateStr });
    const supabaseUpdates = { ...updates, activityLog: newLog };
    const before = po ? Object.fromEntries(Object.keys(supabaseUpdates).map((k) => [k, po[k]])) : null;
    setPos((prev) => prev.map((p) => (p.id !== id ? p : { ...p, ...updates, activityLog: newLog })));
    if (isSupabaseEnabled()) {
      const r = await settle(poUpdate(id, supabaseUpdates));
      if (!r.success) {
        if (before) setPos((prev) => prev.map((p) => (p.id !== id ? p : { ...p, ...before })));
        notSaved("PO update", r.error);
        return { success: false, error: r.error };
      }
    }
    if (updates.status === "approved" && po?.status !== "approved")
      logAudit({ type: "po_approved", module: "Purchase", action: `PO Approved: ${id}`, ref: id, vendor: po?.vendor, amount: po?.amount || 0 });
    else if (updates.status === "rejected" && po?.status !== "rejected")
      logAudit({ type: "po_rejected", module: "Purchase", action: `PO Rejected: ${id}`, ref: id, vendor: po?.vendor, amount: po?.amount || 0, details: { reason: updates.rejectReason } });
    else if (submitted)
      logAudit({ type: "po_submitted", module: "Purchase", action: `PO Sent for approval: ${id}`, ref: id, vendor: po.vendor, amount: po.amount || 0, oldValue: { status: "draft" }, newValue: { status: "pending" } });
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
    return { success: true };
  };

  // receivedLines (optional, owner 5 Dec "Receive only what actually arrived"): one qty per PO line,
  // same order as po.lineItems, from the Receive goods sheet. Without it every line comes in full (as before).
  const handleReceivePO = async (id, receivedLines) => {
    const po = pos.find((p) => p.id === id);
    if (!po) return { success: false, error: "PO not found" };
    // Duplicate-write guard: already received, or a receive for this PO is already in flight.
    if (po.status === "received") { console.warn("[App] handleReceivePO: PO already received, ignoring", id); return { success: false, error: "already received" }; }
    // Hunt (po-vendors): the status and the permission are checked here as well as on the button
    // (receive_po in the database accepts any status that is not "received").
    const rchk = checkPOReceive(po.status);
    if (!rchk.ok) return refuse(`${id}: ${rchk.error}`);
    if (!allowed("receive")) return refuse(`${id}: you do not have permission to receive POs.`);
    if (receivingRef.current.has(id)) { console.warn("[App] handleReceivePO: receive already in flight, ignoring", id); return { success: false, error: "already in flight" }; }
    receivingRef.current.add(id);
    // Hardening B #11 (PO part): the lock is freed when this receive FINISHES, not after 2 s — on slow
    // Wi-Fi the timer freed it while the first receive was still writing. A later reverse → re-receive
    // still works because by then this call has finished.
    try {
      return await receivePO(id, po, receivedLines);
    } finally {
      receivingRef.current.delete(id);
    }
  };
  const receivePO = async (id, fullPo, receivedLines) => {
    // Owner yes 2026-12-11 (item 2): a partly received PO is received again for what is STILL TO COME only.
    // Inside this receive `po.lineItems` = the PO lines with qty = remaining (ordered − received so far,
    // openLines); on a PO with no earlier receipt they equal the real lines, so the first receive works
    // exactly as before. `fullPo` keeps the real lines (receivedQty is saved on those).
    const earlier = hasEarlierReceipt(fullPo.lineItems || []);
    const po = { ...fullPo, lineItems: openLines(fullPo.lineItems || []) };
    const rcvRows = Array.isArray(receivedLines) ? buildReceiveRows(po.lineItems || [], receivedLines) : (earlier ? buildReceiveRows(po.lineItems || []) : null);
    const rcvQty  = (li, i) => (rcvRows ? rcvRows[i].received : li.qty);
    const shortRows = rcvRows ? rcvRows.filter((r) => r.short > 0) : [];
    // Cross-user race guard: another operator may have received this PO moments
    // ago on another device — the DB already shows "received" while our copy is
    // stale. A fresh status read stops a double receive (which would double the
    // stock). Null (local mode / read error) falls through to the check above.
    const freshStatus = await fetchPOStatus(id);
    if (freshStatus === "received") {
      flashStockError(`${id}: already received by another operator. Refresh to see current status.`);
      return { success: false, error: "already received" };
    }
    // 096: another device already received part of this PO, and this screen has not seen it yet — receiving
    // now could count the same goods twice. Refresh first (the database also refuses it).
    if (freshStatus === PARTIAL_STATUS && po.status !== PARTIAL_STATUS) {
      flashStockError(`${id}: part of this PO was just received on another device. Refresh to see what is still to come.`);
      return { success: false, error: "partly received elsewhere" };
    }
    const dateStr = fmtDate(new Date());
    const rcvTot = rcvRows ? receiveTotals(rcvRows) : null;
    const receivedLineItems = rcvRows ? (earlier ? addReceivedQty(fullPo.lineItems || [], rcvRows) : withReceivedQty(fullPo.lineItems || [], rcvRows)) : null;
    // "partial" while any item line still has qty to come; the PO then stays open for "Receive rest".
    const localStatus = receivedLineItems ? statusAfterReceive(receivedLineItems) : "received";

    // Pending auto-fill, planned ONCE PER ITEM CODE (receiveMath.js): an item on two lines of the
    // same PO is added up first, so the fill is neither overwritten nor subtracted once per line.
    // Hardening B #3: with Supabase, only rows that are already saved (have an id) are filled — a row
    // without an id could not be updated in the database, so its shortfall stayed open there while the
    // stock it took was never added (the material disappeared and the shortfall could be issued again).
    const fillable = isSupabaseEnabled() ? pendingLog.filter((p) => p.id != null) : pendingLog;
    const lineDeductions = planPendingFill(po.lineItems || [], rcvQty, fillable); // code -> { received, deduct, fMap, fills }
    const netAdded = netByCode(po.lineItems || [], rcvQty, lineDeductions);          // code -> qty that goes into stock
    const arrivedByCode = receivedByCode(po.lineItems || [], rcvQty);                // code -> qty that actually arrived
    const fills = Object.values(lineDeductions).flatMap((d) => d.fills.map(({ id: pid, key, code, qty, row }) => ({ id: pid, key, code, qty, row })));
    const newLog = [
      ...(po.activityLog || []),
      // `added` / `fills` let Reverse Receive take back only what this receive put into stock
      // and reopen the pending rows it filled.
      { action: "Received", date: dateStr, note: `${rcvTot && rcvTot.anyShort ? `Stock updated with what arrived: ${rcvTot.received} of ${rcvTot.ordered}` : "Stock updated automatically"}${localStatus === PARTIAL_STATUS ? " · PO stays open for the rest" : ""}`, added: netAdded, fills },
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
      // 096: `before` = what this screen believes was received of that code earlier; receive_po refuses when the
      // database has a different number (another device received in between), so nothing is received twice.
      const before = earlier ? receivedByCode(fullPo.lineItems || [], (li) => li.receivedQty ?? 0) : null;
      const lines = Object.entries(netAdded).map(([code, qty]) => ({ code, qty: roundQty(qty), received: roundQty(arrivedByCode[code] ?? qty) }));
      if (before) lines.forEach((l) => { l.before = roundQty(before[l.code] || 0); });
      rpcRes = await poReceive(id, { lines, receivedDate: dateStr, activityLog: newLog });
      if (!rpcRes.success) {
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

    // Hardening B #3: save the pending rows the fill closed and WAIT for each answer. A row whose save
    // failed keeps its shortfall open, so the qty it would have taken goes back into stock (database
    // and screen) instead of disappearing, and the "Received" record is corrected to match.
    // 2026-12-17 (data-safety hunt #2, owner 16:40) — every pending write here is a compare-and-set
    // on the qty this screen read (casPendingTake, the same expectedPendingQty pattern as Pending
    // Stock). A row another device changed in between is re-read and only what is STILL short is
    // taken; whatever could not be taken goes back into stock below — never deducted twice.
    // Watcher #699 (1): per ROW, never per pendingKey — two lines of one machine with the same code share
    // a pendingKey (issueId::code), and the key's fMap total is the sum of BOTH rows' shares.
    const rowTook = new Map();   // pending row id -> qty the database really took off THIS row
    const rowLeft = new Map();   // pending row id -> remaining qty the database now holds for it
    if (isSupabaseEnabled() && Object.keys(lineDeductions).length > 0) {
      const writes = await Promise.all(fills.map(async (f) => {
        const p = pendingLog.find((x) => x.id === f.id);
        if (!p) return { f, ok: true, applied: f.qty };
        const can = roundQty(f.qty);   // this row's own share of the fill
        const r = await casPendingTake(p, can, { update: pendingUpdate, del: pendingDelete, fetchRow: fetchPendingRow });
        const applied = r.success ? roundQty(Math.min(r.applied, can)) : 0;
        rowTook.set(p.id, applied);
        if (r.success) rowLeft.set(p.id, roundQty(r.remaining));
        if (r.conflict && applied < can) flashStockError(`${p.name || p.code}: this pending line changed on another device — only ${applied} was taken for it, the rest went into stock. Refresh and check the line.`);
        else if (!r.success) notSaved(roundQty(p.pendingQty - can) > 0 ? "PO receive: pending update" : "PO receive: pending delete", r.error);
        return { f, ok: r.success && applied >= can, applied };
      }));
      const failedFills = writes.filter((w) => !w.ok);
      if (failedFills.length) {
        const catOf = (code) => (po.lineItems || []).find((l) => l.code === code)?.category;
        const dropped = new Set();
        for (const { f, applied } of failedFills) {
          const ld = lineDeductions[f.code];
          const back = roundQty(Math.max(0, f.qty - applied));   // what did not come off THIS row (never negative)
          ld.deduct = roundQty(Math.max(0, ld.deduct - back));
          netAdded[f.code] = roundQty((netAdded[f.code] || 0) + back);
          // The key's total loses only this row's part; a second row with the same key keeps its share.
          const keyLeft = roundQty((ld.fMap.get(f.key) || 0) - back);
          if (keyLeft > 0) ld.fMap.set(f.key, keyLeft); else ld.fMap.delete(f.key);
          if (applied > 0) {
            f.qty = applied;
          } else {
            ld.fills = ld.fills.filter((x) => !(x.id != null && x.id === f.id));
            dropped.add(f);
          }
          if (!ld.fMap.size) delete lineDeductions[f.code];
          if (back > 0) {
            const put = await settle(updateStockAndHistory(catOf(f.code), f.code, back, `PO: ${id} (pending fill not saved)`));
            if (!put.success) { notSaved(`PO receive: stock for ${f.code}`, put.error); reconcileItems(); }
          }
        }
        const recIdx = newLog.findIndex((e) => e && e.action === "Received" && e.fills === fills);
        const keptFills = fills.filter((f) => !dropped.has(f));
        fills.length = 0; fills.push(...keptFills);
        // The receive record never carries a negative "added" (Reverse Receive takes "added" back out of stock).
        if (recIdx >= 0) newLog[recIdx] = { ...newLog[recIdx], added: Object.fromEntries(Object.entries(netAdded).map(([c, q]) => [c, roundQty(Math.max(0, q))])), fills: keptFills };
        const fix = await settle(poUpdate(id, { activityLog: newLog }));
        if (!fix.success) notSaved("PO receive: receive record", fix.error);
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
        next[category] = next[category].map((row) => {
          if (row.code !== code) return row;
          // Hunt (po-vendors): a row without a trend array (or with a text stock) threw / concatenated
          // here, inside the state update, AFTER receive_po had already saved the stock.
          const item = asStockRow(row);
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
        // Supabase: the screen follows what the database took off THIS row (watcher #699 (1)).
        if (p.id != null && rowTook.has(p.id)) {
          const took = rowTook.get(p.id);
          if (!(took > 0)) { acc.push(p); return acc; }
          const left = rowLeft.has(p.id) ? rowLeft.get(p.id) : roundQty(p.pendingQty - took);
          if (left > 0) acc.push({ ...p, pendingQty: left, issueQty: roundQty((p.issueQty || 0) + took) });
          return acc;
        }
        const can = ld.fMap.get(pendingKey(p)) || 0;
        if (can) {
          // 2026-12-17 (hunt #13): rounded like Pending Stock (0.7 - 0.4 left a ghost 5e-17 line).
          const rem = roundQty(p.pendingQty - can);
          if (rem > 0) acc.push({ ...p, pendingQty: rem, issueQty: roundQty((p.issueQty || 0) + can) });
        } else { acc.push(p); }
        return acc;
      }, []);
      const newPendingLog = applyFulfill(pendingLog);
      setPendingLog((prev) => applyFulfill(prev));
      // (Hardening B #3: the Supabase pending writes were saved and awaited above, before the screen.)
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
    // 096: receive_po answers the status it saved ("partial" / "received") and saves line_items itself; a database
    // still on 079 answers no status — it closed the PO as "received", and the screen follows the database.
    const dbSaysStatus = isSupabaseEnabled() && rpcRes && typeof rpcRes.po_status === "string";
    const finalStatus = !isSupabaseEnabled() ? localStatus : dbSaysStatus ? rpcRes.po_status : "received";
    const finalLines = dbSaysStatus && Array.isArray(rpcRes.line_items) ? rpcRes.line_items : receivedLineItems;
    setPos((prev) => prev.map((p) => p.id !== id ? p : { ...p, status: finalStatus, receivedDate: dateStr, activityLog: newLog, ...(finalLines ? { lineItems: finalLines } : {}) }));
    // receive_po (079) does not touch line_items — save what arrived per line (li.receivedQty) so View PO shows "80 / 100 received".
    if (receivedLineItems && isSupabaseEnabled() && !dbSaysStatus) poUpdate(id, { lineItems: receivedLineItems }).then((r) => { if (!r?.success) notSaved("PO receive: received qty", r?.error); }, (e) => notSaved("PO receive: received qty", e));
    if (finalStatus === PARTIAL_STATUS) {
      // The PO stays open: it keeps (or gets back) its follow-up so it shows in the Follow Up column with "Receive rest".
      const fu = followUpForReversedPO(po, "ordered", followUps, { today: dateStr });
      if (fu) {
        setFollowUps((prev) => (prev.some((f) => sameId(f.poId, id)) ? prev : [...prev, fu]));
        if (isSupabaseEnabled()) settle(followupCreate(fu)).then((r) => { if (!r.success) notSaved("FollowUp create", r.error); }, (e) => notSaved("FollowUp create", e));
      }
    } else {
      setFollowUps((prev) => prev.filter((f) => f.poId !== id));
      if (isSupabaseEnabled()) deleteFollowUpsByPO(id).then((r) => { if (!r?.success) notSaved("FollowUp delete", r?.error); }, (e) => notSaved("FollowUp delete", e));
    }
    const partlyText = finalStatus === PARTIAL_STATUS ? "Partly Received" : "Received";
    logAudit({ type: "po_received", module: "Purchase", action: `PO ${partlyText}: ${id}${rcvTot && rcvTot.anyShort ? ` (${rcvTot.received} of ${rcvTot.ordered})` : ""}`, ref: id, vendor: po.vendor, amount: po.amount || 0, details: { items: (po.lineItems || []).length, status: finalStatus, ...(earlier ? { receipt: "rest" } : {}), ...(rcvTot ? { received: rcvTot.received, ordered: rcvTot.ordered } : {}) } });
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
    return { success: true, status: finalStatus };
  };

  const handleDeletePO = (id) => locked(`po-delete:${id}`, () => deletePO(id));
  const deletePO = async (id) => {
    // Hardening: the permission is checked here as well as on the button, and the delete is awaited —
    // if the database refuses, the PO is put back on screen with the red "Not saved" toast.
    if (!allowed("delete")) return refuse(`${id}: you do not have permission to delete POs.`);
    const po = pos.find((p) => p.id === id);
    const isSuperAdmin = currentUser?.role === "super_admin";
    const wasReceived  = po?.status === "received";
    setPos((prev) => prev.filter((p) => p.id !== id));
    if (isSupabaseEnabled()) {
      const r = await settle(poDelete(id));
      if (!r.success) {
        if (po) setPos((prev) => (prev.some((p) => p.id === id) ? prev : [po, ...prev]));
        notSaved("PO delete", r.error);
        return { success: false, error: r.error };
      }
    }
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
    return { success: true };
  };

  // ── Super Admin corrections ──
  // Hardening B #2: one reverse per PO at a time (a double tap used to take the stock back twice),
  // a fresh status read stops a reverse another device already did, and with Supabase every step is
  // awaited in order: stock take-back → PO status. If either fails, the stock already taken back is
  // put back and nothing changes on screen (red toast), so the PO can never be "ordered" again while
  // its stock is still in (a re-receive would add it twice). Inward rows and pending rows follow,
  // awaited, each with the red toast if it fails. TODO (DB, separate PR): one reverse_po_receive RPC.
  const handleReverseReceive = (id, reason = "") => locked(`po-reverse:${id}`, () => reverseReceive(id, reason));
  const reverseReceive = async (id, reason = "") => {
    if (currentUser?.role !== "super_admin") return { success: false, error: "Only Super Admin can reverse received POs" };
    const po = pos.find((p) => p.id === id);
    // Owner yes 2026-12-11 (item 2): a partly received PO can be reversed too (all its receipts).
    if (!po || (po.status !== "received" && po.status !== PARTIAL_STATUS)) return { success: false, error: "PO is not in 'received' state" };
    if (isSupabaseEnabled()) {
      const fresh = await fetchPOStatus(id);
      if (fresh && fresh !== "received" && fresh !== PARTIAL_STATUS) return refuse(`${id} was already reversed on another device — refresh to see its status.`);
    }

    const dateStr = fmtDate(new Date());
    // Partial receive (5 Dec): take back only what came in (li.receivedQty), not the ordered qty.
    const gotQty = (li) => (li.receivedQty !== undefined && li.receivedQty !== null ? Number(li.receivedQty) || 0 : li.qty);
    const clearedLines = (po.lineItems || []).map(({ receivedQty, ...li }) => li);
    const hadReceivedQty = (po.lineItems || []).some((li) => li.receivedQty !== undefined);

    // Take back only what the receive ADDED to stock (received − filled into Pending Stock), per item
    // code. POs received before this was recorded fall back to the received qty (old behaviour).
    // Every receipt since the last reverse (a partly received PO may have had several); one receipt = as before.
    const rec = receiveRecordSinceReverse(po.activityLog) || lastReceiveRecord(po.activityLog);
    // Watcher #699 (1): never a negative take-back — a bad record must not ADD stock that was never received.
    const takeBack = rec ? Object.fromEntries(Object.entries(rec.added).map(([c, q]) => [c, Math.max(0, Number(q) || 0)])) : receivedByCode(po.lineItems || [], gotQty);
    const codeCat = {};
    (po.lineItems || []).forEach((li) => { if (li && li.code && !codeCat[li.code]) codeCat[li.code] = li.category; });

    // Revert PO status to "ordered" (or "pending" if no orderedDate)
    const revertStatus = po.orderedDate ? "ordered" : "pending";
    const newLog = [...(po.activityLog || []), { action: "Receive Reversed", date: dateStr, note: reason || "Reversed by Super Admin" }];
    const poPatch = { status: revertStatus, receivedDate: null, activityLog: newLog, ...(hadReceivedQty ? { lineItems: clearedLines } : {}) };

    if (isSupabaseEnabled()) {
      // 1. Stock take-back, each code's movement awaited (with item_history rows).
      const moves = await Promise.all(Object.entries(takeBack).filter(([code, qty]) => qty !== 0 && codeCat[code]).map(([code, qty]) =>
        settle(updateStockAndHistory(codeCat[code], code, -qty, `PO Receive Reversed: ${id}`)).then((r) => ({ code, qty, r }))
      ));
      const done = moves.filter((m) => m.r.success);
      const putBack = () => Promise.all(done.map((m) => settle(updateStockAndHistory(codeCat[m.code], m.code, m.qty, `PO Receive Reverse undone: ${id}`))
        .then((x) => { if (!x.success) notSaved(`PO reverse: stock put back for ${m.code}`, x.error); })));
      const failed = moves.filter((m) => !m.r.success);
      if (failed.length) {
        await putBack();
        saveFailed("PO reverse stock", failed.map((m) => m.r));
        flashStockError(`Reverse ${id}: not saved — ${failed[0].r.error || "movement rejected"}. Nothing was changed; try again.`);
        reconcileItems();
        return { success: false, error: failed[0].r.error || "Stock movement failed" };
      }
      // 2. PO status back to ordered / pending.
      const pr = await settle(poUpdate(id, poPatch));
      if (!pr.success) {
        await putBack();
        notSaved("PO reverse", pr.error);
        reconcileItems();
        return { success: false, error: pr.error };
      }
    }

    setItems((prev) => {
      const next = { ...prev };
      Object.entries(takeBack).forEach(([code, qty]) => {
        const category = codeCat[code];
        if (!qty || !next[category]) return;
        next[category] = next[category].map((row) => {
          if (row.code !== code) return row;
          const item = asStockRow(row);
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

    // (Supabase: the stock movements were saved and awaited above.)
    setPos((prev) => prev.map((p) => p.id !== id ? p : { ...p, ...poPatch }));
    setInwardLog((prev) => prev.filter((e) => e.fromPO !== id));
    // The receive closed this PO's follow-up; an "ordered" PO is waiting for goods again and the
    // board shows it only through a follow-up (Follow Up column) — give it one back, due today.
    const fu = followUpForReversedPO(po, revertStatus, followUps, { today: dateStr });
    if (fu) {
      setFollowUps((prev) => (prev.some((f) => f.poId === id) ? prev : [...prev, fu]));
      if (isSupabaseEnabled()) {
        const r = await settle(followupCreate(fu));
        if (!r.success) notSaved("FollowUp create", r.error);
      }
    }

    // Give the pending shortfalls back what the receive filled: still-open rows get the qty back,
    // rows the receive closed are created again as they were.
    // Regression-hunt 11 B1/B2: a row the receive only PART-filled that is gone now was issued or
    // cleared by hand after the receive — it is NOT brought back (`skipped`, in the audit row). Rows
    // are re-made with their real id: the database answers first (no temporary "rr-" id that stayed
    // forever when the insert failed); a failed insert adds nothing on screen and shows the red toast.
    const { reopen, restore, skipped = [] } = planPendingRestore(rec?.fills || [], pendingLog);
    let reopenOk = reopen;
    if (isSupabaseEnabled() && reopen.length) {
      const res = await Promise.all(reopen.map((r) => (r.row.id != null
        ? settle(pendingUpdate(r.row.id, { pendingQty: r.pendingQty, issueQty: r.issueQty }, { expectedPendingQty: Number(r.row.pendingQty) }))   // hunt #2: compare-and-set, a line changed elsewhere is not overwritten
        : Promise.resolve({ success: true }))));
      res.filter((x) => !x.success).forEach((x) => notSaved("PO reverse: pending reopen", x.error));
      reopenOk = reopen.filter((_, n) => res[n].success);
    }
    let restoredRows = [];
    if (restore.length) {
      if (isSupabaseEnabled()) {
        const x = await settle(bulkCreatePending(restore.map(({ row: { id: _old, ...row } }) => row)));
        if (!x.success) notSaved("PO reverse: pending restore", x.error);
        else if (Array.isArray(x.entries) && x.entries.length === restore.length) restoredRows = x.entries.map((e, n) => ({ ...restore[n].row, id: e.id }));
        else notSaved("PO reverse: pending restore", "the database did not return the new rows — refresh to see them");
      } else {
        const base = Date.now();
        restoredRows = restore.map(({ row }, n) => ({ ...row, id: base + n }));
        const x = await settle(bulkCreatePending(restoredRows));
        if (!x.success) { notSaved("PO reverse: pending restore", x.error); restoredRows = []; }
      }
    }
    if (reopenOk.length || restoredRows.length) {
      setPendingLog((prev) => [
        ...restoredRows,
        ...prev.map((p) => {
          const hit = reopenOk.find((r) => (r.row.id != null ? r.row.id === p.id : pendingKey(r.row) === pendingKey(p)));
          return hit ? { ...p, pendingQty: hit.pendingQty, issueQty: hit.issueQty } : p;
        }),
      ]);
    }

    // Remove inward entries linked to this PO (screen updated above).
    if (isSupabaseEnabled()) {
      const r = await settle(deleteInwardByPO(id));
      if (!r.success) notSaved("Inward delete", r.error);
    }

    logAudit({
      type: "po_receive_reversed", module: "Purchase",
      action: `Receive Reversed: ${id}${reason ? ` — ${reason}` : ""}`,
      ref: id, vendor: po.vendor, amount: po.amount || 0,
      oldValue: { status: po.status, receivedDate: po.receivedDate },
      newValue: { status: revertStatus, receivedDate: null },
      details: {
        reason, lineItems: (po.lineItems || []).length,
        stockTakenBack: takeBack,
        ...(fu ? { followUpRestored: fu.nextFollowUp } : {}),
        ...(rec ? {} : { legacy: "no receive record — took back the received qty" }),
        pendingReopened: reopen.map((r) => ({ id: r.row.id ?? null, code: r.row.code, issueId: r.row.issueId || null, qty: r.qty })),
        pendingRestored: restore.map((r) => ({ code: r.row.code, issueId: r.row.issueId || null, bomKey: r.row.bomKey || null, qty: r.qty })),
        ...(skipped.length ? { pendingNotRestored: skipped.map((r) => ({ code: r.row.code, issueId: r.row.issueId || null, qty: r.qty, why: "issued or cleared by hand after the receive" })) } : {}),
      },
    });
    return { success: true };
  };

  // ── Pipeline / follow-up handlers ──
  // Hardening B #7/#8: only an approved PO can be confirmed (a received PO going back to "ordered" let
  // receive_po add its stock a second time), the "ordered" permission is checked here too, one confirm
  // per PO at a time (a double tap made two follow-ups), and the save is awaited — on failure the PO is
  // put back as it was, no follow-up is made, and the red "Not saved" toast shows.
  const handleConfirmOrder = (poId, etaStr) => locked(`po-confirm:${poId}`, () => confirmOrder(poId, etaStr));
  const confirmOrder = async (poId, etaStr) => {
    const po = pos.find((p) => p.id === poId);
    if (!po) return { success: false, error: "PO not found" };
    const chk = checkPOStatusChange(po.status, "ordered");
    if (!chk.ok || po.status === "ordered") return refuse(`${poId}: ${chk.ok ? "this PO is already ordered." : chk.error}`);
    if (!allowed("ordered")) return refuse(`${poId}: you do not have permission to mark this PO ordered.`);
    const dateStr  = fmtDate(new Date());
    const nextDate = new Date(); nextDate.setDate(nextDate.getDate() + 1);
    const newLog   = [...(po.activityLog || []), { action: "Order Placed", date: dateStr, note: `ETA: ${etaStr}` }];
    const before   = { status: po.status, orderedDate: po.orderedDate, eta: po.eta, activityLog: po.activityLog };
    setPos((prev) => prev.map((p) => p.id !== poId ? p : { ...p, status: "ordered", orderedDate: dateStr, eta: etaStr, activityLog: newLog }));
    if (isSupabaseEnabled()) {
      const r = await settle(poUpdate(poId, { status: "ordered", orderedDate: dateStr, eta: etaStr, activityLog: newLog }));
      if (!r.success) {
        setPos((prev) => prev.map((p) => p.id !== poId ? p : { ...p, ...before }));
        notSaved("PO confirm", r.error);
        return { success: false, error: r.error };
      }
    }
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
    if (isSupabaseEnabled()) {
      const r = await settle(followupCreate(newFU));
      if (!r.success) notSaved("FollowUp create", r.error);
    }
    return { success: true };
  };

  const handleFollowUpDone = (id, freq, nextDateStr) => {
    const dateStr = fmtDate(new Date());
    const fu      = followUps.find((f) => f.id === id);
    if (fu) {
      const fuEntry = { action: "Follow Up Done", date: dateStr, note: `Next: ${nextDateStr}` };
      setPos((prev) => prev.map((p) => {
        if (p.id !== fu.poId) return p;
        const log = p.activityLog || [];
        return { ...p, activityLog: [...log, fuEntry] };
      }));
      // 2026-12-10 (fix batch #6) — the history entry was only kept on this screen and
      // was lost on reload. Saved through poUpdate, the same path as "Order Placed".
      const fuPo = pos.find((p) => sameId(p.id, fu.poId));
      if (fuPo && isSupabaseEnabled()) {
        settle(poUpdate(fu.poId, { activityLog: [...(fuPo.activityLog || []), fuEntry] }))
          .then((r) => { if (!r?.success) notSaved("PO follow-up history", r?.error); }, (e) => notSaved("PO follow-up history", e));
      }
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
