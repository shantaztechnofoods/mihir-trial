// SHANTAZ ERP — Item Master sheet import: the apply / undo work (owner 2027-01-01 15:16–15:37).
// Loaded on demand by ./importHandlers.js (speed guard: keeps the App chunk small). The permission check and the
// in-flight lock stay in importHandlers.js; the database functions of migration 122 check the role again.
import { isSupabaseEnabled } from "../../config/env.js";
import { fetchItems } from "../../stores/itemsStore.js";
import { isStaleList } from "../../utils/fetchAll.js";
import { commitItemImport, undoItemImport as undoItemImportDb, newBatchId, saveLocalBatch, getLocalBatch, markLocalBatchUndone, listItemImports } from "../../stores/itemImportStore.js";
import { applyPlanLocal, undoBatchLocal, toRpcRows } from "./itemSheetIO.js";

export { listItemImports };

const reloadInto = async (setItems) => {
  const g = await fetchItems();
  if (g && typeof g === "object" && !Array.isArray(g) && !isStaleList(g)) setItems(() => g);
};

export async function applyItemImport(shell, plan, { fileName = "", onProgress } = {}) {
  const { currentUser, items, logAudit, setItems } = shell;
  const reload = () => reloadInto(setItems);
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
  }

export async function undoItemImport(shell, batchId) {
  const { items, logAudit, setItems, setArchivedItems } = shell;
  const reload = () => reloadInto(setItems);
    {
      if (isSupabaseEnabled()) {
        const res = await undoItemImportDb(batchId);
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
  }
