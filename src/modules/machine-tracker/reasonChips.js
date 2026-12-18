// src/modules/machine-tracker/reasonChips.js — quick reason chips for the typed reason boxes of
// Machine Tracker (owner 2026-12-18 11:04 IST: "workers won't have to type English").
// Same pattern as the Hold chips (mtUx.js HOLD_REASON_CHIPS / composeHoldReason): a chip fills the
// box, or goes in front of what is already written as "<chip> — <text>". The box stays a normal
// free-text box; every required-reason rule is unchanged (a chip is simply written text).
// Pure: no React, no store. Unit-tested in tests/mtReasonChips.test.mjs.
import { DELAY_QUICK_REASONS, DELAY_TOOK_LONGER } from "../../utils/delayReasons.js";

// Release ON HOLD — each answers one Hold chip (Material not arrived → Material arrived, …).
export const RELEASE_REASON_CHIPS = Object.freeze(["Material arrived", "Part replaced", "Power back", "Worker back", "QC done"]);

// Finish & Transfer over the target (delay reason). The first four are the exact labels the
// "Why machines got delayed" card already counts (utils/delayReasons.js), so a chip lands in the
// right bar of that report instead of "Other".
export const FINISH_LATE_REASON_CHIPS = Object.freeze([...DELAY_QUICK_REASONS, DELAY_TOOK_LONGER, "Part defective", "No power"]);

// Pending job → "Work completed" remark.
export const WORK_DONE_CHIPS = Object.freeze(["Fitted and tested", "Part replaced", "Wiring fixed", "Adjusted and tested", "Welding done"]);

// Report an issue → "What is wrong".
export const ISSUE_REASON_CHIPS = Object.freeze(["Part missing", "Part defective", "Wrong fitting", "Noise or vibration", "Wiring fault", "Leak"]);

export const REASON_CHIP_LISTS = Object.freeze({
  release: RELEASE_REASON_CHIPS,
  finishLate: FINISH_LATE_REASON_CHIPS,
  workDone: WORK_DONE_CHIPS,
  issue: ISSUE_REASON_CHIPS,
});

const SEP = " — ";

// The chip the text starts with ("" when none): the whole text, or the chip followed by " — ".
export function activeReasonChip(text, list) {
  const t = String(text == null ? "" : text);
  for (const c of list || []) if (t === c || t.startsWith(c + SEP)) return c;
  return "";
}

// New box text after tapping `chip`. Empty box → the chip. Text written → "<chip> — <text>".
// A chip already in front is swapped; tapping the active chip again takes it off.
export function applyReasonChip(text, chip, list) {
  const t = String(text == null ? "" : text);
  if (!(list || []).includes(chip)) return t;
  const cur = activeReasonChip(t, list);
  const rest = cur ? t.slice(cur.length).replace(/^ — /, "") : t;
  if (cur === chip) return rest;
  return rest.trim() ? `${chip}${SEP}${rest}` : chip;
}
