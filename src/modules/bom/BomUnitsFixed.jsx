// src/modules/bom/BomUnitsFixed.jsx — "Units 1 · 1 serial = 1 machine" in the BOM drawer header
// (2026-12-24, owner chat ~15:40: "fix the mistakes as you go"; MT-25 bom-issue finding 1).
// Shown in place of the Units stepper when the drawer issues to a serial: one machine is created per
// serial, so it takes one machine's stock (issueUnits.js). Text 12px+.
import React from "react";
import { ONE_SERIAL_ONE_MACHINE } from "./issueUnits.js";

export function BomUnitsFixed() {
  return (
    <div data-bom-units-fixed className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: "rgba(17,24,39,0.04)", border: "1px solid rgba(17,24,39,0.10)" }}
         title="One machine is created per serial number, so it takes one machine's stock">
      <span className="text-[12px] text-slate-500">Units</span>
      <span className="text-sm font-black text-slate-900 w-6 text-center font-mono">1</span>
      <span className="text-[12px] font-semibold text-slate-600">{ONE_SERIAL_ONE_MACHINE}</span>
    </div>
  );
}
