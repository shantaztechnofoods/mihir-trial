// src/modules/machine-tracker/RaiseIssueModal.jsx — the Machine Tracker "Report an issue" modal (Phase 1):
// raises a pending item against the department that must come and fix it. Moved out of MachinePage.jsx
// unchanged (pure move, 2026-12-17, chaukidar 16 size cap): same JSX, classes, data attributes, text and
// handlers. MachinePage passes its own state and handlers under the same names. No store call lives here;
// onRaisePendingItem is the App.jsx handler, as before.
import React from "react";
import { DEPARTMENT_SEQUENCE } from "../../utils/handoverLogic.js";
import { cleanPendingJobs } from "../pending-jobs/index.js";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { VoiceNoteRecorder } from "../../shared/voice/VoiceNote.jsx";
import { ModalX } from "./parts.jsx";
import { ReasonChips } from "./ReasonChips.jsx";   // 2026-12-18 (owner 11:04): quick reason chips

export function RaiseIssueModal({ raiseModal, setRaiseModal, raiseText, setRaiseText, raiseDept, setRaiseDept, raiseBusy, setRaiseBusy, raiseErr, setRaiseErr, raisePart, setRaisePart, inventoryFlat, onRaisePendingItem, showToast }) {
        const m = raiseModal.machine;
        const here = m.currentDepartment || m.stage;
        // Any production department except the one reporting — you do not call
        // yourself. "BOM Issued" and "Ready" are not departments that do work.
        const deptChoices = DEPARTMENT_SEQUENCE.filter(
          (d) => d !== "BOM Issued" && d !== "Ready" && d !== here
        );
        const submit = async () => {
          const desc = raiseText.trim();
          if (!desc)      { setRaiseErr("Describe the issue."); return; }
          if (!raiseDept) { setRaiseErr("Choose the department that must fix it."); return; }
          setRaiseBusy(true); setRaiseErr("");
          const part = cleanPendingJobs([{ ...raisePart, description: desc }])[0] || {};
          const r = await onRaisePendingItem({
            machineId: m.id, description: desc,
            assignedDepartment: raiseDept, raisedInDepartment: here,
            itemCode: part.itemCode || "", itemName: part.itemName || "", qty: part.qty ?? null, reason: part.reason || "",
          });
          setRaiseBusy(false);
          if (r && r.success === false) { setRaiseErr(r.error || "Could not save the issue."); return; }
          setRaiseModal(null);
          showToast(`${m.bomKey}${m.serialNo ? ` — ${m.serialNo}` : ""}`, `${raiseDept} called · issue is tracked in Pending Jobs`, "urgent");
        };
        return (
        <div className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4"
             style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
             onClick={(e) => { if (e.target === e.currentTarget && !raiseBusy) { setRaiseModal(null); } }}>
          <FocusDialog aria-labelledby="mt-raise-title" className="relative w-full max-w-lg rounded-2xl p-6"
               style={{ background: "var(--surface-raised)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
            <ModalX disabled={raiseBusy} onClose={() => { setRaiseModal(null); }} />
            <h3 id="mt-raise-title" className="text-base font-black text-slate-800 mb-1">Report an issue</h3>
            <p className="text-[11px] text-slate-500 mb-4">
              {m.bomKey}{m.serialNo ? ` · S/N ${m.serialNo}` : ""} · in {here}
            </p>

            <label htmlFor="raise-desc" className="block text-[11px] font-bold text-slate-600 mb-1.5">
              What is wrong
            </label>
            <ReasonChips kind="issue" label="What is wrong" value={raiseText} disabled={raiseBusy} setText={(fn) => { setRaiseText(fn); setRaiseErr(""); }} />
            {(() => {
              const issueBox = (
                <textarea id="raise-desc" rows={3} value={raiseText} disabled={raiseBusy}
                          onChange={(e) => setRaiseText(e.target.value)}
                          placeholder="e.g. noise coming from the gearbox"
                          className="w-full rounded-lg px-3 py-2.5 pr-12 text-[13px] text-slate-800 outline-none resize-y"
                          style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              );
              // 2026-11-04 — the same small 🎤 as every other box: writes text only.
              return <VoiceNoteRecorder place="Report Issue" setText={setRaiseText} disabled={raiseBusy}>{issueBox}</VoiceNoteRecorder>;
            })()}

            {/* 2026-10-30 — optional missing part, so the job is traceable. */}
            <div className="block text-[11px] font-bold text-slate-600 mt-4 mb-1.5">Missing part (optional)</div>
            <div className="grid grid-cols-[1fr_72px] sm:grid-cols-[150px_72px_1fr] gap-1.5">
              {inventoryFlat.length > 0 && (
                <datalist id="raise-part-codes">
                  {inventoryFlat.slice(0, 2000).map((it) => <option key={it.code} value={it.code}>{it.name}</option>)}
                </datalist>
              )}
              <label className="block min-w-0"><span className="block text-[10.5px] font-bold text-slate-600 mb-0.5">Part code</span>
              <input value={raisePart.itemCode} disabled={raiseBusy} list={inventoryFlat.length ? "raise-part-codes" : undefined}
                     onChange={(e) => { const code = e.target.value; const hit = inventoryFlat.find((it) => it.code.toLowerCase() === code.trim().toLowerCase()); setRaisePart((p) => ({ ...p, itemCode: code, itemName: hit ? hit.name : p.itemName })); }}
                     placeholder="Part / item code" className="min-w-0 w-full rounded-lg px-2.5 py-2 text-[12px] text-slate-800 outline-none"
                     style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              </label>
              <label className="block min-w-0"><span className="block text-[10.5px] font-bold text-slate-600 mb-0.5">Quantity</span>
              <input type="number" min="0" step="any" value={raisePart.qty} disabled={raiseBusy}
                     onChange={(e) => setRaisePart((p) => ({ ...p, qty: e.target.value }))}
                     placeholder="Qty" className="min-w-0 w-full rounded-lg px-2.5 py-2 text-[12px] text-slate-800 outline-none text-right"
                     style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              </label>
              <label className="block min-w-0 col-span-2 sm:col-span-1"><span className="block text-[10.5px] font-bold text-slate-600 mb-0.5">Reason</span>
              <input value={raisePart.reason} disabled={raiseBusy}
                     onChange={(e) => setRaisePart((p) => ({ ...p, reason: e.target.value }))}
                     placeholder="Reason — e.g. not in store, on order"
                     className="col-span-2 sm:col-span-1 min-w-0 w-full rounded-lg px-2.5 py-2 text-[12px] text-slate-800 outline-none"
                     style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)" }} />
              </label>
            </div>
            {raisePart.itemName && <div className="text-[10px] text-slate-500 mt-1">{raisePart.itemName}</div>}

            <label htmlFor="raise-dept" className="block text-[11px] font-bold text-slate-600 mt-4 mb-1.5">
              Which department must fix it
            </label>
            <select id="raise-dept" value={raiseDept} disabled={raiseBusy}
                    onChange={(e) => setRaiseDept(e.target.value)}
                    className="w-full rounded-lg px-3 h-11 text-[13px] text-slate-800 outline-none"
                    style={{ background: "var(--surface-elevated)", border: "2px solid rgba(239,68,68,0.45)" }}>
              <option value="">— choose —</option>
              {deptChoices.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>

            <p className="text-[11px] text-slate-500 mt-3">
              Tracked until fixed — it never blocks Finish &amp; Transfer, except Trial → Ready (Ready needs every job closed).
            </p>

            {raiseErr && (
              <div className="mt-3 text-[11px] font-bold px-3 py-2 rounded-lg"
                   style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#dc2626" }}>
                {raiseErr}
              </div>
            )}

            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => { setRaiseModal(null); }} disabled={raiseBusy}
                      className="mt-cancel flex-1 h-11 rounded-lg text-[13px] font-bold text-slate-600 border transition-all disabled:opacity-40"
                      style={{ borderColor: "rgba(17,24,39,0.12)" }}>
                Cancel
              </button>
              <button type="button" onClick={submit} disabled={raiseBusy} data-raise-send
                      className="flex-[2] min-h-[48px] rounded-xl text-[14px] font-black text-slate-900 transition-all disabled:opacity-50"
                      style={{ background: "#2E50D6", color: "#ffffff" }}>
                {raiseBusy ? "Sending…" : (raiseDept ? `Call ${raiseDept}` : "Send")}
              </button>
            </div>
          </FocusDialog>
        </div>
        );
}
