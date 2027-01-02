// src/modules/reports/CombinedMachineReport.jsx — ONE Company or Customer report for 2–3 joined machines
// (2027-01-02, owner 2027-01-01 09:59: "Combined report for 2–3 joined machines").
// One letterhead (real logo + company), the list of machines in the joined set, then every machine's own
// report part — reused from AtoZMachineReport / CustomerMachineReport with groupPart, so each part has the
// same sections, the same Report Master switches and the same customer locks as the single report — each
// part on a new A4 page, and the joined Trial Certificate printed ONCE at the end. Read-only: nothing is written.
import React from "react";
import { AtoZMachineReport } from "./AtoZMachineReport.jsx";
import { CustomerMachineReport } from "./MachineReports.jsx";
import { RptPageStyle } from "./reportParts.jsx";
import { R4Header, R4Pill, R4Sec } from "./reportFlow.jsx";
import { rptCompany } from "./reportFormat.js";
import { buildCombinedReport } from "./combinedReportBuild.js";
import { TC_SHEET_CSS, TrialCertificateSheet } from "../trial-certificate/index.js";
import { RPT_LEGAL_NAME, rptFmtD, rptFmtDT } from "../../shared/printFormat.js";
import "./combinedReport.css";

export function CombinedMachineReport({ kind = "company", machineId, machineLog = [], bomDefs = {}, settings = {}, generatedBy = "", groupRows = null, ...rest }) {
  const machine = (machineLog || []).find((m) => String(m.id) === String(machineId)) || null;
  const rpt = buildCombinedReport({ kind, machine, machineLog, bomDefs, settings, groupRows,
    handovers: rest.handovers, checklistResponses: rest.checklistResponses, pendingHandoverItems: rest.pendingHandoverItems });
  if (!rpt) return <p className="mr-empty" data-combined-report-empty>This machine is not joined with another machine, so it has no combined report.</p>;
  // Some machines of the set are hidden from this login (another department): never print a silently partial report.
  if (rpt.partial) return (
    <div className="mr-empty" role="alert" data-combined-report-partial>
      <p><b>Not all machines of this set are visible to you.</b> The combined report needs every machine of {rpt.title}.</p>
      <p>Not visible to you: {rpt.missing.map((m) => `${m.bomKey || "Machine"}${m.serialNo ? ` ${m.serialNo}` : ""}${m.currentDepartment ? ` (now in ${m.currentDepartment})` : ""}`).join(", ")}.</p>
      <p>Ask an Admin or the Production Head to open it, or use this machine's own report.</p>
    </div>
  );
  const customer = kind === "customer";
  const company = rptCompany(settings);
  const name = company.name || RPT_LEGAL_NAME;
  const n = rpt.rows.length;
  const head = customer ? "Machine build and quality record" : "Machine production report";
  const shared = rpt.sharedCert;
  const sharedLabels = shared ? shared.labels : [];   // from the certificate itself
  const allCovered = shared && shared.coveredIds.length === n && !shared.notInSet.length;
  const common = { machineLog, bomDefs, settings, generatedBy, ...rest };
  return (
    <div className={customer ? "mr-doc rpt-doc rpt-customer r4-doc r4-combined" : "mr-doc r4-doc r4-company r4-combined"}
         data-report-kind={customer ? "customer" : undefined} data-machine-report={customer ? undefined : ""}
         data-combined-report={kind} data-combined-size={n}>
      <RptPageStyle page={customer ? "customer-report" : "machine-report"} head={`${name} · ${head} · Combined`} refText={customer ? rpt.ref : `${rpt.ref} · Internal`}
                    foot={customer ? "Thank you for choosing Shantaz · Generated from ERP records" : "Generated from ERP records · Confidential, internal use only"} />
      <table className="mr-frame">
        <thead><tr><td><div className="mr-runhead"><span>{name} · {head} · Combined</span><span className="mr-mono">{rpt.ref}</span></div></td></tr></thead>
        <tbody><tr><td>
          <div data-report-header data-combined-header>
            <R4Header company={company} internal={!customer} refText={rpt.ref} dateText={rptFmtD(new Date())}
              kindLine={rpt.kindLine} kindAttr={{ "data-report-title": "" }} machineName={rpt.title}
              photoUrl={rpt.photoUrl} photoAlt={`${rpt.title} machines`}
              idParts={rpt.rows.map((r) => <>{r.bomKey} <b className="r4-mono">{r.serialNo || "—"}</b></>)}
              verdict={rpt.verdict} verdictAttr={{ "data-report-status": "" }} />
          </div>
          <R4Sec n="A" title="Machines in this joined set" count={`${n} machines`} attr={{ "data-combined-members": "" }}
                 intro={`These machines work together as one set, so they share this report. Each machine's own record follows, one after the other.${shared ? ` The joined trial certificate covers ${allCovered ? `all ${n} machines` : sharedLabels.join(" + ")} and is printed once, at the end.` : ""}`}>
            <table className="r4-t">
              <thead><tr><th className="num">No.</th><th>Machine</th><th>Model</th><th>Serial no.</th><th>Status</th>{rpt.rows.some((r) => r.cert) ? <th>Trial certificate</th> : null}</tr></thead>
              <tbody>
                {rpt.rows.map((r) => (
                  <tr key={r.id} data-combined-member={r.id}>
                    <td data-l="No." className="num r4-mono">{r.no}</td>
                    <td data-l="Machine"><b>{r.name}</b></td>
                    <td data-l="Model">{r.bomKey}</td>
                    <td data-l="Serial no." className="r4-mono">{r.serialNo || "—"}</td>
                    <td data-l="Status">{r.done ? <R4Pill tone="ok" icon="check">{r.status}</R4Pill> : <R4Pill tone="warn" icon="clock">{r.status}</R4Pill>}</td>
                    {rpt.rows.some((x) => x.cert) ? <td data-l="Trial certificate">{r.cert || "—"}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </R4Sec>
          {rpt.rows.map((r, i) => {
            const part = { index: i + 1, total: n, hideTrial: r.hideTrial };
            return (
              <div key={r.id} className="r4-combined-part" data-combined-part={r.id}>
                <div className="r4-part-band" data-combined-band>
                  <span className="r4-part-no">Machine {r.no} of {n}</span>
                  <span className="r4-part-id">{r.name} · {r.bomKey}{r.serialNo ? <> · S/N <b className="r4-mono">{r.serialNo}</b></> : null}</span>
                </div>
                {customer
                  ? <CustomerMachineReport machineId={r.id} groupPart={part} {...common} />
                  : <AtoZMachineReport machineId={r.id} groupPart={part} {...common} />}
              </div>
            );
          })}
          {shared && (
            <div className="r4-combined-part r4-combined-cert" data-combined-cert>
              <R4Sec n="T" title="Joined trial certificate" cls="mr-cert-sec" attr={{ "data-report-trial": "" }}
                     extra={<R4Pill tone="blue" icon="check">Certificate issued · {rptFmtD(shared.cert.trialDate || shared.cert.updatedAt)}</R4Pill>}
                     intro={`One trial certificate covers ${sharedLabels.join(" + ")}, tested together. It is part of this report; no separate certificate is ${customer ? "sent" : "issued"}.`}>
                {shared.notInSet.length ? <p className="r4-combined-note" data-combined-cert-mismatch>This certificate also names {shared.notInSet.join(" + ")}, which {shared.notInSet.length === 1 ? "is" : "are"} no longer joined with this set.</p> : null}
                <div className="mr-cert"><style>{TC_SHEET_CSS}</style><TrialCertificateSheet machine={shared.machine} cert={shared.cert} embedded signatures company={company} /></div>
              </R4Sec>
            </div>
          )}
          <div className="mr-footnote" data-report-generated>Combined report for {n} joined machines, generated from ERP records on {rptFmtDT(new Date())}{generatedBy && !customer ? ` by ${generatedBy}` : ""}. Ref {rpt.ref}.{customer ? " Thank you for choosing Shantaz." : " Nothing in this report was typed in by hand."}</div>
        </td></tr></tbody>
      </table>
    </div>
  );
}
