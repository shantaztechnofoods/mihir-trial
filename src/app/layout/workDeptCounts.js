// Pure helper for WorkDeptSwitch.jsx (owner 2027-01-01 12:15): kept out of the App chunk (loads with the switch).
/** Pending hand-overs waiting for each department to accept: { Trial: 1 } (badges in the switcher). */
export function incomingCounts(handovers, depts) {
  const out = {};
  for (const d of depts || []) out[d] = 0;
  for (const h of Array.isArray(handovers) ? handovers : []) {
    if (h && h.status === "pending" && Object.prototype.hasOwnProperty.call(out, h.toDepartment)) out[h.toDepartment] += 1;
  }
  return out;
}
