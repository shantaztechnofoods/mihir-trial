// src/modules/reports/combinedReportBuild.js — what the Combined report for joined machines prints
// (2027-01-02, owner 2027-01-01 09:59). Loads with the report (CombinedMachineReport.jsx), not with the button.
// Pure helpers (no React, no store) — tests/combinedReport.test.mjs.

import { resolveReportMaster, reportShows } from "./reportMaster.js";
import { byId, idText, joinedReportMembers, combinedReportRef } from "./combinedReport.js";

const certIds = (cert) => {
  const list = cert && cert.trialGroup && Array.isArray(cert.trialGroup.machines) ? cert.trialGroup.machines.filter(Boolean) : [];
  return list.length >= 2 ? list.map((x) => idText(x.id)).filter(Boolean).sort() : [];
};
const certTime = (cert) => Date.parse((cert && (cert.updatedAt || cert.trialDate)) || "") || 0;

/** Which Trial Certificate prints where. A joined certificate (cert.trialGroup, saved on every
 *  member) that covers 2+ members of this set prints ONCE, in the shared section — the newest copy.
 *  Any other certificate stays inside its own machine's part.
 *  → { shared: { cert, machine, coveredIds } | null, hideInPart: Set<id> } */
export function combinedCertPlan(members) {
  const inSet = new Set((members || []).map((m) => idText(m.id)));
  const groups = new Map();
  for (const m of members || []) {
    const ids = certIds(m.trialCertificate);
    const covered = ids.filter((i) => inSet.has(i));
    if (!ids.length || covered.length < 2 || !covered.includes(idText(m.id))) continue;
    const key = ids.join(",");
    const g = groups.get(key) || { key, holders: [], coveredIds: covered };
    g.holders.push(m); groups.set(key, g);
  }
  // The group covering most members wins (normally there is exactly one).
  const best = [...groups.values()].sort((a, b) => b.coveredIds.length - a.coveredIds.length || b.holders.length - a.holders.length)[0];
  if (!best) return { shared: null, hideInPart: new Set() };
  const holder = best.holders.slice().sort((a, b) => certTime(b.trialCertificate) - certTime(a.trialCertificate) || byId(a, b))[0];
  return { shared: { cert: holder.trialCertificate, machine: holder, coveredIds: best.coveredIds }, hideInPart: new Set(best.holders.map((m) => idText(m.id))) };
}

const isReadyM = (m) => !!m && m.status === "completed";

/** Everything the combined report prints above and around the member parts.
 *  kind: "company" | "customer". Internal facts never appear on the customer cover. */
export function buildCombinedReport({ kind = "company", machine, machineLog = [], bomDefs = {}, settings = {} } = {}) {
  const members = joinedReportMembers(machineLog, machine);
  if (members.length < 2) return null;
  const master = resolveReportMaster((settings && settings.report) || {});
  const on = (key) => reportShows(master, kind, key);
  const plan = combinedCertPlan(members);
  const rows = members.map((m, i) => {
    const bom = (bomDefs && bomDefs[m.bomKey]) || {};
    const ready = isReadyM(m);
    const dept = ready ? "Ready" : (m.currentDepartment || m.stage || "");
    return {
      no: i + 1,
      id: m.id,
      bomKey: m.bomKey || "",
      name: m.bomLabel || bom.label || m.bomKey || "Machine",
      serialNo: m.serialNo || "",
      photoUrl: bom.photoUrl || "",
      ready,
      status: ready ? "Ready for dispatch" : `In production · ${dept === "Ready" ? "Final inspection" : dept || "—"}`,
      cert: on("trial") ? (plan.hideInPart.has(idText(m.id)) ? "Joined certificate" : m.trialCertificate ? "Own certificate" : "Not yet issued") : "",
      hideTrial: plan.hideInPart.has(idText(m.id)),
    };
  });
  const readyCount = rows.filter((r) => r.ready).length;
  const verdict = readyCount === rows.length
    ? { tone: "ok", word: `All ${rows.length} machines ready`, sub: "Built, inspected and released as one set" }
    : { tone: "warn", word: readyCount ? `${readyCount} of ${rows.length} ready` : "In production", sub: "This is a progress report for the joined set" };
  return {
    kind,
    members,
    rows,
    title: rows.map((r) => r.bomKey || r.name).join(" + "),
    names: rows.map((r) => r.name),
    ref: combinedReportRef(kind, members),
    verdict,
    photoUrl: (rows.find((r) => r.photoUrl) || {}).photoUrl || "",
    sharedCert: on("trial") ? plan.shared : null,
    kindLine: kind === "customer"
      ? `Machine build and quality record · Combined customer report · ${rows.length} joined machines`
      : `Machine production report · Combined company report · ${rows.length} joined machines`,
  };
}
