// src/modules/trial-certificate/trialGroupCert.jsx — 2026-12-14 (owner 13:54 / 13:57 IST): machines
// joined in Trial (M + R, up to 3; machine_log.trial_group_id, migration 104) share ONE Trial
// Certificate. The certificate saved on each of them carries cert.trialGroup = { id, machines:
// [{ id, bomKey, bomLabel, serialNo }] } (machine-tracker/trialGroupRules.js groupCertificate).
// Pure helpers (tested in node); the screen pieces are in TcJoinedMachines.jsx.

/** The machines a certificate covers when it is a joined trial (2+), else []. */
export function tcJoinedMachines(cert) {
  const list = cert && cert.trialGroup && Array.isArray(cert.trialGroup.machines) ? cert.trialGroup.machines.filter(Boolean) : [];
  return list.length >= 2 ? list : [];
}

/** "M-10 SZKM101026159 + R-10 SZKR101126159" — "" for a single machine. */
export function tcJoinedSerialsText(cert) {
  return tcJoinedMachines(cert).map((m) => `${m.bomKey || "Machine"} ${m.serialNo || `#${m.id}`}`.trim()).join(" + ");
}

/** Preview on the form: the certificate as it will be saved for a joined group (2+ members). */
export function tcWithGroup(cert, members) {
  const list = (members || []).filter(Boolean);
  if (!cert || list.length < 2) return cert;
  return { ...cert, trialGroup: { id: list[0].trialGroupId || null, machines: list.map((m) => ({ id: m.id, bomKey: m.bomKey || "", bomLabel: m.bomLabel || "", serialNo: m.serialNo || "" })) } };
}


/** Ids of the OTHER machines a joined-trial certificate covers (for saving a correction on all of them). */
export function tcGroupPeerIds(cert, machineId) {
  return tcJoinedMachines(cert).map((m) => m && m.id).filter((id) => id != null && String(id) !== String(machineId));
}
