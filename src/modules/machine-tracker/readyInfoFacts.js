// src/modules/machine-tracker/readyInfoFacts.js — 2027-01-02 (owner 13:32): what the "Ready to dispatch" sheet says when
// anyone taps a Ready machine (e.g. TR15) in the Ready to dispatch list. A clear title, ONE line saying what this screen is,
// and the key facts (BOM, serial, trial date / certificate, joined partner). PURE + READ-ONLY: built only from the rows the
// page already holds; no store call, no write, no permission. Rendered by ./ReadyInfoSheet.jsx; tested by
// tests/readyInfoSheet.test.mjs and tests/e2e/prodhead-tidy.mjs.
import { sameId } from "../../utils/sameId.js";
import { trialSignedBy, readyAtOf } from "../../utils/readyPopup.js";
import { rptFmtD } from "../../shared/printFormat.js";

export const READY_INFO_TITLE = "Ready to dispatch";
export const READY_INFO_EXPLAIN = "This machine passed Trial and is in store, ready to dispatch.";

const day = (v) => (v == null || v === "" ? "" : rptFmtD(typeof v === "number" ? new Date(v) : v));   // the one report date format (DD Mon YYYY)

/** The other machines joined with m (same trialGroupId), by serial / BOM — [] when m is not joined. */
export function joinedPartnersOf(m, machineLog) {
  if (!m || !m.trialGroupId) return [];
  return (machineLog || []).filter((x) => x && !sameId(x.id, m.id) && sameId(x.trialGroupId, m.trialGroupId))
    .map((x) => `${x.bomKey || ""}${x.serialNo ? ` · ${x.serialNo}` : ""}`.trim() || `#${x.id}`);
}

/**
 * { title, machine, explain, rows: [{ key, label, value }], hasCertificate }
 * rows: bom, serial, ready, trial, joined (joined only when the machine is joined with another).
 */
export function readyInfoFacts(m, machineLog = []) {
  const x = m || {};
  const cert = x.trialCertificate && typeof x.trialCertificate === "object" ? x.trialCertificate : null;
  const by = trialSignedBy(x);
  const trialDay = cert ? day(cert.trialDate || cert.signedAt || "") : "";
  const trial = cert
    ? ["Passed", trialDay ? `on ${trialDay}` : "", by ? `· signed by ${by}` : "", "· certificate on file"].filter(Boolean).join(" ")
    : "Passed (no certificate on file)";
  const readyAt = readyAtOf({ ...x, status: x.status || "completed" });
  const rows = [
    { key: "bom", label: "BOM", value: `${x.bomKey || "—"}${x.bomLabel ? ` · ${x.bomLabel}` : ""}` },
    { key: "serial", label: "Serial no.", value: x.serialNo || "—" },
    { key: "ready", label: "In store since", value: day(readyAt || x.completedDate) || "—" },
    { key: "trial", label: "Trial", value: trial },
  ];
  const partners = joinedPartnersOf(x, machineLog);
  if (partners.length) rows.push({ key: "joined", label: "Joined with", value: partners.join(", ") });
  return {
    title: READY_INFO_TITLE,
    machine: `${x.bomKey || ""}${x.serialNo ? ` · ${x.serialNo}` : ""}`.trim(),
    explain: READY_INFO_EXPLAIN,
    rows,
    hasCertificate: !!cert,
  };
}
