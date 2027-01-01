// 2027-01-01 (owner 09:43 IST, migration 119) — "मैकेनिकल का जो भी स्टाफ है ना, बराबर, वो रैक से मशीन ले सकना चाहिए".
// Any login of the RECEIVING department (the hand-over's toDepartment, normally Mechanical — staff and heads) may
// take its own machine off the rack: release + Accept (signature, team) in one go. Mirrors the database check in
// public.mt_take_from_rack: in the department (users.departments) AND may accept — or super_admin / Admin. A release /
// configDept switch alone is NOT enough (it could release but not accept: the machine would be left released and
// not accepted); those logins keep their own Send off rack. The database is the authority; this only decides
// whether the button is shown. The Production Head / Admin "Send off rack" path is separate and unchanged.
// Pure: no React, no store.

export const TAKE_RPC_OFF_KEY = "mt_take_rpc_off";

// A hand-over that is parked on the rack, waiting for its release.
export function isParkedOnRack(h) {
  return !!h && h.status === "pending" && !!h.releaseRequired && !h.releasedAt;
}

// May this login take the hand-over's machine off the rack (the new dept path)?
//   canDo       (module, action) => bool
//   departments the login's own departments (users.departments)
//   isAdmin     super_admin / Admin
export function mayTakeFromRack({ canDo, departments, isAdmin = false, handover } = {}) {
  if (!isParkedOnRack(handover)) return false;
  if (isAdmin) return true;
  const can = typeof canDo === "function" ? canDo : () => false;
  const to = handover.toDepartment === "BOM Issued" ? "Assembly" : handover.toDepartment;
  return !!to && Array.isArray(departments) && departments.includes(to) && !!can("machines", "accept");
}

// Migration 119 missing on this database (remembered for this browser tab only, so the fallback never loops).
export function takeRpcOff(store = (typeof sessionStorage !== "undefined" ? sessionStorage : null)) {
  try { return !!store && store.getItem(TAKE_RPC_OFF_KEY) === "1"; } catch { return false; }
}
export function markTakeRpcOff(store = (typeof sessionStorage !== "undefined" ? sessionStorage : null)) {
  try { if (store) store.setItem(TAKE_RPC_OFF_KEY, "1"); } catch { /* ignore */ }
}
