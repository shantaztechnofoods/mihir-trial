// src/modules/machine-tracker/cardSteps.js — the Active Builds card stepper's Assembly step (owner 2026-12-23 18:22,
// MT audit N6 / fix 10): the card shows the SAME five steps as the page header and the staff cards,
// Assembly → Mechanical → Electrical → Trial → Ready. Pure, display only (CardStepper.jsx draws it).
import { DISPLAY_STAGES } from "../../shared/machineStages.js";

export const CARD_STEP_COUNT = DISPLAY_STAGES.length + 1;
/** dispIdx = DISPLAY_STAGES.indexOf(display stage) (−1 before Mechanical); machineStage = machine.stage. */
export const assemblyStepState = (dispIdx, machineStage) => ({
  done: dispIdx >= 0,
  current: dispIdx < 0 && machineStage === "Assembly",
});
