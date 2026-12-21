// src/modules/bom/bomJoinPairLazy.js — 2026-12-21 (PR #717 size budget, owner 2026-12-17 16:32: "the ERP must
// never get slower"). Pure loading change: bomJoinPairHandlers.js (with stores/machineJoinStore.js and
// utils/bomJoinPair.js) leaves the app shell chunk. App.jsx still calls createBomJoinPairHandlers(shell) every
// render; handleSetBomJoinPair loads the real module on first use (importWithReload) and calls the real handler
// made from the SAME shell of that render — same arguments, same result. If the code cannot be loaded
// (no internet) it answers { success: false, error } like any other refused save, instead of throwing.
import { importWithReload, isOfflineChunkError } from "../../utils/lazyImport.js";

let started = null;
function loadBomJoinPairModule() {
  if (!started) started = importWithReload(() => import("./bomJoinPairHandlers.js")).catch((e) => { started = null; throw e; });
  return started;
}

export function createBomJoinPairHandlers(shell) {
  const handleSetBomJoinPair = async (...args) => {
    let m;
    try { m = await loadBomJoinPairModule(); } catch (e) {
      console.warn("[bom-join-pair] code not loaded", e);
      return { success: false, error: isOfflineChunkError(e) ? "No internet connection. Try again when you are back online." : "Could not load this part of the app. Refresh the page and try again." };
    }
    return m.createBomJoinPairHandlers(shell).handleSetBomJoinPair(...args);
  };
  return { handleSetBomJoinPair };
}
