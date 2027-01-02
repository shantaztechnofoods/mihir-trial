// Easy Trial Report on a phone + faster trial video (owner 2026-12-21 18:15 / 18:18). Pins the pure rules:
// the phone draft (per machine, never the SRM one), the login name offered as main signer, which steps get the
// keyboard, Next-box walking, the job progress, the review rows; the video shrink plan (only when it clearly
// pays off, 720p, never bigger) and the recorder type; plus static guards: never auto-fill a result, the
// phone helpers load on demand only, no "Next:" label, QR at the top-right of the details.
// Run:  node --test tests/tcPhoneEasy.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../src/modules/trial-certificate/tcPhoneEasy.js";

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("draft: kept per machine, read back, cleared; an SRM draft is never taken", () => {
  const s = mem();
  assert.equal(E.readStdDraft(6, s), null);
  assert.ok(E.writeStdDraft(6, { trialByName: "Ravi", khakhraMode: { speed1: { mainFrq: "12" } } }, s, "2026-12-21T13:00:00Z"));
  assert.equal(E.tcStdDraftKey(6), "erp_tc_cert_draft_6");
  assert.equal(E.readStdDraft(6, s).cert.khakhraMode.speed1.mainFrq, "12");
  assert.equal(E.readStdDraft(7, s), null, "another machine has its own draft");
  E.clearStdDraft(6, s);
  assert.equal(E.readStdDraft(6, s), null);
  s.setItem(E.tcStdDraftKey(8), JSON.stringify({ cert: { form: "srm" } }));
  assert.equal(E.readStdDraft(8, s), null, "the SRM form keeps its own draft");
  s.setItem(E.tcStdDraftKey(9), "{broken");
  assert.equal(E.readStdDraft(9, s), null, "a broken draft is ignored");
  const bad = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  assert.equal(E.readStdDraft(1, bad), null); assert.equal(E.writeStdDraft(1, {}, bad), false); E.clearStdDraft(1, bad);
});

test("draft: one worker's draft (name + signature) never opens under another login on the same phone", () => {
  const s = mem();
  const ravi = { id: "u-ravi", fullName: "Ravi" }, sita = { id: "u-sita", fullName: "Sita" };
  E.writeStdDraft(E.tcDraftId(6, ravi), { trialByName: "Ravi", trialBySignature: "data:image/svg+xml;ravi" }, s);
  assert.equal(E.readStdDraft(E.tcDraftId(6, sita), s), null, "Sita does not get Ravi's draft");
  assert.equal(E.readStdDraft(E.tcDraftId(6, ravi), s).cert.trialByName, "Ravi");
  assert.equal(E.readStdDraft(E.tcDraftId(7, ravi), s), null, "nor does another machine");
  assert.equal(E.tcStdDraftKey(E.tcDraftId(6, ravi)), "erp_tc_cert_draft_6_uu-ravi");
  assert.equal(E.tcDraftId(6, null), "6", "no login (offline dev): per machine");
  const ez = read("src/modules/trial-certificate/TcPhoneEasy.jsx");
  assert.doesNotMatch(ez, /StdDraft\((a|c)\.id[,)]/, "every draft read / write / clear is keyed by machine AND user");
});

test("main signer: the login's name is offered (never a result value)", () => {
  assert.equal(E.tcUserName({ fullName: " Ravi Patel " }), "Ravi Patel");
  assert.equal(E.tcUserName({ full_name: "Sita" }), "Sita");
  assert.equal(E.tcUserName({ username: "trial1" }), "trial1");
  assert.equal(E.tcUserName(null), "");
});

test("keyboard: typing steps get the first box; ticks, dates and the signature do not", () => {
  for (const s of ["speed1", "speed2", "speed3", "bhakhri", "electrical", "sp_x"]) assert.equal(E.tcTypingStep(s), true, s);
  for (const s of ["details", "checks", "sign", "inspection", null, ""]) assert.equal(E.tcTypingStep(s), false, String(s));
  assert.equal(E.tcNextBox(0, 10), 1);
  assert.equal(E.tcNextBox(8, 10), 9);
  assert.equal(E.tcNextBox(9, 10), -1, "after the last box: next step");
  assert.equal(E.tcNextBox(-1, 10), -1);
});

test("progress: never empty, never full before Confirm, grows step by step", () => {
  const a = E.tcJourney({ video: true, atVideo: true, steps: 8 });
  const b = E.tcJourney({ video: true, step: 0, steps: 8 });
  const c = E.tcJourney({ video: true, step: 7, steps: 8 });
  const d = E.tcJourney({ video: true, review: true, steps: 8 });
  assert.ok(a > 0 && a < b && b < c && c < d && d < 1, [a, b, c, d].join());
  assert.ok(E.tcJourney({ video: false, step: 0, steps: 8 }) > 0);
});

test("review rows: one per step with its fill state", () => {
  const rows = E.tcReviewRows([["details", "Details"], ["speed1", "Speed 1"], ["checks", "Check points"], ["sign", "Sign"]],
    { details: { done: 1, total: 1 }, speed1: { done: 3, total: 10 }, checks: { done: 0, total: 17 } });
  assert.deepEqual(rows.map((r) => r.state), ["done", "part", "empty", "done"]);
  assert.equal(rows[1].label, "Speed 1"); assert.equal(rows[1].i, 1);
});

test("video shrink plan: only big clips that clearly shrink; 720p on the short side; never upscales", async () => {
  const S = await import("../src/modules/trial-certificate/trialVideoShrinkPlan.js");
  const plan = S.tvShrinkPlan({ size: 60 * 1048576, duration: 30, width: 1920, height: 1080 });
  assert.deepEqual([plan.w, plan.h], [1280, 720]);
  const port = S.tvShrinkPlan({ size: 60 * 1048576, duration: 30, width: 1080, height: 1920 });
  assert.deepEqual([port.w, port.h], [720, 1280], "portrait keeps its shape");
  assert.equal(S.tvShrinkPlan({ size: 15 * 1048576, duration: 30, width: 1920, height: 1080 }), null, "small file: as it is");
  assert.equal(S.tvShrinkPlan({ size: 25 * 1048576, duration: 60, width: 1280, height: 720 }), null, "already light: as it is");
  assert.equal(S.tvShrinkPlan({ size: 60 * 1048576, duration: Infinity, width: 1920, height: 1080 }), null, "unknown length: as it is");
  assert.equal(S.tvShrinkPlan({ size: 900 * 1048576, duration: 1200, width: 1920, height: 1080 }), null, "very long: as it is");
  const small = S.tvShrinkPlan({ size: 80 * 1048576, duration: 30, width: 640, height: 480 });
  assert.deepEqual([small.w, small.h], [640, 480], "never upscaled");
  assert.equal(S.tvPickMime((m) => m === "video/webm"), "video/webm");
  assert.equal(S.tvPickMime((m) => m.startsWith("video/mp4")), "video/mp4;codecs=avc1.42E01F,mp4a.40.2");
  assert.equal(S.tvPickMime(() => false), "");
});

test("video shrink: leaving the screen mid-way uploads the ORIGINAL (never a frozen-picture copy)", () => {
  const src = read("src/modules/trial-certificate/trialVideoShrink.jsx");
  assert.match(src, /document\.addEventListener\("visibilitychange", onHide\)/, "listens for the screen being hidden");
  assert.match(src, /onHide = \(\) => \{ if \(!document\.hidden\) return; failed = true;/, "hidden → failed → original");
  assert.match(src, /document\.removeEventListener\("visibilitychange", onHide\)/, "listener removed in cleanup");
  assert.match(src, /if \(failed \|\| !parts\.length\) return null;/, "failed → null → the original is uploaded");
});

test("static: phone helpers load on demand; no result is ever filled in; no 'Next:' label", () => {
  const modal = read("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(modal, /import\("\.\/TcPhoneEasy\.jsx"\)/, "loaded with import()");
  assert.doesNotMatch(modal, /from "\.\/TcPhoneEasy\.jsx"/, "never a static import (keeps the trial-certificate chunk small)");
  assert.doesNotMatch(modal, />Next: /, "owner rejected a 'Next:' label");
  const easy = read("src/modules/trial-certificate/TcPhoneEasy.jsx") + read("src/modules/trial-certificate/tcPhoneEasy.js");
  for (const k of ["khakhraMode", "bakhriMode", "checkPoints", "electricalLoad", "Mark all OK"]) assert.ok(!easy.includes(k), `phone helpers never touch ${k}`);
  assert.match(easy, /setCert\(\(p\) => \(\{ \.\.\.p, trialByName: nm \}\)\)/, "only the main signer's NAME is offered");
  const gate = read("src/modules/trial-certificate/TcVideoGate.jsx");
  assert.match(gate, /import\("\.\/TcPhoneEasy\.jsx"\)/, "the video shrink is loaded on demand too");
});

test("static: QR at the top-right of the details on all three sheets; print-safe CSS (no '>' that SSR escapes)", () => {
  for (const f of ["TrialCertificateSheet.jsx", "TcTemplateSheet.jsx", "SrmCertificateSheet.jsx"]) {
    const s = read("src/modules/trial-certificate/" + f);
    assert.match(s, /<TcHeadQr cert=\{c\}>/, f);
    assert.doesNotMatch(s, /<TcVideoQr cert=\{c\} \/>/, `${f}: no second QR below the signatures`);
  }
  const q = read("src/modules/trial-certificate/TcVideoQr.jsx");
  const css = q.slice(q.indexOf("TC_VIDEO_QR_CSS ="), q.indexOf("export function TcHeadQr"));
  assert.ok(!css.includes(">"), "renderToStaticMarkup escapes '>' inside <style>: the print would lose the layout");
});

test("journey (owner 2027-01-02 13:36): videoLast — report steps, then the video, then the review", () => {
  const a = E.tcJourney({ video: true, step: 0, steps: 8, videoLast: true });
  const b = E.tcJourney({ video: true, step: 7, steps: 8, videoLast: true });
  const c = E.tcJourney({ video: true, atVideo: true, step: 7, steps: 8, videoLast: true });
  const d = E.tcJourney({ video: true, review: true, steps: 8, videoLast: true });
  assert.ok(a < b && b < c && c < d && d < 1 && a > 0, JSON.stringify([a, b, c, d]));
});
