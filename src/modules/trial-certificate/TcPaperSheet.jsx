// src/modules/trial-certificate/TcPaperSheet.jsx — 2027-01-02 (owner 11:32: the trial certificate "in this
// format", like the staff's paper "MACHINE TRIAL CERTIFICATE — Khakhra Making Machine | Parameter Set Value &
// Trial Record"). The printable A4 certificate of a certificate filled in a BOM's paper format: it renders from
// the certificate's OWN copy (cert.paperFormat), so a later BOM edit never changes an old print. Title +
// subtitle, the header fields, every section as the paper's table (dark header row, "Speed set" group cells
// spanning their rows), remarks and the same sign-off / seal / video QR / joined machines as the other sheets.
// `kit` = the shared sheet pieces passed in by TrialCertificateSheet (no circular import).
import React from "react";
import { TcHeadQr } from "./TcVideoQr.jsx";
import { pfCell, pfGroupSpans, pfHasGroups, pfHeadValue } from "../../utils/trialPaperFormat.js";

export const TC_PAPER_CSS = [
  ".tcp-sub{text-align:center;font-size:10px;color:#4a505a;margin:-2mm 0 3mm;letter-spacing:.02em}",
  ".tcp-head{display:grid;grid-template-columns:1fr 1fr;gap:2.4mm 10mm;margin-bottom:1mm}",
  ".tc-sheet .tcp-t th{background:#15171c !important;color:#fff !important;font-size:8.6px;letter-spacing:.08em}",
  ".tc-sheet .tcp-t td.tcp-g{font-weight:700;background:#f6f6f3 !important;color:#15171c}",
  ".tc-sheet .tcp-t td.tcp-v{text-align:center;font-weight:700;font-variant-numeric:tabular-nums;height:6.2mm}",
  ".tc-sheet .tcp-t.tcp-one{width:70%}",
].join("\n");

export function TcPaperSheet({ machine, cert, fmt, remarks = "", embedded = false, company = null, signatures = false, kit }) {
  const c = cert || {};
  const m = machine || {};
  const { Field, Sig, Seal, sigSrc, logo, legalName, contactLine, fmtDate, signedDate, signers, Joined } = kit;
  const sg = signers(c);
  const head = embedded ? fmt.header.filter((h) => h.auto === "trialDate" || !h.auto) : fmt.header;
  return (
    <div className={`tc-sheet${embedded ? " tc-embedded" : ""}${!embedded && company ? " tc-has-lh" : ""}`} data-tc-paper-sheet="">
      <style>{TC_PAPER_CSS}</style>
      {!embedded && company && (
        <div className="tc-lh">
          <img src={company.logo || logo} alt="SHANTAZ" className="tc-lh-logo" />
          <div className="tc-lh-name">{company.name || legalName}</div>
          <div className="tc-lh-rule" aria-hidden="true" />
          {[company.address, contactLine(company)].filter(Boolean).map((l, i) => <div key={i} className="tc-lh-line">{l}</div>)}
        </div>
      )}
      {!embedded && company && <Seal />}
      {!embedded && <div className="tc-title">{fmt.title || "MACHINE TRIAL CERTIFICATE"}</div>}
      {!embedded && <div className="tc-rule" />}
      {!embedded && fmt.subtitle && <div className="tcp-sub">{fmt.subtitle}</div>}

      <TcHeadQr cert={c}>
        <div className="tcp-head">
          {head.map((h) => <Field key={h.id} label={h.label} value={pfHeadValue(h, c, m, fmtDate)} />)}
        </div>
      </TcHeadQr>
      <Joined cert={c} />

      {fmt.sections.map((s) => {
        const groups = pfHasGroups(s);
        const one = s.cols.length === 1 && !groups;
        return (
          <React.Fragment key={s.id}>
            <div className="tc-sec" data-tcp-sec={s.id}>{s.label}</div>
            <table className={`tcp-t rpt-table${one ? " tcp-one" : ""}`}>
              <colgroup>
                {groups && <col style={{ width: "18%" }} />}
                <col style={{ width: groups ? "22%" : one ? "55%" : "34%" }} />
                {s.cols.map((col) => <col key={col.id} />)}
              </colgroup>
              <thead>
                <tr>
                  {groups && <th>{s.groupHead || ""}</th>}
                  <th>{s.rowHead}</th>
                  {s.cols.map((col) => <th key={col.id} className="tc-num">{col.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {pfGroupSpans(s).map(({ row, groupSpan }) => (
                  <tr key={row.id}>
                    {groups && groupSpan > 0 && <td className="tcp-g" rowSpan={groupSpan}>{row.group || ""}</td>}
                    <td className="tc-lbl">{row.label}</td>
                    {s.cols.map((col) => <td key={col.id} className="tcp-v">{pfCell(c, s.id, row.id, col.id)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </React.Fragment>
        );
      })}

      <div className="tc-sec">Remarks</div>
      <div className="tc-note">
        {remarks ? <div><b>Overrun explanation:</b> {remarks}</div> : null}
        {c.note ? <div><b>Note:</b> {c.note}</div> : null}
        {!remarks && !c.note ? <span className="tc-muted">No remarks.</span> : null}
      </div>

      {embedded && !signatures ? (
        <div className="tc-signed-note">
          Signed by {sg.filter((g) => g.name).map((g) => `${g.name} (${g.role})`).join(" and ") || "—"}{sg.some((g) => sigSrc(g.sig)) ? " — signatures in the signature register below." : " — no signature captured yet."}
        </div>
      ) : (
        <div className="tc-sigs" data-tc-signers={sg.length} style={{ gridTemplateColumns: `repeat(${sg.length + 1}, minmax(0, 1fr))` }}>
          {sg.map((g) => <Sig key={g.key} title={g.title} name={g.name} sig={g.sig} date={fmtDate(signedDate(c))} />)}
          <Sig title={`For ${(company && String(company.name || "").trim()) || legalName}`} showName={false} />
        </div>
      )}

      {!embedded && (
        <div className="tc-foot">
          <span>{fmt.title || "Machine Trial Certificate"} · computer-generated document</span>
          <span>{m.bomKey}{m.serialNo ? " · S/N " + m.serialNo : ""}</span>
        </div>
      )}
    </div>
  );
}
