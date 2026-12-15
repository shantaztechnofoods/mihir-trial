// SHANTAZ ERP — Trial Certificate phone steps (2026-12-14, owner 12:16 / 12:18, layout only).
// On a phone (< 640 px) the certificate is filled one small step at a time: a step bar with a
// coloured dot per step (grey empty, amber started, green full), a big title, a few full-width
// number boxes (decimal keypad, 16 px text, 48 px tall) and Back / Next in the footer.
// Every box writes the SAME path through the modal's upd(path, value): saved certificates are
// byte-identical to the desktop form. Desktop / tablet keep the tables unchanged.
import React, { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { TC_CELL, TcLabel } from "./TrialCertificateSheet.jsx";
import { TC_PHONE_MAX, tcCylinderGroups, tcDotState, tcFill, tcModePaths } from "./tcPhoneSteps.js";
import { SRM_CYLINDERS, SRM_ELEC_PATHS, SRM_PARAMS, SRM_TIMINGS, srmSectionStatus } from "./srmCertRules.js";

// true on a phone; follows rotation / resize.
export function useTcPhone() {
  const q = `(max-width: ${TC_PHONE_MAX}px)`;
  const read = () => { try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(q).matches; } catch { return false; } };
  const [phone, setPhone] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(q);
    const on = () => setPhone(mq.matches);
    on();
    if (mq.addEventListener) mq.addEventListener("change", on); else if (mq.addListener) mq.addListener(on);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", on); else if (mq.removeListener) mq.removeListener(on); };
  }, [q]);
  return phone;
}

// Phone-only CSS: full-screen sheet, 48 px boxes with 16 px text (no iPhone zoom), 44 px buttons.
export const TC_PHONE_CSS = [
  "@media (max-width:639.98px){",
  ".tc-form[data-tc-fill]{padding:0 !important;align-items:stretch !important}",
  ".tc-form[data-tc-fill]>div{max-width:none !important;max-height:none !important;height:100dvh;border-radius:0 !important;border:0 !important}",
  ".tc-form[data-tc-fill] input:not([type=checkbox]):not([type=radio]),.tc-form[data-tc-fill] textarea{min-height:48px;font-size:16px !important}",
  ".tc-form[data-tc-fill] button{min-height:44px}",
  ".tc-form[data-tc-fill] footer{padding-bottom:max(.75rem,env(safe-area-inset-bottom))}",
  ".tc-form [data-tc-phone-step] button:active,.tc-form [data-tc-nav] button:active{transform:scale(.97)}",
  ".tc-step-row::-webkit-scrollbar{display:none}",
  "}",
].join("");

const DOT = { empty: "bg-slate-300", part: "bg-amber-500", done: "bg-emerald-600" };

// How full every step is, for the dots.
export function tcStepFills({ cert, isSrm, frqFields = [], timingFields = [], checkpoints = [] }) {
  if (isSrm) {
    const st = srmSectionStatus(cert);
    const tim = SRM_CYLINDERS.flatMap(([cy]) => SRM_TIMINGS.map(([t]) => [cy, t]));
    const mode = (base) => tcFill(cert, tcModePaths(base, SRM_PARAMS, tim));
    const ls = (s) => ({ done: s ? s.done : 0, total: s ? s.total : 0 });
    return {
      details: tcFill(cert, ["trialDate"]), speed1: mode("khakhraMode.speed1"), speed2: mode("khakhraMode.speed2"), speed3: mode("khakhraMode.speed3"),
      bhakhri: mode("bakhriMode"), checks: ls(st.checks), electrical: tcFill(cert, SRM_ELEC_PATHS), inspection: ls(st.inspection),
      sign: tcFill(cert, ["trialByName", "trialBySignature"]),
    };
  }
  const mode = (base) => tcFill(cert, tcModePaths(base, frqFields, timingFields));
  const cpPaths = checkpoints.flatMap((cp) => (cp.type === "range"
    ? ["checkPoints.thicknessWeightFrom", "checkPoints.thicknessWeightTo"] : [`checkPoints.${cp.key}`]));
  return {
    details: tcFill(cert, ["trialDate"]), speed1: mode("khakhraMode.speed1"), speed2: mode("khakhraMode.speed2"), speed3: mode("khakhraMode.speed3"),
    bhakhri: mode("bakhriMode"), checks: tcFill(cert, cpPaths),
    electrical: tcFill(cert, ["electricalLoad.rPhase", "electricalLoad.yPhase", "electricalLoad.bPhase"]),
    sign: tcFill(cert, ["trialByName", "trialBySignature"]),
  };
}

// Step bar (2026-12-15 MT-12 / P-07): one named, tappable chip per step
// (status dot: grey empty, amber started, green full; ✓ when full), at least
// 44 px, in one row that scrolls sideways and keeps the current step in view.
// Below it the big title, "Step 2 of 8" and how many boxes are filled.
export function TcPhoneStepBar({ steps, step, fills = {}, onPick }) {
  const [id, label] = steps[step] || steps[0];
  const f = fills[id] || { done: 0, total: 0 };
  const rowRef = useRef(null);
  useEffect(() => {
    const row = rowRef.current;
    const cur = row && row.querySelector('[aria-current="step"]');
    if (!row || !cur) return;
    try { row.scrollTo({ left: Math.max(0, cur.offsetLeft - (row.clientWidth - cur.offsetWidth) / 2), behavior: "auto" }); } catch { /* scrolling is a nicety */ }
  }, [step]);
  return (
    <div data-tc-phone-bar className="-mx-4 -mt-4 mb-1 px-4 pt-3 pb-2 bg-white border-b border-slate-200 sticky top-[-16px] z-10">
      <nav ref={rowRef} aria-label="Certificate steps" className="tc-step-row -mx-4 px-4 flex gap-1.5 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
        {steps.map(([sid, sl], i) => {
          const st = tcDotState(fills[sid]);
          const cur = i === step;
          return (
            <button key={sid} type="button" onClick={() => onPick(i)} data-tc-step-dot={sid} data-state={st} aria-label={`Step ${i + 1}: ${sl}`}
                    aria-current={cur ? "step" : undefined}
                    className={"shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors "
                      + (cur ? "bg-slate-900 text-white" : st === "done" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600")}>
              {st === "done" && !cur
                ? <Check size={14} strokeWidth={2.6} aria-hidden="true" />
                : <span className={"block h-2.5 w-2.5 rounded-full " + DOT[st]} aria-hidden="true" />}
              {sl}
            </button>
          );
        })}
      </nav>
      <div className="mt-1.5 flex items-baseline gap-2">
        <div data-tc-step-title className="text-[18px] font-black text-slate-900">{label}</div>
        <div className="text-[12px] text-slate-500">Step {step + 1} of {steps.length}</div>
        {f.total > 0 && <div data-tc-step-count={id} className="ml-auto text-[13px] font-semibold tabular-nums text-slate-600" title="Boxes filled in this step">{f.done}/{f.total} filled</div>}
      </div>
    </div>
  );
}

// One number box with its label above (decimal keypad).
function NumBox({ cert, upd, path, label, unit, get }) {
  const v = get(path);
  return (
    <label className="block min-w-0">
      <TcLabel>{label}{unit ? <span className="font-normal text-slate-500"> ({unit})</span> : null}</TcLabel>
      <input value={v ?? ""} inputMode="decimal" data-tc-field={path} aria-label={label}
             onChange={(e) => upd(path, e.target.value)} className={TC_CELL} />
    </label>
  );
}

// Standard form, one speed (base "khakhraMode.speed1") or Bhakhri (base "bakhriMode"):
// the four frequency boxes in a 2-column grid, then each cylinder with ON TM | ON DLY.
export function TcPhoneModeFields({ cert, upd, base, frqFields, timingFields }) {
  const get = (path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), cert);
  return (
    <div data-tc-phone-mode={base} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {frqFields.map(([f, label]) => <NumBox key={f} cert={cert} upd={upd} get={get} path={`${base}.${f}`} label={label} />)}
      </div>
      {tcCylinderGroups(timingFields).map(([p, name, subs]) => (
        <div key={p} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-[13px] font-black text-slate-800 mb-2">{name}</div>
          <div className="grid grid-cols-2 gap-3">
            {subs.map(([sf, sl]) => <NumBox key={sf} cert={cert} upd={upd} get={get} path={`${base}.${p}.${sf}`} label={sl} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

// Standard check points as a list: big "OK" tick rows, number boxes, From / To.
export function TcPhoneCheckPoints({ cert, upd, checkpoints }) {
  const cp0 = cert.checkPoints || {};
  return (
    <div data-tc-phone-checks className="divide-y divide-slate-100">
      {checkpoints.map((cp, idx) => (
        <div key={cp.key} className="py-2">
          {cp.type === "cb" ? (
            <label className="flex items-center gap-3 min-h-[48px] cursor-pointer select-none">
              <span className="w-6 text-[12px] text-slate-500 tabular-nums">{idx + 1}</span>
              <span className="flex-1 min-w-0 text-[15px] font-semibold text-slate-800">{cp.label}</span>
              <span className="text-[13px] text-slate-600">OK</span>
              <input type="checkbox" checked={!!cp0[cp.key]} data-tc-field={`checkPoints.${cp.key}`}
                     onChange={(e) => upd("checkPoints." + cp.key, e.target.checked)}
                     className="h-7 w-7 accent-emerald-700" />
            </label>
          ) : (
            <div>
              <div className="flex items-baseline gap-3 mb-1">
                <span className="w-6 text-[12px] text-slate-500 tabular-nums">{idx + 1}</span>
                <span className="flex-1 min-w-0 text-[15px] font-semibold text-slate-800">{cp.label}</span>
                {cp.unit && <span className="text-[12px] text-slate-500">{cp.unit}</span>}
              </div>
              {cp.type === "range" ? (
                <div className="grid grid-cols-2 gap-3 pl-9">
                  <input value={cp0.thicknessWeightFrom ?? ""} inputMode="decimal" placeholder="From" aria-label={`${cp.label} from`}
                         data-tc-field="checkPoints.thicknessWeightFrom"
                         onChange={(e) => upd("checkPoints.thicknessWeightFrom", e.target.value)} className={TC_CELL} />
                  <input value={cp0.thicknessWeightTo ?? ""} inputMode="decimal" placeholder="To" aria-label={`${cp.label} to`}
                         data-tc-field="checkPoints.thicknessWeightTo"
                         onChange={(e) => upd("checkPoints.thicknessWeightTo", e.target.value)} className={TC_CELL} />
                </div>
              ) : (
                <div className="pl-9">
                  <input value={cp0[cp.key] ?? ""} inputMode="decimal" placeholder="Enter value" aria-label={cp.label}
                         data-tc-field={`checkPoints.${cp.key}`}
                         onChange={(e) => upd("checkPoints." + cp.key, e.target.value)} className={TC_CELL} />
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
