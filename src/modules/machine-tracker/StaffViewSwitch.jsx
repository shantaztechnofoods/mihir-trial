// src/modules/machine-tracker/StaffViewSwitch.jsx — restored on the owner's yes
// (2026-12-07 17:29). 1af05ee (PR #51, go-live) gave department staff only the
// compact department dashboard: no machine history, no machine report, no Rack
// View (except Production Head / Assembly floor). Before that, staff used the
// full Machine Tracker (scoped to "My departments"). This switch brings that
// full view back for staff WITHOUT taking the dashboard away: the dashboard
// stays the default, one tap opens the full tracker (machine history, the
// machine report buttons, the Production Rack View), one tap goes back.
// Permissions are unchanged: every button in the full view keeps its own
// canDo / admin gate, and the database still scopes what a department sees.
import React, { useState } from "react";

const KEY = "erp_mt_staff_full_view";

export const readStaffFullView = (storage) => {
  try { return (storage || globalThis.localStorage)?.getItem(KEY) === "1"; } catch { return false; }
};
export const writeStaffFullView = (on, storage) => {
  try { (storage || globalThis.localStorage)?.setItem(KEY, on ? "1" : "0"); } catch { /* private mode */ }
};

// [full, setFull] — remembered per device (like the arrival-alert switch).
export function useStaffFullView() {
  const [full, setFull] = useState(() => readStaffFullView());
  const set = (on) => { writeStaffFullView(!!on); setFull(!!on); };
  return [full, set];
}

export function StaffViewSwitch({ full, onChange }) {
  return (
    <button type="button" data-staff-full-view={full ? "on" : "off"} aria-pressed={full} onClick={() => onChange(!full)}
            className="h-9 px-3 rounded-lg text-[12px] font-black inline-flex items-center gap-1.5 transition-all"
            style={{ background: "var(--surface-card)", border: "1px solid var(--border-rim)", color: "var(--text-strong)" }}
            title={full ? "Back to My dashboard" : "Full tracker: machine history, reports and Rack View"}>
      {full ? "My dashboard" : "Full tracker"}
    </button>
  );
}
