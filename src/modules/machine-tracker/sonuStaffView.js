// src/modules/machine-tracker/sonuStaffView.js — 2026-12-31 (owner 14:16 / 16:53 / 16:56 IST): pure view helpers for
// the rack-return words on the Assembly card and the sender's "Sent on" row (MachinePage). Display only —
// tested in node (tests/sonuRackDirect.test.mjs).
import { slotLabel } from "../../utils/rackSlots.js";
import { isRackReleaseHop } from "../../utils/handoverLogic.js";
import { isDirectIssueHandover } from "../../utils/directIssue.js";

const deptOf = (m) => (m && (m.currentDepartment || m.stage)) || "";

/** The Assembly machine goes back to its rack when it is finished (Assembly → Mechanical is a rack hop). */
export const goesBackToRack = (m) => !!(m && m.rackSlot && deptOf(m) === "Assembly" && isRackReleaseHop("Assembly", "Mechanical"));

/** The card's finish words: "Done — put back on rack M-10 (2)" for a rack machine, else unchanged. */
export const rackBackLabel = (m) => (goesBackToRack(m) ? `Done — put back on rack ${slotLabel(m.rackSlot)}` : "");
export const rackBackStep = (m, step) => (step && step.kind === "finish" && goesBackToRack(m) ? { ...step, label: rackBackLabel(m) } : step);

/** The "Sent on" row of the sender: a rack-parked hand-over waits on the rack for the next department. */
export function sentOnText(m, h, awaitingRelease) {
  // 2027-01-01 (owner 12:08, Live): "मार्क असेंबल करेगा वहां पे तो वो रैक में ही जाएगा" — a machine put back on its rack is ON THE RACK, assembled, not sent
  if (h && awaitingRelease) return `On rack ${m && m.rackSlot ? slotLabel(m.rackSlot) : ""} — assembled`.replace("rack  —", "rack —");
  return `→ ${h ? h.toDepartment : ""} · awaiting accept`;
}

/** The sending side in a worker's words: the store's Direct Production issue is "Stores", never "BOM Issued". */
export const fromDeptWord = (h) => (isDirectIssueHandover(h) ? "Stores" : (h && h.fromDepartment) || "");
