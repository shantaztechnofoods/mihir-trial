// 2027-01-01 (owner 09:43 IST, migration 119): "मैकेनिकल का जो भी स्टाफ है ना, बराबर, वो रैक से मशीन ले सकना चाहिए".
// handleTakeFromRack — any login of the RECEIVING department (staff and heads) releases its machine from the rack,
// right before the normal Accept (the Accept popup calls it on confirm, owner 09:51). Same checks and the same audit
// event (handover_released) as handleReleaseHandover in handlers.js, which stays unchanged for the Production Head /
// Admin "Send off rack". The database function mt_take_from_rack stamps released_at / released_by and empties the
// rack unit in one transaction (res.slotCleared); local mode clears the slot through clearRackSlot.
import { takeFromRack } from "../../stores/handoverStore.js";
import { mayTakeFromRack } from "../../utils/rackTake.js";
import { isAdminUser } from "../../utils/stockEntryUndo.js";
import { slotLabel } from "../../utils/rackSlots.js";
import { refuseIfHeld } from "./mtGuards.js";

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

export function createTakeFromRack(shell, { clearRackSlot }) {
  const { authCanDo, currentUser, handovers, logAudit, machineLog, releaseBusyRef, saveFailed, setHandovers, setMachineLog } = shell;
  return async function handleTakeFromRack(handoverId) {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const h = (handovers || []).find((x) => sameId(x.id, handoverId));
    if (!h) return { success: false, error: "Handover not found" };
    if (h.status !== "pending") return { success: false, error: h.status === "cancelled" ? "This hand-over was pulled back — the machine is back in Assembly. Finish assembly again to send it." : "This hand-over is no longer pending." };
    if (!h.releaseRequired || h.releasedAt) return { success: false, error: "This machine is not waiting on the rack." };
    if (!mayTakeFromRack({ canDo: authCanDo, departments: currentUser?.departments || [], isAdmin: isAdminUser(currentUser), handover: h })) return { success: false, error: `Only the ${h.toDepartment} department can take this machine from the rack.` };
    const held = refuseIfHeld(machineLog.find((m) => sameId(m.id, h.machineId))); if (held) return held;   // owner rule 17
    if (releaseBusyRef.current.has(handoverId)) return { success: false, error: "Transfer already in progress" };
    releaseBusyRef.current.add(handoverId);
    try {
      const res = await takeFromRack(handoverId, { releasedBy: currentUser.id });
      if (!res.success) return res;
      const released = res.handover || { ...h, releasedAt: new Date().toISOString(), releasedBy: currentUser.id };
      setHandovers((prev) => prev.map((x) => sameId(x.id, handoverId) ? { ...x, ...released, status: released.status || x.status } : x));
      const machine = machineLog.find((m) => sameId(m.id, h.machineId));
      const why = `taken by ${h.toDepartment || "next department"}`;
      let cleared = null;
      if (res.slotCleared) {
        // The database already emptied the rack unit (same transaction): mirror it on screen and audit it.
        if (machine && machine.rackSlot) {
          setMachineLog((prev) => prev.map((m) => (sameId(m.id, machine.id) ? { ...m, rackSlot: null } : m)));
          logAudit({
            type: "rack_slot_released", module: "Machine",
            action: `Rack ${slotLabel(machine.rackSlot)} is empty again: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""} — ${why}`,
            ref: machine.bomKey, serialNo: machine.serialNo || "",
            oldValue: { slotId: machine.rackSlot }, newValue: { slotId: null },
            details: { machineId: machine.id, why, persisted: true },
          });
        }
      } else {
        cleared = await clearRackSlot(machine, why);
        if (cleared && cleared.success === false) saveFailed("Take from rack: rack slot clear", cleared.error);
      }
      logAudit({
        type: "handover_released", module: "Machine",
        action: `Taken from rack by ${h.toDepartment || "next dept"}: ${machine?.bomKey || ""}${machine?.serialNo ? ` [${machine.serialNo}]` : ""}`,
        ref: machine?.bomKey || "", serialNo: machine?.serialNo || "",
        details: { handoverId, machineId: h.machineId, toDepartment: h.toDepartment, slotCleared: !(cleared && cleared.success === false), via: "take_from_rack" },
      });
      return res;
    } finally {
      releaseBusyRef.current.delete(handoverId);
    }
  };
}
