// src/modules/machine-tracker/MtJumpChips.jsx — the "Machines (N) ↓" and "Rack ↓" chips (2026-12-17, owner
// 14:04, MT layout batch 3). Always visible near the top of the page; a tap scrolls (smooth, or instant with
// reduced motion) to the list / rack and flashes it once. Display only. See ./mtJump.js.
import React from "react";
import { ArrowDown } from "lucide-react";
import { jumpTo, machinesChipLabel } from "./mtJump.js";
import "./mtJump.css";

export function MtJumpChips({ machines = null, machineSel = ".mt-list-card", machineFlash = "[data-view-header]", rack = false, staff = false }) {
  const showM = machines != null && machines > 0;
  if (!showM && !rack) return null;
  return (
    <span className="mt-jump" data-mt-jump={staff ? "staff" : "admin"}>
      {showM && (
        <button type="button" className="mt-jump-chip" data-mt-jump-machines={machines}
                onClick={() => jumpTo(machineSel, machineFlash)}
                aria-label={`${machinesChipLabel(machines)} — go to the machine list`}>
          {machinesChipLabel(machines)}<ArrowDown size={16} strokeWidth={2.4} aria-hidden="true" />
        </button>
      )}
      {rack && (
        <button type="button" className="mt-jump-chip" data-mt-jump-rack=""
                onClick={() => jumpTo("[data-mt-rack-section]")}
                aria-label="Rack — go to the Production Rack View">
          Rack<ArrowDown size={16} strokeWidth={2.4} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
