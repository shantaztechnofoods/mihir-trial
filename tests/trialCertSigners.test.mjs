// 2026-12-09 (owner 12:22 IST) — Trial Certificate sign-off: one MAIN signer
// ("Machine Set and Trial By", name + signature, required on Confirm) and up to
// two optional helpers. Helper 1 = the old checkByName / checkBySignature fields,
// Helper 2 = helper2Name / helper2Signature. Reports show only who signed (1, 2 or 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tcMainSignMissing, tcSigners, tcStampSigned, TC_MAIN_SIGN_TEXT, TC_HELPER_TITLE, TC_HELPER2_TITLE, TC_MAIN_SIGNER_TITLE } from "../src/modules/trial-certificate/certRules.js";
import { mkSrmCert } from "../src/modules/trial-certificate/srmCertRules.js";

const rd = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const SVG = "<svg xmlns='http://www.w3.org/2000/svg'/>";

test("confirm is refused without the main name or the main signature", () => {
  assert.deepEqual(tcMainSignMissing({}), ["name", "signature"]);
  assert.deepEqual(tcMainSignMissing({ trialByName: "  ", trialBySignature: SVG }), ["name"]);
  assert.deepEqual(tcMainSignMissing({ trialByName: "Tina" }), ["signature"]);
  // helpers never stand in for the main signer
  assert.deepEqual(tcMainSignMissing({ checkByName: "S", checkBySignature: SVG, helper2Name: "H", helper2Signature: SVG }), ["name", "signature"]);
  assert.match(TC_MAIN_SIGN_TEXT, /^[\x20-\x7E]+$/, "English only");
});

test("confirm works with the main signer only", () => {
  assert.deepEqual(tcMainSignMissing({ trialByName: "Tina", trialBySignature: SVG }), []);
  const st = tcStampSigned(null, { trialByName: "Tina", trialBySignature: SVG }, "2026-12-09T07:00:00.000Z");
  assert.equal(st.signedAt, "2026-12-09T07:00:00.000Z");
});

test("signers: exactly 1, 2 or 3 to match the data", () => {
  const main = { trialByName: "Tina", trialBySignature: SVG };
  assert.equal(tcSigners(main).length, 1);
  assert.equal(tcSigners({ ...main, checkByName: "Sanjay", checkBySignature: SVG }).length, 2);
  assert.equal(tcSigners({ ...main, helper2Name: "Harish", helper2Signature: SVG }).length, 2);
  const three = tcSigners({ ...main, checkByName: "Sanjay", checkBySignature: SVG, helper2Name: "Harish", helper2Signature: SVG });
  assert.deepEqual(three.map((g) => g.title), [TC_MAIN_SIGNER_TITLE, TC_HELPER_TITLE, TC_HELPER2_TITLE]);
  assert.deepEqual(three.map((g) => g.name), ["Tina", "Sanjay", "Harish"]);
  // empty helper blocks are not shown
  assert.equal(tcSigners({ ...main, checkByName: " ", checkBySignature: "", helper2Name: "", helper2Signature: "" }).length, 1);
  // a helper with a NAME but NO SIGNATURE did not sign: not shown (report shows 1)
  assert.equal(tcSigners({ ...main, checkByName: "Sanjay" }).length, 1);
  assert.equal(tcSigners({ ...main, helper2Name: "Harish" }).length, 1);
  assert.equal(tcSigners({ ...main, checkByName: "Sanjay", helper2Name: "Harish", helper2Signature: SVG }).length, 2);
});

test("an old certificate (checkBy data) renders its second signer as Helper; one without a main sign still prints", () => {
  const old = { trialDate: "2026-11-01", trialByName: "Kiran", trialBySignature: SVG, checkByName: "Service Eng.", checkBySignature: SVG };
  const g = tcSigners(old);
  assert.equal(g.length, 2);
  assert.equal(g[1].title, "Helper");
  assert.equal(g[1].name, "Service Eng.");
  assert.equal(g[1].sig, SVG);
  const noMain = tcSigners({ trialDate: "2026-11-01" });
  assert.equal(noMain.length, 1, "the main line still prints blank on an old certificate");
  assert.equal(noMain[0].name, "");
});

test("SRM and Standard: same fields, Helper 2 starts empty on both", () => {
  const srm = mkSrmCert("2026-12-09");
  assert.equal(srm.helper2Name, ""); assert.equal(srm.helper2Signature, "");
  assert.equal(srm.checkByName, ""); assert.equal(srm.checkBySignature, "");
  const sheet = rd("src/modules/trial-certificate/TrialCertificateSheet.jsx");
  assert.match(sheet, /helper2Name:"", helper2Signature:""/);
  for (const f of ["TrialCertificateSheet.jsx", "SrmCertificateSheet.jsx"]) {
    const s = rd("src/modules/trial-certificate/" + f);
    assert.match(s, /tcSigners\(c\)\.map\(/, `${f} renders only the signers who signed`);
    assert.ok(!s.includes("Check By Service Engineer"), `${f} no longer prints "Check By Service Engineer"`);
  }
});

test("modal: main signer required on Confirm, helpers optional, existing gates kept", () => {
  const m = rd("src/modules/trial-certificate/TrialCertificateModal.jsx");
  const conf = m.slice(m.indexOf("const handleConfirm"), m.indexOf("const renderCpEntry"));
  assert.match(conf, /if \(mainMissing\.length > 0\) \{\s*showStage\("edit"\);\s*setFormError\(TC_MAIN_SIGN_TEXT\);/);
  assert.match(conf, /if \(!confirmed\) return;/, "the 'I have checked' rule is kept");
  assert.match(conf, /if \(reasonBlock\)/); assert.match(conf, /ngMissing\.length > 0/);
  assert.match(m, /data-tc-signer="main"/); assert.match(m, /data-tc-signer="helper"/); assert.match(m, /data-tc-signer="helper2"/);
  assert.match(m, /upd\("checkByName"/, "Helper keeps the stored checkByName field");
  assert.match(m, /renderSig\("helper2Signature"/);
  assert.match(m, /data-cert-submit\n\s+disabled=\{busy \|\| !confirmed \|\| !!reasonBlock\}/);
});

test("reports: signature register lists Helper and Helper 2 only when signed", () => {
  const r = rd("src/modules/reports/reportParts.jsx");
  assert.match(r, /tcSigSrc\(c\.checkBySignature\) \? \{ k: "tc-check", role: "Trial certificate · helper"/);
  assert.match(r, /tcSigSrc\(c\.helper2Signature\) \? \{ k: "tc-helper2", role: "Trial certificate · helper 2"/);
});
