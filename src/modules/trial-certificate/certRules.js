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
  else if (!next.signedAt && (next.trialBySignature || next.checkBySignature || next.helper2Signature)) next.signedAt = nowIso;
  return next;
}

// Date printed under the signatures: the original signed date, never updatedAt.
export function tcSignedDate(cert) {
  const c = cert || {};
  return c.signedAt || c.trialDate || "";
}

// 2026-12-09 (owner, 12:22 IST) — sign-off: ONE main signer ("Machine Set and
// Trial By", name + signature, required to confirm) and up to two optional
// co-signers. "Check By Service Engineer" keeps the stored fields checkByName /
// checkBySignature; "Assisted By (Technician)" (owner 2026-12-09 13:22) is
// helper2Name / helper2Signature in the same certificate JSON.
export const TC_MAIN_SIGNER_TITLE = "Machine Set and Trial By";
export const TC_CHECK_TITLE = "Check By Service Engineer";
export const TC_ASSIST_TITLE = "Assisted By (Technician)";
export const TC_MAIN_SIGN_TEXT = "Add the main signer (Machine Set and Trial By): name and signature are required to confirm.";

const tcFilled = (v) => String(v == null ? "" : v).trim() !== "";

// What the main signer still lacks: [] | ["name"] | ["signature"] | ["name", "signature"].
// Only a new Confirm checks this; opening or printing an old certificate never does.
export function tcMainSignMissing(cert) {
  const c = cert || {};
  const out = [];
  if (!tcFilled(c.trialByName)) out.push("name");
  if (!tcFilled(c.trialBySignature)) out.push("signature");
  return out;
}

// The people shown on a certificate's sign-off, in order. The main signer is
// always listed (an old certificate without one still prints its blank line);
// a co-signer is listed only when a signature was given (a name alone is not a
// signature) — so a report shows exactly 1, 2 or 3 signers to match the data.
export function tcSigners(cert) {
  const c = cert || {};
  const list = [{ key: "main", title: TC_MAIN_SIGNER_TITLE, role: "machine set and trial", name: c.trialByName || "", sig: c.trialBySignature || "" }];
  if (tcFilled(c.checkBySignature))
    list.push({ key: "check", title: TC_CHECK_TITLE, role: "service engineer check", name: c.checkByName || "", sig: c.checkBySignature || "" });
  if (tcFilled(c.helper2Signature))
    list.push({ key: "assist", title: TC_ASSIST_TITLE, role: "assisted by technician", name: c.helper2Name || "", sig: c.helper2Signature || "" });
  return list;
}
