// 2026-12-21 (owner 15:09): "जो वीडियो अपलोड कर रहे हैं उसको अगर गलती से दूसरा अपलोड कर दिया हो तो वो हटाने के बाद
// दूसरा उसकी जगह पे अपलोड करने का ऑप्शन होना चाहिए" — Replace a wrong trial video.
// Pins: who may replace (the upload gate before Ready; Admin + reason after Ready), the old file is kept as
// superseded (never deleted, never shown), the audit row trial_video_replaced with old + new names, the QR
// encodes the NEW link only, and the in-page confirm (no window.confirm).
// Run:  node --experimental-test-module-mocks --test tests/trialVideoReplace.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadJsx } from "./helpers/renderJsx.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});

const R = await import("../src/modules/trial-certificate/trialVideoRules.js");
const Q = await import("../src/modules/trial-certificate/trialVideoQr.js");
const { createTrialCertificateHandlers } = await import("../src/modules/trial-certificate/handlers.js");
const jsQR = createRequire(import.meta.url)("jsqr");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const URL_OLD = "https://drive.google.com/file/d/1OldWrongVideo000000000000000/view?usp=drivesdk";
const URL_NEW = "https://drive.google.com/file/d/1NewRightVideo000000000000000/view?usp=drivesdk";
const OLD = { fileId: "OLD1", url: URL_OLD, name: "M-10 SN1 2026-12-21.mp4", uploadedBy: "Ravi", uploadedById: "u1", uploadedAt: "2026-12-21T09:00:00Z" };
const NEW = { fileId: "NEW1", url: URL_NEW, name: "M-10 SN1 2026-12-21.mov", uploadedBy: "Ravi", uploadedById: "u1", uploadedAt: "2026-12-21T09:30:00Z" };
const M = { id: 11, bomKey: "M-10", serialNo: "SN1", stage: "Trial", currentDepartment: "Trial" };
const RM = { id: 12, bomKey: "R-10", serialNo: "SN2", stage: "Trial", currentDepartment: "Trial" };
const TRIAL = { id: "u1", role: "Trial", name: "Ravi" };
const ADMIN = { id: "a1", role: "Admin", name: "Boss" };
const STAFF = { id: "s1", role: "Store", name: "Store" };

function shellFor(machines, user, can = true) {
  const state = { log: machines.map((m) => ({ ...m })), audits: [] };
  const shell = {
    authCanDo: (mod, act) => can && mod === "machines" && act === "finishTransfer",
    currentUser: user, logAudit: (e) => state.audits.push(e),
    get machineLog() { return state.log; },
    setMachineLog: (fn) => { state.log = typeof fn === "function" ? fn(state.log) : fn; },
  };
  return { shell, state, h: createTrialCertificateHandlers(shell) };
}
const decodeQr = (text) => {
  const m = Q.tvQrMatrix(text); const scale = 4, q = 4, n = (m.size + q * 2) * scale;
  const px = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.floor(y / scale) - q, c = Math.floor(x / scale) - q;
    const dark = r >= 0 && c >= 0 && r < m.size && c < m.size && m.dark(r, c);
    const i = (y * n + x) * 4; px[i] = px[i + 1] = px[i + 2] = dark ? 0 : 255; px[i + 3] = 255;
  }
  const res = jsQR(px, n, n); return res && res.data;
};

// ── who may replace ──────────────────────────────────────────────────────────
test("gate: before Ready the upload gate (Finish & Transfer) or Admin; after Ready Admin only + reason", () => {
  assert.deepEqual(R.tvReplaceGate({ user: TRIAL, canUpload: true, ready: false }), { allowed: true, needReason: false, error: "" });
  assert.deepEqual(R.tvReplaceGate({ user: ADMIN, canUpload: false, ready: false }), { allowed: true, needReason: false, error: "" });
  assert.deepEqual(R.tvReplaceGate({ user: STAFF, canUpload: false, ready: false }), { allowed: false, needReason: false, error: R.TV_REPLACE_NO_PERMISSION_TEXT });
  assert.deepEqual(R.tvReplaceGate({ user: TRIAL, canUpload: true, ready: true }), { allowed: false, needReason: true, error: R.TV_REPLACE_READY_ADMIN_TEXT });
  assert.deepEqual(R.tvReplaceGate({ user: { role: "super_admin" }, canUpload: false, ready: true }), { allowed: true, needReason: true, error: "" });
  assert.equal(R.tvMachineReady({ stage: "Ready" }), true);
  assert.equal(R.tvMachineReady({ status: "completed", stage: "Trial" }), true);
  assert.equal(R.tvMachineReady({ stage: "Trial" }), false);
  assert.equal(R.tvMachineReady(null), false);
  assert.equal(R.tvReason("  ab "), ""); assert.equal(R.tvReason(" wrong   clip "), "wrong clip");
});

// ── the saved record ─────────────────────────────────────────────────────────
test("record: the new video is current; the old one is kept under superseded (newest first), never deleted", () => {
  const r1 = R.tvSupersede(OLD, NEW, { user: ADMIN, reason: "wrong machine", nowIso: "2026-12-21T10:00:00Z" });
  assert.equal(r1.fileId, "NEW1"); assert.equal(r1.url, URL_NEW); assert.equal(r1.name, NEW.name);
  assert.deepEqual(r1.superseded, [{ ...OLD, supersededAt: "2026-12-21T10:00:00Z", supersededBy: "Boss", supersededById: "a1", reason: "wrong machine" }]);
  const NEW2 = { ...NEW, fileId: "NEW2", url: URL_NEW.replace("1New", "2New") };
  const r2 = R.tvSupersede(r1, NEW2, { user: TRIAL, nowIso: "2026-12-21T11:00:00Z" });
  assert.deepEqual(r2.superseded.map((x) => x.fileId), ["NEW1", "OLD1"], "the whole chain is kept");
  assert.ok(!("superseded" in r2.superseded[0]), "no nesting: one flat list");
  assert.ok(!("reason" in r2.superseded[0]), "no reason before Ready = no reason key");
  assert.equal(R.tvSupersede(OLD, OLD), OLD, "same file again: unchanged");
  assert.deepEqual(R.tvSupersede(null, NEW), NEW, "nothing to replace: plain record");
  assert.equal(R.tvSupersede(OLD, { fileId: "x", url: "https://evil.example" }), null);
  // The QR / print / screens use only the current link
  assert.equal(R.tvQrPayload({ trialVideo: r1 }), URL_NEW);
  assert.equal(decodeQr(R.tvQrPayload({ trialVideo: r2 })), NEW2.url);
  assert.equal(R.tvExisting({ id: 1, trialVideo: r1 }).url, URL_NEW);
});

// ── the handler ──────────────────────────────────────────────────────────────
test("handler: Trial user replaces before Ready — old kept as superseded, certificate + QR get the new link, audit with both names", async () => {
  mem.clear();
  const withCert = { ...M, trialVideo: OLD, trialCertificate: { trialByName: "A", trialVideo: OLD } };
  const { state, h } = shellFor([withCert], TRIAL);
  const r = await h.handleSaveTrialVideo([11], NEW, { replace: true });
  assert.deepEqual(r, { success: true, saved: 1 });
  const m = state.log[0];
  assert.equal(m.trialVideo.fileId, "NEW1");
  assert.equal(m.trialVideo.superseded[0].fileId, "OLD1");
  assert.equal(m.trialVideo.superseded[0].url, URL_OLD, "the old link is kept in the record (not deleted)");
  assert.equal(m.trialCertificate.trialVideo.fileId, "NEW1");
  assert.equal(m.trialCertificate.trialByName, "A");
  assert.equal(R.tvQrPayload(m.trialCertificate), URL_NEW, "QR points to the new video");
  assert.equal(state.audits.length, 1);
  const a = state.audits[0];
  assert.equal(a.type, "trial_video_replaced");
  assert.equal(a.details.previousName, OLD.name); assert.equal(a.details.newName, NEW.name);
  assert.equal(a.details.previousFileId, "OLD1"); assert.equal(a.details.fileId, "NEW1"); assert.equal(a.details.oldFileKept, true);
  assert.ok(a.action.includes(`old "${OLD.name}" → new "${NEW.name}"`), a.action);
  const stored = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  assert.ok(stored.length === 0 || stored.some((x) => x.trialVideo && x.trialVideo.fileId === "NEW1"), "local store follows when it holds the machine");
});

test("handler: joined trial — one replace on every machine of the group; staff without permission and Ready-without-reason refused, nothing written", async () => {
  const g = [{ ...M, trialVideo: OLD }, { ...RM, trialVideo: OLD }];
  const ok = shellFor(g, TRIAL);
  assert.equal((await ok.h.handleSaveTrialVideo([11, 12], NEW, { replace: true })).success, true);
  assert.deepEqual(ok.state.log.map((x) => [x.trialVideo.fileId, x.trialVideo.superseded[0].fileId]), [["NEW1", "OLD1"], ["NEW1", "OLD1"]]);
  assert.deepEqual(ok.state.audits.map((x) => x.type), ["trial_video_replaced", "trial_video_replaced"]);

  const staff = shellFor(g, STAFF, false);
  const r1 = await staff.h.handleSaveTrialVideo([11, 12], NEW, { replace: true });
  assert.equal(r1.success, false); assert.equal(r1.error, R.TV_NO_PERMISSION_TEXT);
  assert.deepEqual(staff.state.log.map((x) => x.trialVideo.fileId), ["OLD1", "OLD1"]); assert.equal(staff.state.audits.length, 0);

  // one machine of the group Ready → the whole replace needs Admin + reason
  const ready = [{ ...M, trialVideo: OLD }, { ...RM, stage: "Ready", trialVideo: OLD }];
  const t = shellFor(ready, TRIAL);
  const r2 = await t.h.handleSaveTrialVideo([11, 12], NEW, { replace: true, reason: "wrong one" });
  assert.equal(r2.error, R.TV_REPLACE_READY_ADMIN_TEXT); assert.equal(t.state.audits.length, 0);
  const a = shellFor(ready, ADMIN, false);
  assert.equal((await a.h.handleSaveTrialVideo([11, 12], NEW, { replace: true, reason: "  x " })).error, R.TV_REPLACE_REASON_TEXT);
  assert.deepEqual(a.state.log.map((x) => x.trialVideo.fileId), ["OLD1", "OLD1"], "nothing written before the checks pass");
  const r3 = await a.h.handleSaveTrialVideo([11, 12], NEW, { replace: true, reason: "Wrong machine filmed" });
  assert.equal(r3.success, true);
  assert.deepEqual(a.state.log.map((x) => x.trialVideo.superseded[0].reason), ["Wrong machine filmed", "Wrong machine filmed"]);
  assert.ok(a.state.audits.every((x) => x.details.reason === "Wrong machine filmed" && /reason: Wrong machine filmed/.test(x.action)));
});

test("handler: first upload unchanged (no superseded key, trial_video_uploaded)", async () => {
  const { state, h } = shellFor([M], TRIAL);
  assert.equal((await h.handleSaveTrialVideo([11], NEW)).success, true);
  assert.deepEqual(state.log[0].trialVideo, NEW);
  assert.equal(state.audits[0].type, "trial_video_uploaded");
});

// ── screens ──────────────────────────────────────────────────────────────────
test("screens: Replace video asks inside the page (no window.confirm); Ready asks a reason; staff sees no Replace", async () => {
  const J = await loadJsx({ Gate: "src/modules/trial-certificate/TcVideoGate.jsx", Modal: "src/modules/trial-certificate/TrialCertificateModal.jsx" });
  const src = read("src/modules/trial-certificate/TcVideoGate.jsx");
  assert.ok(!/window\.confirm|\bconfirm\(/.test(src), "no browser dialog");
  assert.ok(src.includes("data-tv-replace-confirm") && src.includes("Yes, replace") && src.includes("Keep this video") && src.includes("data-tv-replace-reason"));
  const panel = (props) => J.render(J.Gate.TcVideoPanel, { machine: M, cert: { trialVideo: OLD }, video: OLD, onSaveTrialVideo: async () => ({ success: true }), ...props });
  assert.ok(panel({ currentUser: TRIAL, canUploadVideo: true }).includes("data-tv-replace"), "Trial user (upload gate) before Ready: Replace");
  assert.ok(!panel({ currentUser: STAFF, canUploadVideo: false }).includes("data-tv-replace"), "staff without permission: no Replace");
  assert.ok(!panel({ currentUser: TRIAL, canUploadVideo: true, machine: { ...M, stage: "Ready" } }).includes("data-tv-replace"), "Ready: Trial user has no Replace");
  assert.ok(panel({ currentUser: ADMIN, machine: { ...M, stage: "Ready" } }).includes("data-tv-replace"), "Ready: Admin has Replace");
  const view = J.render(J.Modal.TrialCertificatePrintModal, { machine: { ...M, stage: "Ready", trialVideo: OLD, trialCertificate: { trialByName: "A", trialVideo: OLD } }, onClose() {}, currentUser: STAFF, onSaveTrialVideo: async () => ({}) });
  assert.ok(view.includes("Open video") && !view.includes("data-tv-replace"), "View Certificate, staff: open only");
  const shown = J.render(J.Modal.TrialCertificatePrintModal, { machine: { ...M, trialVideo: { ...NEW, superseded: [OLD] }, trialCertificate: { trialByName: "A", trialVideo: { ...NEW, superseded: [OLD] } } }, onClose() {} });
  assert.ok(shown.includes(NEW.name) && !shown.includes(OLD.name) && !shown.includes(URL_OLD), "the superseded video is never shown");
  assert.match(read("src/modules/machine-tracker/MachinePage.jsx"), /canUploadVideo=\{canFinishTransfer\(canDo\)\}/);
});

test("phone floor: new Replace controls ≥44 px tall, text ≥12 px, English only", () => {
  const src = read("src/modules/trial-certificate/TcVideoGate.jsx");
  const block = src.slice(src.indexOf("function ReplaceVideo"), src.indexOf("function useReplaceGate"));
  assert.ok((block.match(/BTN44/g) || []).length >= 4, "every Replace button uses the 44 px class");
  assert.ok(src.includes('const BTN44 = " min-h-[44px]'));
  assert.ok(!/text-\[(?:[0-9]|1[01])px\]/.test(block), "no text under 12 px");
  assert.ok(!/[\u0900-\u097F]/.test(block));
});

test("audit + docs: trial_video_replaced pinned; FEATURES.json + FEATURE-MAP name the feature", () => {
  assert.ok(read("tests/regression.test.mjs").includes('"trial_video_replaced"'));
  const fj = JSON.parse(read("docs/FEATURES.json"));
  const f = fj.features.find((x) => x.id === "tc-trial-video-replace");
  assert.ok(f && f.status === "locked", "FEATURES.json entry");
  assert.match(read("docs/FEATURE-MAP.md"), /117\. Replace a wrong trial video/);
});
