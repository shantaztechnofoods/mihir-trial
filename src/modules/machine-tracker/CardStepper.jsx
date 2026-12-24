// src/modules/machine-tracker/CardStepper.jsx — the Active Builds card stepper Mechanical → Electrical →
// Trial → Ready, with the "Assembly in progress — production stages start at Mechanical." line under it.
// Moved out of MachinePage.jsx unchanged (2026-12-16, size cap; owner 00:08: the earlier card is back).
// Display only: no store, no rule. ON HOLD stop colour: theme token in mtPolish.css. Tested by tests/mtCardRestore.test.mjs.
import React from "react";
import { DISPLAY_STAGES, DISPLAY_STAGE_COLORS } from "../../shared/machineStages.js";
import { StagePills, OffTimelineHoldPill } from "./TimelinePills.jsx";
import { StageIcon } from "../../shared/ui/StageIcon.jsx";
import { CARD_STEP_COUNT, assemblyStepState } from "./cardSteps.js";   // 2026-12-17 (owner 16:26, premium item 1): department icon beside each stepper label

// 2026-12-23 (owner 18:22, MT audit fix 10): Assembly is step 1 on the card too — the SAME five steps as the page
// header and the staff cards (Assembly → Mechanical → Electrical → Trial → Ready). Display only; DISPLAY_STAGES and
// dispIdx are unchanged (the production steps keep their indexes and are numbered from 2).
const ASSEMBLY = "Assembly";
const ASSEMBLY_COLOR = "#8b5cf6";   // STAGE_COLORS.Assembly (shared/machineStages.js)
// 2026-12-24 (owner 10:07, leftover F / MT audit N11): on a Ready (finished) card every done step is ONE green, so
// "done" looks done (was: each step in its own stage colour). Active cards keep their stage colours.
export const DONE_GREEN = "#15803d";

export function CardStepper({ dispIdx, held = false, flags = null, mid = null, jobs = 0, onJobs = null, machineStage = "", finished = false }) {
  const asm = assemblyStepState(dispIdx, machineStage);
  const asmHeld = asm.current && held;
  const asmColor = asmHeld ? "#C8282E" : finished ? DONE_GREEN : ASSEMBLY_COLOR;
  const asmOn = asm.done || asm.current;
  return (
  <div className="mt-card-stages flex-1 min-w-[260px]" data-card-steps={CARD_STEP_COUNT} data-steps-finished={finished ? "" : undefined}>
    <div className="flex items-center" data-step-glide={dispIdx}>
      <div className="flex items-center flex-1" data-card-step="Assembly" data-step-current={asm.current ? "" : undefined}>
        <div className="relative flex flex-col items-center gap-1 flex-shrink-0">
          <div className="w-7 h-7 rounded-full flex items-center justify-center text-[9px] font-black transition-all"
               style={{
                 background: asmOn ? asmColor + "22" : "rgba(17,24,39,0.04)",
                 border: `2px solid ${asmOn ? asmColor : "rgba(17,24,39,0.10)"}`,
                 color: asmOn ? asmColor : "#6b7280",
                 boxShadow: asmHeld ? `0 0 0 3px ${asmColor}33, 0 0 10px ${asmColor}66` : asm.current ? `0 0 10px ${asmColor}55` : "none",
               }} data-stage-held={asmHeld ? "" : undefined}>
            {asmHeld ? "⏸" : asm.done ? "✓" : 1}
          </div>
          <div className="mt-step-label text-[9px] font-bold text-center leading-tight whitespace-nowrap"
               style={{ color: asmOn ? asmColor : "#6b7280", maxWidth: 52 }}>
            {asmHeld ? "ON HOLD" : <><StageIcon stage={ASSEMBLY} size={14} color={asmOn ? null : "#6b7280"} className="mt-step-icon" />{ASSEMBLY}</>}
          </div>
          {asm.current && jobs > 0 && <button type="button" data-stage-jobs={mid} onClick={onJobs} className="mt-tl-jobs" title="Pending jobs on this machine — tap to see them">{jobs} pending</button>}
        </div>
        <div className="flex-1 h-0.5 mx-1 rounded-full transition-all"
             style={{ background: asm.done ? ((finished ? DONE_GREEN : DISPLAY_STAGE_COLORS[DISPLAY_STAGES[0]]) + "55") : "rgba(17,24,39,0.06)" }} />
      </div>
      {DISPLAY_STAGES.map((stage, idx) => {
        const done    = idx <= dispIdx;
        const current = idx === dispIdx;
        const heldHere = current && held;   // 2026-12-14 (owner): ON HOLD shows on the timeline itself
        const sc      = heldHere ? "#C8282E" : finished && done ? DONE_GREEN : DISPLAY_STAGE_COLORS[stage];
        return (
          <div key={stage} className="flex items-center flex-1 last:flex-none">
            <div className="relative flex flex-col items-center gap-1 flex-shrink-0"><StagePills stage={stage} idx={idx} count={DISPLAY_STAGES.length} flags={flags} mid={mid} />
              <div className="w-7 h-7 rounded-full flex items-center justify-center text-[9px] font-black transition-all"
                   style={{
                     background: done ? sc + "22" : "rgba(17,24,39,0.04)",
                     border: `2px solid ${done ? sc : "rgba(17,24,39,0.10)"}`,
                     color: done ? sc : "#6b7280",
                     boxShadow: heldHere ? `0 0 0 3px ${sc}33, 0 0 10px ${sc}66` : current ? `0 0 10px ${sc}55` : "none",
                   }} data-stage-held={heldHere ? "" : undefined}>
                {heldHere ? "⏸" : done && !current ? "✓" : idx + 2}{/* 2026-12-23 (fix 10): Assembly is step 1 */}
              </div>
              <div className="mt-step-label text-[9px] font-bold text-center leading-tight whitespace-nowrap"
                   style={{ color: done ? sc : "#6b7280", maxWidth: 44 }}>
                {heldHere ? "ON HOLD" : <><StageIcon stage={stage} size={14} color={done ? null : "#6b7280"} className="mt-step-icon" />{stage}</>}
              </div>
              {current && jobs > 0 && <button type="button" data-stage-jobs={mid} onClick={onJobs} className="mt-tl-jobs" title="Pending jobs on this machine — tap to see them">{jobs} pending</button>}
            </div>
            {idx < DISPLAY_STAGES.length - 1 && (
              <div className="flex-1 h-0.5 mx-1 rounded-full transition-all"
                   style={{ background: idx < dispIdx ? ((finished ? DONE_GREEN : DISPLAY_STAGE_COLORS[DISPLAY_STAGES[idx + 1]]) + "55") : "rgba(17,24,39,0.06)" }} />
            )}
          </div>
        );
      })}
    </div>
    {dispIdx < 0 && (
      <div className="mt-stage-note text-[10px] mt-1.5" style={{ color: "var(--text-muted, #6b7280)" }}>
        {machineStage === "BOM Issued" ? "BOM issued — production starts at Mechanical." : "Assembly in progress — production stages start at Mechanical."}<OffTimelineHoldPill flags={flags} mid={mid} />
      </div>
    )}
  </div>
  );
}

export default CardStepper;
