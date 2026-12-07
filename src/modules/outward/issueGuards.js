// SHANTAZ ERP — BOM issue: serial re-check at the moment the machine is created
// (2026-12-07, stress run E: F2). Pure; unit-tested in node.
//
// The serial is checked when it is typed (confirmSerial). Between that check and
// the create, a burst of "Direct Production" clicks could create the machine
// several times. This is the same rule as confirmSerial, run again right before
// the create, plus the serials whose create is still in flight.
// Returns "" when the serial is free, else the English reason.

const norm = (s) => String(s || "").trim().toLowerCase();

export function activeSerialClash(machineLog, bomKey, serialNo, inFlight = null) {
  const sn = norm(serialNo);
  if (!sn) return "";
  const shown = String(serialNo).trim();
  if (inFlight && typeof inFlight.has === "function" && inFlight.has(`${bomKey}::${sn}`)) {
    return `Serial "${shown}" is already being issued for ${bomKey}. Nothing has been issued twice.`;
  }
  const list = Array.isArray(machineLog) ? machineLog : [];
  const same = (m) => m && m.bomKey === bomKey && norm(m.serialNo) === sn;
  if (list.some((m) => same(m) && m.status !== "completed" && m.stage !== "Ready")) {
    return `Serial "${shown}" is already active for ${bomKey} (rack or in production).`;
  }
  if (list.some((m) => same(m) && (m.status === "completed" || m.stage === "Ready"))) {
    return `Serial "${shown}" is a READY ${bomKey} machine — a finished machine cannot go back to the rack. Use a new serial.`;
  }
  return "";
}
