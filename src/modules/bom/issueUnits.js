// src/modules/bom/issueUnits.js — one serial = one machine (2026-12-24, owner chat ~15:40:
// "fix the mistakes as you go"; MT-25 bom-issue finding 1).
// The Units stepper multiplied every BOM line (required = qty × units) while the issue still created
// ONE machine, so a planner who pressed "+" to check how many could be built sent 3 machines' stock to
// one serial. With a serial (a machine issue) or a rack set the units are fixed at 1; the stepper keeps
// working for view-only planning (no serial yet).
export const ONE_SERIAL_ONE_MACHINE = "1 serial = 1 machine";

export function issueUnits({ units = 1, serialNo = "", rackSet = null } = {}) {
  if (rackSet) return 1;
  if (String(serialNo || "").trim()) return 1;
  const n = Math.floor(Number(units) || 1);
  return n >= 1 ? n : 1;
}
