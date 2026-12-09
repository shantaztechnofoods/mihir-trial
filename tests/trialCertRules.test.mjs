// Trial Certificate go-live fixes (fix/trial-cert-ready):
//  1. Trial → Ready over the limit needs a typed reason (DB check handover_narration_when_over).
//  2. A correction (editOnly) never asks for an overrun reason.
//  3. A tap outside the form does not close it.
//  4. Signature date = first signed date (signedAt), not updatedAt.
//  5. A failed correction save restores the old certificate on screen.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const {
  TC_REASON_REQUIRED_TEXT, tcNeedsReason, tcConfirmBlock, tcStampSigned, tcSignedDate,
} = await import("../src/modules/trial-certificate/certRules.js");

test("reason required only for a real Trial → Ready overrun", () => {
  assert.equal(tcNeedsReason({ isOverrun: true, editOnly: false }), true);
  assert.equal(tcNeedsReason({ isOverrun: false, editOnly: false }), false);
  assert.equal(tcNeedsReason({ isOverrun: true, editOnly: true }), false, "edit of a Ready machine has no overrun");
});

test("Confirm is blocked until a non-blank reason is typed", () => {
  assert.equal(TC_REASON_REQUIRED_TEXT, "Trial took longer than the target — write the reason to continue.");
  assert.equal(tcConfirmBlock({ isOverrun: true, editOnly: false, narration: "" }), TC_REASON_REQUIRED_TEXT);
  assert.equal(tcConfirmBlock({ isOverrun: true, editOnly: false, narration: "   " }), TC_REASON_REQUIRED_TEXT);
  assert.equal(tcConfirmBlock({ isOverrun: true, editOnly: false, narration: null }), TC_REASON_REQUIRED_TEXT);
  assert.equal(tcConfirmBlock({ isOverrun: true, editOnly: false, narration: "motor late" }), "");
  assert.equal(tcConfirmBlock({ isOverrun: false, editOnly: false, narration: "" }), "");
  assert.equal(tcConfirmBlock({ isOverrun: true, editOnly: true, narration: "" }), "");
});

test("signedAt is set once and never moved by later edits", () => {
  const t1 = "2026-12-01T10:00:00.000Z", t2 = "2026-12-06T09:00:00.000Z";
  assert.equal(tcStampSigned(null, { trialByName: "A" }, t1).signedAt, undefined, "no signature, no signed date");
  const first = tcStampSigned(null, { trialBySignature: "<svg/>" }, t1);
  assert.equal(first.signedAt, t1);
  const edited = tcStampSigned(first, { ...first, note: "x", updatedAt: t2 }, t2);
  assert.equal(edited.signedAt, t1);
  // a client sending a different signedAt cannot move it once stored
  assert.equal(tcStampSigned(first, { ...first, signedAt: t2 }, t2).signedAt, t1);
  // legacy cert without signedAt, signed later → stamped at that save
  assert.equal(tcStampSigned({ trialDate: "2026-11-30" }, { checkBySignature: "<svg/>" }, t2).signedAt, t2);
});

test("printed signature date uses signedAt, never updatedAt", () => {
  assert.equal(tcSignedDate({ signedAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-06T00:00:00Z", trialDate: "2026-11-30" }), "2026-12-01T10:00:00Z");
  assert.equal(tcSignedDate({ updatedAt: "2026-12-06T00:00:00Z", trialDate: "2026-11-30" }), "2026-11-30");
  assert.equal(tcSignedDate(null), "");
  const sheet = rd("src/modules/trial-certificate/TrialCertificateSheet.jsx");
  assert.ok(!/rptFmtD\(c\.updatedAt/.test(sheet), "signature date must not follow updatedAt");
  // 2026-12-09 — one signer box per person who signed (main, Helper, Helper 2), each dated by tcSignedDate.
  assert.equal((sheet.match(/rptFmtD\(tcSignedDate\(c\)\)/g) || []).length, 1);
  assert.match(sheet, /tcSigners\(c\)\.map\(\(g\) => \(\s*<TcSheetSig key=\{g\.key\} title=\{g\.title\} name=\{g\.name\} sig=\{g\.sig\} date=\{rptFmtD\(tcSignedDate\(c\)\)\} \/>/);
});

test("modal: reason box on both steps, Confirm disabled, no outside-tap close, no window.confirm", () => {
  const src = rd("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.ok(/disabled=\{busy \|\| !confirmed \|\| !!reasonBlock\}/.test(src), "Confirm disabled while the reason is missing");
  const preview = src.slice(src.indexOf("const renderPreview"), src.indexOf("return (", src.indexOf("const renderPreview") + 30));
  assert.ok(preview.includes("renderReason()"), "reason box shown on the Preview step");
  const edit = src.slice(src.indexOf("const renderEdit"), src.indexOf("const renderPreview"));
  assert.ok(edit.includes("renderReason()"), "reason box shown on the Edit step");
  assert.ok(/const renderReason = \(\) => needReason &&/.test(src), "no reason box when not needed (edit mode)");
  assert.ok(!/e\.target === e\.currentTarget && !busy && onClose\(\)/.test(src), "outside tap must not close the form");
  assert.ok(!/window\.confirm/.test(src));
  assert.ok(src.includes("tcStampSigned(initialCert, cert,"), "submit keeps the original signed date");
});

test("MachinePage sends a trimmed reason or null (no whitespace-only narration)", () => {
  const mp = rd("src/modules/machine-tracker/MachinePage.jsx");
  const fn = mp.slice(mp.indexOf("const submitTrialCertificate"), mp.indexOf("const submitFinishTransfer"));
  assert.ok(fn.includes('overrunNarration: String(narration || "").trim() || null'));
});

// ── handler: rollback on failed save + signedAt kept ─────────────────────
let updateResult = { success: true };
const updates = [];
mock.module(new URL("../src/stores/machinesStore.js", import.meta.url).href, {
  namedExports: { updateMachine: async (id, u) => { updates.push([id, u]); return updateResult; } },
});
mock.module(new URL("../src/utils/handoverLogic.js", import.meta.url).href, {
  namedExports: { canFinishTransfer: () => true },
});
const { createTrialCertificateHandlers } = await import("../src/modules/trial-certificate/handlers.js");

function harness(oldCert) {
  let log = [{ id: 7, bomKey: "BOM-1", serialNo: "S1", trialCertificate: oldCert }];
  const audits = [];
  const shell = {
    authCanDo: () => true, currentUser: { id: "u1" }, logAudit: (e) => audits.push(e),
    machineLog: log, setMachineLog: (fn) => { log = fn(log); },
  };
  return { h: createTrialCertificateHandlers(shell), get log() { return log; }, audits };
}

test("failed correction save restores the old certificate on screen", async () => {
  const old = { trialByName: "A", trialBySignature: "<svg/>", signedAt: "2026-12-01T10:00:00.000Z" };
  const H = harness(old);
  updateResult = { success: false, error: "network" };
  const r = await H.h.handleUpdateTrialCertificate(7, { ...old, note: "changed" });
  assert.equal(r.success, false);
  assert.equal(H.log[0].trialCertificate, old, "old certificate is back");
  assert.equal(H.audits.length, 0);
});

test("successful correction keeps signedAt and moves updatedAt", async () => {
  const old = { trialByName: "A", trialBySignature: "<svg/>", signedAt: "2026-12-01T10:00:00.000Z" };
  const H = harness(old);
  updateResult = { success: true };
  const r = await H.h.handleUpdateTrialCertificate(7, { ...old, note: "changed" });
  assert.equal(r.success, true);
  const saved = H.log[0].trialCertificate;
  assert.equal(saved.signedAt, old.signedAt);
  assert.ok(saved.updatedAt && saved.updatedAt !== old.signedAt);
  assert.equal(saved.note, "changed");
  assert.equal(updates.at(-1)[1].trialCertificate.signedAt, old.signedAt);
  assert.equal(H.audits[0].type, "trial_certificate_updated");
});
