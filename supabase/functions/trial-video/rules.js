// trial-video — pure helpers (plain JS so node tests import them: tests/trialVideo.test.mjs).

export const FOLDER_NAME = "Trial Videos";
export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const MAX_BYTES = 2 * 1024 * 1024 * 1024;

/** A Drive resumable session URL — the ONLY kind of URL the "status" action will call (no SSRF). */
export function isDriveSessionUrl(u) {
  try {
    const url = new URL(String(u || ""));
    return url.protocol === "https:" && url.hostname === "www.googleapis.com" && url.port === ""
      && url.pathname === "/upload/drive/v3/files" && url.searchParams.get("uploadType") === "resumable"
      && /^[\w-]{10,}$/.test(url.searchParams.get("upload_id") || "");
  } catch { return false; }
}

/** The browser origin passed on to Google so it lets that page PUT the bytes (CORS); "" when not acceptable. */
export function allowedOrigin(o) {
  const s = String(o || "").trim();
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(s)) return s;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(s)) return s;
  return "";
}

/** Drive-safe file name that keeps the real extension; "" when not acceptable. */
export function cleanName(n) {
  const s = String(n || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 200);
  return /\.[A-Za-z0-9]{1,5}$/.test(s) ? s : "";
}

/** Why a start request is refused ("" = fine). */
export function startProblem({ name, mimeType, size }) {
  if (!cleanName(name)) return "Bad file name";
  if (!/^video\/[\w.+-]+$/i.test(String(mimeType || ""))) return "Only a video can be uploaded";
  const n = Number(size);
  if (!Number.isFinite(n) || n <= 0) return "Empty video";
  if (n > MAX_BYTES) return "This video is bigger than 2 GB";
  return "";
}

/** Bytes Drive holds, from its "Range: bytes=0-N" header (N + 1); 0 when none. */
export function receivedFrom(range) {
  const m = /bytes=0-(\d+)/.exec(String(range || ""));
  return m ? Number(m[1]) + 1 : 0;
}

/** Drive folder id from a stored folder id (letters, digits, - and _ only); "" otherwise. */
export const cleanId = (id) => (/^[\w-]{10,}$/.test(String(id || "")) ? String(id) : "");

/** Drive search query for the "Trial Videos" folder under parent ("root" = My Drive). */
export function folderQuery(parentId) {
  const p = cleanId(parentId) || "root";
  return `name='${FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and trashed=false and '${p}' in parents`;
}

/** May this ERP user upload / replace a trial video? Admin, Super Admin, or Machines → Finish & Transfer. */
export function mayUpload(user, hasFinishTransfer) {
  if (!user || user.status !== "active") return false;
  if (user.role_key === "super_admin" || user.role_key === "Admin") return true;
  return hasFinishTransfer === true;
}
