// SHANTAZ ERP — how a half-created machine is taken back out when its BOM
// issue is aborted (2026-12-06). Pure helpers, used by handleAbortMachineCreate.
//
// Since migration 070 a plain DELETE on machine_log is refused, so the old
// machineDelete() call always failed. The sanctioned paths are:
//   * rack machine (stage "BOM Issued")  → rack_remove_machine RPC (snapshot +
//     removal in one transaction; no outward rows exist yet, so no stock moves);
//   * Direct production (or the rack path refused) → keep the row and put it
//     ON HOLD with a clear reason via machine_append_history (an existing
//     machine state — there is no "cancelled" machine status);
//   * if neither is allowed → tell the operator to ask Super Admin.
export const abortPathFor = (machine) => (machine && machine.stage === "BOM Issued" ? "rack" : "hold");

export const machineLabelOf = (machine, machineId) =>
  (machine && (machine.serialNo || machine.bomKey)) || `machine ${machineId}`;

export const abortHoldReason = (label) => `BOM issue aborted — no stock issued. Ask Super Admin to delete ${label}.`;

export const abortAskAdminMessage = (label) => `Ask Super Admin to delete ${label}. The stock was not issued, but the machine record could not be removed or put on hold.`;
