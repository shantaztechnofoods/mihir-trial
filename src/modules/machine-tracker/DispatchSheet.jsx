// src/modules/machine-tracker/DispatchSheet.jsx — 2026-12-18 (owner 11:18 IST, item 11): the Dispatch sheet.
// Same sheet style as the other Machine Tracker pop-ups (FocusDialog, bottom sheet on a phone, 44 px close, sticky
// action row). A mistake: only that box turns red, shakes and scrolls into view (flagField, owner rule). After a
// successful confirm the sheet shows the gate pass number with "Print gate pass" (a user tap, so no pop-up block).
import React, { useState } from "react";
import { createPortal } from "react-dom";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { SignaturePad } from "../../shared/ui/SignaturePad.jsx";
import { svgDataUri } from "../../shared/format.js";
import { localIsoDate } from "../../stores/localDate.js";
import { shrinkImageFile } from "../../utils/imageResize.js";
import { flagField } from "../pending-jobs/index.js";
import { VEHICLE_HINT, DISPATCH_PHOTO_MAX_EDGE, DISPATCH_PHOTO_MAX_CHARS, dispatchPrefill, validateDispatch, typingVehicle } from "./dispatch.js";
import { openGatePass } from "./gatePassPrint.js";
import { rptCompany } from "../reports/index.js";

const INP = "w-full min-h-[44px] rounded-xl px-3 text-[15px] text-slate-900 outline-none border bg-white focus:ring-2 focus:ring-emerald-200";
const INP_STYLE = { borderColor: "rgba(17,24,39,0.16)" };
const LBL = "block text-[13px] font-bold text-slate-700 mb-1";

const readDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });

function Field({ name, label, required = false, hint = "", children }) {
  return (
    <div data-dispatch-field={name} className="rounded-xl">
      <label className={LBL} htmlFor={`dsp-${name}`}>{label}{required && <span className="text-red-600"> *</span>}</label>
      {children}
      {hint && <div className="text-[12px] text-slate-500 mt-1">{hint}</div>}
    </div>
  );
}

export function DispatchSheet({ machine, api, ui, onClose }) {
  const { failText } = ui;
  const today = localIsoDate();
  const [f, setF] = useState(() => dispatchPrefill(machine, today));
  const [photo, setPhoto] = useState(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);   // the saved record
  const set = (k) => (e) => { const v = e && e.target ? e.target.value : e; setF((p) => ({ ...p, [k]: v })); setError(""); };
  const customerRequired = !f.customerKnown;

  const pickPhoto = async (e) => {
    const file = e.target.files && e.target.files[0]; e.target.value = "";
    if (!file) return;
    setPhotoBusy(true); setError("");
    try {
      const small = await shrinkImageFile(file, { maxEdge: DISPATCH_PHOTO_MAX_EDGE, quality: 0.72 });
      const url = await readDataUrl(small);
      if (!/^data:image\//.test(url) || url.length > DISPATCH_PHOTO_MAX_CHARS) { setError("This photo is too large. Take the photo again."); flagField("[data-dispatch-field='photo']"); return; }
      setPhoto(url);
    } catch { setError("Could not read the photo. Try again."); } finally { setPhotoBusy(false); }
  };

  const confirm = async () => {
    if (busy) return;
    const v = validateDispatch(f, { todayIso: today, customerRequired });
    if (!v.ok) { flagField(`[data-dispatch-field='${v.first}']`); return; }
    setBusy(true); setError("");
    try {
      const r = await api.onDispatch({ machineId: machine.id, form: f, photo, customerRequired });
      if (!r || r.success === false) { if (r && r.field) flagField(`[data-dispatch-field='${r.field}']`); setError(failText(r)); return; }
      setDone(r.record);
    } finally { setBusy(false); }
  };
  const print = () => { if (!openGatePass({ machine, record: done, company: rptCompany(api.settings || {}), members: null })) setError("Pop-up blocked. Allow pop-ups for this site to print the gate pass."); };

  return createPortal(
    <div data-dispatch-sheet={machine.id} className="modal-backdrop fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
         onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <FocusDialog aria-labelledby="mt-dispatch-title" className="relative w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl flex flex-col"
                   style={{ maxHeight: "92dvh", background: "var(--surface-raised, #fff)", border: "1px solid rgba(21,128,61,0.35)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)" }}>
        <div className="flex items-start gap-3 px-5 pt-4 pb-3 border-b" style={{ borderColor: "rgba(17,24,39,0.08)" }}>
          <div className="min-w-0 flex-1">
            <h3 id="mt-dispatch-title" className="text-[18px] font-black text-slate-800">{done ? "Machine dispatched" : "Dispatch machine"}</h3>
            <p className="text-[13px] text-slate-500 truncate">{machine.bomKey}{machine.bomLabel ? ` · ${machine.bomLabel}` : ""}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""}</p>
            {!done && <p data-dispatch-explain className="text-[13px] font-bold text-emerald-800 mt-0.5">This machine passed Trial and is in store. Fill in the details below to send it out — a gate pass is printed.</p>}{/* 2027-01-02 (owner 13:32): say what this sheet is */}
          </div>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="w-11 h-11 shrink-0 rounded-xl text-slate-500 hover:bg-slate-100 text-xl font-black">×</button>
        </div>

        {done ? (
          <div className="px-5 py-5" data-dispatch-done={done.gatePassNo}>
            <div className="rounded-2xl p-4 text-center" style={{ background: "rgba(21,128,61,0.08)", border: "1px solid rgba(21,128,61,0.35)" }}>
              <div className="text-[13px] font-bold text-emerald-800">Gate pass</div>
              <div className="text-[24px] font-black text-emerald-900 tabular-nums" style={{ fontFamily: "ui-monospace, Menlo, Consolas, monospace" }}>{done.gatePassNo}</div>
              <div className="text-[13px] text-emerald-900 mt-1">Vehicle {done.vehicleNo} · {done.customer || "—"}</div>
            </div>
            {error && <div className="mt-3 text-[13px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#b91c1c" }}>{error}</div>}
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={onClose} className="flex-1 min-h-[48px] rounded-xl text-[14px] font-bold text-slate-700 border" style={{ borderColor: "rgba(17,24,39,0.16)" }}>Done</button>
              <button type="button" data-gate-pass-print={done.gatePassNo} onClick={print} className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black text-white" style={{ background: "#15803d" }}>Print gate pass</button>
            </div>
          </div>
        ) : (
          <>
            <div className="px-5 py-4 overflow-y-auto min-h-0 flex-1 flex flex-col gap-3.5" style={{ overscrollBehavior: "contain" }}>
              <Field name="customer" label="Customer" required={customerRequired}>
                {f.customerKnown
                  ? <div id="dsp-customer" data-dispatch-customer-ro className="min-h-[44px] rounded-xl px-3 flex items-center text-[15px] font-bold text-slate-800 bg-slate-50 border" style={INP_STYLE}>{f.customer}</div>
                  : <input id="dsp-customer" className={INP} style={INP_STYLE} value={f.customer} onChange={set("customer")} autoComplete="organization" placeholder="Customer name" />}
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Field name="dispatchDate" label="Dispatch date" required>
                  <input id="dsp-dispatchDate" type="date" className={INP} style={INP_STYLE} value={f.dispatchDate} max={today} onChange={set("dispatchDate")} />
                </Field>
                <Field name="vehicleNo" label="Vehicle number" required hint={VEHICLE_HINT}>
                  <input id="dsp-vehicleNo" className={`${INP} uppercase tracking-wide`} style={INP_STYLE} value={f.vehicleNo} autoCapitalize="characters" autoComplete="off" inputMode="text"
                         onChange={(e) => set("vehicleNo")(typingVehicle(e.target.value))} placeholder="GJ 05 AB 1234" />
                </Field>
                <Field name="driverName" label="Driver name">
                  <input id="dsp-driverName" className={INP} style={INP_STYLE} value={f.driverName} onChange={set("driverName")} autoComplete="off" />
                </Field>
                <Field name="driverPhone" label="Driver phone">
                  <input id="dsp-driverPhone" type="tel" inputMode="tel" className={INP} style={INP_STYLE} value={f.driverPhone} onChange={set("driverPhone")} placeholder="10-digit mobile" />
                </Field>
                <Field name="transporter" label="Transporter">
                  <input id="dsp-transporter" className={INP} style={INP_STYLE} value={f.transporter} onChange={set("transporter")} />
                </Field>
                <Field name="invoiceNo" label="Invoice / challan no.">
                  <input id="dsp-invoiceNo" className={INP} style={INP_STYLE} value={f.invoiceNo} onChange={set("invoiceNo")} />
                </Field>
              </div>
              <Field name="address" label="Delivery address">
                <textarea id="dsp-address" rows={2} className={`${INP} py-2`} style={INP_STYLE} value={f.address} onChange={set("address")} />
              </Field>
              <Field name="photo" label="Machine photo at dispatch">
                {photo ? (
                  <div className="flex items-center gap-3">
                    <img alt="Dispatch photo" src={photo} className="w-24 h-20 object-cover rounded-lg border" style={INP_STYLE} />
                    <button type="button" onClick={() => setPhoto(null)} className="min-h-[44px] px-3 text-[13px] font-bold text-slate-600 underline">Remove photo</button>
                  </div>
                ) : (
                  <label className="min-h-[48px] rounded-xl border border-dashed flex items-center justify-center gap-2 text-[14px] font-bold text-slate-700 cursor-pointer hover:bg-slate-50" style={{ borderColor: "rgba(17,24,39,0.25)" }}>
                    <span aria-hidden="true">📷</span>{photoBusy ? "Reading photo…" : "Take or add photo"}
                    <input id="dsp-photo" data-dispatch-photo type="file" accept="image/*" capture="environment" className="sr-only" disabled={photoBusy} onChange={pickPhoto} />
                  </label>
                )}
              </Field>
              <Field name="notes" label="Notes">
                <textarea id="dsp-notes" rows={2} className={`${INP} py-2`} style={INP_STYLE} value={f.notes} onChange={set("notes")} />
              </Field>
              <div data-dispatch-field="signature" className="rounded-xl px-3 py-3" style={{ background: "#fff", border: "1px solid rgba(14,23,38,0.12)" }}>
                <div className={LBL}>Sign here<span className="text-red-600"> *</span></div>
                {f.signatureSvg && !f.sigLive ? (
                  <div className="flex items-center gap-3">
                    <img alt="Signature" src={svgDataUri(f.signatureSvg)} style={{ maxHeight: 64, maxWidth: "70%" }} />
                    <button type="button" onClick={() => setF((p) => ({ ...p, signatureSvg: "", sigLive: false }))} className="min-h-[44px] px-3 text-[13px] font-bold text-slate-600 underline">Re-sign</button>
                  </div>
                ) : (
                  <SignaturePad onSave={(svg) => setF((p) => ({ ...p, signatureSvg: svg || "", sigLive: false }))} onInk={(svg) => setF((p) => ({ ...p, signatureSvg: svg || "", sigLive: !!svg }))} />
                )}
              </div>
              {error && <div data-dispatch-error className="text-[13px] font-bold px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.4)", color: "#b91c1c" }}>{error}</div>}
            </div>
            <div className="flex gap-2 px-5 pt-3 border-t" style={{ borderColor: "rgba(17,24,39,0.08)", paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
              <button type="button" onClick={onClose} disabled={busy} className="flex-1 min-h-[48px] rounded-xl text-[14px] font-bold text-slate-700 border disabled:opacity-40" style={{ borderColor: "rgba(17,24,39,0.16)" }}>Cancel</button>
              <button type="button" data-needs-net data-dispatch-confirm onClick={confirm} disabled={busy || photoBusy} className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black text-white disabled:opacity-50" style={{ background: "#15803d" }}>
                {busy ? "Please wait…" : "Confirm dispatch"}
              </button>
            </div>
          </>
        )}
      </FocusDialog>
    </div>,
    document.body
  );
}
