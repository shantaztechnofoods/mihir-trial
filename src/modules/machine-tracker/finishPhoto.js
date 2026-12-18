// 2026-12-18 (owner item 4, 11:13 IST: "optional photo at Finish & Transfer") —
// pure link logic for the OPTIONAL photo a department may add when it finishes
// or transfers a machine. A photo is NEVER required: Finish & Transfer works
// exactly as before without one.
//
// No new table, column or bucket: the photo is an ordinary machine attachment
// (public.machine_attachments + the 'machine-attachments' bucket, local key
// erp_attachments) saved through the existing handleUploadAttachment, so it also
// shows in the machine's Attachments list. It is linked to:
//   * the machine        → machineId
//   * the department     → department (= the department that finished)
//   * the stage          → stage      (= the same department)
//   * the step           → the hand-over id, carried in the file name
//                          "finish-photo-h<handoverId>.<ext>"
//   * who / when         → uploadedBy / uploadedAt (set by the store)
// Unit tests: tests/finishPhoto.test.mjs.

export const FINISH_PHOTO_PREFIX = "finish-photo-";

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

// "finish-photo-h42.jpg" for hand-over 42; "finish-photo-hx.jpg" when the id is unknown.
export function finishPhotoFileName(handoverId, originalName = "") {
  const m = String(originalName || "").match(/\.([a-zA-Z0-9]{1,5})$/);
  const ext = m ? m[1].toLowerCase() : "jpg";
  const id = handoverId == null || handoverId === "" ? "x" : String(handoverId).replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${FINISH_PHOTO_PREFIX}h${id}.${ext}`;
}

// Hand-over id read back from the file name, or null.
export function finishPhotoHandoverId(fileName) {
  const m = String(fileName || "").match(/^finish-photo-h([a-zA-Z0-9_-]+)\./);
  return m && m[1] !== "x" ? m[1] : null;
}

export function finishPhotoCaption(fromDepartment, toDepartment) {
  return `Finish photo · ${fromDepartment || "?"} → ${toDepartment || "?"}`;
}

export function isFinishPhoto(a) {
  return !!(a && String(a.fileName || "").startsWith(FINISH_PHOTO_PREFIX) && (a.kind === "photo" || /^image\//.test(a.mimeType || "")));
}

const ts = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; };
const WINDOW_MS = 15 * 60 * 1000;

// The photo the sender added for this hand-over, or null.
// 1. exact match: same machine + hand-over id in the file name;
// 2. fallback (id unknown, e.g. a retried send): same machine + the sending
//    department, uploaded within 15 minutes of the hand-over being sent.
export function finishPhotoFor(attachments, handover) {
  if (!handover || !Array.isArray(attachments)) return null;
  const mine = attachments.filter((a) => isFinishPhoto(a) && sameId(a.machineId, handover.machineId));
  if (!mine.length) return null;
  const exact = mine.find((a) => sameId(finishPhotoHandoverId(a.fileName), handover.id));
  if (exact) return exact;
  const sent = ts(handover.sentAt || handover.createdAt || handover.releasedAt);
  if (!sent) return null;
  const near = mine
    .filter((a) => !finishPhotoHandoverId(a.fileName) && a.department === handover.fromDepartment && Math.abs(ts(a.uploadedAt) - sent) <= WINDOW_MS)
    .sort((x, y) => ts(y.uploadedAt) - ts(x.uploadedAt));
  return near[0] || null;
}

// Every finish photo of a machine, oldest first (for the History list).
export function finishPhotosForMachine(attachments, machineId) {
  return (Array.isArray(attachments) ? attachments : [])
    .filter((a) => isFinishPhoto(a) && sameId(a.machineId, machineId))
    .sort((x, y) => ts(x.uploadedAt) - ts(y.uploadedAt));
}

// The upload call made after a successful Finish & Transfer. Pure: returns the
// argument object for handleUploadAttachment (file renamed by the caller).
export function finishPhotoUploadArgs({ machineId, fromDepartment, toDepartment, file }) {
  return { machineId, department: fromDepartment, stage: fromDepartment, file, caption: finishPhotoCaption(fromDepartment, toDepartment), isCustomerVisible: false };
}
