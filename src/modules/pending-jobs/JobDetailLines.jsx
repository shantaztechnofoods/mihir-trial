// src/modules/pending-jobs/JobDetailLines.jsx — one job's detail lines (part ×
// qty, critical option, Outward check points, permanent history). Moved
// unchanged out of machine-tracker/MachinePage.jsx (owner item 5, 2026-12-15)
// to keep that file under its size cap; used by the Pending Jobs tab rows and
// the Mark jobs done checklist drawer.
import React from "react";
import { pendingItemRemaining } from "../../stores/pendingItemsStore.js";
import { CRITICAL_MODES } from "./pendingJobs.js";
import { JobHistory } from "./JobHistory.jsx";
import { jobByLine, jobForText } from "./jobByLine.js";   // 2026-12-31 (owner 17:23): whose work, who put it, from where, when

export function JobDetailLines({ p, users = [] }) {
  return (
    <>
        {(p.itemCode || p.itemName) && (
          <div className="mt-1 text-[10.5px] text-slate-500" data-job-part>
            Part {p.itemCode
              ? <><span className="font-mono font-bold text-slate-700">{p.itemCode}</span>{p.itemName ? ` · ${p.itemName}` : ""}</>
              : <span className="font-bold text-slate-700">{p.itemName}</span>}
            {p.qty != null ? ` × ${p.qty}` : ""}
            {p.qty != null && (Number(p.receivedQty) || 0) > 0 ? <span data-job-qty> · {p.receivedQty} received · <b>{pendingItemRemaining(p)} pending</b></span> : null}
            {p.partSerialNo ? <> · part S/N <span className="font-mono font-bold text-slate-700">{p.partSerialNo}</span></> : null}
            {!p.itemCode && p.itemName ? " · not in Item Master" : ""}
          </div>
        )}
        {p.critical && p.criticalChecks && p.criticalChecks.mode && (
          <div data-job-mode className="mt-1 text-[10.5px] text-slate-500">
            Critical option: {(CRITICAL_MODES.find(([k]) => k === p.criticalChecks.mode) || [])[1]}
          </div>
        )}
        {p.criticalChecks && Array.isArray(p.criticalChecks.points) && p.criticalChecks.points.length > 0 && (
          <div data-job-checks className="mt-1 text-[10.5px] text-slate-600">
            Check points at Outward: {p.criticalChecks.points.filter((x) => x.ok).length}/{p.criticalChecks.points.length} ticked
            {" — "}{p.criticalChecks.points.map((x) => `${x.ok ? "✓" : "☐"} ${x.text}`).join(" · ")}
          </div>
        )}
        {(() => { const by = [jobForText(p), jobByLine(p, { users, withMachine: false })].filter(Boolean).join(" · "); return by ? <div className="mt-1 text-[12px] text-slate-500" data-job-by>{by}</div> : null; })()}
        {/* Permanent history: original reason, receive remark, completion. */}
        <JobHistory item={p} users={users} />
    </>
  );
}

export default JobDetailLines;
