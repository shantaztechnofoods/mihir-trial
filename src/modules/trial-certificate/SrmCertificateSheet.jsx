// SHANTAZ ERP — printable SRM Trial Certificate (2026-12-07). Three A4 pages laid out like
// the owner's paper forms: 1 machine details + Khakhra / Bhakhri parameters + cylinder timing,
// 2 trial check points + electrical load + remarks + sign-off, 3 machine setting & inspection.
// Pure render, same letterhead, seal, classes (TC_SHEET_CSS) and signature boxes as the
// Standard sheet. TrialCertificateSheet passes its own pieces in as `kit` (no import cycle).
// Printing never saves anything.
import React from "react";
import { TcHeadQr } from "./TcVideoQr.jsx";   // 2026-12-14 (owner 17:56): QR of the trial video; 2026-12-21 (owner 18:18): top-right of the details (page 1)
import { BRAND_LOGO_DATA_URI } from "../../utils/brandLogo.js";
import { RPT_LEGAL_NAME, rptContactLine, rptFmtD } from "../../shared/printFormat.js";
import { tcSignedDate, tcSigners } from "./certRules.js";
import { TcJoinedMachines } from "./TcJoinedMachines.jsx";   // 2026-12-14 (owner 13:54): joined trial, every serial (migration 104)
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
  // 2026-12-09 (owner 15:07, layout only) — balanced A4 pages for print and hand filling:
  // each section is one unbreakable block with its heading, table headers repeat, rows and
  // ruled lines are tall enough to write in (>= 8 mm), blank OK / NG prints two tick boxes,
  // and pages 2-3 carry a running header (company, title, machine, page X of 3).
  // Scoped to the stand-alone pages (.tc-srm-page): the embedded report copy is unchanged.
  ".tc-srm-block{break-inside:avoid;page-break-inside:avoid}",
  ".tc-srm .tc-srm-page .tc-sec{margin-top:4.6mm;margin-bottom:1.2mm;break-after:avoid;page-break-after:avoid}",
  ".tc-srm .tc-srm-page thead{display:table-header-group}",
  ".tc-srm .tc-srm-page tr{break-inside:avoid;page-break-inside:avoid}",
  ".tc-srm .tc-srm-page th{height:6.6mm;padding:.6mm 2mm}",
  ".tc-srm .tc-srm-page td{height:8.2mm;padding:.6mm 2mm;font-size:10.5px}",
  ".tc-srm .tc-srm-page th+th,.tc-srm .tc-srm-page td+td{border-left:.5pt solid #e6e8ec}",
  ".tc-srm .tc-srm-page thead tr+tr th{height:5.6mm}",
  ".tc-srm .tc-srm-page .tc-srm-list td{height:8.4mm}",
  ".tc-srm .tc-srm-page th.tc-num{text-align:center}",
  // Page 3 holds only the inspection list: taller write-in rows fill the page instead of a blank half.
  ".tc-srm .tc-srm-p3 .tc-srm-list td{height:12mm}",
  ".tc-srm .tc-srm-page .tc-srm-list td:first-child{color:#5d6470;font-weight:600}",
  ".tc-srm .tc-srm-page .tc-srm-elec td{height:10mm;font-size:12px}",
  ".tc-srm .tc-srm-page .tc-head{gap:4.2mm 10mm;margin-bottom:1.5mm}",
  ".tc-srm .tc-srm-page .tc-field-value{min-height:7mm;display:flex;align-items:flex-end}",
  ".tc-srm .tc-srm-page .tc-srm-two{gap:6mm;align-items:start}",
  ".tc-srm .tc-tick{display:inline-flex;align-items:center;gap:1mm;margin:0 1.2mm;font-size:8.4px;font-weight:600;letter-spacing:.04em;color:#4a505a;white-space:nowrap}",
  ".tc-srm .tc-tick i{display:inline-block;width:3.6mm;height:3.6mm;border:.8pt solid #4a505a;border-radius:.6mm;background:#fff}",
  ".tc-srm .tc-srm-page .tc-note{min-height:30mm;padding:0 2.5mm;line-height:7.5mm;font-size:10.5px;border-bottom:0;background:repeating-linear-gradient(to bottom,transparent 0,transparent calc(7.5mm - .5pt),#c9cdd3 calc(7.5mm - .5pt),#c9cdd3 7.5mm)}",
  ".tc-srm .tc-srm-page .tc-sigs{margin-top:4.5mm;gap:5mm}",
  ".tc-srm .tc-srm-page .tc-sigimg{height:17mm}",
  ".tc-srm .tc-srm-run{align-items:flex-end;padding-bottom:2.2mm;margin-bottom:1.5mm;border-bottom:.9pt solid #b3141f}",
  ".tc-srm .tc-srm-run b{display:block;font-size:10.5px;letter-spacing:.17em;color:#15171c;font-weight:600;margin-bottom:.6mm}",
  ".tc-srm .tc-srm-run .tc-srm-pg{font-weight:700;color:#15171c}",
  // Owner 2026-12-09 15:18: the SHANTAZ watermark a little more visible (Standard sheet .045 → SRM .08); text stays on top.
  ".tc-srm .tc-has-lh::before{opacity:.08}",
  ".tc-srm .tc-srm-page th{background:rgba(236,236,230,.55)}",
  ".tc-srm .tc-srm-page tbody tr:nth-child(even) td{background:rgba(236,236,230,.32)}",
  // Owner 2026-12-09 15:22 — brand accents from the logo (green #1D5113 / #4AAC26, red #b3141f), light on ink
  // and readable in black & white: every status still says OK / NG in words, colour only adds to it.
  ".tc-srm .tc-srm-page .tc-sec{color:#1D5113;padding:1.1mm 2.4mm .9mm;border-bottom:.9pt solid #1D5113;background:linear-gradient(90deg,rgba(74,172,38,.11),rgba(74,172,38,.03) 55%,rgba(74,172,38,0))}",
  ".tc-srm .tc-srm-page th{background:rgba(74,172,38,.07);color:#2f4a28;border-bottom:.7pt solid #9bb58f}",
  ".tc-srm .tc-srm-page thead tr+tr th{background:rgba(74,172,38,.04)}",
  ".tc-srm .tc-srm-page .tc-ok,.tc-srm .tc-srm-page .tc-ng{display:inline-block;min-width:9mm;padding:.5mm 2mm;border-radius:2.5mm;font-size:9.5px;letter-spacing:.06em;line-height:1.2}",
  ".tc-srm .tc-srm-page .tc-ok{color:#0f6a35;background:rgba(15,122,61,.07);border:.7pt solid #5f9c76}",
  ".tc-srm .tc-srm-page .tc-ng{color:#a3121c;background:rgba(179,20,31,.06);border:.7pt solid #cf7a80}",
  ".tc-srm .tc-srm-page .tc-val .tc-ng{display:inline;min-width:0;padding:0;border:0;background:none;border-radius:0;font-size:inherit;letter-spacing:0}",
  ".tc-srm .tc-srm-page .tc-lh-rule,.tc-srm .tc-srm-page .tc-rule{border-top-color:#b3141f}",
  ".tc-srm .tc-srm-page .tc-rule{box-shadow:0 1.1mm 0 -.55mm #4AAC26}",
  ".tc-srm .tc-srm-run{border-bottom:.9pt solid #b3141f;box-shadow:0 .9mm 0 -.6mm #4AAC26}",
  ".tc-srm .tc-srm-page .tc-foot{border-top:.6pt solid #9bb58f;color:#6b7368}",
  ".tc-srm .tc-srm-page .tc-sigcap{color:#1D5113}",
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
    <div className="tc-srm-run"><span>{lh ? <b>{company.name || RPT_LEGAL_NAME}</b> : null}Machine Trial Certificate · SRM</span><span>{idLine} · <span className="tc-srm-pg">Page {n} of 3</span></span></div>
  );
  const foot = (n) => !embedded && (
    <div className="tc-foot">
      <span>Machine Trial Certificate · SRM form · page {n} of 3 · computer-generated document</span>
      <span>{idLine}</span>
    </div>
  );

  const resultCell = (r) => (r === "ok" ? <span className="tc-ok">OK</span> : r === "ng" ? <span className="tc-ng">NG</span>
    : embedded ? <span className="tc-muted">—</span> : <><span className="tc-tick"><i />OK</span><span className="tc-tick"><i />NG</span></>);
  const listTable = (l) => (
    <table className="tc-srm-list">
      <colgroup><col style={{ width: "7%" }} /><col style={{ width: "43%" }} /><col style={{ width: embedded ? "11%" : "17%" }} /><col /></colgroup>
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

  const details0 = embedded ? (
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
  const details = <TcHeadQr cert={c}>{details0}</TcHeadQr>;

  const khakhra = (
    <>
      <section className="tc-srm-block">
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
      </section>
      <section className="tc-srm-block">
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
      </section>
    </>
  );

  const bhakhri = (
    <>
      <section className="tc-srm-block">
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
      </section>
    </>
  );

  const checks = (<section className="tc-srm-block"><div className="tc-sec">Trial Check Points</div>{listTable(SRM_LISTS.checks)}</section>);
  const inspection = (<section className="tc-srm-block"><div className="tc-sec">Machine Setting &amp; Inspection Points</div>{listTable(SRM_LISTS.inspection)}</section>);

  const electrical = (
    <section className="tc-srm-block">
      <div className="tc-sec">Electrical Load During Trial (AMP)</div>
      <table className="tc-srm-elec">
        <thead><tr>{SRM_PHASES.map(([k, l]) => <th key={k} className="tc-num">{l}</th>)}</tr></thead>
        <tbody><tr>{SRM_PHASES.map(([k]) => <td key={k} className="tc-num tc-val">{v(el[k])}</td>)}</tr></tbody>
      </table>
    </section>
  );

  const remarkBlock = (
    <section className="tc-srm-block">
      <div className="tc-sec">Remarks</div>
      <div className="tc-note">
        {remarks ? <div><b>Overrun explanation:</b> {remarks}</div> : null}
        {c.note ? <div><b>Note / trial observations:</b> {c.note}</div> : null}
        {!remarks && !c.note ? <span className="tc-muted">No remarks.</span> : null}
      </div>
    </section>
  );

  const signOff = embedded && !signatures ? (
    <div className="tc-signed-note">
      Signed by {tcSigners(c).filter((g) => g.name).map((g) => `${g.name} (${g.role})`).join(" and ") || "—"}{tcSigners(c).some((g) => sigSrc(g.sig)) ? " — signatures in the signature register below." : " — no signature captured yet."}
    </div>
  ) : (
    <div className="tc-sigs" data-tc-signers={tcSigners(c).length} style={{ gridTemplateColumns: `repeat(${tcSigners(c).length + 1}, minmax(0, 1fr))` }}>
      {tcSigners(c).map((g) => (
        <Sig key={g.key} title={g.title} name={g.name} sig={g.sig} date={rptFmtD(tcSignedDate(c))} />
      ))}
      <div className="tc-stamp" data-srm-stamp><Sig title="Company authorization — sign & stamp" showName={false} /></div>
    </div>
  );

  if (embedded) {
    return (
      <div className="tc-srm">
        <style>{SRM_SHEET_CSS}</style>
        <div className="tc-sheet tc-embedded">
          {details}<TcJoinedMachines cert={c} />{khakhra}{bhakhri}{checks}{electrical}{inspection}{remarkBlock}{signOff}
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
        {details}<TcJoinedMachines cert={c} />{khakhra}{bhakhri}
        {foot(1)}
      </div>
      <div className={pageCls} data-srm-page="2">
        {run(2)}{checks}{electrical}{remarkBlock}{signOff}
        {foot(2)}
      </div>
      <div className={`${pageCls} tc-srm-p3`} data-srm-page="3">
        {run(3)}{inspection}
        {foot(3)}
      </div>
    </div>
  );
}
