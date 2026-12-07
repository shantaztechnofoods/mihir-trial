// SHANTAZ ERP — printable SRM Trial Certificate (2026-12-07). Three A4 pages laid out like
// the owner's paper forms: 1 machine details + Khakhra / Bhakhri parameters + cylinder timing,
// 2 trial check points + electrical load + remarks + sign-off, 3 machine setting & inspection.
// Pure render, same letterhead, seal, classes (TC_SHEET_CSS) and signature boxes as the
// Standard sheet. TrialCertificateSheet passes its own pieces in as `kit` (no import cycle).
// Printing never saves anything.
import React from "react";
import { BRAND_LOGO_DATA_URI } from "../../utils/brandLogo.js";
import { RPT_LEGAL_NAME, rptContactLine, rptFmtD } from "../../shared/printFormat.js";
import { tcSignedDate } from "./certRules.js";
import { SRM_CYLINDERS, SRM_LISTS, SRM_PARAMS, SRM_PHASES, SRM_SPEEDS, SRM_TIMINGS, srmGet } from "./srmCertRules.js";

export const SRM_SHEET_CSS = [
  ".tc-srm .tc-srm-page{break-after:page;page-break-after:always}",
  ".tc-srm .tc-srm-page:last-child{break-after:auto;page-break-after:auto}",
  "@media screen{.tc-srm .tc-srm-page+.tc-srm-page{margin-top:8mm}}",
  ".tc-srm-run{display:flex;justify-content:space-between;gap:4mm;font-size:8.6px;letter-spacing:.12em;text-transform:uppercase;color:#5d6470;border-bottom:.5pt solid #dcdfe4;padding-bottom:1.6mm;margin-bottom:1mm}",
  ".tc-srm .tc-ok{color:#0f7a3d;font-weight:700}",
  ".tc-srm .tc-ng{color:#b3141f;font-weight:700}",
  ".tc-srm .tc-sub{display:block;font-size:8.4px;font-weight:600;letter-spacing:.04em;color:#6b7280;text-transform:none}",
  ".tc-srm .tc-stamp .tc-sigimg{height:22mm}",
  ".tc-srm .tc-srm-two{display:grid;grid-template-columns:1fr 1fr;gap:5mm}",
].join("\n");

const v = (x) => (x === undefined || x === null ? "" : String(x));
const fmtDate = (iso) => (iso ? rptFmtD(iso) : "");
const unit = (u) => (u ? ` (${u})` : "");

export function SrmCertificateSheet({ machine, cert, remarks = "", embedded = false, company = null, signatures = false, kit }) {
  const { Field, Sig, Seal, sigSrc } = kit;
  const c = cert || {};
  const kh = c.khakhraMode || {};
  const bh = c.bakhriMode || {};
  const el = c.electricalLoad || {};
  const lh = !embedded && company;
  const pageCls = `tc-sheet tc-srm-page${lh ? " tc-has-lh" : ""}`;
  const idLine = `${machine.bomKey || ""}${machine.serialNo ? " · S/N " + machine.serialNo : ""}`;

  const run = (n) => !embedded && (
    <div className="tc-srm-run"><span>Machine Trial Certificate · SRM</span><span>{idLine} · Page {n} of 3</span></div>
  );
  const foot = (n) => !embedded && (
    <div className="tc-foot">
      <span>Machine Trial Certificate · SRM form · page {n} of 3 · computer-generated document</span>
      <span>{idLine}</span>
    </div>
  );

  const resultCell = (r) => (r === "ok" ? <span className="tc-ok">OK</span> : r === "ng" ? <span className="tc-ng">NG</span> : <span className="tc-muted">—</span>);
  const listTable = (l) => (
    <table>
      <colgroup><col style={{ width: "7%" }} /><col style={{ width: "45%" }} /><col style={{ width: "11%" }} /><col /></colgroup>
      <thead><tr><th className="tc-num">No.</th><th>Point</th><th className="tc-num">OK / NG</th><th>Value / remark</th></tr></thead>
      <tbody>
        {l.items.map((it, i) => {
          const r = srmGet(c, `${l.res}.${it.key}`);
          const val = v(srmGet(c, `${l.val}.${it.key}`)).trim();
          const rem = v(srmGet(c, `${l.rem}.${it.key}`)).trim();
          return (
            <tr key={it.key}>
              <td className="tc-num">{i + 1}</td>
              <td>{it.label}</td>
              <td className="tc-num">{resultCell(r)}</td>
              <td className="tc-val">{val}{r === "ng" && rem ? <span className="tc-ng">{val ? " · " : ""}NG: {rem}</span> : null}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const details = embedded ? (
    <div className="tc-head tc-head-1"><Field label="Trial Date" value={fmtDate(c.trialDate)} /></div>
  ) : (
    <div className="tc-head">
      <Field label="Equipment" value={machine.bomLabel || machine.bomKey} />
      <Field label="Sr. No" value={machine.serialNo} />
      <Field label="Model No" value={machine.bomKey} />
      <Field label="Trial Date" value={fmtDate(c.trialDate)} />
      <Field label="Customer / Project" value={c.customer} />
      <Field label="Trial Location" value={c.location} />
    </div>
  );

  const khakhra = (
    <>
      <div className="tc-sec">Parameter Set Value — Khakhra Mode</div>
      <table>
        <colgroup><col style={{ width: "34%" }} /><col /><col /><col /></colgroup>
        <thead><tr><th>Parameter</th>{SRM_SPEEDS.map(([, l]) => <th key={l} className="tc-num">{l}</th>)}</tr></thead>
        <tbody>
          {SRM_PARAMS.map(([f, label, u]) => (
            <tr key={f}><td className="tc-lbl">{label}{unit(u)}</td>{SRM_SPEEDS.map(([s]) => <td key={s} className="tc-num tc-val">{v(srmGet(kh, `${s}.${f}`))}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="tc-sec">Cylinder Timing — Khakhra Mode</div>
      <table>
        <colgroup><col style={{ width: "19%" }} /><col /><col /><col /><col /><col /><col /></colgroup>
        <thead>
          <tr><th rowSpan={2}>Cylinder</th>{SRM_SPEEDS.map(([, l]) => <th key={l} className="tc-num" colSpan={2}>{l}</th>)}</tr>
          <tr>{SRM_SPEEDS.map(([s]) => SRM_TIMINGS.map(([t, tl]) => <th key={s + t} className="tc-num">{tl}</th>))}</tr>
        </thead>
        <tbody>
          {SRM_CYLINDERS.map(([cy, label]) => (
            <tr key={cy}><td className="tc-lbl">{label}</td>
              {SRM_SPEEDS.map(([s]) => SRM_TIMINGS.map(([t]) => <td key={s + t} className="tc-num tc-val">{v(srmGet(kh, `${s}.${cy}.${t}`))}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  const bhakhri = (
    <>
      <div className="tc-sec">Bhakhri Mode</div>
      <div className="tc-srm-two">
        <table>
          <thead><tr><th>Parameter</th><th className="tc-num">Value</th></tr></thead>
          <tbody>{SRM_PARAMS.map(([f, label, u]) => <tr key={f}><td className="tc-lbl">{label}{unit(u)}</td><td className="tc-num tc-val">{v(bh[f])}</td></tr>)}</tbody>
        </table>
        <table>
          <thead><tr><th>Cylinder</th>{SRM_TIMINGS.map(([t, tl]) => <th key={t} className="tc-num">{tl}</th>)}</tr></thead>
          <tbody>{SRM_CYLINDERS.map(([cy, label]) => <tr key={cy}><td className="tc-lbl">{label}</td>{SRM_TIMINGS.map(([t]) => <td key={t} className="tc-num tc-val">{v(srmGet(bh, `${cy}.${t}`))}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </>
  );

  const checks = (<><div className="tc-sec">Trial Check Points</div>{listTable(SRM_LISTS.checks)}</>);
  const inspection = (<><div className="tc-sec">Machine Setting &amp; Inspection Points</div>{listTable(SRM_LISTS.inspection)}</>);

  const electrical = (
    <>
      <div className="tc-sec">Electrical Load During Trial (AMP)</div>
      <table>
        <thead><tr>{SRM_PHASES.map(([k, l]) => <th key={k} className="tc-num">{l}</th>)}</tr></thead>
        <tbody><tr>{SRM_PHASES.map(([k]) => <td key={k} className="tc-num tc-val">{v(el[k])}</td>)}</tr></tbody>
      </table>
    </>
  );

  const remarkBlock = (
    <>
      <div className="tc-sec">Remarks</div>
      <div className="tc-note">
        {remarks ? <div><b>Overrun explanation:</b> {remarks}</div> : null}
        {c.note ? <div><b>Note / trial observations:</b> {c.note}</div> : null}
        {!remarks && !c.note ? <span className="tc-muted">No remarks.</span> : null}
      </div>
    </>
  );

  const signOff = embedded && !signatures ? (
    <div className="tc-signed-note">
      Signed by {[c.trialByName ? `${c.trialByName} (machine set and trial)` : "", c.checkByName ? `${c.checkByName} (service engineer check)` : ""].filter(Boolean).join(" and ") || "—"}{sigSrc(c.trialBySignature) || sigSrc(c.checkBySignature) ? " — signatures in the signature register below." : " — no signature captured yet."}
    </div>
  ) : (
    <div className="tc-sigs">
      <Sig title="Machine Set and Trial By" name={c.trialByName} sig={c.trialBySignature} date={rptFmtD(tcSignedDate(c))} />
      <Sig title="Check By Service Engineer" name={c.checkByName} sig={c.checkBySignature} date={rptFmtD(tcSignedDate(c))} />
      <div className="tc-stamp" data-srm-stamp><Sig title="Company authorization — sign & stamp" showName={false} /></div>
    </div>
  );

  if (embedded) {
    return (
      <div className="tc-srm">
        <style>{SRM_SHEET_CSS}</style>
        <div className="tc-sheet tc-embedded">
          {details}{khakhra}{bhakhri}{checks}{electrical}{inspection}{remarkBlock}{signOff}
        </div>
      </div>
    );
  }

  return (
    <div className="tc-srm">
      <style>{SRM_SHEET_CSS}</style>
      <div className={pageCls} data-srm-page="1">
        {lh && (
          <div className="tc-lh">
            <img src={company.logo || BRAND_LOGO_DATA_URI} alt="SHANTAZ" className="tc-lh-logo" />
            <div className="tc-lh-name">{company.name || RPT_LEGAL_NAME}</div>
            <div className="tc-lh-rule" aria-hidden="true" />
            {[company.address, rptContactLine(company)].filter(Boolean).map((l, i) => <div key={i} className="tc-lh-line">{l}</div>)}
          </div>
        )}
        {lh && <Seal />}
        <div className="tc-title">MACHINE TRIAL CERTIFICATE</div>
        <div className="tc-rule" />
        {details}{khakhra}{bhakhri}
        {foot(1)}
      </div>
      <div className={pageCls} data-srm-page="2">
        {run(2)}{checks}{electrical}{remarkBlock}{signOff}
        {foot(2)}
      </div>
      <div className={pageCls} data-srm-page="3">
        {run(3)}{inspection}
        {foot(3)}
      </div>
    </div>
  );
}
