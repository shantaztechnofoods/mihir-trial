// src/app/layout/DeptJobsEntry.jsx — "Pending jobs" entry in the left menu, right under Machine Tracker, for a
// department worker / head on a phone (owner 2027-01-01 ~11:00–12:00; 2027-01-02 14:42 "ज़्यादा स्क्रॉल नहीं करना पड़े").
// NAVIGATION ONLY: it shows the count the Machine Tracker board published (src/shared/deptJobsNav.js) and opens the
// board's own "Pending jobs for your department" list as a drawer. Drawn for nobody else (count is null then).
// Class sb-sub (not sb-item): it is not a page of its own, so page lists built from the menu (role-visibility, smoke) skip it.
import React, { useEffect, useState } from "react";
import { ClipboardList } from "lucide-react";
import { useAuth } from "../../auth/AuthContext.jsx";
import { getDeptJobsNav, subscribeDeptJobsNav, openDeptJobs, deptJobsEntryFor, deptJobsBadge } from "../../shared/deptJobsNav.js";

export default function DeptJobsEntry({ collapsed = false, onGo = () => {} }) {
  const { currentUser } = useAuth();
  const [s, setS] = useState(getDeptJobsNav);
  useEffect(() => subscribeDeptJobsNav(setS), []);
  if (!deptJobsEntryFor(s, currentUser && currentUser.id)) return null;
  const badge = deptJobsBadge(s.count);
  const go = () => { onGo(); openDeptJobs(); };
  return (
    <button type="button" onClick={go} data-dept-jobs-entry data-n={s.count}
            aria-label={`Pending jobs: ${s.count} open — tap to see them`} title={collapsed ? "Pending jobs" : undefined}
            className="sb-sub w-full flex items-center gap-2.5 pl-6 pr-2.5 rounded-lg relative" style={{ minHeight: 44, color: "inherit", opacity: 0.95 }}>
      <div className="w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0">
        <ClipboardList size={15} strokeWidth={2} aria-hidden="true" />
        {collapsed && badge && <span className="absolute top-1 right-1 w-2 h-2 rounded-full" style={{ background: "#ef4444" }} />}
      </div>
      {!collapsed && (
        <>
          <span className="flex-1 text-left text-[12.5px] font-medium tracking-[-0.01em]">Pending jobs</span>
          {badge && <span className="text-[11px] font-black px-1.5 py-0.5 rounded-full min-w-[20px] text-center leading-tight" style={{ color: "#fff", background: "linear-gradient(135deg,#ef4444,#dc2626)" }}>{badge}</span>}
        </>
      )}
    </button>
  );
}
