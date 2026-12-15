// SHANTAZ ERP — the SRM Trial Certificate fill step (2026-12-07). Only the fields differ from
// the Standard form: same modal, cards (TC_CARD), section heads, inputs and buttons. The modal
// (TrialCertificateModal) keeps the stepper, sign-off, preview, print, confirm and editOnly logic.
import React from "react";
import { TC_BTN_GHOST, TC_CARD, TC_CELL, TC_INP, TC_TD, TC_TH, TcLabel, TcReadOnly, TcSectionHead } from "./TrialCertificateSheet.jsx";
import { SRM_CYLINDERS, SRM_LISTS, SRM_PARAMS, SRM_PHASES, SRM_SPEEDS, srmGet, srmOutOfRange, srmSectionStatus } from "./srmCertRules.js";

// Small ghost button inside a section head (same look as the form's ghost buttons).
const MINI_BTN = TC_BTN_GHOST + " !px-2.5 !py-1 !text-[11px]";
const OKNG_BTN = "min-h-[44px] sm:min-h-[30px] w-12 text-[11px] font-black transition-colors";
// 2026-12-09 (owner 15:07 / 15:15, layout only) — easier filling: every box and button of the SRM
// form is at least 44 px on a phone (16 px text, so iPhone does not zoom in) and 38 px on a laptop.
const SRM_FILL_CSS = [
  ".tc-form [data-srm-section] input,.tc-form [data-srm-list] input{min-height:38px}",
  ".tc-form [data-srm-list] [data-srm-ok],.tc-form [data-srm-list] [data-srm-ng]{min-height:38px;width:3.25rem;font-size:12px}",
  "@media (max-width:639px){.tc-form [data-srm-section] input,.tc-form [data-srm-list] input{min-height:44px;font-size:16px}"
  + ".tc-form [data-srm-list] [data-srm-ok],.tc-form [data-srm-list] [data-srm-ng]{min-height:44px;width:3.5rem}"
  + ".tc-form [data-srm-copy],.tc-form [data-srm-allok]{min-height:44px}"
  // the sign-off, draft bar and footer of the SRM modal too (Standard form untouched: :has the SRM fields)
  + ".tc-form:has([data-srm-section]) input:not([type=checkbox]):not([type=radio]),.tc-form:has([data-srm-section]) textarea{min-height:44px;font-size:16px}"
  + ".tc-form:has([data-srm-section]) button{min-height:44px;min-width:44px}}",
].join("\n");

export function SrmCertFields({ machine, cert, upd, medians = {}, last = null, copiedFrom = "", onCopy, onMarkAllOk, phoneStep = null }) {
  const st = srmSectionStatus(cert);
  // 2026-12-14 (owner, layout only) — on a phone one step shows at a time (TcPhoneForm.jsx);
  // the other sections stay mounted but hidden, so every path and check works the same.
  const ph = (...ids) => (phoneStep && !ids.includes(phoneStep) ? { display: "none" } : undefined);
  const phoneSpeed = phoneStep && phoneStep.startsWith("speed") ? phoneStep : "speed1";
  // Phone: one speed (or Bhakhri) as labelled boxes — parameters 2 per row, then each cylinder ON time | ON delay.
  const phoneMode = (base, title) => (
    <div className="space-y-4" data-srm-phone-mode={base}>
      <div className="grid grid-cols-2 gap-3">
        {SRM_PARAMS.map(([f, , u, short]) => (
          <div key={f} className="min-w-0">
            <TcLabel>{short} <span className="font-normal text-slate-500">({u})</span></TcLabel>
            {num(`${base}.${f}`, { label: `${title} ${short}` })}
          </div>
        ))}
      </div>
      {SRM_CYLINDERS.map(([cy, label]) => (
        <div key={cy} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-[13px] font-black text-slate-800 mb-2">{label}</div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0"><TcLabel>ON time</TcLabel>{num(`${base}.${cy}.onTm`, { label: `${title} ${label} ON time` })}</div>
            <div className="min-w-0"><TcLabel>ON delay</TcLabel>{num(`${base}.${cy}.onDly`, { label: `${title} ${label} ON delay` })}</div>
          </div>
        </div>
      ))}
    </div>
  );

  // A number box: decimal keypad on phones, amber "Usually ~N" hint when far from the median.
  const num = (path, extra = {}) => {
    const val = srmGet(cert, path) ?? "";
    const hint = srmOutOfRange(val, medians[path]);
    return (
      <div className="min-w-0">
        <input value={val} inputMode="decimal" data-srm-field={path} aria-label={extra.label}
               placeholder={extra.placeholder || ""}
               onChange={(e) => upd(path, e.target.value)} className={TC_CELL} />
        {hint && <div data-srm-hint={path} className="mt-0.5 text-[10px] font-semibold text-amber-700 text-center">{hint}</div>}
      </div>
    );
  };
  // ON time / ON delay pair (stacked on a phone, side by side from sm up).
  const pair = (base, label) => (
    <div className="flex flex-col sm:flex-row gap-1">
      {num(`${base}.onTm`, { placeholder: "ON", label: `${label} ON time` })}
      {num(`${base}.onDly`, { placeholder: "Delay", label: `${label} ON delay` })}
    </div>
  );

  const renderList = (l) => {
    const s = st[l.id];
    return (
      <section className={TC_CARD} data-srm-list={l.id} style={ph(l.id)}>
        <TcSectionHead title={l.title} right={
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums" data-srm-count={l.id}>{s.done}/{s.total}</span>
            <button type="button" onClick={() => onMarkAllOk(l.id)} className={MINI_BTN} data-srm-allok={l.id}
                    title="Mark every point without a result as OK (NG points stay NG)">✓ Mark all OK</button>
          </div>
        } />
        <div className="divide-y divide-slate-100">
          {l.items.map((it, i) => {
            const r = srmGet(cert, `${l.res}.${it.key}`) || "";
            const rem = srmGet(cert, `${l.rem}.${it.key}`) || "";
            const set = (x) => upd(`${l.res}.${it.key}`, r === x ? "" : x);
            return (
              <div key={it.key} data-srm-row={`${l.id}-${it.key}`} className="py-1.5">
                <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] sm:grid-cols-[1.5rem_minmax(0,1fr)_auto_7rem] gap-x-2 gap-y-1.5 items-center">
                  <span className="text-[11px] text-slate-500 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  <span className="text-[12px] font-semibold text-slate-800">{it.label}</span>
                  <div className="col-start-2 flex items-center gap-2 sm:contents">
                    <div role="group" aria-label={`${it.label}: OK or NG`} className="inline-flex rounded-md border border-slate-300 overflow-hidden flex-shrink-0">
                      <button type="button" aria-pressed={r === "ok"} onClick={() => set("ok")} data-srm-ok={it.key}
                              className={OKNG_BTN + (r === "ok" ? " bg-emerald-700 text-white" : " bg-white text-slate-600 hover:bg-slate-50")}
                              style={r === "ok" ? { color: "#fff" } : undefined}>OK</button>
                      <button type="button" aria-pressed={r === "ng"} onClick={() => set("ng")} data-srm-ng={it.key}
                              className={OKNG_BTN + " border-l border-slate-300" + (r === "ng" ? " bg-red-700 text-white" : " bg-white text-slate-600 hover:bg-slate-50")}
                              style={r === "ng" ? { color: "#fff" } : undefined}>NG</button>
                    </div>
                    <div className="flex-1 min-w-0">
                      <input value={srmGet(cert, `${l.val}.${it.key}`) ?? ""} onChange={(e) => upd(`${l.val}.${it.key}`, e.target.value)}
                             placeholder={it.hint || "Value"} aria-label={`${it.label} value`} className={TC_INP} />
                      {(() => { const h = srmOutOfRange(srmGet(cert, `${l.val}.${it.key}`), medians[`${l.val}.${it.key}`]);
                        return h ? <div data-srm-hint={`${l.val}.${it.key}`} className="mt-0.5 text-[10px] font-semibold text-amber-700">{h}</div> : null; })()}
                    </div>
                  </div>
                </div>
                {r === "ng" && (
                  <div className="mt-1.5 sm:ml-8 rounded-md border border-red-300 bg-red-50 p-2">
                    <div className="text-[11px] font-bold text-red-700 mb-1">Reason for NG (required)</div>
                    <input value={rem} onChange={(e) => upd(`${l.rem}.${it.key}`, e.target.value)} data-srm-remark={`${l.id}-${it.key}`}
                           placeholder="What is wrong?" aria-label={`${it.label}: reason for NG`} className={TC_INP} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <>
      <style>{SRM_FILL_CSS}</style>
      <section className={TC_CARD} data-srm-section="details" style={ph("details")}>
        <TcSectionHead title="Machine & Trial Details" right={
          <div className="flex items-center gap-2">
            {copiedFrom && <span className="text-[11px] text-slate-500" data-srm-copied>Copied from {copiedFrom}</span>}
            <span title={last ? `Fill parameters, cylinder timing and electrical load from ${last.machine.serialNo || last.machine.bomKey}` : "No earlier SRM certificate of this BOM to copy from"}>
              <button type="button" onClick={onCopy} disabled={!last} className={MINI_BTN} data-srm-copy>Copy from last SRM machine</button>
            </span>
          </div>
        } />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <TcReadOnly label="Equipment" value={machine.bomLabel} />
          <TcReadOnly label="Model No." value={machine.bomKey} />
          <div>
            <TcLabel>Trial Date</TcLabel>
            <input type="date" aria-label="Trial Date" value={cert.trialDate || ""} onChange={(e) => upd("trialDate", e.target.value)} className={TC_INP} />
          </div>
          <div>
            <TcLabel>Customer / Project</TcLabel>
            <input value={cert.customer || ""} onChange={(e) => upd("customer", e.target.value)} placeholder="Optional" className={TC_INP} aria-label="Customer / Project" />
          </div>
          <div>
            <TcLabel>Trial Location</TcLabel>
            <input value={cert.location || ""} onChange={(e) => upd("location", e.target.value)} placeholder="Optional" className={TC_INP} aria-label="Trial Location" />
          </div>
        </div>
      </section>

      <section className={TC_CARD} data-srm-section="khakhra" style={ph("speed1", "speed2", "speed3")}>
        <TcSectionHead title="Khakhra Mode" />
        {phoneStep ? phoneMode(`khakhraMode.${phoneSpeed}`, (SRM_SPEEDS.find(([s]) => s === phoneSpeed) || [, ""])[1]) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-4">
          <table className="w-full table-fixed border-collapse text-[12px]">
            <colgroup><col style={{ width: "34%" }} /><col /><col /><col /></colgroup>
            <thead>
              <tr><th className={TC_TH}>Parameter</th>{SRM_SPEEDS.map(([, l]) => <th key={l} className={TC_TH + " !px-1 text-center"}>{l}</th>)}</tr>
            </thead>
            <tbody>
              {SRM_PARAMS.map(([f, label, u]) => (
                <tr key={f}>
                  <td className={TC_TD + " font-semibold text-slate-700"}>{label} <span className="text-[10px] font-normal text-slate-500">{u}</span></td>
                  {SRM_SPEEDS.map(([s]) => <td key={s} className={TC_TD + " !px-1"}>{num(`khakhraMode.${s}.${f}`, { label: `${label} ${s}` })}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="w-full table-fixed border-collapse text-[12px]">
            <colgroup><col style={{ width: "22%" }} /><col /><col /><col /></colgroup>
            <thead>
              <tr>
                <th className={TC_TH}>Cylinder</th>
                {SRM_SPEEDS.map(([, l]) => <th key={l} className={TC_TH + " !px-1 text-center"}>{l}<span className="block text-[9px] font-semibold normal-case tracking-normal text-slate-500">ON time · ON delay</span></th>)}
              </tr>
            </thead>
            <tbody>
              {SRM_CYLINDERS.map(([cy, label]) => (
                <tr key={cy}>
                  <td className={TC_TD + " font-semibold text-slate-700"}>{label}</td>
                  {SRM_SPEEDS.map(([s]) => <td key={s} className={TC_TD + " !px-1"}>{pair(`khakhraMode.${s}.${cy}`, `${label} ${s}`)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </section>

      <section className={TC_CARD} data-srm-section="bhakhri" style={ph("bhakhri")}>
        <TcSectionHead title="Bhakhri Mode" />
        {phoneStep ? phoneMode("bakhriMode", "Bhakhri") : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-4">
          <table className="w-full table-fixed border-collapse text-[12px]">
            <thead>
              <tr>{SRM_PARAMS.map(([f, , u, short]) => <th key={f} className={TC_TH + " !px-1 text-center"}>{short}<span className="block text-[9px] font-semibold normal-case tracking-normal text-slate-500">{u}</span></th>)}</tr>
            </thead>
            <tbody>
              <tr>{SRM_PARAMS.map(([f, , , short]) => <td key={f} className={TC_TD + " !px-1"}>{num(`bakhriMode.${f}`, { label: `Bhakhri ${short}` })}</td>)}</tr>
            </tbody>
          </table>
          <table className="w-full table-fixed border-collapse text-[12px]">
            <thead>
              <tr>{SRM_CYLINDERS.map(([cy, label]) => <th key={cy} className={TC_TH + " !px-1 text-center"}>{label}<span className="block text-[9px] font-semibold normal-case tracking-normal text-slate-500">ON time · ON delay</span></th>)}</tr>
            </thead>
            <tbody>
              <tr>{SRM_CYLINDERS.map(([cy, label]) => <td key={cy} className={TC_TD + " !px-1"}>{pair(`bakhriMode.${cy}`, `Bhakhri ${label}`)}</td>)}</tr>
            </tbody>
          </table>
        </div>
        )}
      </section>

      {/* Same order as the printed certificate: check points, electrical load, then inspection. */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4 min-w-0">
          {renderList(SRM_LISTS.checks)}
          <section className={TC_CARD} data-srm-section="electrical" style={ph("electrical")}>
            <TcSectionHead title="Electrical Load During Trial (AMP)" />
            <div className="grid grid-cols-3 gap-3 max-w-md">
              {SRM_PHASES.map(([k, l]) => (
                <div key={k}>
                  <TcLabel>{l} (AMP)</TcLabel>
                  {num(`electricalLoad.${k}`, { placeholder: "0.0", label: `${l} AMP` })}
                </div>
              ))}
            </div>
          </section>
        </div>
        {renderList(SRM_LISTS.inspection)}
      </div>
    </>
  );
}
