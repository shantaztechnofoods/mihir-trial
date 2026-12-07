// SHANTAZ ERP — Trial Certificate rules (pure, unit-tested in tests/trialCertRules.test.mjs).
// Kept out of the .jsx files so node --test can import them without a JSX loader.

// Same rule as Finish & Transfer: a Trial that ran over its limit needs a
// typed reason before the machine can go to Ready (DB check
// handover_narration_when_over, migration 021).
export const TC_REASON_REQUIRED_TEXT = "Trial took longer than the target — write the reason to continue.";

// A correction of a saved certificate (editOnly) is not a handover, so it has
// no overrun and never asks for a reason.
export function tcNeedsReason({ isOverrun, editOnly }) {
  return !!isOverrun && !editOnly;
}

// "" when Confirm may proceed, otherwise the message to show.
export function tcConfirmBlock({ isOverrun, editOnly, narration }) {
  if (tcNeedsReason({ isOverrun, editOnly }) && !String(narration || "").trim()) return TC_REASON_REQUIRED_TEXT;
  return "";
}

// Keep the date a certificate was first signed. signedAt is set once (the first
// save that carries a signature) and never moved by later edits; updatedAt is
// separate and changes on every save.
// 2026-12-07 — a certificate re-entered in another form (Standard → SRM after the
// BOM switched) is a new signing: the old form's date stays with the old data.
export function tcStampSigned(prevCert, nextCert, nowIso) {
  const next = { ...(nextCert || {}) };
  const sameForm = (prevCert && prevCert.form === "srm") === (next.form === "srm");
  const prevSigned = prevCert && sameForm && prevCert.signedAt;
  if (prevSigned) next.signedAt = prevSigned;
  else if (!next.signedAt && (next.trialBySignature || next.checkBySignature)) next.signedAt = nowIso;
  return next;
}

// Date printed under the signatures: the original signed date, never updatedAt.
export function tcSignedDate(cert) {
  const c = cert || {};
  return c.signedAt || c.trialDate || "";
}

// 2026-12-07 (owner yes, 17:29) — restored b17c8b2 rule that f22a7f6 (PR #35) made
// advisory: the "Trial By" name and signature are REQUIRED before Confirm, on the
// Standard form and the SRM form alike (also when a saved certificate is corrected).
export function tcSignOffMissing(cert) {
  const c = cert || {};
  const out = [];
  if (!String(c.trialByName || "").trim()) out.push("Trial By name");
  if (!String(c.trialBySignature || "").trim()) out.push("Trial By signature");
  return out;
}
