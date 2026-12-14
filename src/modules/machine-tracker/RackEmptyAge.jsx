// src/modules/machine-tracker/RackEmptyAge.jsx — red "Not filled for N days" on an empty rack unit.
// Owner 2026-12-14 17:56 / 17:58 IST. Rendered under the Fill Rack button of an EMPTY unit only;
// more than 48 h empty turns the whole crate red (rackEmptyAge.css, via :has()). Display only.
import React from "react";
import { rackEmptySince, rackEmptyAge } from "./rackEmptyAge.js";
import "./rackEmptyAge.css";

export function RackEmptyAge({ slotId, machineLog, handovers, nowMs }) {
  const a = rackEmptyAge(rackEmptySince(slotId, machineLog, handovers), Number.isFinite(nowMs) ? nowMs : Date.now());
  if (!a || !a.red) return null;
  return (
    <div data-rack-empty-overdue={slotId} data-days={a.days} role="status"
         className="rack-empty-red mt-1.5 rounded-md px-1.5 py-1 text-[10.5px] font-black leading-tight text-center"
         title={`Empty since ${a.sinceText} IST`}>
      Not filled for {a.days} days
    </div>
  );
}
