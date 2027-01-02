// 2026-12-14 (owner 17:56, approved 17:58 "जितना हो सके उतना जल्दी और एक्यूरेसी के साथ और बिना कोई गलती के"):
// trial VIDEO before the Trial Certificate. Pins: the Drive file name, the upload state machine, the
// browser uploader (8 MB pieces, weak-Wi-Fi retry / resume, Drive not connected), the QR payload (decoded
// back with jsQR), the certificate shape (old certificates unchanged), the save on every machine of a
// joined trial group + audit, the screens (gate before the form, QR below the signatures), the Edge
// Function trial-video rules and migration 107 (static).
// Run:  node --experimental-test-module-mocks --test tests/trialVideo.test.mjs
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
const { createTrialVideoUploader, trialVideoServerOn } = await import("../src/modules/trial-certificate/trialVideoUpload.js");
const { createTrialCertificateHandlers } = await import("../src/modules/trial-certificate/handlers.js");
const FN = await import("../supabase/functions/trial-video/rules.js");
const jsQR = createRequire(import.meta.url)("jsqr");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const URL1 = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view?usp=drivesdk";
const M = { id: 11, bomKey: "M-10", serialNo: "SZKM101026159", currentDepartment: "Trial" };
const RM = { id: 12, bomKey: "R-10", serialNo: "SZKR101126159", currentDepartment: "Trial" };
// 2026-12-14 18:30 IST
const NOW = Date.UTC(2026, 11, 14, 13, 0);

// ── file name ────────────────────────────────────────────────────────────────
test("file name: '<BOM> <serial> <YYYY-MM-DD>.<real ext>' (IST day), group names every machine", () => {
  assert.equal(R.tvFileName({ machine: M, fileName: "VID_2026.mp4", mime: "video/mp4", nowMs: NOW }), "M-10 SZKM101026159 2026-12-14.mp4");
  assert.equal(R.tvFileName({ machine: M, fileName: "IMG_0001.MOV", mime: "video/quicktime", nowMs: NOW }), "M-10 SZKM101026159 2026-12-14.mov", "keeps the real extension");
  assert.equal(R.tvFileName({ machine: M, fileName: "blob", mime: "video/webm", nowMs: NOW }), "M-10 SZKM101026159 2026-12-14.webm", "extension from the MIME type");
  assert.equal(R.tvFileName({ machine: M, fileName: "", mime: "", nowMs: NOW }), "M-10 SZKM101026159 2026-12-14.mp4");
  // 23:50 IST on the 14th is still the 14th; 00:10 IST on the 15th is the 15th
  assert.equal(R.tvIstDate(Date.UTC(2026, 11, 14, 18, 20)), "2026-12-14");
  assert.equal(R.tvIstDate(Date.UTC(2026, 11, 14, 18, 40)), "2026-12-15");
  assert.equal(R.tvFileName({ machine: M, members: [M, RM], fileName: "a.mp4", nowMs: NOW }), "M-10 SZKM101026159 + R-10 SZKR101126159 2026-12-14.mp4");
  assert.equal(R.tvFileName({ machine: M, members: [M], fileName: "a.mp4", nowMs: NOW }), "M-10 SZKM101026159 2026-12-14.mp4", "a single member = single machine");
  assert.equal(R.tvFileName({ machine: { id: 5, bomKey: "SRM/20", serialNo: "" }, fileName: "a.mp4", nowMs: NOW }), "SRM-20 #5 2026-12-14.mp4", "slashes removed, no serial → #id");
});

test("file check: only a non-empty video up to 2 GB", () => {
  assert.equal(R.tvFileProblem({ name: "a.mp4", type: "video/mp4", size: 300e6 }), "");
  assert.equal(R.tvFileProblem({ name: "a.mov", type: "", size: 5 }), "", "no MIME type: the name decides");
  assert.equal(R.tvFileProblem({ name: "a.jpg", type: "image/jpeg", size: 5 }), R.TV_NOT_VIDEO_TEXT);
  assert.equal(R.tvFileProblem({ name: "a.mp4", type: "video/mp4", size: R.TV_MAX_BYTES + 1 }), R.TV_TOO_BIG_TEXT);
  assert.match(R.tvFileProblem({ name: "a.mp4", type: "video/mp4", size: 0 }), /empty/);
  assert.match(R.tvFileProblem(null), /Choose/);
});

// ── chunks / state machine ───────────────────────────────────────────────────
test("chunks: 8 MiB (multiple of 256 KiB), Content-Range, Drive Range header", () => {
  assert.equal(R.TV_CHUNK % (256 * 1024), 0);
  assert.deepEqual(R.tvNextChunk(0, 20e6), { start: 0, end: R.TV_CHUNK - 1, header: `bytes 0-${R.TV_CHUNK - 1}/20000000` });
  assert.deepEqual(R.tvNextChunk(2 * R.TV_CHUNK, 20e6), { start: 2 * R.TV_CHUNK, end: 20e6 - 1, header: `bytes ${2 * R.TV_CHUNK}-19999999/20000000` });
  assert.equal(R.tvNextChunk(20e6, 20e6), null);
  assert.equal(R.tvParseRange("bytes=0-8388607"), 8388608);
  assert.equal(R.tvParseRange(""), 0);
  assert.deepEqual([1, 2, 3, 6, 9].map(R.tvBackoffMs), [1000, 2000, 4000, 30000, 30000]);
  assert.equal(R.tvPercent(50, 100), 50);
  assert.equal(R.tvPercent(100, 100), 99, "never 100% before Drive confirms");
  assert.equal(R.tvPercent(100, 100, true), 100);
});

test("state machine: idle → starting → uploading ⇄ retrying → paused → uploading → finishing → saving → done; errors", () => {
  let s = R.tvReduce(undefined, { type: "pick", total: 1000 });
  assert.equal(s.phase, "starting"); assert.ok(R.tvBusy(s));
  s = R.tvReduce(s, { type: "session" }); assert.equal(s.phase, "uploading");
  s = R.tvReduce(s, { type: "progress", sent: 400 }); assert.equal(s.sent, 400);
  s = R.tvReduce(s, { type: "progress", sent: 5000 }); assert.equal(s.sent, 1000, "progress is capped at the size");
  s = R.tvReduce(s, { type: "retry", tries: 2, sent: 300 }); assert.deepEqual([s.phase, s.tries, s.sent], ["retrying", 2, 300]);
  s = R.tvReduce(s, { type: "paused" }); assert.equal(s.phase, "paused"); assert.ok(!R.tvBusy(s)); assert.match(s.error, /Retry/);
  s = R.tvReduce(s, { type: "progress", sent: 999 }); assert.equal(s.sent, 300, "no progress while paused");
  s = R.tvReduce(s, { type: "resume" }); assert.equal(s.phase, "uploading");
  s = R.tvReduce(s, { type: "uploaded" }); assert.deepEqual([s.phase, s.sent], ["finishing", 1000]);
  const v = { fileId: "f1", url: URL1 };
  s = R.tvReduce(s, { type: "finished", video: v }); assert.equal(s.phase, "saving");
  s = R.tvReduce(s, { type: "saved" }); assert.equal(s.phase, "done"); assert.equal(s.video, v); assert.ok(!R.tvBusy(s));
  const e = R.tvReduce(s, { type: "error", code: "not_connected", error: R.tvErrorText("not_connected") });
  assert.equal(e.phase, "error"); assert.equal(e.error, R.TV_NOT_CONNECTED_TEXT);
  assert.match(R.TV_NOT_CONNECTED_TEXT, /Ask Admin to connect Google Drive \(mihir\.shantaz@gmail\.com\) in Settings/);
  assert.equal(R.tvReduce(e, { type: "reset" }).phase, "idle");
});

// ── uploader (fake Drive) ────────────────────────────────────────────────────
function fakeDrive({ total, failPuts = [], connected = true, exposeRange = true, finishFails = 0 }) {
  const calls = [];
  let held = 0; let putNo = 0; let finishLeft = finishFails;
  const blobOf = (n) => ({ size: n, type: "video/mp4", name: "trial.mp4", slice: (a, b) => ({ size: b - a, a, b }) });
  return {
    calls, file: blobOf(total),
    deps: {
      sleep: async () => {},
      invoke: async (name, { body }) => {
        calls.push({ name, ...body });
        if (body.action === "start") return connected ? { data: { sessionUrl: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=ABCDEFGHIJKL" }, error: null }
          : { data: null, error: { message: "non-2xx", context: { json: async () => ({ error: "Google Drive is not connected", code: "not_connected" }) } } };
        if (body.action === "status") return held >= total ? { data: { done: true, fileId: "FILE123", received: total }, error: null } : { data: { received: held }, error: null };
        if (body.action === "finish") {
          if (finishLeft-- > 0) return { data: null, error: { message: "Failed to fetch" } };
          return { data: { fileId: body.fileId, url: URL1, name: "M-10 SZKM101026159 2026-12-14.mp4" }, error: null };
        }
        return { data: null, error: { message: "?" } };
      },
      put: async (url, piece, headers, onProgress) => {
        putNo++;
        calls.push({ put: headers["Content-Range"] });
        if (failPuts.includes(putNo)) { onProgress(Math.floor(piece.size / 2)); return { status: 0, range: "", text: "" }; }
        onProgress(piece.size);
        held = piece.b;
        if (held >= total) return { status: 200, range: "", text: JSON.stringify({ id: "FILE123", name: "x" }) };
        return { status: 308, range: exposeRange ? `bytes=0-${held - 1}` : "", text: "" };
      },
    },
  };
}

test("uploader: 20 MB in 3 pieces, then 'finish' shares it and the link comes back", async () => {
  const d = fakeDrive({ total: 20e6 });
  const evs = []; let got = null;
  const up = createTrialVideoUploader({ dispatch: (e) => evs.push(e), onUploaded: async (f) => { got = f; }, deps: d.deps });
  await up.start(d.file, "M-10 SZKM101026159 2026-12-14.mp4");
  assert.deepEqual(d.calls.filter((c) => c.put).map((c) => c.put), [`bytes 0-8388607/20000000`, `bytes 8388608-16777215/20000000`, `bytes 16777216-19999999/20000000`]);
  const start = d.calls.find((c) => c.action === "start");
  assert.deepEqual([start.name, start.mimeType, start.size], ["M-10 SZKM101026159 2026-12-14.mp4", "video/mp4", 20e6]);
  assert.deepEqual(got, { fileId: "FILE123", url: URL1, name: "M-10 SZKM101026159 2026-12-14.mp4" });
  assert.ok(evs.some((e) => e.type === "uploaded") && !evs.some((e) => e.type === "error" || e.type === "retry"));
  // the state machine fed with these events ends in "saving" (the caller then saves the link)
  const end = evs.reduce(R.tvReduce, R.TV_IDLE);
  assert.equal(end.phase, "finishing");
});

test("uploader: weak Wi-Fi — a dropped piece is retried from where Drive stopped (no restart)", async () => {
  const d = fakeDrive({ total: 20e6, failPuts: [2] });
  const evs = []; let got = null;
  const up = createTrialVideoUploader({ dispatch: (e) => evs.push(e), onUploaded: async (f) => { got = f; }, deps: d.deps });
  await up.start(d.file, "x.mp4");
  const puts = d.calls.filter((c) => c.put).map((c) => c.put);
  assert.deepEqual(puts, [`bytes 0-8388607/20000000`, `bytes 8388608-16777215/20000000`, `bytes 8388608-16777215/20000000`, `bytes 16777216-19999999/20000000`]);
  assert.ok(evs.some((e) => e.type === "retry" && e.tries === 1));
  assert.ok(d.calls.some((c) => c.action === "status"), "asked Drive how much it holds");
  assert.equal(got && got.fileId, "FILE123");
});

test("uploader: Drive hides the Range header from the page → the server 'status' answer is used", async () => {
  const d = fakeDrive({ total: 20e6, exposeRange: false });
  let got = null;
  const up = createTrialVideoUploader({ dispatch: () => {}, onUploaded: async (f) => { got = f; }, deps: d.deps });
  await up.start(d.file, "x.mp4");
  assert.equal(d.calls.filter((c) => c.put).length, 3, "no piece sent twice");
  assert.equal(d.calls.filter((c) => c.action === "status").length, 2);
  assert.equal(got && got.fileId, "FILE123");
});

test("uploader: too many drops → paused; Retry continues from Drive's byte count", async () => {
  const d = fakeDrive({ total: 20e6, failPuts: [2, 3, 4, 5, 6, 7, 8, 9, 10] });
  const evs = []; let got = null;
  const up = createTrialVideoUploader({ dispatch: (e) => evs.push(e), onUploaded: async (f) => { got = f; }, deps: d.deps });
  await up.start(d.file, "x.mp4");
  assert.equal(evs.at(-1).type, "paused");
  assert.equal(got, null);
  assert.ok(up.canResume);
  await up.resume();
  assert.equal(got && got.fileId, "FILE123");
  assert.equal(d.calls.filter((c) => c.put).at(-1).put, `bytes 16777216-19999999/20000000`);
});

test("uploader: Drive not connected at start → SKIP (amber, never blocks), nothing uploaded", async () => {
  const d = fakeDrive({ total: 1e6, connected: false });
  const evs = [];
  const up = createTrialVideoUploader({ dispatch: (e) => evs.push(e), onUploaded: async () => assert.fail("must not finish"), deps: d.deps });
  await up.start(d.file, "x.mp4");
  assert.deepEqual(evs.at(-1), { type: "skip", reason: "not_connected" });
  const st = evs.reduce(R.tvReduce, R.TV_IDLE);
  assert.equal(st.phase, "skipped"); assert.equal(st.error, R.TV_SKIPPED_NOT_CONNECTED_TEXT); assert.ok(!R.tvBusy(st));
  assert.equal(R.TV_SKIPPED_NOT_CONNECTED_TEXT, "Trial video skipped — Google Drive not connected (ask Admin to connect mihir.shantaz@gmail.com)");
  assert.equal(d.calls.filter((c) => c.put).length, 0);
});

test("uploader: server not deployed / unreachable at start → SKIP (unreachable)", async () => {
  for (const fail of [
    async () => { throw new TypeError("Failed to fetch"); },
    async () => ({ data: null, error: { name: "FunctionsHttpError", message: "x", context: { status: 404, json: async () => ({ code: "NOT_FOUND", message: "Requested function was not found" }) } } }),
    async () => ({ data: null, error: { name: "FunctionsRelayError", message: "relay" } }),
    async () => ({ data: null, error: { name: "FunctionsHttpError", message: "x", context: { status: 503, json: async () => { throw new Error("html"); } } } }),
  ]) {
    const evs = [];
    const up = createTrialVideoUploader({ dispatch: (e) => evs.push(e), onUploaded: async () => assert.fail("no"), deps: { invoke: fail, put: async () => assert.fail("no PUT"), sleep: async () => {} } });
    await up.start({ size: 10, type: "video/mp4", slice: () => ({}) }, "x.mp4");
    assert.deepEqual(evs.at(-1), { type: "skip", reason: "unreachable" });
  }
  // our own JSON errors are NOT a skip: no permission stays a red error (the database / role decides)
  const evs = [];
  const up = createTrialVideoUploader({ dispatch: (e) => evs.push(e), onUploaded: async () => {}, deps: { invoke: async () => ({ data: null, error: { name: "FunctionsHttpError", context: { status: 403, json: async () => ({ code: "no_permission", error: "no" }) } } }), put: async () => ({}), sleep: async () => {} } });
  await up.start({ size: 10, type: "video/mp4", slice: () => ({}) }, "x.mp4");
  assert.equal(evs.at(-1).type, "error"); assert.equal(evs.at(-1).code, "no_permission");
});

test("probe: connected → ok (video required); not connected / unreachable (twice) → skip; old server → ok", async () => {
  const mk = (fn) => { let n = 0; const up = createTrialVideoUploader({ dispatch: () => {}, onUploaded: async () => {}, deps: { invoke: async (name, o) => { n++; return fn(o.body, n); }, put: async () => ({}), sleep: async () => {} } }); return { up, n: () => n }; };
  assert.equal(await mk((b) => { assert.equal(b.action, "probe"); return { data: { connected: true }, error: null }; }).up.probe(), "ok");
  assert.equal(await mk(() => ({ data: { connected: false }, error: null })).up.probe(), "not_connected");
  const down = mk(() => { throw new TypeError("Failed to fetch"); });
  assert.equal(await down.up.probe(), "unreachable"); assert.equal(down.n(), 2, "asked twice before skipping");
  const blip = mk((b, n) => { if (n === 1) throw new TypeError("blip"); return { data: { connected: true }, error: null }; });
  assert.equal(await blip.up.probe(), "ok", "one Wi-Fi blip is not a skip");
  assert.equal(await mk(() => ({ data: null, error: { name: "FunctionsHttpError", context: { status: 400, json: async () => ({ code: "bad_request", error: "Unknown action" }) } } })).up.probe(), "ok");
  assert.deepEqual(["drive", "x"].map((c) => R.tvFnCode({ status: 502, code: c })), ["drive", "unreachable"]);
  assert.equal(R.tvFnCode({ status: 409, code: "not_connected" }), "not_connected");
  assert.equal(R.tvFnCode({ status: 418 }), "failed");
  let st = R.tvReduce(R.TV_IDLE, { type: "checking" }); assert.equal(st.phase, "checking"); assert.ok(!R.tvBusy(st));
  assert.equal(R.tvReduce(st, { type: "probed" }).phase, "idle");
  st = R.tvReduce(st, { type: "skip", reason: "unreachable" }); assert.equal(st.error, R.TV_SKIPPED_UNREACHABLE_TEXT);
  assert.equal(R.tvReduce(st, { type: "probed" }).phase, "idle", "Check again after Admin connects Drive → required again");
});

test("uploader: sharing step fails on weak Wi-Fi → retried; offline mode has no server", async () => {
  const d = fakeDrive({ total: 1e6, finishFails: 1 });
  let got = null;
  const up = createTrialVideoUploader({ dispatch: () => {}, onUploaded: async (f) => { got = f; }, deps: d.deps });
  await up.start(d.file, "x.mp4");
  assert.equal(d.calls.filter((c) => c.action === "finish").length, 2);
  assert.equal(got && got.url, URL1);
  assert.equal(trialVideoServerOn(), false, "local / offline mode (no Supabase, no test seam): no upload, no gate");
  const evs = [];
  const off = createTrialVideoUploader({ dispatch: (e) => evs.push(e), onUploaded: async () => {}, deps: { invoke: null, put: async () => ({}), sleep: async () => {} } });
  await off.start({ size: 5, type: "video/mp4", slice: () => ({}) }, "x.mp4");
  assert.deepEqual(evs.at(-1), { type: "skip", reason: "unreachable" }, "no server at all: skipped, never blocked");
});

// ── record / certificate / QR ────────────────────────────────────────────────
test("saved record + certificate shape; old certificates stay the same object", () => {
  const v = R.tvRecord({ fileId: "F1", url: URL1, name: "n.mp4" }, { id: "u1", name: "Ravi", role: "Trial" }, "2026-12-14T13:00:00.000Z");
  assert.deepEqual(v, { fileId: "F1", url: URL1, name: "n.mp4", uploadedBy: "Ravi", uploadedById: "u1", uploadedAt: "2026-12-14T13:00:00.000Z" });
  assert.equal(R.tvRecord({ fileId: "F1", url: "javascript:alert(1)" }, null), null, "only a Drive https link is saved");
  assert.equal(R.tvRecord({ fileId: "F1", url: "https://evil.example/x" }, null), null);
  const old = { trialByName: "A", note: "x" };
  assert.equal(R.tvCertWithVideo(old, null), old, "no video: the certificate is untouched");
  assert.deepEqual(R.tvCertWithVideo(old, v), { ...old, trialVideo: v });
  assert.equal(R.tvQrPayload(old), "", "no QR for an old certificate");
  assert.equal(R.tvQrPayload({ trialVideo: v }), URL1);
  assert.equal(R.tvQrPayload({ trialVideo: { fileId: "x", url: "http://drive.google.com/x" } }), "");
  assert.equal(R.tvExisting({ ...M, trialVideo: null }, [M, { ...RM, trialVideo: v }]), v, "a group member's video counts");
  assert.equal(R.tvExisting(M, null, { trialVideo: v }), v);
  assert.equal(R.tvExisting(M, null, null), null);
  assert.deepEqual(R.tvTargetIds(M, [M, RM]), [11, 12]);
  assert.deepEqual(R.tvTargetIds(M, [M]), [11]);
  assert.deepEqual(R.tvTargetIds(M, null), [11]);
  const skip = R.tvSkipRecord("not_connected", { id: "u1", name: "Ravi" }, "2026-12-14T13:00:00.000Z");
  assert.deepEqual(skip, { skipped: true, reason: "not_connected", skippedBy: "Ravi", skippedById: "u1", skippedAt: "2026-12-14T13:00:00.000Z" });
  assert.equal(R.tvSkipRecord("weird", null).reason, "not_connected");
  assert.deepEqual(R.tvCertWithVideo(old, skip), { ...old, trialVideo: skip }, "a skipped video is recorded on the certificate");
  assert.equal(R.tvQrPayload({ trialVideo: skip }), "", "no QR for a skipped video");
  assert.equal(R.tvExisting({ ...M, trialVideo: skip }), null, "a skip is not a video: when Drive is connected later, it is asked again");
  assert.equal(R.tvGateOn({ editOnly: false, serverOn: true }), true);
  assert.equal(R.tvGateOn({ editOnly: true, serverOn: true }), false, "a correction never asks again");
  assert.equal(R.tvGateOn({ editOnly: false, serverOn: false }), false);
  assert.ok(R.tvCanReplace({ role: "Admin" }) && R.tvCanReplace({ role: "super_admin" }) && !R.tvCanReplace({ role: "Trial" }) && !R.tvCanReplace(null));
});

function decodeQr(text) {
  const p = Q.tvQrSvgPath(text);
  const scale = 6; const n = p.view * scale;
  const data = new Uint8ClampedArray(n * n * 4).fill(255);
  for (const m of p.d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    const x0 = Number(m[1]) * scale, y0 = Number(m[2]) * scale;
    for (let y = y0; y < y0 + scale; y++) for (let x = x0; x < x0 + scale; x++) { const i = (y * n + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; }
  }
  const r = jsQR(data, n, n);
  return r && r.data;
}

test("QR code: encodes exactly the Drive link (decoded back with jsQR); nothing for no link", () => {
  assert.equal(decodeQr(URL1), URL1);
  const long = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view?usp=drive_link&resourcekey=0-AbCdEfGhIjKlMnOp";
  assert.equal(decodeQr(long), long);
  assert.equal(Q.tvQrSvgPath(""), null);
  assert.equal(Q.tvQrMatrix(null), null);
});

// ── handler: save on the machine(s) + audit ──────────────────────────────────
function shellFor(machines, user, can = true) {
  const state = { log: machines.map((m) => ({ ...m })), audits: [] };
  const shell = {
    authCanDo: (mod, act) => can && mod === "machines" && act === "finishTransfer",
    currentUser: user, logAudit: (e) => state.audits.push(e),
    get machineLog() { return state.log; },
    setMachineLog: (fn) => { state.log = typeof fn === "function" ? fn(state.log) : fn; },
  };
  return { shell, state };
}
const V1 = { fileId: "F1", url: URL1, name: "M-10 SZKM101026159 + R-10 SZKR101126159 2026-12-14.mp4", uploadedBy: "Ravi", uploadedAt: "2026-12-14T13:00:00Z" };
const V2 = { ...V1, fileId: "F2", url: URL1.replace("1AbC", "2XyZ") };

test("handler: one video saved on EVERY machine of a joined trial group, audit trial_video_uploaded each", async () => {
  mem.clear();
  localStorage.setItem("erp_machines", JSON.stringify([M, RM]));
  const { shell, state } = shellFor([M, RM], { id: "u1", role: "Trial", name: "Ravi" });
  const { handleSaveTrialVideo } = createTrialCertificateHandlers(shell);
  const r = await handleSaveTrialVideo([11, 12], V1);
  assert.deepEqual(r, { success: true, saved: 2 });
  assert.deepEqual(state.log.map((m) => m.trialVideo && m.trialVideo.fileId), ["F1", "F1"]);
  assert.deepEqual(state.audits.map((a) => a.type), ["trial_video_uploaded", "trial_video_uploaded"]);
  assert.equal(state.audits[0].details.fileId, "F1");
  assert.match(state.audits[1].action, /R-10 \[SZKR101126159\].*joined trial, 2 machines/);
  const stored = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  assert.ok(stored.every((m) => m.trialVideo && m.trialVideo.fileId === "F1"), "local mode store keeps the link");
});

// 2026-12-21 (owner 15:09, "wrong video → remove it and upload the correct one"): before Ready the uploader may
// replace too; after Ready it stays Admin only (+ reason). Was "replace is Admin only" (2026-12-14).
test("handler: after Ready replace is Admin only + reason (audit trial_video_replaced); a saved certificate gets the new link too", async () => {
  const withCert = { ...M, stage: "Ready", currentDepartment: "Ready", trialVideo: V1, trialCertificate: { trialByName: "A", trialVideo: V1 } };
  const t = shellFor([withCert], { id: "u1", role: "Trial", name: "Ravi" });
  const r1 = await createTrialCertificateHandlers(t.shell).handleSaveTrialVideo([11], V2, { replace: true, reason: "wrong clip" });
  assert.equal(r1.success, false); assert.equal(r1.error, R.TV_REPLACE_READY_ADMIN_TEXT);
  assert.equal(t.state.log[0].trialVideo.fileId, "F1"); assert.equal(t.state.audits.length, 0);
  const a = shellFor([withCert], { id: "a1", role: "Admin", name: "Boss" }, false);
  const noWhy = await createTrialCertificateHandlers(a.shell).handleSaveTrialVideo([11], V2, { replace: true });
  assert.equal(noWhy.success, false); assert.equal(noWhy.error, R.TV_REPLACE_REASON_TEXT, "Ready: the reason is required");
  assert.equal(a.state.log[0].trialVideo.fileId, "F1");
  const r2 = await createTrialCertificateHandlers(a.shell).handleSaveTrialVideo([11], V2, { replace: true, reason: "wrong clip" });
  assert.equal(r2.success, true);
  assert.equal(a.state.log[0].trialVideo.fileId, "F2");
  assert.equal(a.state.log[0].trialCertificate.trialVideo.fileId, "F2");
  assert.equal(a.state.log[0].trialCertificate.trialByName, "A", "the rest of the certificate is untouched");
  assert.deepEqual(a.state.audits.map((x) => [x.type, x.details.previousFileId]), [["trial_video_replaced", "F1"]]);
  const none = shellFor([M], { id: "u2", role: "Store", name: "S" }, false);
  const r3 = await createTrialCertificateHandlers(none.shell).handleSaveTrialVideo([11], V1);
  assert.equal(r3.success, false); assert.equal(r3.error, R.TV_NO_PERMISSION_TEXT);
  const bad = await createTrialCertificateHandlers(t.shell).handleSaveTrialVideo([11], { fileId: "x", url: "https://evil.example" });
  assert.equal(bad.success, false);
});

test("handler: skip → audit trial_video_skipped on every machine of the group, nothing else written", async () => {
  const { shell, state } = shellFor([M, RM], { id: "u1", role: "Trial", name: "Ravi" });
  const before = JSON.stringify(state.log);
  const r = await createTrialCertificateHandlers(shell).handleSkipTrialVideo([11, 12], "unreachable");
  assert.deepEqual(r, { success: true, skipped: 2 });
  assert.deepEqual(state.audits.map((a) => [a.type, a.serialNo, a.details.reason]), [["trial_video_skipped", "SZKM101026159", "unreachable"], ["trial_video_skipped", "SZKR101126159", "unreachable"]]);
  assert.match(state.audits[0].action, /^Trial video skipped — the video upload service is not reachable/);
  assert.equal(JSON.stringify(state.log), before, "no machine row changed");
  const none = shellFor([M], { id: "u2", role: "Store" }, false);
  assert.equal((await createTrialCertificateHandlers(none.shell).handleSkipTrialVideo([11], "not_connected")).success, false);
});

// ── screens ──────────────────────────────────────────────────────────────────
const J = await loadJsx({
  Sheet: "src/modules/trial-certificate/TrialCertificateSheet.jsx",
  Modal: "src/modules/trial-certificate/TrialCertificateModal.jsx",
  Gate: "src/modules/trial-certificate/TcVideoGate.jsx",
});
const cert0 = { trialDate: "2026-12-14", trialByName: "Ravi", trialBySignature: "", checkPoints: {}, khakhraMode: {}, bakhriMode: {}, electricalLoad: {} };

test("sheet: QR at the top-right of the details (owner 2026-12-21 18:18) with 'Scan to watch the trial video'; an old certificate renders exactly as before", () => {
  const old = J.render(J.Sheet.TrialCertificateSheet, { machine: M, cert: cert0 });
  const again = J.render(J.Sheet.TrialCertificateSheet, { machine: M, cert: { ...cert0, trialVideo: null } });
  assert.equal(again, old);
  assert.ok(!old.includes("data-tc-video-qr") && !old.includes(R.TV_QR_CAPTION));
  const html = J.render(J.Sheet.TrialCertificateSheet, { machine: M, cert: { ...cert0, trialVideo: V1 } });
  assert.ok(html.includes(R.TV_QR_CAPTION));
  assert.ok(html.includes(`data-tc-video-qr="${URL1.replace(/&/g, "&amp;")}"`));
  assert.ok(html.indexOf("Sr. No") < html.indexOf("data-tc-video-qr") && html.indexOf("data-tc-video-qr") < html.indexOf("tc-sigs"), "QR sits beside the details, above the tables and signatures");
  assert.ok(html.includes("tc-headrow") && html.includes("tc-vqr-top"), "details block + QR at its top-right");
  assert.equal(html.split("data-tc-video-qr").length, 2, "exactly one QR on the sheet");
  for (const form of [{ form: "srm" }]) {
    const srmOld = J.render(J.Sheet.TrialCertificateSheet, { machine: M, cert: { ...cert0, ...form } });
    const srm = J.render(J.Sheet.TrialCertificateSheet, { machine: M, cert: { ...cert0, ...form, trialVideo: V1 } });
    assert.ok(!srmOld.includes("data-tc-video-qr") && srm.includes(R.TV_QR_CAPTION), "SRM form too");
    assert.ok(srm.indexOf("data-tc-video-qr") < srm.indexOf("data-srm-stamp") && srm.indexOf("data-tc-video-qr") < srm.indexOf('data-srm-page="2"'), "SRM: QR on page 1 beside the details");
  }
  const emb = J.render(J.Sheet.TrialCertificateSheet, { machine: M, cert: { ...cert0, trialVideo: V1 }, embedded: true });
  assert.ok(emb.includes(R.TV_QR_CAPTION), "inside the machine reports too");
});

// 2027-01-02 (owner 13:36 "पहले ट्रायल रिपोर्ट भरेगा उसके बाद वो वीडियो अपलोड करेगा, देन सर्टिफिकेट जनरेट होगा"): new order — the report
// opens first even with an upload server; the video step (same TcVideoGate, same rules) comes after "Preview Certificate", then confirm.
test("form: local mode opens the form directly (unchanged); with an upload server the REPORT comes first, the video step after it", () => {
  const base = { machine: M, nowTick: Date.now(), workflow: { dept_durations: {} }, busy: false, onClose() {}, onSubmit() {} };
  const local = J.render(J.Modal.TrialCertificateModal, base);
  assert.ok(!local.includes("data-tv-gate") && local.includes("Machine &amp; Trial Details"));
  globalThis.window = { __erpTrialVideo: { invoke: async () => ({}) } };
  try {
    const opened = J.render(J.Modal.TrialCertificateModal, base);
    assert.ok(!opened.includes("data-tv-gate") && opened.includes("Machine &amp; Trial Details"), "the report opens first (owner 13:36)");
    // the video step itself (after the report): same pickers, same lock, new words
    const gb = { machine: M, members: null, currentUser: null, onSaveTrialVideo: null, video: null, onVideo() {}, onContinue() {}, onBusy() {} };
    const gated = J.render(J.Gate.TcVideoGate, { ...gb, after: true });
    assert.ok(gated.includes('data-tv-gate="todo"') && gated.includes("Upload trial video") && gated.includes("Step 2 of 3") && gated.includes("Check certificate"));
    assert.ok(/data-tv-continue[^>]*disabled=""|disabled=""[^>]*data-tv-continue/.test(gated), "Check certificate is locked until the upload (or a recorded skip)");
    assert.ok(gated.includes('accept="video/*" capture="environment"'), "camera first on a phone");
    assert.ok(gated.includes("The certificate unlocks after the video is uploaded."));
    const old = J.render(J.Gate.TcVideoGate, gb);
    assert.ok(old.includes("Fill trial report") && old.includes("Step 1 of 2"), "the old words stay for after = false");
    const done = J.render(J.Gate.TcVideoGate, { ...gb, after: true, video: V1 });
    assert.ok(done.includes('data-tv-gate="done"') && done.includes("Trial video saved in Google Drive"));
    assert.ok(!/data-tv-continue[^>]*disabled=""|disabled=""[^>]*data-tv-continue/.test(done));
    const modal = readFileSync(new URL("../src/modules/trial-certificate/TrialCertificateModal.jsx", import.meta.url), "utf8");
    assert.ok(/const toPreview = \(\) => showStage\(videoOn && !gateDone \? "video" : "preview"\)/.test(modal), "Preview Certificate goes through the video step when it is due");
    assert.ok(/const gate = videoOn && !gateDone && stage === "video";/.test(modal) && modal.includes('setGateDone(true); showStage("preview");'), "after the video: the certificate preview + confirm");
    assert.ok(modal.includes("if (videoOn && !tvValid(video) && !videoSkip)"), "Confirm still refuses without a video or a recorded skip");
    // review L1 / L2 of #788: the report typed before the video is never lost by Cancel / ✕ / Esc on the video step
    assert.ok(/if \(stage === "video" && escRef\.current && escRef\.current\.dirty\(\)\) \{ setDiscardAsk\(true\); return; \}/.test(modal), "L1: Cancel / ✕ on the video step asks Discard when the report has changes");
    assert.ok(modal.indexOf("if (videoBusy && !stopArmed) { setStopArmed(true); return; }") < modal.indexOf('if (stage === "video" && escRef.current'), "L1: the 'still uploading' warning still comes first");
    assert.ok(/escRef\.current = \{ ask: discardAsk, busy, videoBusy,/.test(modal) && modal.includes("if (st.busy || st.videoBusy) { e.stopImmediatePropagation(); e.preventDefault(); return; }"), "L2: Esc is ignored while the video uploads");
    const fix = J.render(J.Modal.TrialCertificateModal, { ...base, editOnly: true, initialCert: { trialByName: "A", trialVideo: V1 }, currentUser: { role: "Admin" }, onSaveTrialVideo: async () => ({ success: true }) });
    assert.ok(!fix.includes("data-tv-gate") && fix.includes('data-tv-panel="has"') && fix.includes("Replace video"), "a correction: video line + Admin Replace");
    const fixTrial = J.render(J.Modal.TrialCertificateModal, { ...base, editOnly: true, initialCert: { trialByName: "A", trialVideo: V1 }, currentUser: { role: "Trial" }, onSaveTrialVideo: async () => ({ success: true }) });
    assert.ok(fixTrial.includes("Open video") && !fixTrial.includes("Replace video"), "Trial user: open only");
  } finally { delete globalThis.window; }
});

test("view modal: an old certificate without a video looks the same for a non-admin", () => {
  const html = J.render(J.Modal.TrialCertificatePrintModal, { machine: { ...M, trialCertificate: cert0 }, onClose() {} });
  assert.ok(!html.includes("data-tv-panel") && !html.includes("data-tc-video-qr"));
  const adm = J.render(J.Modal.TrialCertificatePrintModal, { machine: { ...M, trialCertificate: { ...cert0, trialVideo: V1 } }, onClose() {}, currentUser: { role: "super_admin" }, onSaveTrialVideo: async () => ({}) });
  assert.ok(adm.includes("Replace video") && adm.includes(R.TV_QR_CAPTION));
});

// ── Edge Function rules (static + pure) ──────────────────────────────────────
test("edge function trial-video: session URL guard (no SSRF), origin, name, size, who", () => {
  assert.ok(FN.isDriveSessionUrl("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name&upload_id=AFy3sg1v_ZpBtcUsla"));
  for (const u of ["http://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=AFy3sg1v_ZpBtcUsla",
                   "https://evil.com/upload/drive/v3/files?uploadType=resumable&upload_id=AFy3sg1v_ZpBtcUsla",
                   "https://www.googleapis.com.evil.com/upload/drive/v3/files?uploadType=resumable&upload_id=AFy3sg1v_ZpBtcUsla",
                   "https://www.googleapis.com/drive/v3/files?uploadType=resumable&upload_id=AFy3sg1v_ZpBtcUsla",
                   "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable", "", null])
    assert.equal(FN.isDriveSessionUrl(u), false, String(u));
  assert.equal(FN.allowedOrigin("https://mihir-trial.vercel.app"), "https://mihir-trial.vercel.app");
  assert.equal(FN.allowedOrigin("http://localhost:5173"), "http://localhost:5173");
  assert.equal(FN.allowedOrigin("http://evil.com"), "");
  assert.equal(FN.allowedOrigin("https://a.com\r\nX: y"), "");
  assert.equal(FN.cleanName("M-10 S/N 2026-12-14.mp4"), "M-10 S-N 2026-12-14.mp4");
  assert.equal(FN.cleanName("noext"), "");
  assert.equal(FN.startProblem({ name: "a.mp4", mimeType: "video/mp4", size: 10 }), "");
  assert.ok(FN.startProblem({ name: "a.mp4", mimeType: "image/png", size: 10 }));
  assert.ok(FN.startProblem({ name: "a.mp4", mimeType: "video/mp4", size: FN.MAX_BYTES + 1 }));
  assert.equal(FN.receivedFrom("bytes=0-99"), 100);
  assert.equal(FN.folderQuery("1AbCdEfGhIjKl"), "name='Trial Videos' and mimeType='application/vnd.google-apps.folder' and trashed=false and '1AbCdEfGhIjKl' in parents");
  assert.match(FN.folderQuery("x' or '1'='1"), /'root' in parents$/, "a bad id never reaches the query");
  assert.ok(FN.mayUpload({ status: "active", role_key: "Admin" }, false));
  assert.ok(FN.mayUpload({ status: "active", role_key: "Trial" }, true));
  assert.ok(!FN.mayUpload({ status: "active", role_key: "Trial" }, false));
  assert.ok(!FN.mayUpload({ status: "disabled", role_key: "super_admin" }, true));
  assert.ok(!FN.mayUpload(null, true));
});

test("edge function trial-video: reuses the connected Drive (no new login, no token in code), shares by link, own folder only", () => {
  const src = read("supabase/functions/trial-video/index.ts");
  assert.match(src, /getSecret\("google_refresh_token"\)/);
  assert.match(src, /getSecret\("drive_root_id"\)/, "Trial Videos goes under the ERP's backup root folder");
  assert.doesNotMatch(src, /accounts\.google\.com\/o\/oauth2\/v2\/auth/, "no new Google sign-in");
  assert.doesNotMatch(src, /ya29\.|1\/\/0[\w-]{20,}|GOCSPX-/, "no hard-coded Google token / secret");
  assert.match(src, /rpc\("has_permission", \{ p_module: "machines", p_action: "finishTransfer" \}\)/);
  assert.match(src, /role: "reader", type: "anyone", allowFileDiscovery: false/);
  assert.match(src, /f\.parents\.includes\(folderId\)/, "only a video inside Trial Videos is ever shared");
  assert.match(src, /uploadType=resumable/);
  assert.match(src, /body\.action === "probe"[\s\S]{0,200}connected: Boolean\(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && await getSecret\("google_refresh_token"\)\)/);
  assert.match(src, /headers\.Origin = origin/);
  assert.match(src, /code: "not_connected"|"not_connected"/);
  assert.match(read("src/modules/trial-certificate/trialVideoUpload.js"), /TRIAL_VIDEO_FN = "trial-video"/);
});

test("migration 107: additive column machine_log.trial_video (jsonb object or NULL), no policy change; store maps it", () => {
  const sql = read("supabase/migrations/107_trial_video.sql");
  assert.match(sql, /ALTER TABLE public\.machine_log ADD COLUMN IF NOT EXISTS trial_video jsonb;/);
  assert.match(sql, /jsonb_typeof\(trial_video\) = 'object'/);
  assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /\b(DROP|DELETE|TRUNCATE|POLICY|UPDATE public)\b/i);
  const store = read("src/stores/machinesStore.js");
  assert.match(store, /trialVideo:\s+\(r\.trial_video && typeof r\.trial_video === "object"\) \? r\.trial_video : null/);
  assert.match(store, /if \(updates\.trialVideo\s+!== undefined\) row\.trial_video\s+= updates\.trialVideo\s+\|\| null;/);
  assert.ok(!/delete row\.trial_video/.test(store), "a link that cannot be saved fails loudly");
  const reg = read("tests/regression.test.mjs");
  assert.ok(reg.includes('"trial_video_uploaded"') && reg.includes('"trial_video_replaced"') && reg.includes('"trial_video_skipped"'), "audit types pinned in AUDIT_EVENT_TYPES");
});

test("certificate saved at Trial → Ready carries the video; confirm is refused without it", () => {
  const src = read("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(src, /onSubmit\(\{ cert: withVideo\(withTpl\(tcStampSigned\(initialCert, cert, new Date\(\)\.toISOString\(\)\)\)\),/);
  assert.match(src, /if \(videoOn && !tvValid\(video\) && !videoSkip\) \{ setFormError\("Upload the trial video first\."\); return; \}/);
  assert.match(src, /const withVideo = \(c\) => tvCertWithVideo\(c, tvValid\(video\) \? video : videoSkip\);/);
  assert.match(src, /setVideoSkip\(tvSkipRecord\(skip, currentUser\)\); if \(onSkipTrialVideo\) onSkipTrialVideo\(tvTargetIds\(machine, trialGroup\), skip\);/);
  assert.match(read("src/app/App.jsx"), /onSkipTrialVideo=\{handleSkipTrialVideo\}/);
  assert.match(read("src/app/App.jsx"), /onSaveTrialVideo=\{handleSaveTrialVideo\}/);
  assert.match(read("src/modules/machine-tracker/MachinePage.jsx"), /submitTrialCertificate\} currentUser=\{currentUser\} onSaveTrialVideo=\{onSaveTrialVideo\}/);
});
