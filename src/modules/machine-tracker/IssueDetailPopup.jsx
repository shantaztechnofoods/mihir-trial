// src/modules/machine-tracker/IssueDetailPopup.jsx — the "Issue Detail" / "N Open Issues" popup of the Departments Called panel,
// moved unchanged out of MachinePage.jsx (2027-01-01) into its own on-demand chunk so the Machine Tracker page chunk stays inside
// its size budget (speed guard, owner 2026-12-17 16:32), plus two added lines per issue (owner 2027-01-01 18:39: "वो किसने बाय
// डिफॉल्ट कॉल वे असेंबली और वो कोड बराबर किसने करेक्ट किया वो भी आना चाहिए"): Raised by (person · department · time) and
// Completed (person · department · time, or "Not done yet"). Same look, same close, same "View machine →" (onView = the old
// setFilter("active") + setExpanded(id) + close, done by MachinePage). DISPLAY ONLY.
import React from "react";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { jobRaisedLine, jobDoneLine } from "./jobWho.js";

export default function IssueDetailPopup({ issue: p0, users = [], onClose, onView }) {
  if (!p0) return null;
          const items = p0._showAll || [p0];
          const fmtTime = (t) => { if (!t) return "—"; try { const d = new Date(t); return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }); } catch { return "—"; } };
  return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => onClose()}>
              <div className="absolute inset-0" style={{ background: "rgba(0,0,0,0.4)" }} />
              <FocusDialog aria-label="Issue detail" className="relative w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl p-5"
                   style={{ background: "var(--surface-card)", border: "1px solid var(--border-subtle)", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}
                   onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>
                    {items.length === 1 ? "Issue Detail" : `${items.length} Open Issues`}
                  </span>
                  <button onClick={() => onClose()} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-700 transition-all"
                          style={{ background: "rgba(0,0,0,0.05)" }}>✕</button>
                </div>
                <div className="space-y-3">
                  {items.map((p, idx) => {
                    const mm = p._machine;
                    return (
                      <div key={p.id || idx} className="rounded-xl p-3.5"
                           style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.2)" }}>
                        <div className="text-[12px] font-bold text-slate-800 mb-2">{p.description || "No description"}</div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                          <div><span className="text-slate-500">Machine:</span> <span className="font-semibold text-slate-800">{mm ? mm.bomKey : `#${p.machineId}`}</span></div>
                          {mm?.serialNo && <div><span className="text-slate-500">S/N:</span> <span className="font-mono text-slate-700">{mm.serialNo}</span></div>}
                          <div><span className="text-slate-500">To solve:</span> <span className="font-bold" style={{ color: "#b91c1c" }}>{p.assignedDepartment || "—"}</span></div>
                          <div><span className="text-slate-500">Reported by:</span> <span className="text-slate-700">{p.raisedInDepartment || "—"}</span></div>
                          {/* 2027-01-01 18:39 (owner): the PERSON who called it, not only the department; and who completed it */}
                          <div className="col-span-2" data-issue-raised-by={p.id ?? idx}><span className="text-slate-500">Raised by:</span> <b className="text-slate-800">{jobRaisedLine(p, users) || "—"}</b></div>
                          <div className="col-span-2" data-issue-done-by={p.id ?? idx}><span className="text-slate-500">Completed:</span> <b className={jobDoneLine(p, users) ? "text-emerald-700" : "text-amber-700"}>{jobDoneLine(p, users) || "Not done yet"}</b></div>
                          <div><span className="text-slate-500">When:</span> <span className="text-slate-700">{fmtTime(p.raisedAt)}</span></div>
                          {mm?.currentDepartment && <div><span className="text-slate-500">Now at:</span> <span className="text-slate-700">{mm.currentDepartment}</span></div>}
                          {p.priority && <div><span className="text-slate-500">Priority:</span> <span className="font-bold text-slate-800">{p.priority}</span></div>}
                        </div>
                        <button type="button"
                                onClick={() => { if (mm) onView(mm); }}
                                className="mt-3 w-full text-center text-[11px] font-bold py-2 rounded-lg transition-all"
                                style={{ background: "rgba(46, 80, 214,0.1)", color: "#2640B0", border: "1px solid rgba(46, 80, 214,0.3)" }}>
                          View machine →
                        </button>
                      </div>
                    );
                  })}
                </div>
              </FocusDialog>
            </div>
  );
}
