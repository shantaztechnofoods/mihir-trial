// src/modules/machine-tracker/timelineFlags.js — which stage of the Active
// Builds card timeline (Mechanical → Electrical → Trial → Ready) carries a
// second "stuck here" pill (owner 2026-12-14 13:37):
//   * ON HOLD          → red "HOLD" pill on the stage holding the machine,
//                        tooltip "On hold in <dept> — <reason>".
//   * waiting accept   → amber "Waiting accept" pill on the receiving stage of a
//                        pending hand-over; red "Accept · Late" once the accept
//                        window is past (isAcceptOverdue — ON HOLD time is not
//                        counted, same clock as everywhere else).
// Display only: no store, no write, no React. A hand-over still on the rack
// (release required, not released) has nobody asked to accept it, so it gets
// no pill. Tested by tests/mtTimelineFlags.test.mjs.
import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
import { DISPLAY_STAGES } from "../../shared/machineStages.js";
import { isAcceptOverdue, acceptOverdueMinutes, formatDuration } from "../../utils/handoverLogic.js";

const s = (v) => String(v == null ? "" : v).trim();
const onTimeline = (d) => DISPLAY_STAGES.includes(d);

export function timelineFlags({ machine = null, hold = null, handover = null, nowMs = Date.now() } = {}) {
  const out = { holdStage: "", holdTip: "", acceptStage: "", acceptLate: false, acceptLabel: "", acceptTip: "" };
  if (!machine || machine.status === "completed") return out;
  if (hold) {
    const dept = s(hold.department) || s(machine.currentDepartment) || s(machine.stage);
    out.holdStage = onTimeline(dept) ? dept : "";
    out.holdTip = `On hold in ${dept || "—"} — ${s(hold.reason) || "no reason recorded"}`;
  }
  const h = handover;
  if (h && h.status === "pending" && !(h.releaseRequired && !h.releasedAt) && sameId(h.machineId, machine.id)) {
    const to = s(h.toDepartment);
    if (onTimeline(to)) {
      const late = isAcceptOverdue(h, machine, nowMs);
      out.acceptStage = to;
      out.acceptLate = late;
      out.acceptLabel = late ? "Accept · Late" : "Waiting accept";
      const from = s(h.fromDepartment);
      out.acceptTip = late
        ? `Not accepted in time by ${to}${from ? ` (sent by ${from})` : ""} — late by ${formatDuration(acceptOverdueMinutes(h, machine, nowMs))}`
        : `Waiting for ${to} to accept${from ? ` (sent by ${from})` : ""}`;
    }
  }
  return out;
}
