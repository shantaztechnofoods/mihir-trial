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

// 2026-12-07 (fix/outward-abort-cleanup) — the paths above need Super Admin or
// outward.delete, which no default role has, so for Store Manager / Production
// an aborted issue always ended in an ON-HOLD empty machine that blocked the
// serial. `abort_machine_create` (migration 081_abort_machine_create.sql) lets the
// user who created the machine in THIS issue take it back out: the database
// checks the issue id, the creator, that no stock was recorded against it and
// that nothing else happened to it, writes an audit snapshot and only then
// CANCELS it (machine_log.cancelled_at — archived, never deleted; rack slot
// cleared). fetchMachines leaves cancelled rows out, so the serial can be
// issued again. Until the migration is applied the RPC is missing and the
// handler falls through to the paths above, unchanged.
export const ABORT_CREATE_RPC = "abort_machine_create";

// Only a machine that carries the issue id of the action that created it can
// use the new path; the database compares it with the row.
export const abortRpcArgs = (machine, machineId, why) => {
  const issueId = machine && machine.issueId != null && machine.issueId !== "" ? Number(machine.issueId) : null;
  if (issueId == null || !Number.isFinite(issueId)) return null;
  return { p_machine_id: Number(machineId), p_issue_id: issueId, p_reason: String(why || "stock movement refused").slice(0, 500) };
};

// PostgREST "function not found" (PGRST202) / Postgres undefined_function (42883).
export const isMissingRpcError = (err) => {
  if (!err) return false;
  const code = String(err.code || "");
  if (code === "PGRST202" || code === "42883") return true;
  return /could not find the function|function .* does not exist/i.test(String(err.message || ""));
};
