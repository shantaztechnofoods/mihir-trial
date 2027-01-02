// src/modules/machine-tracker/DispatchControls.jsx — 2026-12-18 (owner 11:18 IST, item 11): Dispatch after Ready.
// DispatchButton  — "Dispatch" on a Ready machine card: dispatchLazy.jsx (light; the sheet loads on demand); the
//                   Ready-to-dispatch rows here use the same button look (ReadyRowButton) and the same sheet (openSheet).
// DispatchPanel   — "Ready to dispatch" (only on the staff board, for a login with the permission — the Production
//                   Head) and the "Dispatched" section (collapsed by default, search by customer / serial / vehicle /
//                   gate pass), with Print gate pass, Photo and Undo dispatch (Admin / Super Admin, reason required).
// Loaded on demand through dispatchLazy.jsx (MachinePage renders it with one line); the writes are handleDispatchMachine / handleUndoDispatch
// (dispatchHandlers.js). api = { onDispatch, onUndo, canDo, currentUser, company } from App (null: render nothing).
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { rptFmtD } from "../../shared/printFormat.js";
import { fetchDispatchPhoto } from "../../stores/dispatchStore.js";
import { canBeDispatched, canDispatch, canUndoDispatch, dispatchedMachines, dispatchSearchHit } from "./dispatch.js";
import { openGatePass } from "./gatePassPrint.js";
import { rptCompany } from "../reports/index.js";

const BTN = "min-h-[44px] px-3.5 rounded-xl text-[13px] font-black border transition-all disabled:opacity-50 inline-flex items-center gap-1.5";
const PLAIN = { background: "var(--surface-card, #fff)", border: "1px solid var(--border-rim, rgba(17,24,39,0.16))", color: "var(--text-strong, #0f172a)" };

function UndoDialog({ machine, api, ui, onClose }) {
  const { toast, failText } = ui;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const d = machine.dispatch || {};
  const submit = async () => {
    if (busy) return;
    if (reason.trim().length < 3) { setError("Write the reason for undoing this dispatch."); return; }
    setBusy(true);
    try {
      const r = await api.onUndo({ machineId: machine.id, reason: reason.trim() });
      if (!r || r.success === false) { setError(failText(r)); return; }
      toast.success("Dispatch undone", { description: `${machine.bomKey}${machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} is back in Ready · ${d.gatePassNo} cancelled` });
      onClose();
    } finally { setBusy(false); }
  };
  return createPortal(
    <div className="modal-backdrop fixed inset-0 z-[82] flex items-end sm:items-center justify-center sm:p-4" style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
         onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <FocusDialog aria-label="Undo dispatch" className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5"
                   style={{ background: "var(--surface-raised, #fff)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="absolute top-3 right-3 w-11 h-11 rounded-xl text-slate-500 hover:bg-slate-100 text-xl font-black">×</button>
        <h3 className="text-[17px] font-black text-slate-800 mb-1 pr-12">Undo dispatch</h3>
        <p className="text-[13px] text-slate-500 mb-3">{machine.bomKey}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} · {d.gatePassNo} · {d.vehicleNo}</p>
        <p className="text-[13px] text-slate-600 mb-3">The machine goes back to Ready. Gate pass {d.gatePassNo} is cancelled and its number is not used again. The dispatch and your reason stay in the history.</p>
        <label className="block text-[13px] font-bold text-slate-700 mb-1" htmlFor="dsp-undo-reason">Reason <span className="text-red-600">*</span></label>
        <textarea id="dsp-undo-reason" data-dispatch-undo-reason rows={2} value={reason} disabled={busy} autoFocus onChange={(e) => { setReason(e.target.value); setError(""); }}
                  placeholder="e.g. wrong machine loaded; truck did not leave"
                  className={`w-full rounded-xl px-3 py-2.5 text-[15px] text-slate-800 outline-none${error ? " field-bad" : ""}`} style={{ background: "var(--surface-elevated, #fff)", border: "1px solid rgba(17,24,39,0.16)" }} />
        {error && <div className="mt-3 text-[13px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#b91c1c" }}>{error}</div>}
        <div className="flex gap-2 mt-4">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 min-h-[48px] rounded-xl text-[14px] font-bold text-slate-700 border disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.16)" }}>Cancel</button>
          <button type="button" data-dispatch-undo-confirm onClick={submit} disabled={busy} className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black text-white disabled:opacity-50" style={{ background: "#dc2626" }}>
            {busy ? "Please wait…" : "↩ Undo dispatch"}
          </button>
        </div>
      </FocusDialog>
    </div>,
    document.body
  );
}

function PhotoViewer({ url, title, onClose }) {
  return createPortal(
    <div className="modal-backdrop fixed inset-0 z-[82] flex items-center justify-center p-4" style={{ background: "rgba(17,24,39,0.7)" }} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <FocusDialog aria-label="Dispatch photo" className="relative max-w-3xl w-full rounded-2xl p-3" style={{ background: "#fff" }}>
        <button type="button" aria-label="Close" onClick={onClose} className="absolute top-3 right-3 w-11 h-11 rounded-xl bg-white/90 text-slate-600 text-xl font-black">×</button>
        <div className="text-[14px] font-bold text-slate-700 mb-2 pr-12">{title}</div>
        <img alt="Machine at dispatch" src={url} className="w-full max-h-[75dvh] object-contain rounded-lg" />
      </FocusDialog>
    </div>,
    document.body
  );
}

function ReadyRowButton({ machine, openSheet }) {
  return (
    <button type="button" data-needs-net data-dispatch-btn={machine.id} onClick={() => openSheet(machine)} className={BTN}
            style={{ background: "#15803d", border: "1px solid #15803d", color: "#ffffff" }}
            title="Send this Ready machine out: vehicle, date, photo, signature — prints a gate pass">
      <span aria-hidden="true">🚚</span>Dispatch
    </button>
  );
}

function DispatchedRow({ machine, api, ui }) {
  const { toast } = ui;
  const d = machine.dispatch;
  const [undo, setUndo] = useState(false);
  const [photo, setPhoto] = useState(null);
  const print = () => { if (!openGatePass({ machine, record: d, company: rptCompany(api.settings || {}) })) toast.error("Pop-up blocked", { description: "Allow pop-ups for this site to print the gate pass." }); };
  const showPhoto = async () => { const url = await fetchDispatchPhoto(d.id); if (url) setPhoto(url); else toast.error("Photo not found", { description: "Check your internet and try again." }); };
  return (
    <li data-dispatched-row={machine.id} className="rounded-2xl border p-3.5 flex flex-col gap-2.5" style={{ background: "var(--surface-card, #fff)", borderColor: "rgba(17,24,39,0.10)" }}>
      <div className="flex items-start gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-black text-slate-800 truncate">{machine.bomKey}{machine.serialNo ? ` · ${machine.serialNo}` : ""}</div>
          <div className="text-[13px] text-slate-600 truncate">{d.customer || "—"}{d.address ? ` · ${d.address}` : ""}</div>
        </div>
        <span className="text-[12px] font-black px-2.5 py-1 rounded-full shrink-0" style={{ background: "rgba(15,23,42,0.06)", color: "#0f172a", border: "1px solid rgba(15,23,42,0.18)" }}>🚚 Dispatched</span>
      </div>
      <div className="text-[13px] text-slate-700 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
        <span><b>{d.gatePassNo}</b></span><span>Vehicle <b>{d.vehicleNo}</b></span><span>{rptFmtD(d.dispatchDate)}</span><span>By {d.dispatchedByName || "—"}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-gate-pass-reprint={machine.id} onClick={print} className={BTN} style={PLAIN}><span aria-hidden="true">🖨</span>Print gate pass</button>
        {d.hasPhoto && <button type="button" data-dispatch-photo-view={machine.id} onClick={showPhoto} className={BTN} style={PLAIN}><span aria-hidden="true">📷</span>Photo</button>}
        {api.onUndo && canUndoDispatch(api.currentUser) && (
          <button type="button" data-needs-net data-dispatch-undo={machine.id} onClick={() => setUndo(true)} className={BTN}
                  style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.4)", color: "#b91c1c" }}>↩ Undo dispatch</button>
        )}
      </div>
      {undo && <UndoDialog machine={machine} api={api} ui={ui} onClose={() => setUndo(false)} />}
      {photo && <PhotoViewer url={photo} title={`${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""} · ${d.gatePassNo}`} onClose={() => setPhoto(null)} />}
    </li>
  );
}

/**
 * Ready to dispatch (staff board only, for a login with the permission) + Dispatched (collapsed, searchable).
 * staff: true on the staff board. Admin board: only the Dispatched section (Ready cards carry DispatchButton).
 */
export function DispatchPanel({ machineLog, api, ui, openSheet, staff = false }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  // 2027-01-01 18:41 / 18:54 (owner: "dispatch hue machine kaha show honge" · "dispatched k button ki placement upar rakhho"): the top
  // "Dispatched (N)" button and the desk's "Open the full Dispatched list" open this section (event from MtDesk / MtNavSummary).
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("mt-open-dispatched", onOpen);
    return () => window.removeEventListener("mt-open-dispatched", onOpen);
  }, []);
  if (!api || !api.onDispatch) return null;
  const allowed = canDispatch(api.canDo) || canUndoDispatch(api.currentUser);
  if (!allowed) return null;
  const ready = staff && canDispatch(api.canDo) ? (machineLog || []).filter((m) => canBeDispatched(m) && m.stage !== "BOM Issued") : [];
  const sent = dispatchedMachines(machineLog);
  const shown = sent.filter((m) => dispatchSearchHit(m, q));
  return (
    <section data-dispatch-panel className="mt-5 flex flex-col gap-4">
      {staff && canDispatch(api.canDo) && (
        <div data-ready-to-dispatch className="rounded-2xl border p-4" style={{ background: "var(--surface-raised, #fff)", borderColor: "rgba(21,128,61,0.30)" }}>
          <h3 className="text-[16px] font-black text-slate-800 mb-2">Ready to dispatch <span className="tabular-nums text-emerald-700">({ready.length})</span></h3>
          {ready.length === 0
            ? <p className="text-[13px] text-slate-500">No Ready machine is waiting to go out.</p>
            : (
              <ul className="flex flex-col gap-2">
                {ready.map((m) => (
                  <li key={m.id} data-ready-dispatch-row={m.id} className="flex items-center gap-3 rounded-xl border px-3 py-2" style={{ borderColor: "rgba(17,24,39,0.10)" }}>
                    {/* 2027-01-02 (owner 13:32): the machine name opens the "Ready to dispatch" sheet (what this is + key facts + Dispatch / View report; hosted by dispatchLazy.jsx) */}
                    <button type="button" data-ready-info-open={m.id} onClick={() => openSheet(m, true)} className="min-w-0 flex-1 min-h-[44px] text-left rounded-lg">
                      <div className="text-[15px] font-black text-slate-800 truncate">{m.bomKey}{m.serialNo ? ` · ${m.serialNo}` : ""}</div>
                      <div className="text-[13px] text-slate-500 truncate">{m.bomLabel || ""}{m.completedDate ? ` · Ready ${rptFmtD(m.completedDate)}` : ""}<span className="text-emerald-700 font-bold"> · Details ›</span></div>
                    </button>
                    <ReadyRowButton machine={m} openSheet={openSheet} />
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
      <div data-dispatched-section className="rounded-2xl border" style={{ background: "var(--surface-raised, #fff)", borderColor: "rgba(17,24,39,0.12)" }}>
        <button type="button" data-dispatched-toggle aria-expanded={open} onClick={() => setOpen((v) => !v)}
                className="w-full min-h-[52px] px-4 flex items-center gap-2 text-left">
          <span className="text-[16px] font-black text-slate-800 flex-1">🚚 Dispatched <span className="tabular-nums text-slate-500">({sent.length})</span></span>
          <span className="text-[13px] font-bold text-slate-500">{open ? "Hide" : "Show"}</span>
        </button>
        {open && (
          <div className="px-4 pb-4">
            <label className="sr-only" htmlFor="dsp-search">Search dispatched machines</label>
            <input id="dsp-search" data-dispatched-search type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, serial, vehicle or gate pass"
                   className="w-full min-h-[44px] rounded-xl px-3 text-[15px] outline-none border bg-white mb-3" style={{ borderColor: "rgba(17,24,39,0.16)" }} />
            {shown.length === 0
              ? <p data-dispatched-empty className="text-[13px] text-slate-500">{sent.length ? "No dispatched machine matches this search." : "No machine has been dispatched yet."}</p>
              : <ul className="flex flex-col gap-2.5">{shown.map((m) => <DispatchedRow key={m.id} machine={m} api={api} ui={ui} />)}</ul>}
          </div>
        )}
      </div>
    </section>
  );
}

