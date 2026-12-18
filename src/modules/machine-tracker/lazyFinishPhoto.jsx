// 2026-12-18 (owner item 4) — the optional Finish & Transfer photo UI loads on demand,
// so the Machine Tracker page download does not grow (size budget, "the ERP must never
// get slower"). Same names as FinishPhoto.jsx, so MachinePage only imports from here.
//   * the picker loads when the Finish & Transfer sheet opens (warmed when idle);
//   * the "Photo from <Dept>" thumb / History list load only when a finish photo exists
//     (checked with the tiny pure helpers in finishPhoto.js);
//   * a failed download shows nothing extra for the thumb, and the shared
//     "Something went wrong — Reload" box for the picker only; Finish & Transfer keeps working.
import React, { Suspense, lazy } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";
import { finishPhotoFor, finishPhotosForMachine, finishPhotoFileName, finishPhotoUploadArgs } from "./finishPhoto.js";

const loadUi = async () => {
  const { FinishPhotoPicker, FinishPhotoThumb, FinishPhotoHistory } = await import("./FinishPhoto.jsx");
  return { FinishPhotoPicker, FinishPhotoThumb, FinishPhotoHistory };
};
let started = null;
export function preloadFinishPhoto() {
  if (!started) started = importWithReload(loadUi).catch((e) => { started = null; throw e; });
  return started;
}

if (typeof window !== "undefined") {
  const go = () => { preloadFinishPhoto().catch(() => { /* opening the sheet retries */ }); };
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(go, { timeout: 6000 });
  else window.setTimeout(go, 2500);
}

const LazyPicker = lazy(() => preloadFinishPhoto().then((m) => ({ default: m.FinishPhotoPicker })));
const LazyThumb = lazy(() => preloadFinishPhoto().then((m) => ({ default: m.FinishPhotoThumb })));
const LazyHistory = lazy(() => preloadFinishPhoto().then((m) => ({ default: m.FinishPhotoHistory })));

const pickerWait = <div data-finish-photo-loading style={{ minHeight: 76, marginTop: 14, borderTop: "1px solid #f1f5f9" }} aria-hidden="true" />;

export function FinishPhotoPicker(props) {
  return (
    <SafeBoundary name="mt-finish-photo" label="the photo box">
      <Suspense fallback={pickerWait}><LazyPicker {...props} /></Suspense>
    </SafeBoundary>
  );
}

export function FinishPhotoThumb({ attachments, handover }) {
  const att = finishPhotoFor(attachments, handover);
  if (!att) return null;
  return (
    <SafeBoundary name="mt-finish-photo-thumb" label="the photo">
      <Suspense fallback={null}><LazyThumb att={att} handoverId={handover.id} fromDepartment={handover.fromDepartment} /></Suspense>
    </SafeBoundary>
  );
}

export function FinishPhotoHistory({ attachments, machineId }) {
  const list = finishPhotosForMachine(attachments, machineId);
  if (!list.length) return null;
  return (
    <SafeBoundary name="mt-finish-photo-history" label="the photos">
      <Suspense fallback={null}><LazyHistory list={list} machineId={machineId} /></Suspense>
    </SafeBoundary>
  );
}

// After a successful Finish & Transfer: save the photo through the existing
// handleUploadAttachment (local first, Supabase mirror inside the store, audit
// "attachment_uploaded"). Never throws; a failed photo never undoes the transfer.
export async function saveFinishPhoto({ onUpload, file, machineId, fromDepartment, toDepartment, handoverId }) {
  if (!file || typeof onUpload !== "function") return { success: true, skipped: true };
  try {
    const named = new File([file], finishPhotoFileName(handoverId, file.name), { type: file.type || "image/jpeg", lastModified: Date.now() });
    const r = await onUpload(finishPhotoUploadArgs({ machineId, fromDepartment, toDepartment, file: named }));
    return r || { success: false, error: "Photo not saved." };
  } catch (e) {
    return { success: false, error: String((e && e.message) || e || "Photo not saved.") };
  }
}
