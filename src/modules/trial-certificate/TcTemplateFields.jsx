// src/modules/trial-certificate/TcTemplateFields.jsx — 2026-12-14 (owner 14:04 / 14:07 IST: "कस्टमाइज मैं
// अपने BOM से ही कर सकूँ ट्रायल रिपोर्ट"). The Standard certificate form drawn from the BOM's trial
// report template (utils/trialTemplate.js): only the enabled sections / fields, with the admin's
// labels and custom fields, in the BOM's order. Desktop = tables; phone (< 640 px) = one step per
// screen (the modal's step ids: details, speed1-3, bhakhri, checks, electrical, sign).
// Used ONLY when the BOM's template is not today's full form; otherwise the modal is unchanged.
// Every box writes through the modal's upd(path, value): standard fields keep today's keys,
// custom fields go to cert.custom.<section>.<field>[.<speed>].
import { sameId } from "../../utils/sameId.js";
import React from "react";
import { TC_CARD, TC_CELL, TC_INP, TC_TD, TC_TH, TcLabel, TcReadOnly, TcSectionHead } from "./TrialCertificateSheet.jsx";
import { tcGridKeyDown } from "./tcGridNav.js";
import { ttFields, ttGet, ttKind, ttSection, ttSpeeds, ttValuePath, ttValuePaths } from "../../utils/trialTemplate.js";

/** One input for one field (one speed for Khakhra). */
export function TtInput({ cert, upd, sectionId, field, speed = "", wide = false }) {
  const kind = ttKind(field);
  const path = ttValuePath(sectionId, field, speed);
  const unit = field.unit ? <span className="text-[11px] text-slate-500">{field.unit}</span> : null;
  if (kind === "cb") {
    return (
      <label className="inline-flex items-center gap-2 cursor-pointer select-none min-h-[32px]">
        <input type="checkbox" checked={!!ttGet(cert, path)} onChange={(e) => upd(path, e.target.checked)}
               className="h-4 w-4 accent-slate-900" data-tc-field={path} aria-label={field.label} />
        <span className="text-[12px] text-slate-600">Checked / OK</span>
      </label>
    );
  }
  if (kind === "range") {
    const [pf, pt] = ttValuePaths(sectionId, field, speed);
    return (
      <div className="flex items-center gap-2 flex-wrap">
        <input value={ttGet(cert, pf) ?? ""} onChange={(e) => upd(pf, e.target.value)} placeholder="From" inputMode="decimal"
               className={TC_CELL + (wide ? "" : " !w-28")} data-tc-field={pf} aria-label={`${field.label} from`} />
        <span className="text-[12px] text-slate-400">to</span>
        <input value={ttGet(cert, pt) ?? ""} onChange={(e) => upd(pt, e.target.value)} placeholder="To" inputMode="decimal"
               className={TC_CELL + (wide ? "" : " !w-28")} data-tc-field={pt} aria-label={`${field.label} to`} />
        {unit}
      </div>
    );
  }
  if (kind === "date") {
    return <input type="date" value={ttGet(cert, path) || ""} onChange={(e) => upd(path, e.target.value)} className={TC_INP} data-tc-field={path} aria-label={field.label} />;
  }
  return (
    <div className="flex items-center gap-2">
      <input value={ttGet(cert, path) ?? ""} onChange={(e) => upd(path, e.target.value)}
             inputMode={kind === "num" ? "decimal" : undefined} placeholder={kind === "text" ? "Enter text" : "Enter value"}
             className={(kind === "text" ? TC_INP : TC_CELL) + (wide ? "" : kind === "text" ? "" : " !w-40")} data-tc-field={path} aria-label={field.label} />
      {unit}
    </div>
  );
}

// A boxed list of fields with their labels above (phone steps, details, electrical).
function FieldGrid({ cert, upd, sectionId, fields, speed = "", cols = "grid-cols-2" }) {
  return (
    <div className={`grid ${cols} gap-3`}>
      {fields.map((f) => {
        const kind = ttKind(f);
        const full = kind === "range" || kind === "text" || kind === "cb";
        return (
          <div key={f.id} className={"min-w-0" + (full ? " col-span-full" : "")} data-tt-field={`${sectionId}.${f.id}`}>
            <TcLabel>{f.label}{f.unit && kind === "num" ? <span className="font-normal text-slate-500"> ({f.unit})</span> : null}</TcLabel>
            <TtInput cert={cert} upd={upd} sectionId={sectionId} field={f} speed={speed} wide />
          </div>
        );
      })}
    </div>
  );
}

/** The template-driven Standard form body (everything before the Sign-off card). */
export function TcTemplateFields({ machine, cert, upd, tpl, phone = false, sid = null, ph = () => undefined }) {
  const details = ttFields(tpl, "details");
  const speeds = ttSpeeds(tpl);
  const khRows = ttFields(tpl, "khakhra");
  const bhRows = ttFields(tpl, "bhakhri");
  const checks = ttFields(tpl, "checks");
  const elec = ttFields(tpl, "electrical");
  const title = (id) => (ttSection(tpl, id) || {}).label || "";
  const phoneSpeed = phone && sid && speeds.some((s) => sameId(s.id, sid)) ? speeds.find((s) => sameId(s.id, sid)) : null;
  return (
    <div data-tc-template="" className="space-y-4">
      <section className={TC_CARD} style={ph("details")}>
        <TcSectionHead title={title("details")} />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <TcReadOnly label="BOM Key" value={machine.bomKey} />
          <TcReadOnly label="Serial No" value={machine.serialNo} />
          <TcReadOnly label="BOM Label" value={machine.bomLabel} />
        </div>
        {details.length > 0 && <div className="mt-3"><FieldGrid cert={cert} upd={upd} sectionId="details" fields={details} cols="grid-cols-1 md:grid-cols-2" /></div>}
      </section>

      {khRows.length > 0 && speeds.length > 0 && (phone ? (
        phoneSpeed && (
          <section className={TC_CARD} data-tc-phone-step="khakhra">
            <TcSectionHead title={`${title("khakhra")} · ${phoneSpeed.label}`} />
            <FieldGrid key={phoneSpeed.id} cert={cert} upd={upd} sectionId="khakhra" fields={khRows} speed={phoneSpeed.id} />
          </section>
        )
      ) : (
        <section className={TC_CARD} data-tt-section="khakhra">
          <TcSectionHead title={title("khakhra")} />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[12px]" style={{ minWidth: 220 + speeds.length * 120 }} onKeyDown={tcGridKeyDown} data-tc-grid="khakhra">
              <thead><tr><th className={TC_TH}>Parameter</th>{speeds.map((s) => <th key={s.id} className={TC_TH + " text-center"}>{s.label}</th>)}</tr></thead>
              <tbody>
                {khRows.map((f) => (
                  <tr key={f.id}>
                    <td className={TC_TD + " font-semibold text-slate-700"}>{f.label}{f.unit ? <span className="font-normal text-slate-500"> ({f.unit})</span> : null}</td>
                    {speeds.map((s) => <td key={s.id} className={TC_TD}><TtInput cert={cert} upd={upd} sectionId="khakhra" field={f} speed={s.id} wide /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {bhRows.length > 0 && (
        <section className={TC_CARD} data-tt-section="bhakhri" data-tc-phone-step={phone ? "bhakhri" : undefined} style={ph("bhakhri")}>
          <TcSectionHead title={title("bhakhri")} />
          {phone ? <FieldGrid cert={cert} upd={upd} sectionId="bhakhri" fields={bhRows} /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[280px] max-w-xl border-collapse text-[12px]">
                <thead><tr><th className={TC_TH}>Parameter</th><th className={TC_TH + " text-center"}>Value</th></tr></thead>
                <tbody>
                  {bhRows.map((f) => (
                    <tr key={f.id}>
                      <td className={TC_TD + " font-semibold text-slate-700"}>{f.label}</td>
                      <td className={TC_TD}><TtInput cert={cert} upd={upd} sectionId="bhakhri" field={f} wide /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {checks.length > 0 && (
        <section className={TC_CARD} data-tt-section="checks" data-tc-phone-step={phone ? "checks" : undefined} style={ph("checks")}>
          <TcSectionHead title={title("checks")} />
          {phone ? (
            <div className="space-y-3">
              {checks.map((f, i) => (
                <div key={f.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3" data-tt-field={`checks.${f.id}`}>
                  <div className="text-[13px] font-bold text-slate-800 mb-2">{i + 1}. {f.label}</div>
                  <TtInput cert={cert} upd={upd} sectionId="checks" field={f} wide />
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] border-collapse text-[12px]">
                <thead><tr><th className={TC_TH + " text-center w-12"}>No.</th><th className={TC_TH}>Check point</th><th className={TC_TH}>Result / Value</th></tr></thead>
                <tbody>
                  {checks.map((f, i) => (
                    <tr key={f.id}>
                      <td className={TC_TD + " text-center text-slate-500 tabular-nums"}>{i + 1}</td>
                      <td className={TC_TD + " font-semibold text-slate-800"}>{f.label}</td>
                      <td className={TC_TD}><TtInput cert={cert} upd={upd} sectionId="checks" field={f} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {elec.length > 0 && (
        <section className={TC_CARD} data-tt-section="electrical" style={ph("electrical")}>
          <TcSectionHead title={title("electrical")} />
          <FieldGrid cert={cert} upd={upd} sectionId="electrical" fields={elec} cols={phone ? "grid-cols-2" : "grid-cols-3 max-w-xl"} />
        </section>
      )}
    </div>
  );
}

/** Custom fields the admin added to the Sign-off section (shown inside the Sign-off card). */
export function TcTemplateSignExtras({ cert, upd, tpl }) {
  const extra = ttFields(tpl, "sign").filter((f) => f.custom);
  if (!extra.length) return null;
  return <div className="mt-4" data-tt-section="sign-extra"><FieldGrid cert={cert} upd={upd} sectionId="sign" fields={extra} cols="grid-cols-1 md:grid-cols-2" /></div>;
}
