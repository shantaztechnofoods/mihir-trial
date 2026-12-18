// src/modules/machine-tracker/gatePassPrint.js — 2026-12-18 (owner 11:18 IST, item 11): the gate pass print.
// Same method as the Trial Certificate print (printTrialCertificate): a clean print window with only the A4 page,
// company letterhead from shared/printFormat.js + rptCompany(settings), a "Print / Save as PDF" bar. Nothing is saved.
// gatePassHtml() is pure (unit tested); openGatePass() opens the window.
import { RPT_LEGAL_NAME, rptContactLine, rptFmtD, rptFmtDT } from "../../shared/printFormat.js";
import { svgDataUri } from "../../shared/format.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const CSS =
  "@page{size:A4 portrait;margin:14mm}" +
  "html,body{margin:0;padding:0;background:#fff;color:#0f172a;font:13px/1.45 Inter,Arial,Helvetica,sans-serif}" +
  ".gp-bar{display:flex;justify-content:center;gap:10px;padding:12px;background:#f1f5f9;border-bottom:1px solid #cbd5e1}" +
  ".gp-bar button{min-height:44px;padding:8px 20px;border:1px solid #334155;background:#fff;color:#0f172a;border-radius:8px;cursor:pointer;font:600 14px Arial,Helvetica,sans-serif}" +
  ".gp-bar button.primary{background:#0f172a;color:#fff}" +
  ".gp-page{max-width:182mm;margin:18px auto;padding:0}" +
  ".gp-head{display:flex;align-items:center;gap:14px;border-bottom:2px solid #0f172a;padding-bottom:10px}" +
  ".gp-head img{height:48px}.gp-co{flex:1}.gp-co b{display:block;font-size:18px;letter-spacing:.02em}.gp-co span{display:block;font-size:12px;color:#475569}" +
  ".gp-title{display:flex;justify-content:space-between;align-items:flex-end;margin:16px 0 12px}" +
  ".gp-title h1{margin:0;font-size:22px;letter-spacing:.06em}.gp-no{text-align:right}.gp-no b{display:block;font:700 20px ui-monospace,Menlo,Consolas,monospace}.gp-no span{font-size:12px;color:#475569}" +
  "table.gp{width:100%;border-collapse:collapse;margin-bottom:14px}table.gp th,table.gp td{border:1px solid #cbd5e1;padding:8px 10px;text-align:left;vertical-align:top}" +
  "table.gp th{width:34%;background:#f8fafc;font-size:12px;color:#334155;font-weight:700}table.gp td{font-size:13px;font-weight:600}" +
  ".gp-mono{font-family:ui-monospace,Menlo,Consolas,monospace}" +
  ".gp-notes{border:1px solid #cbd5e1;padding:8px 10px;min-height:40px;margin-bottom:18px;white-space:pre-wrap}" +
  ".gp-signs{display:flex;gap:18px;margin-top:26px}.gp-sign{flex:1;border-top:1px solid #0f172a;padding-top:6px;font-size:12px;color:#334155;min-height:70px;position:relative}" +
  ".gp-sign img{position:absolute;bottom:100%;left:0;max-height:56px;max-width:100%}" +
  ".gp-foot{margin-top:22px;font-size:11px;color:#64748b;text-align:center}" +
  "@media print{.gp-bar{display:none}.gp-page{margin:0 auto}}";

/** The whole gate pass page as HTML (pure). */
export function gatePassHtml({ machine, record, company = null, members = null } = {}) {
  const m = machine || {}, d = record || {}, co = company || {};
  const serials = (Array.isArray(members) && members.length ? members : [m]).map((x) => x && x.serialNo).filter(Boolean);
  const row = (k, v, mono = false) => `<tr><th>${esc(k)}</th><td${mono ? " class='gp-mono'" : ""}>${esc(v) || "—"}</td></tr>`;
  const driver = [d.driverName, d.driverPhone].filter(Boolean).join(" · ");
  const sig = d.signatureSvg ? `<img alt='Signature' src='${esc(svgDataUri(d.signatureSvg))}'/>` : "";
  return (
    "<div class='gp-page' data-gate-pass='" + esc(d.gatePassNo) + "'>" +
    "<div class='gp-head'>" + (co.logo ? `<img alt='' src='${esc(co.logo)}'/>` : "") +
      `<div class='gp-co'><b>${esc(co.name || RPT_LEGAL_NAME)}</b>${co.address ? `<span>${esc(co.address)}</span>` : ""}<span>${esc(rptContactLine(co))}</span></div></div>` +
    "<div class='gp-title'><h1>GATE PASS</h1>" +
      `<div class='gp-no'><b>${esc(d.gatePassNo)}</b><span>Date: ${esc(rptFmtD(d.dispatchDate))}</span></div></div>` +
    "<table class='gp'>" +
      row("Customer", d.customer) +
      row("Delivery address", d.address) +
      row("Machine model", [m.bomKey, m.bomLabel].filter(Boolean).join(" · ")) +
      row(serials.length > 1 ? "Serial numbers" : "Serial number", serials.join(", "), true) +
      row("Vehicle number", d.vehicleNo, true) +
      row("Driver", driver) +
      row("Transporter", d.transporter) +
      row("Invoice / challan no.", d.invoiceNo, true) +
    "</table>" +
    (d.notes ? `<div class='gp-notes'><b>Notes:</b> ${esc(d.notes)}</div>` : "") +
    "<div class='gp-signs'>" +
      `<div class='gp-sign'>${sig}Prepared by: <b>${esc(d.dispatchedByName)}</b><br/>${esc(rptFmtDT(d.dispatchedAt))}</div>` +
      "<div class='gp-sign'>Security / gate</div>" +
      "<div class='gp-sign'>Received by (driver)</div>" +
    "</div>" +
    `<div class='gp-foot'>This gate pass allows the machine listed above to leave the factory. ${esc(co.name || RPT_LEGAL_NAME)}</div>` +
    "</div>"
  );
}

/** Opens the print window (returns false when the browser blocked the pop-up). */
export function openGatePass(args) {
  const w = typeof window !== "undefined" ? window.open("", "_blank", "width=900,height=1000") : null;
  if (!w) return false;
  const no = (args && args.record && args.record.gatePassNo) || "Gate-pass";
  w.document.open();
  w.document.write(
    "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'/><meta name='viewport' content='width=device-width,initial-scale=1'/>" +
    "<title>" + esc(no) + "</title><style>" + CSS + "</style></head><body>" +
    "<div class='gp-bar'><button class='primary' onclick='window.print()'>Print / Save as PDF</button><button onclick='window.close()'>Close</button></div>" +
    gatePassHtml(args) + "</body></html>"
  );
  w.document.close();
  return true;
}
