// src/modules/machine-tracker/storeDeskRows.js — pure helpers of the store desk (StoreDeskView.jsx). Display only.
import { isParkedOnRack } from "../../utils/ownerDept.js";
import { sameId } from "../../utils/sameId.js";

// 2026-12-31 (bug hunt E): the department a store-desk count uses. A machine still on the rack (stage / department
// "BOM Issued") is held by Assembly — the same holdingDept the To give list prints — so it is counted there instead
// of falling out of every department button.
export const storeDeskDept = (d) => (String(d || "") === "BOM Issued" ? "Assembly" : String(d || ""));

// 2026-12-31 (bug hunt E): the small status word on a machine row. A hand-over parked on the rack (the production
// head has not pressed send yet) is NOT waiting for the next department to accept: it reads
// "On rack — waiting to be sent". Any other pending hand-over reads "Waiting to accept", as before.
export function storeDeskWaitLabel(m, handovers) {
  const h = (Array.isArray(handovers) ? handovers : []).find((x) => x && x.status === "pending" && m && sameId(x.machineId, m.id));
  if (!h) return "";
  return isParkedOnRack(h) ? "On rack — waiting to be sent" : "Waiting to accept";
}

