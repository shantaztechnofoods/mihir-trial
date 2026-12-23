// src/modules/machine-tracker/stageChipText.js — 2026-12-23 (owner 11:26, MT audit m3). DISPLAY ONLY.
// The stage chip on the admin card wrote its words in the raw stage colour on a pale tint of the same colour:
// "Ready" was 2.1:1 and "Electrical" 1.8:1 (WCAG AA needs 4.5:1). The chip keeps its tint and border; only the
// words use a darker shade of the SAME colour family (green stays green, amber stays amber), each at least
// 6:1 on the chip tint over white (tests/mtAuditBatchA.test.mjs checks the ratios).
export const STAGE_CHIP_TEXT = {
  "BOM Issued": "#2E50D6",
  "Assembly":   "#6d28d9",
  "Mechanical": "#92400e",
  "Electrical": "#854d0e",
  "Trial":      "#155e75",
  "Ready":      "#166534",
};
export const stageChipText = (stage, fallback) => STAGE_CHIP_TEXT[stage] || fallback;
