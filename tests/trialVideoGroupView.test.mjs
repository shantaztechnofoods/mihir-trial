// 2026-12-15 (owner 13:42 "video scan trial certificate wala sab kar do khud aap"), bug #633:
// View Certificate (TrialCertificatePrintModal) on a machine of a joined trial group (M + R, #617)
// must use the SAME group logic as the certificate form and first upload: the tracker passes the
// group's members, the saved video of any member is shown (and its QR printed), and Admin
// "Replace video" saves on every member — not only the one machine opened.
// Run:  node --test tests/trialVideoGroupView.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const R = await import("../src/modules/trial-certificate/trialVideoRules.js");
const { tvCertTargets } = await loadJsx({ G: "src/modules/trial-certificate/TcVideoGate.jsx" }).then((j) => j.G);
const J = await loadJsx({ Modal: "src/modules/trial-certificate/TrialCertificateModal.jsx" });

const URL1 = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view?usp=drivesdk";
const V1 = { fileId: "F1", url: URL1, name: "M-10 SZKM101026159 + R-10 SZKR101126159 2026-12-14.mp4", uploadedBy: "Ravi", uploadedAt: "2026-12-14T13:00:00Z" };
const cert0 = { trialDate: "2026-12-14", trialByName: "Ravi", trialBySignature: "", checkPoints: {}, khakhraMode: {}, bakhriMode: {}, electricalLoad: {} };
// A certificate saved before the group carried cert.trialGroup: only the tracker's members know the partner.
const M = { id: 11, bomKey: "M-10", serialNo: "SZKM101026159", trialGroupId: "g1", trialCertificate: { ...cert0 } };
const RM = { id: 12, bomKey: "R-10", serialNo: "SZKR101126159", trialGroupId: "g1", trialVideo: V1, trialCertificate: { ...cert0, trialVideo: V1 } };

test("Machine Tracker passes the trial group's members to View Certificate (same as the form)", () => {
  const src = read("src/modules/machine-tracker/MachinePage.jsx");
  const at = src.indexOf("<TrialCertificatePrintModal");
  assert.ok(at > 0);
  const tag = src.slice(at, src.indexOf("/>", at));
  assert.match(tag, /members=\{trialGroupMembers\(machineLog, trialCertViewModal\)\}/);
  assert.match(src, /<TrialCertificateModal[\s\S]{0,200}trialGroup=\{trialGroupMembers\(machineLog, trialCertModal\.machine\)\}/);
});

test("Replace video on a joined machine targets every member, even when the certificate has no trialGroup", () => {
  const ids = tvCertTargets(M, M.trialCertificate, [M, RM]).map(String).sort();
  assert.deepEqual(ids, ["11", "12"]);
  assert.deepEqual(R.tvTargetIds(M, [M, RM]).map(String).sort(), ["11", "12"], "first upload: same targets");
  assert.deepEqual(tvCertTargets(M, M.trialCertificate, null).map(String), ["11"], "a single machine stays single");
});

test("View Certificate shows the group's video and its QR when it is saved on the partner machine", () => {
  const admin = { role: "Admin" };
  const save = async () => ({ success: true });
  const html = J.render(J.Modal.TrialCertificatePrintModal, { machine: M, members: [M, RM], currentUser: admin, onSaveTrialVideo: save, onClose: () => {} });
  assert.ok(html.includes('data-tv-panel="has"'), "the group's video is shown");
  assert.ok(html.includes(R.TV_QR_CAPTION), "the certificate QR shows the group's video");
  assert.ok(html.includes("Replace video"));
  // a machine that is not joined is unchanged: no video of its own → none shown
  const single = J.render(J.Modal.TrialCertificatePrintModal, { machine: { ...M, trialGroupId: null }, members: null, currentUser: admin, onSaveTrialVideo: save, onClose: () => {} });
  assert.ok(single.includes('data-tv-panel="none"') && !single.includes(R.TV_QR_CAPTION));
});
