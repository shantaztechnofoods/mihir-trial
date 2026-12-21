// src/modules/trial-certificate/trialVideoRules.js — 2026-12-14 (owner 17:56, approved 17:58):
// at Trial → Ready the Trial user uploads the machine's trial VIDEO to Google Drive
// ("Trial Videos" folder in the ERP's connected Drive) BEFORE the Trial Certificate form opens.
// The certificate preview / print then shows a QR code of the Drive link.
// Pure helpers only (no React, no network) — tested in node (tests/trialVideo.test.mjs).
import { isAdminUser } from "../../utils/stockEntryUndo.js";

/** Drive chunk size: a multiple of 256 KiB (Drive's rule). 8 MiB = one retry on weak Wi-Fi costs little. */
export const TV_CHUNK = 8 * 1024 * 1024;
/** Upper limit for one video (phone videos are 100-500 MB; 2 GB leaves room). */
export const TV_MAX_BYTES = 2 * 1024 * 1024 * 1024;
/** Retries of one chunk before the upload pauses and shows "Retry". */
export const TV_MAX_TRIES = 8;

export const TV_NOT_CONNECTED_TEXT = "Google Drive is not connected. Ask Admin to connect Google Drive (mihir.shantaz@gmail.com) in Settings.";
export const TV_NOT_VIDEO_TEXT = "This file is not a video. Choose the machine's trial video.";
export const TV_TOO_BIG_TEXT = "This video is bigger than 2 GB. Record a shorter video and try again.";
export const TV_NO_PERMISSION_TEXT = "You do not have permission to upload the trial video (Machines → Finish & Transfer).";
export const TV_QR_CAPTION = "Scan to watch the trial video";
// 2026-12-14 (coordinator, rule 51 "never block the factory"): Drive not connected, or the trial-video
// server not deployed / not reachable → the video is SKIPPED with an amber warning; the certificate is still
// filled and the skip is recorded (trialVideo: { skipped: true, reason }) + audited (trial_video_skipped).
// When Drive IS connected the video stays required.
export const TV_SKIPPED_NOT_CONNECTED_TEXT = "Trial video skipped — Google Drive not connected (ask Admin to connect mihir.shantaz@gmail.com)";
export const TV_SKIPPED_UNREACHABLE_TEXT = "Trial video skipped — the video upload service is not reachable (tell Admin)";
export const TV_SKIP_REASONS = ["not_connected", "unreachable"];

const pad2 = (n) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" of a time in India (IST, UTC+5:30) — the factory's calendar day. */
export function tvIstDate(ms = Date.now()) {
  const d = new Date(Number(ms) + 330 * 60000);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

const MIME_EXT = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/3gpp": "3gp", "video/3gpp2": "3g2",
  "video/x-matroska": "mkv", "video/x-msvideo": "avi", "video/mpeg": "mpeg", "video/x-m4v": "m4v" };

/** The file's real extension (lower case, no dot); from the MIME type when the name has none; "mp4" last. */
export function tvExtOf(fileName, mime) {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(fileName || "").trim());
  if (m) return m[1].toLowerCase();
  return MIME_EXT[String(mime || "").toLowerCase().split(";")[0].trim()] || "mp4";
}

/** Drive-safe piece of a file name (no slashes / control characters, single spaces). */
export const tvSafe = (s) => String(s ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim();

/**
 * "<BOM> <serial> <YYYY-MM-DD>.<ext>" — e.g. "M-10 SZKM101026159 2026-12-14.mp4".
 * A joined trial group (2+ machines, one video) names every machine: "M-10 SZKM1 + R-10 SZKR1 2026-12-14.mp4".
 */
export function tvFileName({ machine, members = null, fileName = "", mime = "", nowMs = Date.now() }) {
  const list = Array.isArray(members) && members.filter(Boolean).length >= 2 ? members.filter(Boolean) : [machine].filter(Boolean);
  const who = list.map((m) => tvSafe(`${m.bomKey || "Machine"} ${m.serialNo || `#${m.id}`}`)).join(" + ");
  const base = `${who} ${tvIstDate(nowMs)}`.replace(/\s+/g, " ").trim().slice(0, 180);
  return `${base}.${tvExtOf(fileName, mime)}`;
}

/** Why a picked file cannot be uploaded ("" = fine). */
export function tvFileProblem(file) {
  if (!file) return "Choose the trial video first.";
  const type = String(file.type || "").toLowerCase();
  const byName = /\.(mp4|mov|m4v|webm|3gp|3g2|mkv|avi|mpe?g)$/i.test(String(file.name || ""));
  if (type ? !type.startsWith("video/") : !byName) return TV_NOT_VIDEO_TEXT;
  if (!(Number(file.size) > 0)) return "This video is empty. Record the trial video again.";
  if (Number(file.size) > TV_MAX_BYTES) return TV_TOO_BIG_TEXT;
  return "";
}

/** Next byte range to send: { start, end (inclusive), header: "bytes s-e/total" } or null when all is sent. */
export function tvNextChunk(offset, total, chunk = TV_CHUNK) {
  const start = Math.max(0, Number(offset) || 0);
  if (!(total > 0) || start >= total) return null;
  const end = Math.min(total, start + chunk) - 1;
  return { start, end, header: `bytes ${start}-${end}/${total}` };
}

/** Bytes Drive holds from a "Range: bytes=0-N" answer (N + 1); 0 when there is no range. */
export function tvParseRange(range) {
  const m = /bytes=0-(\d+)/.exec(String(range || ""));
  return m ? Number(m[1]) + 1 : 0;
}

/** Wait before retry n (1-based): 1 s, 2 s, 4 s … at most 30 s. */
export const tvBackoffMs = (n) => Math.min(30000, 1000 * 2 ** Math.max(0, (Number(n) || 1) - 1));

/** Whole percent 0-100 (never 100 before Drive has confirmed the file). */
export function tvPercent(sent, total, done = false) {
  if (done) return 100;
  if (!(total > 0)) return 0;
  return Math.max(0, Math.min(99, Math.floor((Number(sent) / total) * 100)));
}

// ── Upload state machine ────────────────────────────────────────────────────
// idle → starting → uploading ⇄ retrying → finishing → saving → done
//  any step → error (code: not_connected | no_permission | bad_file | failed); error/paused → starting/uploading again.
export const TV_IDLE = { phase: "idle", sent: 0, total: 0, tries: 0, error: "", code: "", video: null };

/** Amber text for a skipped video. */
export const tvSkipText = (reason) => (reason === "unreachable" ? TV_SKIPPED_UNREACHABLE_TEXT : TV_SKIPPED_NOT_CONNECTED_TEXT);

/**
 * One server failure → a code. Our function answers JSON { code } (not_connected, no_permission, bad_request,
 * drive, expired). Anything else — the function not deployed (404), the gateway down (5xx without our code),
 * a network / relay error, a thrown call — is "unreachable".
 */
export function tvFnCode({ status = 0, code = "", name = "", thrown = false } = {}) {
  if (["not_connected", "no_permission", "bad_request", "drive", "expired"].includes(code)) return code;
  if (thrown || name === "FunctionsFetchError" || name === "FunctionsRelayError") return "unreachable";
  if ([0, 404, 500, 502, 503, 504].includes(Number(status))) return "unreachable";
  return "failed";
}

export function tvReduce(state, ev) {
  const s = state || TV_IDLE;
  switch (ev && ev.type) {
    case "pick": return { ...TV_IDLE, phase: "starting", total: Number(ev.total) || 0 };
    case "checking": return { ...TV_IDLE, phase: "checking" };
    case "probed": return s.phase === "checking" || s.phase === "skipped" ? TV_IDLE : s;
    case "skip": { const reason = ev.reason === "unreachable" ? "unreachable" : "not_connected"; return { ...TV_IDLE, phase: "skipped", code: reason, error: tvSkipText(reason) }; }
    case "session": return { ...s, phase: "uploading", tries: 0, error: "", code: "" };
    case "progress": return s.phase === "uploading" || s.phase === "retrying"
      ? { ...s, phase: "uploading", sent: Math.max(0, Math.min(s.total || Infinity, Number(ev.sent) || 0)) } : s;
    case "retry": return { ...s, phase: "retrying", tries: Number(ev.tries) || s.tries + 1, sent: ev.sent != null ? Number(ev.sent) : s.sent };
    case "paused": return { ...s, phase: "paused", error: ev.error || "The connection dropped. Press Retry — the upload continues where it stopped." };
    case "resume": return { ...s, phase: "uploading", tries: 0, error: "" };
    case "uploaded": return { ...s, phase: "finishing", sent: s.total };
    case "finished": return { ...s, phase: "saving", video: ev.video || null };
    case "saved": return { ...s, phase: "done", video: ev.video || s.video, error: "" };
    case "error": return { ...s, phase: "error", code: ev.code || "failed", error: ev.error || "Upload failed. Try again." };
    case "reset": return TV_IDLE;
    default: return s;
  }
}

/** Is the upload busy (buttons disabled, modal must not close)? */
export const tvBusy = (st) => ["starting", "uploading", "retrying", "finishing", "saving"].includes(st && st.phase);

/** The screen text for a server error code / message. */
export function tvErrorText(code, message = "") {
  if (code === "not_connected") return TV_NOT_CONNECTED_TEXT;
  if (code === "no_permission") return TV_NO_PERMISSION_TEXT;
  return String(message || "").trim() || "Upload failed. Check the Wi-Fi and try again.";
}

// ── Saved record ────────────────────────────────────────────────────────────
/** A Drive "view" link we are willing to put in a QR code (https on drive.google.com / docs.google.com only). */
export function tvSafeUrl(url) {
  const u = String(url || "").trim();
  return /^https:\/\/(drive|docs)\.google\.com\/[^\s"'<>]+$/.test(u) ? u : "";
}

/** The skip record saved on the certificate when the video could not be asked for (Drive not connected / server down). */
export function tvSkipRecord(reason, user, nowIso = new Date().toISOString()) {
  return {
    skipped: true,
    reason: reason === "unreachable" ? "unreachable" : "not_connected",
    skippedBy: (user && (user.name || user.fullName || user.full_name || user.email)) || "",
    skippedById: (user && user.id) || null,
    skippedAt: nowIso,
  };
}
export const tvIsSkip = (v) => !!(v && typeof v === "object" && v.skipped === true);

/** The object saved on the machine (machine_log.trial_video, migration 107) and on its certificate. */
export function tvRecord(file, user, nowIso = new Date().toISOString()) {
  if (!file || !file.fileId || !tvSafeUrl(file.url)) return null;
  return {
    fileId: String(file.fileId),
    url: tvSafeUrl(file.url),
    name: String(file.name || ""),
    uploadedBy: (user && (user.name || user.fullName || user.full_name || user.email)) || "",
    uploadedById: (user && user.id) || null,
    uploadedAt: nowIso,
  };
}

/** A usable saved video ({ fileId, url }) or null. */
export function tvValid(v) {
  return v && typeof v === "object" && v.fileId && tvSafeUrl(v.url) ? v : null;
}

/** The video already saved for this machine (or any machine of its joined group, or its certificate). */
export function tvExisting(machine, members = null, cert = null) {
  const own = tvValid(machine && machine.trialVideo) || tvValid(cert && cert.trialVideo) || tvValid(machine && machine.trialCertificate && machine.trialCertificate.trialVideo);
  if (own) return own;
  for (const m of members || []) { const v = tvValid(m && m.trialVideo); if (v) return v; }
  return null;
}

/** Machine ids one upload is saved on: the whole joined group (2+), else the one machine. */
export function tvTargetIds(machine, members = null) {
  const list = Array.isArray(members) ? members.filter(Boolean) : [];
  const ids = (list.length >= 2 ? list : [machine]).filter(Boolean).map((m) => m.id).filter((id) => id != null);
  if (machine && machine.id != null && !ids.some((id) => String(id) === String(machine.id))) ids.unshift(machine.id);
  return [...new Set(ids.map(String))].map((s) => ids.find((id) => String(id) === s));
}

/** The certificate as saved: with the video (or its skip record) when there is one; untouched (same object) when there is none. */
export function tvCertWithVideo(cert, video) {
  const v = tvValid(video) || (tvIsSkip(video) ? video : null);
  if (!cert || !v) return cert;
  return { ...cert, trialVideo: v };
}

/** The text a QR code on the certificate encodes: the Drive link, or "" (no QR at all — old certificates). */
export const tvQrPayload = (cert) => (tvValid(cert && cert.trialVideo) ? tvSafeUrl(cert.trialVideo.url) : "");

/**
 * Must the video be uploaded before the form? Only on a NEW Trial → Ready (never on a correction), and only
 * where an upload can happen: Supabase (production) or the e2e test seam. Local/offline dev has no Drive.
 */
export const tvGateOn = ({ editOnly, serverOn }) => !editOnly && !!serverOn;

/** Who may replace a saved video: Admin or Super Admin (owner 17:56 "Admin can replace the video later"). */
export const tvCanReplace = (user) => isAdminUser(user);

// ── Replace a wrong video (owner 2026-12-21 15:09) ──────────────────────────
// "If the wrong video was uploaded by mistake, the user can remove it and upload the correct one in its place."
// Before Ready: whoever could upload (Machines → Finish & Transfer, or Admin) may replace.
// After Ready: Admin / Super Admin only, and a reason is required.
// The old file is NEVER deleted from Google Drive; the saved record lists it under `superseded` and the
// screens, the QR code and the print only ever use the top-level (current) link.
export const TV_REASON_MIN = 3;
export const TV_REPLACE_CONFIRM_TEXT = "Replace this video? The old video will no longer be shown. It stays saved in Google Drive.";
export const TV_REPLACE_NO_PERMISSION_TEXT = "You do not have permission to replace the trial video.";
export const TV_REPLACE_READY_ADMIN_TEXT = "The machine is Ready: only Admin can replace the trial video.";
export const TV_REPLACE_REASON_TEXT = "Write the reason for replacing the video (3 letters or more).";

/** Is the machine Ready (same test as readyPopup.isReadyMachine)? */
export const tvMachineReady = (m) => !!m && (m.status === "completed" || m.stage === "Ready");

/**
 * May this user replace the saved video? → { allowed, needReason, error }.
 * canUpload: the same gate as the first upload (canFinishTransfer(canDo)).
 * ready: the machine (or any machine of its joined trial) is Ready.
 */
export function tvReplaceGate({ user, canUpload = false, ready = false }) {
  const admin = isAdminUser(user);
  if (ready) return { allowed: admin, needReason: true, error: admin ? "" : TV_REPLACE_READY_ADMIN_TEXT };
  const allowed = admin || !!canUpload;
  return { allowed, needReason: false, error: allowed ? "" : TV_REPLACE_NO_PERMISSION_TEXT };
}

/** A usable reason ("" when too short). */
export const tvReason = (s) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length >= TV_REASON_MIN ? t.slice(0, 300) : ""; };

/**
 * The new saved record when `next` replaces `old`: the current video is `next`; `old` (and anything it had
 * replaced before) is kept under `superseded`, newest first — never shown, never deleted.
 */
export function tvSupersede(old, next, { user = null, reason = "", nowIso = new Date().toISOString() } = {}) {
  const n = tvValid(next);
  if (!n) return null;
  const o = tvValid(old);
  const { superseded: _drop, ...clean } = n;
  if (!o) return clean;                                         // nothing to replace: the plain record
  if (String(o.fileId) === String(n.fileId)) return o;          // same file again: nothing changes
  const { superseded: prior, ...oldClean } = o;
  const entry = {
    ...oldClean,
    supersededAt: nowIso,
    supersededBy: (user && (user.name || user.fullName || user.full_name || user.email)) || "",
    supersededById: (user && user.id) || null,
    ...(String(reason || "").trim() ? { reason: String(reason).trim() } : {}),
  };
  return { ...clean, superseded: [entry, ...(Array.isArray(prior) ? prior : [])].slice(0, 20) };
}
