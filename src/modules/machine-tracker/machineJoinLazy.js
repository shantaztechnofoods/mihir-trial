// src/modules/machine-tracker/machineJoinLazy.js — 2026-12-21 (PR #717 size budget, owner 2026-12-17 16:32:
// "the ERP must never get slower"). Pure loading change: the join code (machineJoinHandlers.js,
// machineJoinRules.js, PairedAutoJoin.js, stores/machineJoinStore.js, utils/bomJoinPair.js) leaves the app
// shell chunk and loads on demand (importWithReload). App.jsx is unchanged: it still calls
// createMachineJoinHandlers(shell, trial) every render and mounts <PairedAutoJoin …/> once.
// * Each handler loads the real module on first use, then calls the real handler made from the SAME
//   shell / trial of that render — same arguments, same result. If the code cannot be loaded (no internet)
//   the handler answers { success: false, error } like any other refused write, instead of throwing.
// * PairedAutoJoin renders nothing (before and after): this wrapper loads the real one and then renders it
//   with the same props. Not loaded yet (no internet) = it tries again when the machines or BOMs change.
// Plain .js (React.createElement, no JSX) so the node unit tests can import handlers.js.
import { createElement, useEffect, useState } from "react";
import { importWithReload, isOfflineChunkError } from "../../utils/lazyImport.js";

let started = null;
/** One shared load of the real join code (retried after a failure). */
export function loadMachineJoinModule() {
  if (!started) started = importWithReload(() => import("./machineJoinHandlers.js")).catch((e) => { started = null; throw e; });
  return started;
}

export const loadFailedText = (e) => (isOfflineChunkError(e)
  ? "No internet connection. Try again when you are back online."
  : "Could not load this part of the app. Refresh the page and try again.");

export function createMachineJoinHandlers(shell, trial = {}) {
  const call = (name) => async (...args) => {
    let m;
    try { m = await loadMachineJoinModule(); } catch (e) { console.warn(`[machine-join] ${name}: code not loaded`, e); return { success: false, error: loadFailedText(e) }; }
    return m.createMachineJoinHandlers(shell, trial)[name](...args);
  };
  return {
    handleJoinMachines: call("handleJoinMachines"),
    handleLeaveMachineGroup: call("handleLeaveMachineGroup"),
    handleAutoJoinPaired: call("handleAutoJoinPaired"),
  };
}

let loadedPairedAutoJoin = null;
export function PairedAutoJoin(props) {
  const [Real, setReal] = useState(() => loadedPairedAutoJoin);
  useEffect(() => {
    if (Real) return undefined;
    let live = true;
    loadMachineJoinModule().then(
      (m) => { loadedPairedAutoJoin = m.PairedAutoJoin; if (live) setReal(() => m.PairedAutoJoin); },
      (e) => console.warn("[paired-auto-join] code not loaded yet — will try again", e),
    );
    return () => { live = false; };
  }, [Real, props.machineLog, props.bomDefs]);   // eslint-disable-line react-hooks/exhaustive-deps
  return Real ? createElement(Real, props) : null;
}
