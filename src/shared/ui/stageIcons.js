// src/shared/ui/stageIcons.js — ONE fixed line icon per department (owner 2026-12-17 16:26, premium item 1).
// Kept OUT of src/shared/machineStages.js (STAGE_COLORS unchanged there) so lucide stays out of the small
// machineStages / haptics chunks (size budget); only StageIcon.jsx imports this. "BOM Issued" is the rack.
import { Boxes, Wrench, Zap, Gauge, BadgeCheck, LayoutGrid } from "lucide-react";
import { DISPLAY_STAGE_COLORS, STAGE_COLORS } from "../machineStages.js";

export const STAGE_ICONS = {
  "Rack":       LayoutGrid,
  "BOM Issued": LayoutGrid,
  "Assembly":   Boxes,
  "Mechanical": Wrench,
  "Electrical": Zap,
  "Trial":      Gauge,
  "Ready":      BadgeCheck,
};

// Electrical's yellow (#eab308) is too faint for a small icon on a light surface (1.9:1): its ICON uses
// #a16207 (4.92:1 on white) in the light theme and keeps #eab308 in the dark theme (stageIcon.css sets
// --stage-icon-electrical). The department colour everywhere else is unchanged.
export const ELECTRICAL_ICON_LIGHT = "#a16207";
export const ELECTRICAL_ICON_DARK = "#eab308";

// The department's colour for its icon: the display colour where the tracker has one (Ready = #15803d),
// else STAGE_COLORS (Rack = the BOM Issued blue).
export const stageIconColor = (stage) => {
  if (stage === "Electrical") return `var(--stage-icon-electrical, ${ELECTRICAL_ICON_LIGHT})`;
  const s = stage === "Rack" ? "BOM Issued" : stage;
  return DISPLAY_STAGE_COLORS[s] || STAGE_COLORS[s] || "currentColor";
};
