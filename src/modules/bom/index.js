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
export { createBomJoinPairHandlers } from "./bomJoinPairLazy.js";
export { BomJoinPairSelect, BomJoinPairStep } from "./BomJoinPairField.jsx";
export { SerialBackGuard } from "./SerialBackGuard.jsx";
export { issueUnits, ONE_SERIAL_ONE_MACHINE } from "./issueUnits.js";   // 2026-12-24 (owner ~15:40): 1 serial = 1 machine
