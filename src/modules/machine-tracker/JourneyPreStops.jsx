// src/modules/machine-tracker/JourneyPreStops.jsx — the first two stops of the
// card's journey stepper: Rack and Assembly (owner 2026-12-15 17:48, UI only;
// finding MT-04 / plan P-02). Drawn lighter (dashed ring, softer line) as the
// "pre-production" segment before Mechanical → Electrical → Trial → Ready.
// Same DOM shape as a production step (div.flex-1 > div.flex-col > circle) so
// the stepper glide (shared/motion/bigMoments.js) counts them as steps.
// Display only: reads the display stage; no store, no rule.
import React from "react";
import { MT_JOURNEY, MT_JOURNEY_COLORS, MT_PRE_STOPS } from "./mtPolish.js";
import { StagePills } from "./TimelinePills.jsx";

export function JourneyPreStops({ jIdx, held = false, flags = null, mid = null, jobs = 0, onJobs = null }) {
  // A hold in Rack / Assembly: its HOLD pill sits above that stop, like every other stage.
  const f = flags && flags.holdTip && !flags.holdStage && jIdx >= 0 && jIdx < MT_PRE_STOPS.length ? { ...flags, holdStage: MT_JOURNEY[jIdx] } : flags;
  return MT_PRE_STOPS.map((stage, i) => {
    const done = i <= jIdx;
    const current = i === jIdx;
    const heldHere = current && held;
    const sc = heldHere ? "#C8282E" : MT_JOURNEY_COLORS[stage];
    return (
      <div key={stage} className="mt-jstep mt-jstep-pre flex items-center flex-1" data-journey-stop={stage} data-state={current ? "now" : done ? "done" : "next"}>
        <div className="relative flex flex-col items-center gap-1 flex-shrink-0">
          <div className="mt-jdot w-7 h-7 rounded-full flex items-center justify-center text-[9px] font-black transition-all"
               aria-label={`${stage}${current ? " (now)" : done ? " (done)" : ""}`} role="img"
               style={{
                 background: done ? sc + "1a" : "transparent",
                 border: `2px ${done ? "solid" : "dashed"} ${done ? sc : "rgba(17,24,39,0.18)"}`,
                 color: done ? sc : "#6b7280",
                 boxShadow: heldHere ? `0 0 0 3px ${sc}33, 0 0 10px ${sc}66` : current ? `0 0 10px ${sc}55` : "none",
               }} data-stage-held={heldHere ? "" : undefined}>
            {heldHere ? "⏸" : done && !current ? "✓" : i + 1}
          </div>
          <StagePills stage={stage} idx={i} count={MT_JOURNEY.length} flags={f} mid={mid} />
          <div className={`mt-jlabel text-[9px] font-bold text-center leading-tight whitespace-nowrap${current ? " is-now" : ""}`}
               style={{ color: done ? sc : "#6b7280", maxWidth: 52 }}>
            {heldHere ? "ON HOLD" : stage}
          </div>
          {current && jobs > 0 && onJobs && (
            <button type="button" data-stage-jobs={mid} onClick={onJobs} className="mt-tl-jobs" title="Pending jobs on this machine — tap to see them">{jobs} pending</button>
          )}
        </div>
        <div className="mt-jline flex-1 h-0.5 mx-1 rounded-full transition-all"
             style={{ background: i < jIdx ? MT_JOURNEY_COLORS[MT_JOURNEY[i + 1]] + "40" : "rgba(17,24,39,0.06)" }} />
      </div>
    );
  });
}

export default JourneyPreStops;
