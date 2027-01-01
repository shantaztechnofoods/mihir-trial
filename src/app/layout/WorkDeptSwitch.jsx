// src/app/layout/WorkDeptSwitch.jsx — owner 2027-01-01 12:15 / 12:18 / 16:30: the Department switch at the top of the
// left menu for a Department worker with 2+ departments (Sidebar.jsx loads it only then). One entry per department;
// the amber number = hand-overs waiting for that department to accept. Picking one shows that department's normal
// screen only (App.jsx, src/app/workDepartment.js); tapping the current one just closes the phone menu.
// Display only: no store call, no permission.
import React from "react";
import { incomingCounts } from "./workDeptCounts.js";

export default function WorkDeptSwitch({ depts = [], value = null, handovers = null, collapsed = false, onPick }) {
  const counts = React.useMemo(() => incomingCounts(handovers, depts), [handovers, depts]);
  return (
    <div className="sb-workdept flex-shrink-0 px-2 pt-2" data-work-dept-switch="">
      {!collapsed && <div id="sb-workdept-label" className="sb-workdept-label">Department</div>}
      <div role="radiogroup" aria-labelledby={collapsed ? undefined : "sb-workdept-label"} aria-label={collapsed ? "Department" : undefined} className="sb-workdept-list">
        {depts.map((d) => {
          const on = d === value;
          const n = counts && counts[d] > 0 ? counts[d] : 0;
          return (
            <button key={d} type="button" role="radio" aria-checked={on} data-work-dept={d}
              aria-label={`${d}${n ? `, ${n} to accept` : ""}`} title={collapsed ? d : undefined}
              onClick={() => onPick(d)}
              className={`sb-workdept-btn${on ? " is-on" : ""}`}>
              <span className="sb-workdept-name">{collapsed ? d.slice(0, 1) : d}</span>
              {n > 0 && <span className="sb-workdept-count" aria-hidden="true">{n}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
