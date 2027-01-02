// src/modules/machine-tracker/ReadyInfoSheet.jsx — 2027-01-02 (owner 13:32): the self-explanatory sheet that opens when a
// Ready machine (e.g. TR15) is tapped in "Ready to dispatch". Title, one line saying what this screen is, the key facts
// (readyInfoFacts.js) and ONE obvious primary action "Dispatch" (only for a login allowed to dispatch — the caller
// decides, same gate as the row's Dispatch) plus "View report" (the machine report when the Report Master lets this role open
// it; otherwise "View trial certificate" when the machine has one — no permission is widened). Dispatch opens the EXISTING Dispatch sheet (same handler);
// nothing is written here. Same sheet style as the other Machine Tracker pop-ups (FocusDialog, bottom sheet on a phone,
// 44 px close, ≥ 48 px actions). Its own lazy chunk, hosted by dispatchLazy.jsx (same host as the Dispatch sheet).
import React from "react";
import { createPortal } from "react-dom";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { readyInfoFacts } from "./readyInfoFacts.js";
import { canBeDispatched, canDispatch } from "./dispatch.js";

// The wiring (kept out of the DispatchControls chunk): Dispatch only with the SAME gate as the row's Dispatch (machines.dispatch +
// still dispatchable) and it opens the existing Dispatch sheet; View report only when the Report Master lets this role open it
// (MachinePage passes onReport = null otherwise), else View trial certificate when the machine has one.
export function ReadyInfoSheet({ machine, machineLog = [], api = null, openSheet = null, onReport = null, onCertificate = null, onClose }) {
  const then = (fn) => () => { onClose(); fn(machine); };
  const onDispatch = api && canDispatch(api.canDo) && canBeDispatched(machine) && openSheet ? then(openSheet) : null;
  const report = onReport ? then(onReport) : onCertificate && machine.trialCertificate ? then(onCertificate) : null;
  return <ReadyInfoView machine={machine} machineLog={machineLog} onDispatch={onDispatch} onReport={report} reportLabel={onReport ? "View report" : "View trial certificate"} onClose={onClose} />;
}

function ReadyInfoView({ machine, machineLog = [], onDispatch = null, onReport = null, reportLabel = "View report", onClose }) {
  const f = readyInfoFacts(machine, machineLog);
  return createPortal(
    <div data-ready-info-sheet={machine.id} className="modal-backdrop fixed inset-0 z-[81] flex items-end sm:items-center justify-center sm:p-4"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
         onClick={(e) => e.target === e.currentTarget && onClose()}>
      <FocusDialog aria-labelledby="mt-ready-info-title" className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl flex flex-col"
                   style={{ maxHeight: "92dvh", background: "var(--surface-raised, #fff)", border: "1px solid rgba(21,128,61,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
        <div className="flex items-start gap-3 px-5 pt-4 pb-3 border-b" style={{ borderColor: "rgba(17,24,39,0.08)" }}>
          <div className="min-w-0 flex-1">
            <h3 id="mt-ready-info-title" data-ready-info-title className="text-[18px] font-black text-slate-800">{f.title}</h3>
            <p className="text-[15px] font-black text-emerald-800 truncate" data-ready-info-machine>{f.machine}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="w-11 h-11 shrink-0 rounded-xl text-slate-500 hover:bg-slate-100 text-xl font-black">×</button>
        </div>
        <div className="px-5 py-4 overflow-y-auto min-h-0 flex-1 flex flex-col gap-3" style={{ overscrollBehavior: "contain" }}>
          <p data-ready-info-explain className="text-[14px] font-bold rounded-xl px-3 py-2.5"
             style={{ background: "rgba(21,128,61,0.08)", border: "1px solid rgba(21,128,61,0.30)", color: "#14532d" }}>
            <span aria-hidden="true">✓ </span>{f.explain}
          </p>
          <dl className="flex flex-col divide-y rounded-xl border" style={{ borderColor: "rgba(17,24,39,0.10)" }}>
            {f.rows.map((r) => (
              <div key={r.key} data-ready-info-row={r.key} className="flex gap-3 px-3 py-2.5 text-[14px]" style={{ borderColor: "rgba(17,24,39,0.08)" }}>
                <dt className="w-[110px] shrink-0 font-bold text-slate-500">{r.label}</dt>
                <dd className="min-w-0 flex-1 font-bold text-slate-800 break-words">{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="px-5 pt-3 flex flex-col gap-2 border-t" style={{ borderColor: "rgba(17,24,39,0.08)" }}>
          {onDispatch && (
            <button type="button" data-needs-net data-ready-info-dispatch={machine.id} onClick={onDispatch}
                    className="w-full min-h-[52px] rounded-xl text-[16px] font-black text-white inline-flex items-center justify-center gap-2"
                    style={{ background: "#15803d" }} title="Send this Ready machine out: vehicle, date, photo, signature — prints a gate pass">
              <span aria-hidden="true">🚚</span>Dispatch
            </button>
          )}
          <div className="flex gap-2">
            {onReport && (
              <button type="button" data-ready-info-report={machine.id} onClick={onReport}
                      className="flex-1 min-h-[48px] rounded-xl text-[14px] font-black border" style={{ borderColor: "rgba(17,24,39,0.16)", color: "#0f172a", background: "var(--surface-card, #fff)" }}>
                {reportLabel}
              </button>
            )}
            <button type="button" data-ready-info-close onClick={onClose}
                    className="flex-1 min-h-[48px] rounded-xl text-[14px] font-bold text-slate-700 border" style={{ borderColor: "rgba(17,24,39,0.16)" }}>Close</button>
          </div>
        </div>
      </FocusDialog>
    </div>,
    document.body
  );
}
