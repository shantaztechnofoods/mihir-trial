// 2026-12-16 (owner) — facts for the "Machine Ready" card. Pure and read-only:
// built only from data the page already holds after the accept into Ready.
import { formatDuration, isRackReleaseHop } from "../../utils/handoverLogic.js";
import { trialSignedBy, readyAtOf } from "../../utils/readyPopup.js";
import { sameId } from "../../utils/sameId.js";

const ms = (v) => { const t = Date.parse(v || ""); return Number.isNaN(t) ? null : t; };

// When the build started: the earliest exact history time, else the created day.
export function buildStartOf(m) {
  const hist = Array.isArray(m && m.history) ? m.history : [];
  let best = null;
  for (const h of hist) { const t = ms(h && h.at); if (t != null && (best == null || t < best)) best = t; }
  return best != null ? best : ms(m && m.createdDate);
}

export function readyCardFacts({ machine, handovers = [], readyAt = null, nowMs = Date.now() } = {}) {
  const m = machine || {};
  const at = readyAtOf(m) || (Number.isFinite(readyAt) ? readyAt : null) || nowMs;
  const start = buildStartOf(m);
  const totalMinutes = start != null && at >= start ? Math.round((at - start) / 60000) : null;
  // Departments on time: finished hops of this machine that had a planned time.
  const hops = (handovers || []).filter((h) => h && sameId(h.machineId, m.id)
    && !isRackReleaseHop(h.fromDepartment, h.toDepartment) && Number(h.expectedDurationMinutes) > 0);
  const onTime = hops.filter((h) => Number(h.actualDurationMinutes || 0) <= Number(h.expectedDurationMinutes)).length;
  return {
    bomKey: m.bomKey || "",
    model: m.bomLabel || m.bomKey || "",
    serialNo: m.serialNo || "",
    trialBy: trialSignedBy(m),
    totalText: totalMinutes != null ? formatDuration(totalMinutes) : "",
    deptOnTime: hops.length ? { onTime, total: hops.length } : null,
    readyAt: at,
    readyAtText: new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }),
  };
}

export const READY_CARD_AUTO_MS = 8000;
