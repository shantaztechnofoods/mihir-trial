// SHANTAZ ERP — Item Master sheet import apply / undo (owner 2027-01-01 15:16–15:37).
// New file (the old Import Items flow and its handleBulkAddItems in ./handlers.js are unchanged).
// Admin only: Super Admin / Admin, never a store login — checked here as well as on the buttons; the
// database functions of migration 122 check it again (they are the real enforcer).
// Supabase: item_import_stage (chunks) + item_import_commit (one transaction; it writes item_history,
// stock_movements and the audit rows item_import_applied / stock_import_correction itself), then the item
// list is read again. Local mode: applyPlanLocal + the same audit event types through logAudit.
import { isSupabaseEnabled } from "../../config/env.js";
import { fetchItems } from "../../stores/itemsStore.js";
import { commitItemImport, undoItemImport, newBatchId, saveLocalBatch, getLocalBatch, markLocalBatchUndone, listItemImports } from "../../stores/itemImportStore.js";
import { applyPlanLocal, undoBatchLocal, toRpcRows, isItemSheetAdmin } from "./itemSheetIO.js";
import { itemMasterTransferAllowed } from "./itemMasterAccess.js";
import { isStaleList } from "../../utils/fetchAll.js";
import { makeInFlight } from "../../utils/inFlight.js";

const FALLBACK_IN_FLIGHT = makeInFlight();

export function createItemImportHandlers(shell) {
  const { canDo, currentUser, items, logAudit, setItems, setArchivedItems, inFlightRef } = shell;
  // one import / undo at a time (the same in-flight lock as every other write; a second tap gets busy)
  const locked = (fn) => (inFlightRef?.current || FALLBACK_IN_FLIGHT).run("item-sheet-import", fn);
  const allowed = () => isItemSheetAdmin(currentUser) && itemMasterTransferAllowed(typeof canDo === "function" ? canDo : () => true);

  const reload = async () => {
    const g = await fetchItems();
    if (g && typeof g === "object" && !Array.isArray(g) && !isStaleList(g)) setItems(() => g);
  };

  // plan = buildImportPlan(...) result. Returns { success, created, updated, stock, batchId } or { success:false, error, stale }.
  const handleApplyItemImport = async (plan, { fileName = "", onProgress } = {}) => {
    if (!allowed()) return { success: false, error: "Only Super Admin or Admin can import items." };
    if (!plan || !plan.canApply) return { success: false, error: "Fix or skip every error row first." };
    return locked(() => applyItemImport(plan, fileName, onProgress));
  };
  const applyItemImport = async (plan, fileName, onProgress) => {
    try {
      const batchId = newBatchId();
      if (isSupabaseEnabled()) {
        const rows = toRpcRows(plan);
        const res = await commitItemImport(batchId, { file_name: fileName, match_key: "nickname" }, rows, onProgress);
        if (!res.success) { if (res.stale) await reload(); return res; }
        await reload();
        return { success: true, batchId, created: res.created, updated: res.updated, stock: res.stock };
      }
      const { grouped, batch, stockEvents } = applyPlanLocal(items, plan, { batchId, fileName, user: currentUser?.name || currentUser?.username || "" });
      if (!saveLocalBatch(batch)) return { success: false, error: "Could not save the import record on this device — nothing was applied." };
      setItems(() => grouped);
      const ref = `IMPORT-${batchId.slice(0, 8)}`;
      // Local mode: ONE stock_import_correction entry for the whole import (5000 separate local audit writes would
      // rewrite the stored audit list 5000 times); each item's History still gets its own row. Supabase writes one per item.
      if (stockEvents.length) {
        logAudit({ type: "stock_import_correction", module: "Inventory",
          action: `Stock set by import: ${stockEvents.length} item${stockEvents.length === 1 ? "" : "s"} (${stockEvents.filter((e) => e.label === "Opening stock").length} opening stock, ${stockEvents.filter((e) => e.label !== "Opening stock").length} corrections)`,
          ref, qty: stockEvents.length,
          details: { batchId, changes: stockEvents.slice(0, 500).map((e) => ({ code: e.code, nickname: e.nickname, label: e.label, before: e.before, after: e.after })), more: Math.max(0, stockEvents.length - 500) } });
      }
      logAudit({ type: "item_import_applied", module: "Inventory",
        action: `Item import applied: ${batch.counts.created} new · ${batch.counts.updated} updated · ${batch.counts.stock} stock changes${fileName ? ` (${fileName})` : ""}`,
        ref, qty: batch.counts.created + batch.counts.updated, details: { batchId, ...batch.counts, fileName } });
      return { success: true, batchId, created: batch.counts.created, updated: batch.counts.updated, stock: batch.counts.stock };
    } catch (e) {
      const msg = (e && e.message) || String(e);
      return { success: false, error: msg, stale: /STALE/.test(msg) };
    }
  };

  const handleUndoItemImport = async (batchId) => {
    if (!allowed()) return { success: false, error: "Only Super Admin or Admin can undo an import." };
    return locked(() => undoItemImportRun(batchId));
  };
  const undoItemImportRun = async (batchId) => {
    {
      if (isSupabaseEnabled()) {
        const res = await undoItemImport(batchId);
        if (res.success) await reload();
        return res;
      }
      const batch = getLocalBatch(batchId);
      const res = undoBatchLocal(items, batch);
      if (!res.ok) return { success: false, error: res.error, changed: !!res.conflicts };
      setItems(() => res.grouped);
      if (res.archivedRows.length && typeof setArchivedItems === "function") setArchivedItems((prev) => [...res.archivedRows, ...(prev || [])]);
      try {
        const k = "erp_items_archived";
        const prev = JSON.parse(localStorage.getItem(k) || "[]");
        localStorage.setItem(k, JSON.stringify([...(Array.isArray(prev) ? prev : []), ...res.archivedRows]));
      } catch {}
      markLocalBatchUndone(batchId);
      logAudit({ type: "item_import_undone", module: "Inventory", action: `Item import undone: ${batch.rows.length} rows reversed`,
        ref: `IMPORT-UNDO-${String(batchId).slice(0, 8)}`, qty: batch.rows.length, details: { batchId, archived: res.archivedRows.length } });
      return { success: true, restored: batch.rows.length - res.archivedRows.length, archived: res.archivedRows.length };
    }
  };

  const handleListItemImports = () => (allowed() ? listItemImports(10) : Promise.resolve([]));

  return { handleApplyItemImport, handleUndoItemImport, handleListItemImports, itemSheetAllowed: allowed() };
}
