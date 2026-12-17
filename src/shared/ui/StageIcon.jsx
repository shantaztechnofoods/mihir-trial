// src/shared/ui/StageIcon.jsx — the department's fixed line icon (owner 2026-12-17 16:26,
// premium item 1). Display only, always BESIDE the department name (never replaces the
// words): 15 px, the department's colour, aligned to the text. Unknown stage → nothing.
import React from "react";
import { STAGE_ICONS, stageIconColor } from "../machineStages.js";
import "./stageIcon.css";

export function StageIcon({ stage, size = 15, color = null, className = "" }) {
  const Icon = STAGE_ICONS[stage];
  if (!Icon) return null;
  return (
    <Icon size={size} strokeWidth={2} aria-hidden="true" focusable="false" data-stage-icon={stage}
          className={`stage-icon${className ? ` ${className}` : ""}`} style={{ color: color || stageIconColor(stage) }} />
  );
}

export default StageIcon;
