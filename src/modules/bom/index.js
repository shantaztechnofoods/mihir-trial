// Public surface of modules/bom — the names the app shell and other modules use.
// Import from this file (not from the module's inner files) when you are outside modules/bom/.
export { BomChecklistSlots } from "./BomChecklistSlots.jsx";
export { BomChecklistsPanel } from "./BomChecklistsPanel.jsx";
export { BOMDrawer } from "./BOMDrawer.jsx";
export { bomDroppedMessage, bomDroppedToastMs } from "./bomDroppedLines.js";
export { durationsFormFrom, durationsStoreFrom, validateDurationsForm } from "./bomDurations.js";
export { BomPhotoField, BomPhotoThumb, DeptDurationFields, RackStatusNote } from "./BomFields.jsx";
export { BomLineCheckPointsModal } from "./BomLineCheckPointsModal.jsx";
export { BOMPasteLines } from "./BOMPasteLines.jsx";
export { BomPickList, BomPickListButton } from "./BomPickList.jsx";
export { buildPickList, splitLocation, compareNatural, comparePickLines, groupByRack } from "./pickList.js";
export { createBomTrialTemplateHandlers } from "./trialTemplateHandlers.js";
export { BomTrialReportStep, BomLinkedMachinesStep, BomEditTabs, BomTrialSteps } from "./BomTrialReport.jsx";
export { createBomJoinPairHandlers } from "./bomJoinPairHandlers.js";   // 2026-12-21 (owner 12-18 19:08): "Always joins with BOM" (migration 115)
export { BomJoinPairSelect, BomJoinPairStep } from "./BomJoinPairField.jsx";
