// src/modules/machine-tracker/MtRareSheets.jsx — the rarely opened Machine Tracker windows, moved VERBATIM out of
// MachinePage.jsx (2027-01-01, owner 16:08: "बटन तेज करने में ... बस सब बहुत अच्छे से ऑर्गेनाइज होना चाहिए") so they load in
// their own small chunk (mtRareSheetsLazy.jsx) and the tracker page chunk has room under its size budget. PURE MOVE:
// every line below is the block that stood in MachinePage.jsx, same text, same indentation; each block became a
// component whose props are exactly the names it used there (proof: node scripts/split-accounting.mjs origin/main).
// Do not import ./parts.jsx or ./failText.js (or anything else that only the tracker page chunk holds) here: the page chunk would then
// have to export it to this chunk and would lose its stable size-budget key (src/modules/machine-tracker/index.js).
//
//   IssueDetailSheet     the Issue detail popup
//   MachineReportSheet   full machine report (the "Machine report" full-screen sheet)
//   ReportDocSheet       the report viewer for the four PDF reports
//   DeleteMachineSheet   Admin: delete a machine
//   PullBackSheet        Admin: pull a machine back from a hand-over
//   RackSendUndoSheet    undo a rack send
//   SenderUndoSheet      Sender Undo: the worker who sent the machine takes it back within 5 minutes
import React from "react";
import { sameId } from "../../utils/sameId.js";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { RPT_PERIODS } from "../reports/index.js";
import { JoinedReportButton } from "../reports/index.js";   // 2027-01-02 (owner 2027-01-01 09:59): Combined report for joined machines
import { AtoZMachineReport, CustomerMachineReport, OnHoldReport, PendingJobsReport } from "./lazyReports.jsx";
import { settleSave } from "./mtReliability.js";
import { jobRaisedLine, jobDoneLine } from "./jobWho.js";   // 2027-01-01 18:39 (owner): who called an issue and who completed it

export function IssueDetailSheet({ issuePopup, setExpanded, setFilter, setIssuePopup, users = [] }) {
          const items = issuePopup._showAll || [issuePopup];
          const fmtTime = (t) => { if (!t) return "—"; try { const d = new Date(t); return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }); } catch { return "—"; } };
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setIssuePopup(null)}>
              <div className="absolute inset-0" style={{ background: "rgba(0,0,0,0.4)" }} />
              <FocusDialog aria-label="Issue detail" className="relative w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl p-5"
                   style={{ background: "var(--surface-card)", border: "1px solid var(--border-subtle)", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}
                   onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>
                    {items.length === 1 ? "Issue Detail" : `${items.length} Open Issues`}
                  </span>
                  <button onClick={() => setIssuePopup(null)} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-700 transition-all"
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
                          {/* 2027-01-01 18:39 (owner): the PERSON who called it, and who completed it */}
                          <div className="col-span-2" data-issue-raised-by={p.id ?? idx}><span className="text-slate-500">Raised by:</span> <b className="text-slate-800">{jobRaisedLine(p, users) || "—"}</b></div>
                          <div className="col-span-2" data-issue-done-by={p.id ?? idx}><span className="text-slate-500">Completed:</span> <b className={jobDoneLine(p, users) ? "text-emerald-700" : "text-amber-700"}>{jobDoneLine(p, users) || "Not done yet"}</b></div>
                          <div><span className="text-slate-500">When:</span> <span className="text-slate-700">{fmtTime(p.raisedAt)}</span></div>
                          {mm?.currentDepartment && <div><span className="text-slate-500">Now at:</span> <span className="text-slate-700">{mm.currentDepartment}</span></div>}
                          {p.priority && <div><span className="text-slate-500">Priority:</span> <span className="font-bold text-slate-800">{p.priority}</span></div>}
                        </div>
                        <button type="button"
                                onClick={() => { if (mm) { setFilter("active"); setExpanded(mm.id); setIssuePopup(null); } }}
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

export function MachineReportSheet({ allUsers, attachments, auditLog, bomDefs, checklistResponses, currentUser, deptRatings, handovers, items, machineLog, outwardLog, pendingHandoverItems, printMachineReport, reportMachineId, setReportMachineId, settings }) {
  return (
        <FocusDialog className="mt-report-modal fixed inset-0 z-[95] flex flex-col" role="dialog" aria-label="Machine report"
             style={{ background: "rgba(17,24,39,0.55)", backdropFilter: "blur(6px)" }}>
          <div className="mt-report-bar flex items-center gap-2 px-3 sm:px-5 py-2.5 flex-shrink-0"
               style={{ background: "var(--surface-card)", borderBottom: "1px solid var(--border-subtle)" }}>
            <button type="button" data-report-back onClick={() => setReportMachineId(null)}
                    className="h-9 px-3 rounded-lg text-[12px] font-black flex items-center gap-1.5"
                    style={{ border: "1px solid var(--border-rim)", color: "var(--text-strong)" }}>← Back</button>
            <div className="text-[13px] font-black truncate flex-1 min-w-0" style={{ color: "var(--text-strong)" }}>
              Machine report{(() => { const m = machineLog.find((x) => sameId(x.id, reportMachineId)); return m ? ` · ${m.bomKey}${m.serialNo ? ` · ${m.serialNo}` : ""}` : ""; })()}
            </div>
            {(() => { const m = machineLog.find((x) => sameId(x.id, reportMachineId)); return m && m.trialGroupId ? <JoinedReportButton kind="company" machine={m} machineLog={machineLog} settings={settings} currentUser={currentUser} bomDefs={bomDefs} handovers={handovers} pendingHandoverItems={pendingHandoverItems} deptRatings={deptRatings} checklistResponses={checklistResponses} outwardLog={outwardLog} items={items} attachments={attachments} auditLog={auditLog} allUsers={allUsers} /> : null; })()}
            <button type="button" data-report-print onClick={printMachineReport}
                    className="h-9 px-3 rounded-lg text-[12px] font-black text-white flex items-center gap-1.5"
                    style={{ background: "#2640B0" }}>🖨 <span className="hidden sm:inline">Print / PDF</span></button>
            <button type="button" aria-label="Close report" onClick={() => setReportMachineId(null)}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-black"
                    style={{ background: "rgba(17,24,39,0.07)", color: "var(--text-dim)" }}>✕</button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 sm:p-6" onClick={(e) => e.target === e.currentTarget && setReportMachineId(null)}>
            <div className="mt-report-sheet mx-auto w-full max-w-4xl rounded-xl p-4 sm:p-8" style={{ background: "#fff", boxShadow: "0 24px 60px rgba(17,24,39,0.25)" }}>
              <AtoZMachineReport machineId={reportMachineId} machineLog={machineLog} bomDefs={bomDefs} handovers={handovers}
                                 pendingHandoverItems={pendingHandoverItems} deptRatings={deptRatings} checklistResponses={checklistResponses}
                                 outwardLog={outwardLog} items={items} attachments={attachments} settings={settings}
                                 auditLog={auditLog} allUsers={allUsers} generatedBy={currentUser?.fullName || currentUser?.name || currentUser?.username || ""} />
            </div>
          </div>
        </FocusDialog>
  );
}

export function ReportDocSheet({ allUsers, attachments, auditLog, bomDefs, checklistResponses, closeReports, currentUser, deptRatings, handovers, holdPeriod, items, machineLog, outwardLog, pendDept, pendIncludeDone, pendingHandoverItems, printReportDoc, reportDoc, setHoldPeriod, setPendDept, setPendIncludeDone, setReportDoc, setReportsMenu, settings }) {
        const m = machineLog.find((x) => sameId(x.id, reportDoc.machineId));
        const by = currentUser?.fullName || currentUser?.name || currentUser?.username || "";
        const heading = { customer: "Customer report", company: "Company full report", hold: "On hold report", pending: "Pending jobs report" }[reportDoc.kind];
        const deptOptions = [...new Set((pendingHandoverItems || []).map((p) => p.assignedDepartment || "Unassigned"))].sort();
        return (
          <FocusDialog className="mt-report-modal fixed inset-0 z-[95] flex flex-col" role="dialog" aria-label={heading} data-report-viewer={reportDoc.kind}
               style={{ background: "rgba(17,24,39,0.55)", backdropFilter: "blur(6px)" }}>
            <div className="mt-report-bar flex items-center gap-2 px-3 sm:px-5 py-2.5 flex-shrink-0 flex-wrap"
                 style={{ background: "var(--surface-card)", borderBottom: "1px solid var(--border-subtle)" }}>
              <button type="button" data-report-doc-back onClick={() => { setReportDoc(null); setReportsMenu(true); }}
                      className="h-9 px-3 rounded-lg text-[12px] font-black flex items-center gap-1.5"
                      style={{ border: "1px solid var(--border-rim)", color: "var(--text-strong)" }}>← Reports</button>
              <div className={`text-[13px] font-black truncate flex-1 min-w-0 ${reportDoc.kind === "hold" || reportDoc.kind === "pending" ? "max-sm:invisible" : ""}`} style={{ color: "var(--text-strong)" }}>
                {heading}{m && (reportDoc.kind === "customer" || reportDoc.kind === "company") ? ` · ${m.bomKey}${m.serialNo ? ` · ${m.serialNo}` : ""}` : ""}
              </div>
              {reportDoc.kind === "hold" && (
                <select data-report-period value={holdPeriod} onChange={(e) => setHoldPeriod(e.target.value)} className="rpt-bar-select" aria-label="Period">
                  {RPT_PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              )}
              {reportDoc.kind === "pending" && (
                <>
                  <select data-report-dept value={pendDept} onChange={(e) => setPendDept(e.target.value)} className="rpt-bar-select" aria-label="Department">
                    <option value="">All departments</option>
                    {deptOptions.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <label className="text-[12px] font-bold flex items-center gap-1.5 px-1" style={{ color: "var(--text-strong)" }}>
                    <input type="checkbox" data-report-include-done checked={pendIncludeDone} onChange={(e) => setPendIncludeDone(e.target.checked)} /> Include completed
                  </label>
                </>
              )}
              {(reportDoc.kind === "customer" || reportDoc.kind === "company") && m && m.trialGroupId && <JoinedReportButton kind={reportDoc.kind} machine={m} machineLog={machineLog} settings={settings} currentUser={currentUser} bomDefs={bomDefs} handovers={handovers} pendingHandoverItems={pendingHandoverItems} deptRatings={deptRatings} checklistResponses={checklistResponses} outwardLog={outwardLog} items={items} attachments={attachments} auditLog={auditLog} allUsers={allUsers} />}
              <button type="button" data-report-doc-print onClick={printReportDoc}
                      className="h-9 px-3 rounded-lg text-[12px] font-black text-white flex items-center gap-1.5"
                      style={{ background: "#2640B0" }}>Print / PDF</button>
              <button type="button" aria-label="Close report" onClick={closeReports}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-black"
                      style={{ background: "rgba(17,24,39,0.07)", color: "var(--text-dim)" }}>✕</button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 sm:p-6" onClick={(e) => e.target === e.currentTarget && closeReports()}>
              <div className="mt-report-sheet mx-auto w-full max-w-4xl rounded-xl p-4 sm:p-8" style={{ background: "#fff", boxShadow: "0 24px 60px rgba(17,24,39,0.25)" }}>
                {reportDoc.kind === "customer" && <CustomerMachineReport machineId={reportDoc.machineId} machineLog={machineLog} bomDefs={bomDefs} handovers={handovers}
                                                     checklistResponses={checklistResponses} attachments={attachments} settings={settings} generatedBy={by}
                                                     pendingHandoverItems={pendingHandoverItems} outwardLog={outwardLog} auditLog={auditLog} items={items} allUsers={allUsers} />}
                {reportDoc.kind === "company" && <AtoZMachineReport machineId={reportDoc.machineId} machineLog={machineLog} bomDefs={bomDefs} handovers={handovers}
                                                     pendingHandoverItems={pendingHandoverItems} deptRatings={deptRatings} checklistResponses={checklistResponses}
                                                     outwardLog={outwardLog} items={items} attachments={attachments} settings={settings}
                                                     auditLog={auditLog} allUsers={allUsers} generatedBy={by} />}
                {reportDoc.kind === "hold" && <OnHoldReport period={holdPeriod} machineLog={machineLog} handovers={handovers} auditLog={auditLog} allUsers={allUsers} settings={settings} generatedBy={by} />}
                {reportDoc.kind === "pending" && <PendingJobsReport includeDone={pendIncludeDone} dept={pendDept} machineLog={machineLog} pendingHandoverItems={pendingHandoverItems} allUsers={allUsers} settings={settings} generatedBy={by} />}
              </div>
            </div>
          </FocusDialog>
        );
}

export function DeleteMachineSheet({ deleteModal, onDeleteMachine, setDeleteModal, showToast }) {
        const m = deleteModal.machine;
        const submit = async () => {
          if (deleteModal.busy) return;
          setDeleteModal((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
          const r = await settleSave(() => onDeleteMachine({ machineId: m.id, reason: deleteModal.reason.trim() }), "Could not delete.");
          if (r && r.success === false) { setDeleteModal((prev) => prev ? { ...prev, busy: false, error: r.error || "Could not delete." } : prev); return; }
          setDeleteModal(null);
          showToast(`${m.bomKey}${m.serialNo ? ` · S/N ${m.serialNo}` : ""} deleted`);
        };
        return (
          <div data-delete-modal className="modal-backdrop fixed inset-0 z-[72] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
               onClick={(e) => e.target === e.currentTarget && !deleteModal.busy && setDeleteModal(null)}>
            <FocusDialog aria-label="Delete this machine" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
              <h3 className="text-base font-black text-red-700 mb-1">Delete this machine?</h3>
              <div data-delete-target className="rounded-lg px-3 py-2.5 mb-3" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.3)" }}>
                <div className="text-[14px] font-black text-slate-900">{m.bomKey}</div>
                <div className="text-[12px] text-slate-700">Serial number: <span className="font-bold">{m.serialNo || "—"}</span> · {m.status === "completed" ? "Ready" : `now in ${m.currentDepartment || m.stage}`}</div>
              </div>
              <p className="text-[11px] text-slate-600 mb-3">The machine and its hand-over, checklist, rating and pending-job records are removed. Stock, the BOM, the rack set-up and every other machine are not touched. Who deleted it, when and what it was is kept in the Audit Trail. This cannot be undone.</p>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Reason (optional)</label>
              <textarea data-delete-reason rows={2} value={deleteModal.reason} disabled={deleteModal.busy}
                        onChange={(e) => setDeleteModal((prev) => prev ? { ...prev, reason: e.target.value, error: "" } : prev)}
                        placeholder="e.g. test machine"
                        className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                        style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              {deleteModal.error && <div className="mt-3 text-[11px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#dc2626" }}>{deleteModal.error}</div>}
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setDeleteModal(null)} disabled={deleteModal.busy} className="flex-1 h-11 rounded-lg text-[13px] font-bold text-slate-600 border transition-all disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.15)" }}>Cancel</button>
                <button type="button" data-delete-confirm onClick={submit} disabled={deleteModal.busy} className="flex-[2] min-h-[48px] rounded-xl text-[14px] font-black text-white transition-all disabled:opacity-50" style={{ background: "#dc2626" }}>
                  {deleteModal.busy ? "Deleting…" : "Delete machine"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
}

export function PullBackSheet({ onPullBackHandover, pullBack, setPullBack, showToast }) {
        const h = pullBack.handover;
        const submit = async () => {
          if (pullBack.busy) return;
          if (!pullBack.reason.trim()) { setPullBack((prev) => prev ? { ...prev, error: "Write the reason for pulling this machine back." } : prev); return; }
          setPullBack((prev) => prev ? { ...prev, busy: true, error: "" } : prev);
          const r = await settleSave(() => onPullBackHandover({ handoverId: h.id, reason: pullBack.reason.trim() }), "Could not pull back.");
          if (r && r.success === false) { setPullBack((prev) => prev ? { ...prev, busy: false, error: r.error || "Could not pull back." } : prev); return; }
          setPullBack(null);
          showToast(`${h.bomKey}${h.serialNo ? ` · S/N ${h.serialNo}` : ""} pulled back`, `Stays in ${h.fromDepartment} · hand-over to ${h.toDepartment} cancelled`);
        };
        return (
          <div className="modal-backdrop fixed inset-0 z-[72] flex items-center justify-center p-4"
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
               onClick={(e) => e.target === e.currentTarget && !pullBack.busy && setPullBack(null)}>
            <FocusDialog aria-label="Pull back" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
              <h3 className="text-base font-black text-slate-800 mb-1">Pull back from {h.toDepartment}</h3>
              <p className="text-[11px] text-slate-500 mb-3">{h.bomKey}{h.serialNo ? ` · S/N ${h.serialNo}` : ""} · sent by {h.fromDepartment}</p>
              <p className="text-[11px] text-slate-600 mb-3">The hand-over to {h.toDepartment} is cancelled and the machine stays with {h.fromDepartment}, which can finish and transfer it again. The cancelled hand-over and your reason stay in the history.</p>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Reason <span className="text-red-500">*</span></label>
              <textarea rows={2} value={pullBack.reason} disabled={pullBack.busy} autoFocus
                        onChange={(e) => setPullBack((prev) => prev ? { ...prev, reason: e.target.value, error: "" } : prev)}
                        placeholder="e.g. sent to the wrong department; work not finished"
                        className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                        style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              {pullBack.error && <div className="mt-3 text-[11px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#dc2626" }}>{pullBack.error}</div>}
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setPullBack(null)} disabled={pullBack.busy} className="flex-1 h-11 rounded-lg text-[13px] font-bold text-slate-600 border transition-all disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.12)" }}>Cancel</button>
                <button type="button" onClick={submit} disabled={pullBack.busy} className="flex-[2] min-h-[48px] rounded-xl text-[14px] font-black text-white transition-all disabled:opacity-50" style={{ background: "#dc2626", color: "#ffffff" }}>
                  {pullBack.busy ? "Pulling back…" : "↩ Pull back machine"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
}

export function RackSendUndoSheet({ rackSendAsk, setRackSendAsk }) {
        const yes = async () => {
          if (rackSendAsk.busy) return;
          setRackSendAsk((prev) => prev ? { ...prev, busy: true } : prev);
          try { await rackSendAsk.run(); } finally { setRackSendAsk(null); }
        };
        // zIndex inline: .modal-backdrop is z 50 in index.css, and this must
        // sit above the rack panel (z 65) it can be opened from.
        return (
          <div className="modal-backdrop fixed inset-0 z-[75] flex items-end sm:items-center justify-center p-3 sm:p-4" data-rack-send-ask
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)", zIndex: 75 }}
               onClick={(e) => e.target === e.currentTarget && !rackSendAsk.busy && setRackSendAsk(null)}>
            <FocusDialog role="dialog" aria-modal="true" aria-label="Confirm send" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(21,128,61,0.45)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
              <h3 className="text-[17px] font-black" style={{ color: "var(--text-strong)" }}>Send {rackSendAsk.name} to {rackSendAsk.to}?</h3>
              <p className="text-[15px] font-semibold mt-1" style={{ color: "var(--text-strong)" }}>Are you sure?</p>
              <p className="text-[12.5px] mt-1" style={{ color: "var(--text-dim)" }}>The rack becomes empty.</p>
              <div className="flex gap-2 mt-4">
                <button type="button" data-rack-send-no onClick={() => setRackSendAsk(null)} disabled={rackSendAsk.busy}
                        className="flex-1 min-h-[48px] rounded-xl text-[15px] font-bold border transition-all active:scale-[0.97] disabled:opacity-40"
                        style={{ borderColor: "rgba(17,24,39,0.15)", color: "#334155" }}>Keep here</button>
                <button data-needs-net type="button" data-rack-send-yes onClick={yes} disabled={rackSendAsk.busy}
                        className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black text-white transition-all active:scale-[0.97] disabled:opacity-80"
                        style={{ background: "#15803d" }}>
                  {rackSendAsk.busy ? "⏳ Please wait…" : `Send to ${rackSendAsk.to}`}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
}

export function SenderUndoSheet({ onPullBackHandover, setUndoAsk, showToast, undoAsk }) {
        const h = undoAsk.handover;
        const name = `${h.bomKey || "Machine"}${h.serialNo ? ` · ${h.serialNo}` : ""}`;
        const yes = async () => {
          if (undoAsk.busy) return;
          setUndoAsk((prev) => prev ? { ...prev, busy: true } : prev);
          const r = await settleSave(() => onPullBackHandover({ handoverId: h.id, bySender: true }), "Could not take it back.");
          setUndoAsk(null);
          if (r && r.success === false) { showToast("Cannot undo", r.error || "Could not take it back.", "urgent"); return; }
          showToast("Taken back", `${name} is back in ${h.fromDepartment}`);
        };
        return (
          <div className="modal-backdrop fixed inset-0 z-[72] flex items-end sm:items-center justify-center p-3 sm:p-4" data-sender-undo-ask
               style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
               onClick={(e) => e.target === e.currentTarget && !undoAsk.busy && setUndoAsk(null)}>
            <FocusDialog aria-label="Confirm take back" className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-raised)", border: "1px solid rgba(245,158,11,0.5)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
              <h3 className="text-[17px] font-black" style={{ color: "var(--text-strong)" }}>Take {name} back from {h.toDepartment}?</h3>
              <p className="text-[15px] font-semibold mt-1" style={{ color: "var(--text-strong)" }}>Are you sure?</p>
              <div className="flex gap-2 mt-4">
                <button type="button" onClick={() => setUndoAsk(null)} disabled={undoAsk.busy}
                        className="flex-1 min-h-[48px] rounded-xl text-[15px] font-bold border transition-all active:scale-[0.97] disabled:opacity-40"
                        style={{ borderColor: "rgba(17,24,39,0.15)", color: "#334155" }}>Cancel</button>
                <button data-needs-net type="button" data-sender-undo-yes onClick={yes} disabled={undoAsk.busy}
                        className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black transition-all active:scale-[0.97] disabled:opacity-80"
                        style={{ background: "#f59e0b", color: "#1f1300" }}>
                  {undoAsk.busy ? "⏳ Please wait…" : "Take back"}
                </button>
              </div>
            </FocusDialog>
          </div>
        );
}
