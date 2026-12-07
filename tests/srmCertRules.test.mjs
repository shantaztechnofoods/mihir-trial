// SRM Trial Certificate form, chosen per BOM (2026-12-07): form choice, completeness,
// NG needs a reason, median out-of-range hint, copy-from-last selection, draft autosave,
// and the BOM setting's storage in bom_definitions.dept_durations (no migration).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const R = await import("../src/modules/trial-certificate/srmCertRules.js");
const { tcStampSigned } = await import("../src/modules/trial-certificate/certRules.js");
const rd = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

const filledCert = () => {
  let c = R.mkSrmCert("2026-12-07");
  for (const p of [...R.SRM_PARAM_PATHS, ...R.SRM_CYL_PATHS, ...R.SRM_ELEC_PATHS]) c = R.srmSet(c, p, "10");
  c = R.srmMarkAllOk(R.srmMarkAllOk(c, "checks"), "inspection");
  return { ...c, trialByName: "Tina", trialBySignature: "<svg/>" };
};

test("form choice: SRM only when the BOM says srm (or the saved certificate is SRM); else Standard", () => {
  assert.equal(R.tcFormOf({ trialCertForm: "srm" }), "srm");
  assert.equal(R.tcFormOf({ trialCertForm: "standard" }), "standard");
  assert.equal(R.tcFormOf({ trialCertForm: "SRM-x" }), "standard", "unknown value falls back to Standard");
  assert.equal(R.tcFormOf(null), "standard", "missing BOM falls back to Standard");
  assert.equal(R.tcFormOf({}, null), "standard");
  assert.equal(R.tcFormOf({ trialCertForm: "standard" }, { form: "srm" }), "srm", "a saved SRM certificate stays SRM");
  assert.equal(R.tcFormValue("srm"), "srm");
  assert.equal(R.tcFormValue(undefined), "standard");
});

test("lists: 15 trial check points + 15 inspection points, no brand name", () => {
  assert.equal(R.SRM_CHECKPOINTS.length, 15);
  assert.equal(R.SRM_INSPECTION.length, 15);
  const all = [...R.SRM_CHECKPOINTS, ...R.SRM_INSPECTION].map((x) => x.label).join(" ");
  assert.ok(!/jabson/i.test(all));
  for (const f of ["srmCertRules.js", "SrmCertFields.jsx", "SrmCertificateSheet.jsx", "TrialCertificateModal.jsx"])
    assert.ok(!/jabson/i.test(rd("src/modules/trial-certificate/" + f)), f);
});

test("an existing Standard certificate opens the SRM form empty and is kept untouched", () => {
  const old = { trialDate: "2026-11-01", trialByName: "Old", trialBySignature: "<svg/>", checkPoints: { dbLevel: true }, signedAt: "2026-11-01T10:00:00Z" };
  const s = R.srmInitialCert(old, "2026-12-07");
  assert.equal(s.form, "srm");
  assert.equal(s.trialByName, "");
  assert.equal(s.trialBySignature, "");
  assert.equal(s.trialDate, "2026-12-07");
  assert.equal(s.checkPoints.dbLevel, "");
  assert.equal(s.legacyStandard, old, "old data stored as it was");
  // a saved SRM certificate is filled in again (nested values kept, missing keys added)
  const saved = { form: "srm", trialByName: "A", khakhraMode: { speed2: { mainFrq: "30" } }, legacyStandard: old };
  const again = R.srmInitialCert(saved, "2026-12-07");
  assert.equal(again.khakhraMode.speed2.mainFrq, "30");
  assert.equal(again.khakhraMode.speed1.mainFrq, "");
  assert.equal(again.khakhraMode.speed2.cutter.onTm, "");
  assert.equal(again.legacyStandard, old);
});

test("completeness per section: empty → partial → complete", () => {
  const e = R.srmSectionStatus(R.mkSrmCert("2026-12-07"));
  assert.equal(e.details.state, "complete");
  for (const k of ["khakhra", "bhakhri", "checks", "inspection", "electrical", "signoff"]) assert.equal(e[k].state, "empty", k);
  assert.equal(e.khakhra.total, 30);
  assert.equal(e.bhakhri.total, 10);
  assert.equal(e.checks.total, 15);
  let c = R.srmSet(R.mkSrmCert("2026-12-07"), "khakhraMode.speed1.mainFrq", "25");
  c = R.srmSet(c, "checkPoints.dbLevel", "ok");
  const p = R.srmSectionStatus(c);
  assert.equal(p.khakhra.state, "partial");
  assert.equal(p.checks.state, "partial");
  assert.equal(p.checks.done, 1);
  const f = R.srmSectionStatus(filledCert());
  for (const k of Object.keys(f)) assert.equal(f[k].state, "complete", k);
  assert.deepEqual(R.srmIncomplete(filledCert()), []);
  assert.ok(R.srmIncomplete(R.mkSrmCert()).includes("Sign-off"));
});

test("NG needs a reason: listed until a non-blank remark is written; NG without reason is not done", () => {
  let c = filledCert();
  assert.deepEqual(R.srmNgMissing(c), []);
  c = R.srmSet(c, "checkPoints.cutterHeight", "ng");
  c = R.srmSet(c, "inspection.robotInterlock", "ng");
  const miss = R.srmNgMissing(c);
  assert.deepEqual(miss.map((x) => [x.list, x.key, x.no]), [["checks", "cutterHeight", 4], ["inspection", "robotInterlock", 8]]);
  assert.equal(R.srmSectionStatus(c).checks.state, "partial");
  c = R.srmSet(c, "checkRemarks.cutterHeight", "   ");
  assert.equal(R.srmNgMissing(c).length, 2, "blank reason does not count");
  c = R.srmSet(c, "checkRemarks.cutterHeight", "Too low by 2 mm");
  c = R.srmSet(c, "inspectionRemarks.robotInterlock", "Sensor loose");
  assert.deepEqual(R.srmNgMissing(c), []);
  assert.equal(R.srmSectionStatus(c).checks.state, "complete");
  assert.match(R.SRM_NG_TEXT, /NG point needs a reason/);
});

test("Mark all OK fills every unmarked point and leaves NG points alone", () => {
  let c = R.srmSet(R.mkSrmCert(), "checkPoints.tawaAlignment", "ng");
  c = R.srmMarkAllOk(c, "checks");
  assert.equal(c.checkPoints.tawaAlignment, "ng");
  assert.equal(Object.values(c.checkPoints).filter((v) => v === "ok").length, 14);
  assert.equal(Object.values(c.inspection).filter((v) => v === "ok").length, 0, "the other list is untouched");
  assert.equal(R.srmMarkAllOk(c, "nope"), c);
});

test("median warning: amber hint only when > 50% away from the median of earlier certificates", () => {
  const peer = (v) => ({ cert: R.srmSet(R.mkSrmCert(), "khakhraMode.speed1.mainFrq", v) });
  const med = R.srmMedians([peer("20"), peer("25"), peer("30"), peer("x")]);
  assert.equal(med["khakhraMode.speed1.mainFrq"], 25);
  assert.equal(R.srmMedians([peer("20"), peer("30")])["khakhraMode.speed1.mainFrq"], 25, "even count = mean of the middle two");
  assert.equal(R.srmMedians([peer("20")])["khakhraMode.speed1.mainFrq"], undefined, "one earlier certificate is not enough");
  assert.equal(R.srmOutOfRange("25", 25), "");
  assert.equal(R.srmOutOfRange("37.5", 25), "", "exactly 50% is fine");
  assert.equal(R.srmOutOfRange("38", 25), "Usually ~25");
  assert.equal(R.srmOutOfRange("12", 25), "Usually ~25");
  assert.equal(R.srmOutOfRange("12,0", 25), "Usually ~25", "comma decimal");
  assert.equal(R.srmOutOfRange("", 25), "");
  assert.equal(R.srmOutOfRange("abc", 25), "");
  assert.equal(R.srmOutOfRange("5", undefined), "");
  assert.equal(R.srmOutOfRange("5", 0), "");
  assert.equal(R.srmOutOfRange("40", 17.333), "Usually ~17.33");
});

test("copy from last: newest saved SRM certificate of the same BOM, never another BOM / Standard / this machine", () => {
  const srm = (t, v) => ({ form: "srm", updatedAt: t, khakhraMode: { speed1: { mainFrq: v } } });
  const ms = [
    { id: 1, bomKey: "SRM-20", trialCertificate: srm("2026-12-01T10:00:00Z", "21") },
    { id: 2, bomKey: "SRM-20", trialCertificate: srm("2026-12-05T10:00:00Z", "25") },
    { id: 3, bomKey: "SRM-20", trialCertificate: { trialDate: "2026-12-06", khakhraMode: {} } },       // Standard
    { id: 4, bomKey: "SRM-30", trialCertificate: srm("2026-12-06T10:00:00Z", "99") },                 // other BOM
    { id: 5, bomKey: "SRM-20", trialCertificate: srm("2026-12-07T10:00:00Z", "77") },                 // this machine
    { id: 6, bomKey: "SRM-20", trialCertificate: null },
  ];
  assert.equal(R.srmPickLastCert(ms, "SRM-20", 5).machine.id, 2);
  assert.equal(R.srmPickLastCert(ms, "SRM-20", 2).machine.id, 5);
  assert.equal(R.srmPickLastCert(ms, "M-10", 5), null, "nothing to copy → null (button disabled)");
  assert.equal(R.srmPickLastCert([], "SRM-20"), null);
  // signedAt / trialDate are used when updatedAt is missing
  const byDate = [{ id: 7, bomKey: "B", trialCertificate: { form: "srm", trialDate: "2026-11-01" } },
                  { id: 8, bomKey: "B", trialCertificate: { form: "srm", signedAt: "2026-11-20T00:00:00Z" } }];
  assert.equal(R.srmPickLastCert(byDate, "B").machine.id, 8);
});

test("copy from last copies parameters, cylinders and electrical only — never names, signatures, dates or results", () => {
  let src = filledCert();
  src = { ...src, trialDate: "2026-01-01", customer: "C", location: "L", note: "N", checkByName: "S", checkBySignature: "<svg/>",
          checkValues: { ...src.checkValues, dbHeight: "55" } };
  src = R.srmSet(src, "khakhraMode.speed3.cyl2.onDly", "12");
  let cur = R.mkSrmCert("2026-12-07");
  cur = R.srmSet(cur, "bakhriMode.mainFrq", "keep-if-source-empty");
  const out = R.srmCopyFromLast(cur, R.srmSet(src, "bakhriMode.mainFrq", ""));
  assert.equal(out.khakhraMode.speed3.cyl2.onDly, "12");
  assert.equal(out.khakhraMode.speed1.mainFrq, "10");
  assert.equal(out.electricalLoad.rPhase, "10");
  assert.equal(out.bakhriMode.mainFrq, "keep-if-source-empty");
  for (const k of ["trialDate", "customer", "location", "note", "trialByName", "trialBySignature", "checkByName", "checkBySignature"])
    assert.equal(out[k], cur[k], k);
  assert.deepEqual(out.checkPoints, cur.checkPoints);
  assert.deepEqual(out.checkValues, cur.checkValues);
  assert.equal(R.srmCopyFromLast(cur, null), cur);
});

test("draft autosave per machine: write / read / clear, and a broken storage never throws", () => {
  const mem = new Map();
  const st = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const c = R.srmSet(R.mkSrmCert(), "checkPoints.dbLevel", "ok");
  assert.equal(R.readSrmDraft(9, st), null);
  assert.equal(R.writeSrmDraft(9, c, st, "2026-12-07T10:00:00Z"), true);
  assert.equal(R.readSrmDraft(9, st).cert.checkPoints.dbLevel, "ok");
  assert.equal(R.readSrmDraft(10, st), null, "per machine");
  R.clearSrmDraft(9, st);
  assert.equal(R.readSrmDraft(9, st), null);
  mem.set(R.srmDraftKey(9), "{not json");
  assert.equal(R.readSrmDraft(9, st), null);
  const bad = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  assert.equal(R.readSrmDraft(9, bad), null);
  assert.equal(R.writeSrmDraft(9, c, bad), false);
  assert.doesNotThrow(() => R.clearSrmDraft(9, bad));
});

test("signed date: re-entering a Standard certificate in the SRM form is a new signing", () => {
  const t1 = "2026-11-01T10:00:00.000Z", t2 = "2026-12-07T09:00:00.000Z";
  const oldStd = { trialBySignature: "<svg/>", signedAt: t1 };
  assert.equal(tcStampSigned(oldStd, { form: "srm", trialBySignature: "<svg/>" }, t2).signedAt, t2);
  assert.equal(tcStampSigned({ form: "srm", signedAt: t1 }, { form: "srm", trialBySignature: "<svg/>" }, t2).signedAt, t1, "SRM edits keep the first SRM date");
  assert.equal(tcStampSigned(oldStd, { trialBySignature: "<svg/>" }, t2).signedAt, t1, "Standard unchanged");
});

test("BOM setting is stored in dept_durations under _trialCertForm (no migration) and read back", async () => {
  const boms = await import("../src/stores/bomsStore.js");
  const dur = { Assembly: { minutes: 60 }, Trial: { minutes: 30 } };
  const row = boms.bomRowFromDef("SRM-20", { label: "SRM", items: [], deptDurations: dur, trialCertForm: "srm" });
  assert.deepEqual(row.dept_durations, { Assembly: { minutes: 60 }, Trial: { minutes: 30 }, _trialCertForm: "srm" });
  assert.deepEqual(boms.bomRowFromDef("M-10", { label: "M", items: [], deptDurations: dur }).dept_durations, dur, "Standard writes nothing extra");
  assert.deepEqual(boms.bomRowFromDef("S", { label: "S", items: [], trialCertForm: "srm" }).dept_durations, { _trialCertForm: "srm" });
  const back = boms.bomDefFromRow({ key: "SRM-20", label: "SRM", items: [], dept_durations: row.dept_durations });
  assert.equal(back.trialCertForm, "srm");
  assert.deepEqual(back.deptDurations, dur, "the reserved key never shows up as a department");
  const only = boms.bomDefFromRow({ key: "S", label: "S", items: [], dept_durations: { _trialCertForm: "srm" } });
  assert.equal(only.deptDurations, null);
  assert.equal(boms.bomDefFromRow({ key: "M", label: "M", items: [] }).trialCertForm, "standard");
  // switching back to Standard drops the key on the next write
  assert.deepEqual(boms.bomRowFromDef("SRM-20", { ...back, trialCertForm: "standard" }).dept_durations, dur);
});

test("wiring: modal reads the BOM, Machine Tracker passes it, BOM edit has the dropdown, sheet dispatches", () => {
  const modal = rd("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.ok(modal.includes("tcFormOf(bomDef, initialCert)"));
  assert.ok(modal.includes("<SrmCertFields"));
  assert.ok(modal.includes("tcStampSigned(initialCert, cert,"), "same confirm path for both forms");
  const mp = rd("src/modules/machine-tracker/MachinePage.jsx");
  assert.ok(/bomDef=\{\(bomDefs \|\| \{\}\)\[trialCertModal\.machine\.bomKey\] \|\| null\} machineLog=\{machineLog\}/.test(mp));
  assert.ok(rd("src/modules/bom/BOMDrawer.jsx").includes("<TrialCertFormField value={editCertForm} onChange={setEditCertForm} />"));
  assert.ok(rd("src/modules/bom/BomFields.jsx").includes("Trial certificate form"));
  assert.ok(rd("src/modules/trial-certificate/TrialCertificateSheet.jsx").includes('cert.form === "srm"'));
  const sheet = rd("src/modules/trial-certificate/SrmCertificateSheet.jsx");
  assert.ok(sheet.includes("Company authorization — sign & stamp"));
  assert.equal((sheet.match(/data-srm-page="\d"/g) || []).length, 3, "three A4 pages");
});
