// SHANTAZ ERP — Item Master sheet import apply / undo (owner 2027-01-01 15:16–15:37).
// New file (the old Import Items flow and its handleBulkAddItems in ./handlers.js are unchanged).
// Admin only: Super Admin / Admin, never a store login — checked here as well as on the buttons; the
// database functions of migration 122 check it again (they are the real enforcer).
// The work itself (./importApply.js: Supabase item_import_stage + item_import_commit in one transaction, or the
// local applyPlanLocal; undo; audit item_import_applied / stock_import_correction / item_import_undone) loads on
// demand, so the App chunk does not grow (speed guard, owner 2026-12-17).
import { itemMasterTransferAllowed } from "./itemMasterAccess.js";
import { isAdminUser } from "../../utils/stockEntryUndo.js";
import { makeInFlight } from "../../utils/inFlight.js";
import { importWithReload } from "../../utils/lazyImport.js";

const FALLBACK_IN_FLIGHT = makeInFlight();
const NOT_ADMIN = "Only Super Admin or Admin can import or undo.";

export function createItemImportHandlers(shell) {
  const { canDo, currentUser, inFlightRef } = shell;
  // one import / undo at a time (the same in-flight lock as every other write; a second tap gets busy)
  const locked = (fn) => (inFlightRef?.current || FALLBACK_IN_FLIGHT).run("item-sheet-import", fn);
  const allowed = () => isAdminUser(currentUser) && itemMasterTransferAllowed(typeof canDo === "function" ? canDo : () => true);

  const impl = () => importWithReload(() => import("./importApply.js"));

  // plan = buildImportPlan(...) result. Returns { success, created, updated, stock, batchId } or { success:false, error, stale }.
  const handleApplyItemImport = async (plan, opts = {}) => {
    if (!allowed()) return { success: false, error: NOT_ADMIN };
    if (!plan || !plan.canApply) return { success: false, error: "Fix or skip every error row first." };
    return locked(() => impl().then((m) => m.applyItemImport(shell, plan, opts)));
  };
  const handleUndoItemImport = async (batchId) => {
    if (!allowed()) return { success: false, error: NOT_ADMIN };
    return locked(() => impl().then((m) => m.undoItemImport(shell, batchId)));
  };
  const handleListItemImports = () => (allowed() ? impl().then((m) => m.listItemImports(10)) : Promise.resolve([]));

  return { handleApplyItemImport, handleUndoItemImport, handleListItemImports, itemSheetAllowed: allowed() };
}
