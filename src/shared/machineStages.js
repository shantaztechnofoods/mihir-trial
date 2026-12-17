// src/shared/machineStages.js — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import { Boxes, Wrench, Zap, Gauge, BadgeCheck, LayoutGrid } from "lucide-react";


// ─── NAV ITEMS ───────────────────────────────────────────────────────────────

export const MACHINE_STAGES = ["BOM Issued", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"];

// ─── MACHINE TRACKER PAGE ────────────────────────────────────────────────────

// Display-only production stepper (brief 2026-10-31): Assembly is a status,
// not a stage, and READY is the final stage — there is no separate
// "Completed" stage on the tracker. machine_log.status keeps its existing
// values (the rack guards, reports and history all read them); a record whose
// status is "completed" is simply displayed at Ready, with its history intact.
export const DISPLAY_STAGES = ["Mechanical", "Electrical", "Trial", "Ready"];

export const displayStageOf = (m) => (m && m.status === "completed" ? "Ready" : (m && m.stage) || "");

export const DISPLAY_STAGE_COLORS = {
  "Mechanical": "#D97706",
  "Electrical": "#eab308",
  "Trial":      "#0e7490",
  "Ready":      "#15803d",
};

export const STAGE_COLORS = {
  "BOM Issued": "#2E50D6",
  "Assembly":   "#8b5cf6",
  "Mechanical": "#D97706",
  "Electrical": "#eab308",
  "Trial":      "#0e7490",
  "Ready":      "#22c55e",
};

// 2026-12-17 (owner 16:26, premium item 1): ONE fixed line icon per department,
// next to STAGE_COLORS (unchanged). Shown BESIDE the department name, never in
// place of it (src/shared/ui/StageIcon.jsx). "BOM Issued" is the rack.
export const STAGE_ICONS = {
  "Rack":       LayoutGrid,
  "BOM Issued": LayoutGrid,
  "Assembly":   Boxes,
  "Mechanical": Wrench,
  "Electrical": Zap,
  "Trial":      Gauge,
  "Ready":      BadgeCheck,
};
// The department's colour for its icon: the display colour where the tracker
// has one (Ready = #15803d), else STAGE_COLORS (Rack = the BOM Issued blue).
export const stageIconColor = (stage) => {
  const s = stage === "Rack" ? "BOM Issued" : stage;
  return DISPLAY_STAGE_COLORS[s] || STAGE_COLORS[s] || "currentColor";
};
