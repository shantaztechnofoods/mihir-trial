// src/modules/machine-tracker/sonuRackCards.js — 2026-12-31 (owner 14:16 / 16:53 / 16:56 IST): pure helpers of the
// Assembly staff rack cards and badges (SonuStaff.jsx, own lazy chunk — so this file imports nothing from the tracker
// page chunk). Display only — tested in node (tests/sonuRackDirect.test.mjs).
import { slotLabel } from "../../utils/rackSlots.js";
import { isDirectIssueHandover } from "../../utils/directIssue.js";

const deptOf = (m) => (m && (m.currentDepartment || m.stage)) || "";
const rackWord = (m) => (m && m.rackSlot ? `Rack ${slotLabel(m.rackSlot)}` : "On the rack");

/** Rack machines waiting for Assembly to start (stage BOM Issued, no hand-over), oldest rack first, with the reason
 *  the Start button is off (same reasons as the rack crate's Assemble): material still to collect, or ON HOLD. */
export function rackStartList(log, pendingOf, heldMsgOf) {
  return (log || [])
    .filter((m) => m && m.stage === "BOM Issued" && m.status !== "completed" && !m.pendingHandoverId)
    .sort((a, b) => String(a.rackSlot || "~").localeCompare(String(b.rackSlot || "~")) || (Number(a.id) || 0) - (Number(b.id) || 0))
    .map((m) => {
      const held = heldMsgOf ? heldMsgOf(m) : "";
      const pend = pendingOf ? (pendingOf(m) || []) : [];
      const why = held || (pend.length ? `Waiting for material — ${pend.length} part${pend.length === 1 ? "" : "s"} still to collect` : "");
      return { m, why };
    });
}

/** "Rack M-10 (2)" or "Direct — no rack" on an Assembly card (to accept or in the department); null elsewhere. */
export function rackBadgeOf(m, h = null) {
  const toAsm = h ? h.toDepartment === "Assembly" : (deptOf(m) === "Assembly" || deptOf(m) === "BOM Issued");
  if (h && isDirectIssueHandover(h)) return { kind: "direct", text: "Direct from Stores — no rack" };
  if (!toAsm || !m) return null;
  if (m.rackSlot || m.stage === "BOM Issued") return { kind: "rack", text: rackWord(m) };
  return { kind: "direct", text: "Direct — no rack" };
}

