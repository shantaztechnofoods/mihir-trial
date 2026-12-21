// src/modules/trial-certificate/TcTemplateSheet.jsx — 2026-12-14 (owner 14:04 / 14:07 IST). The printable
// A4 certificate of a certificate filled from a BOM trial report template: it renders from the
// certificate's OWN templateSnapshot (what was filled), so later template edits never change an old
// print. Only enabled sections / fields, with their labels and the custom fields, in order.
// A certificate without a snapshot never comes here (TrialCertificateSheet renders it as before).
// `kit` = the shared sheet pieces (Field, Sig, Seal, sigSrc, logo, legalName, contactLine, fmtDate,
// signedDate, signers, Joined) passed in by TrialCertificateSheet (no circular import).
import { sameId } from "../../utils/sameId.js";
import React from "react";
import { TcHeadQr } from "./TcVideoQr.jsx";   // 2026-12-14 (owner 17:56): QR of the trial video; 2026-12-21 (owner 18:18): top-right of the details
import { ttFields, ttSection, ttSpeeds, ttValueText } from "../../utils/trialTemplate.js";

export function TcTemplateSheet({ machine, cert, tpl, remarks = "", embedded = false, company = null, signatures = false, kit }) {
  const c = cert || {};
  const { Field, Sig, Seal, sigSrc, logo, legalName, contactLine, fmtDate, signedDate, signers, Joined } = kit;
  const title = (id) => (ttSection(tpl, id) || {}).label || "";
  const details = ttFields(tpl, "details");
  const speeds = ttSpeeds(tpl);
  const kh = ttFields(tpl, "khakhra");
  const bh = ttFields(tpl, "bhakhri");
  const cps = ttFields(tpl, "checks");
  const el = ttFields(tpl, "electrical");
  const signExtra = ttFields(tpl, "sign").filter((f) => f.custom);
  const noteOn = ttFields(tpl, "sign").some((f) => sameId(f.id, "note"));
  const has = (sec, fields, sp = [""]) => fields.some((f) => sp.some((s) => String(ttValueText(c, sec, f, s) || "").trim() !== "" && ttValueText(c, sec, f, s) !== "Not checked"));
  const empty = <div className="tc-note tc-muted">No values recorded.</div>;
  const pairs = (list) => Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => [list[i], list[i + Math.ceil(list.length / 2)]]);
  const coKeys = new Set(ttFields(tpl, "sign").filter((f) => !f.custom).map((f) => f.id));
  const sg = signers(c).filter((g) => g.key === "main" || coKeys.has(g.key))
    .map((g) => (g.key === "main" ? g : { ...g, title: (ttSection(tpl, "sign").fields.find((f) => sameId(f.id, g.key)) || {}).label || g.title }));
  const dateField = details.find((f) => sameId(f.id, "trialDate"));
  const otherDetails = details.filter((f) => !sameId(f.id, "trialDate"));

  return (
    <div className={`tc-sheet${embedded ? " tc-embedded" : ""}${!embedded && company ? " tc-has-lh" : ""}`} data-tc-template-sheet="">
      {!embedded && company && (
        <div className="tc-lh">
          <img src={company.logo || logo} alt="SHANTAZ" className="tc-lh-logo" />
          <div className="tc-lh-name">{company.name || legalName}</div>
          <div className="tc-lh-rule" aria-hidden="true" />
          {[company.address, contactLine(company)].filter(Boolean).map((l, i) => <div key={i} className="tc-lh-line">{l}</div>)}
        </div>
      )}
      {!embedded && company && <Seal />}
      {!embedded && <div className="tc-title">MACHINE TRIAL CERTIFICATE</div>}
      {!embedded && <div className="tc-rule" />}

      <TcHeadQr cert={c}>
      {embedded ? (
        <div className="tc-head tc-head-1">{dateField && <Field label={dateField.label} value={fmtDate(c.trialDate)} />}</div>
      ) : (
        <div className="tc-head">
          <Field label="Equipment" value={machine.bomLabel || machine.bomKey} />
          <Field label="Sr. No" value={machine.serialNo} />
          <Field label="Model No" value={machine.bomKey} />
          {dateField && <Field label={dateField.label} value={fmtDate(c.trialDate)} />}
        </div>
      )}
      </TcHeadQr>
      <Joined cert={c} />
      {otherDetails.length > 0 && (
        <div className="tc-head" style={{ marginTop: "2mm" }}>
          {otherDetails.map((f) => <Field key={f.id} label={f.label} value={ttValueText(c, "details", f)} />)}
        </div>
      )}

      {kh.length > 0 && speeds.length > 0 && (<>
        <div className="tc-sec">{title("khakhra")}</div>
        {embedded && !has("khakhra", kh, speeds.map((s) => s.id)) ? empty : (
          <table>
            <colgroup><col style={{ width: "34%" }} />{speeds.map((s) => <col key={s.id} />)}</colgroup>
            <thead><tr><th>Parameter</th>{speeds.map((s) => <th key={s.id} className="tc-num">{s.label}</th>)}</tr></thead>
            <tbody>
              {kh.map((f) => (
                <tr key={f.id}><td className="tc-lbl">{f.label}</td>{speeds.map((s) => <td key={s.id} className="tc-num tc-val">{ttValueText(c, "khakhra", f, s.id)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        )}
      </>)}

      {bh.length > 0 && (<>
        <div className="tc-sec">{title("bhakhri")}</div>
        {embedded && !has("bhakhri", bh) ? empty : (
          <table>
            <colgroup><col style={{ width: "30%" }} /><col style={{ width: "20%" }} /><col style={{ width: "30%" }} /><col style={{ width: "20%" }} /></colgroup>
            <thead><tr><th>Parameter</th><th className="tc-num">Value</th><th>Parameter</th><th className="tc-num">Value</th></tr></thead>
            <tbody>
              {pairs(bh).map(([a, b], i) => (
                <tr key={i}>
                  <td className="tc-lbl">{a.label}</td><td className="tc-num tc-val">{ttValueText(c, "bhakhri", a)}</td>
                  <td className="tc-lbl">{b ? b.label : ""}</td><td className="tc-num tc-val">{b ? ttValueText(c, "bhakhri", b) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>)}

      {cps.length > 0 && (<>
        <div className="tc-sec">{title("checks")}</div>
        <table>
          <colgroup><col style={{ width: "7%" }} /><col style={{ width: "31%" }} /><col style={{ width: "17%" }} /><col style={{ width: "7%" }} /><col style={{ width: "31%" }} /><col style={{ width: "17%" }} /></colgroup>
          <thead><tr><th className="tc-num">No.</th><th>Check point</th><th>Result / Value</th><th className="tc-num">No.</th><th>Check point</th><th>Result / Value</th></tr></thead>
          <tbody>
            {pairs(cps).map(([a, b], i) => {
              const half = Math.ceil(cps.length / 2);
              const cell = (f, n) => {
                if (!f) return [<td key="n" />, <td key="l" />, <td key="v" />];
                const t = ttValueText(c, "checks", f);
                return [<td key="n" className="tc-num">{n}</td>, <td key="l">{f.label}</td>, <td key="v" className={t === "Not checked" ? "tc-muted" : "tc-val"}>{t}</td>];
              };
              return <tr key={i}>{cell(a, i + 1)}{cell(b, i + 1 + half)}</tr>;
            })}
          </tbody>
        </table>
      </>)}

      {el.length > 0 && (<>
        <div className="tc-sec">{title("electrical")}</div>
        {embedded && !has("electrical", el) ? empty : (
          <table>
            <thead><tr>{el.map((f) => <th key={f.id} className="tc-num">{f.label}</th>)}</tr></thead>
            <tbody><tr>{el.map((f) => <td key={f.id} className="tc-num tc-val">{ttValueText(c, "electrical", f)}</td>)}</tr></tbody>
          </table>
        )}
      </>)}

      {signExtra.length > 0 && (
        <table style={{ marginTop: "3mm" }}>
          <tbody>{signExtra.map((f) => <tr key={f.id}><td className="tc-lbl" style={{ width: "34%" }}>{f.label}</td><td className="tc-val">{ttValueText(c, "sign", f)}</td></tr>)}</tbody>
        </table>
      )}

      <div className="tc-sec">Remarks</div>
      <div className="tc-note">
        {remarks ? <div><b>Overrun explanation:</b> {remarks}</div> : null}
        {noteOn && c.note ? <div><b>{(ttSection(tpl, "sign").fields.find((f) => sameId(f.id, "note")) || {}).label || "Note"}:</b> {c.note}</div> : null}
        {!remarks && !(noteOn && c.note) ? <span className="tc-muted">No remarks.</span> : null}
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
          <span>Machine Trial Certificate · computer-generated document</span>
          <span>{machine.bomKey}{machine.serialNo ? " · S/N " + machine.serialNo : ""}</span>
        </div>
      )}
    </div>
  );
}
