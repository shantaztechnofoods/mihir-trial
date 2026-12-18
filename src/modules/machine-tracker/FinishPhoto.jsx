// 2026-12-18 (owner item 4, 11:13 IST) — OPTIONAL photo at Finish & Transfer.
// Never required: the Finish & Transfer button works exactly as before with no photo.
//   <FinishPhotoPicker file onChange disabled />   in the Finish & Transfer sheet
//   <FinishPhotoThumb attachments handover />       next department: card + Accept sheet
//   <FinishPhotoHistory attachments machineId />    machine detail, under Stage History
// The photo is an ordinary machine attachment (no new table / bucket); link rules in finishPhoto.js.
// Loaded on demand through lazyFinishPhoto.jsx (which also holds saveFinishPhoto); this file
// imports nothing from the tracker's own files, so the Machine Tracker chunk is not split.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, X } from "lucide-react";
import { shrinkImageFile } from "../../utils/imageResize.js";
import { signedUrlFor } from "../../stores/attachmentsStore.js";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import "./finishPhoto.css";

// Picked file → small preview URL, freed when the file changes or the sheet closes.
function useObjectUrl(file) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!file || typeof URL === "undefined" || !URL.createObjectURL) { setUrl(null); return undefined; }
    const u = URL.createObjectURL(file); setUrl(u);
    return () => { try { URL.revokeObjectURL(u); } catch { /* gone */ } };
  }, [file]);
  return url;
}

// Saved attachment → viewable URL (local data: URL as-is, Supabase signed URL).
function useAttachmentUrl(att) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true; setUrl(null);
    if (att) Promise.resolve(signedUrlFor(att)).then((u) => { if (live) setUrl(u || null); }).catch(() => {});
    return () => { live = false; };
  }, [att && att.id, att && att.storagePath]);   // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}

export function FinishPhotoPicker({ file = null, onChange, disabled = false }) {
  const [busy, setBusy] = useState(false);
  const url = useObjectUrl(file);
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBusy(true);
    try { onChange(await shrinkImageFile(f)); }   // the existing photo helper: ≤ 2000 px JPEG
    catch { onChange(f); }
    finally { setBusy(false); }
  };
  return (
    <div data-finish-photo className="fph-box">
      <div className="fph-title">Photo <span className="fph-opt">(optional)</span></div>
      {file ? (
        <div className="fph-row">
          {url ? <img src={url} alt="Photo to send" className="fph-thumb" data-finish-photo-thumb /> : <span className="fph-thumb" data-finish-photo-thumb />}
          <span className="fph-name">Photo added</span>
          <button type="button" className="fph-remove" data-finish-photo-remove disabled={disabled} onClick={() => onChange(null)} aria-label="Remove photo">
            <X size={18} strokeWidth={2.4} aria-hidden="true" />Remove
          </button>
        </div>
      ) : (
        <label className={`fph-add${disabled || busy ? " fph-off" : ""}`} data-finish-photo-add>
          <Camera size={20} strokeWidth={2.2} aria-hidden="true" />
          <span>{busy ? "Please wait…" : "Add photo (optional)"}</span>
          <input type="file" accept="image/*" capture="environment" className="fph-input" disabled={disabled || busy} onChange={pick} data-finish-photo-input />
        </label>
      )}
    </div>
  );
}

function PhotoViewer({ url, title, onClose }) {
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    // Esc closes only the photo, not the sheet under it.
    const onKey = (e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); closeRef.current(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return createPortal(
    <div className="modal-backdrop fph-viewer-bg" style={{ zIndex: 130 }} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <FocusDialog aria-label={title} className="fph-viewer" data-finish-photo-viewer>
        <div className="fph-viewer-head">
          <span>{title}</span>
          <button type="button" className="fph-viewer-x" aria-label="Close photo" onClick={onClose}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button>
        </div>
        {url ? <img src={url} alt={title} className="fph-viewer-img" /> : <div className="fph-viewer-wait">Loading…</div>}
      </FocusDialog>
    </div>, document.body);
}

function PhotoChip({ att, label, sub = "" }) {
  const url = useAttachmentUrl(att);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="fph-chip" data-finish-photo-chip={att.id} onClick={() => setOpen(true)} aria-label={`${label} — open larger`}>
        {url ? <img src={url} alt="" className="fph-chip-img" /> : <span className="fph-chip-img" aria-hidden="true"><Camera size={18} /></span>}
        <span className="fph-chip-text"><b>{label}</b>{sub ? <span>{sub}</span> : null}</span>
      </button>
      {open && <PhotoViewer url={url} title={label} onClose={() => setOpen(false)} />}
    </>
  );
}

// "Photo from <Dept>" for the hand-over the next department is about to accept
// (`att` found by finishPhotoFor in lazyFinishPhoto.jsx).
export function FinishPhotoThumb({ att, handoverId, fromDepartment }) {
  if (!att) return null;
  return <div className="fph-on" data-finish-photo-from={handoverId}><PhotoChip att={att} label={`Photo from ${fromDepartment || att.department}`} /></div>;
}

const when = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; };

// Every finish photo of the machine, in History.
export function FinishPhotoHistory({ list = [], machineId }) {
  if (!list.length) return null;
  return (
    <div className="fph-hist" data-finish-photo-history={machineId}>
      {list.map((a) => <PhotoChip key={a.id} att={a} label={`Photo from ${a.department}`} sub={when(a.uploadedAt)} />)}
    </div>
  );
}
