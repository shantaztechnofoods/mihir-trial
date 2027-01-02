// src/modules/trial-certificate/TcVideoGate.jsx — 2026-12-14 (owner 17:56, approved 17:58).
// TcVideoGate:  step 1 of Trial → Ready — "Upload trial video" (phone camera / gallery) with progress,
//               weak-Wi-Fi retry / resume, then "Fill trial report" unlocks the certificate form.
// TcVideoPanel: one line on a saved certificate (correction form, certificate view) — "Open video";
//               Admin / Super Admin can replace it (audit trial_video_replaced).
// 2026-12-21 (owner 15:09) — ReplaceVideo: "Replace video" → in-page confirm (reason when the machine is Ready)
//               → record / choose the correct video. Before Ready: whoever could upload (Finish & Transfer) or
//               Admin; after Ready: Admin / Super Admin with a reason. The old file is kept (superseded), never shown.
// The bytes go straight from the phone to Google Drive (trialVideoUpload.js); the link is saved on the
// machine (and every machine of a joined trial group) by handleSaveTrialVideo.
import React, { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { TC_BTN_GHOST, TC_BTN_PRIMARY, TC_CARD } from "./TrialCertificateSheet.jsx";
import { TV_IDLE, tvBusy, tvCanReplace, tvFileName, tvFileProblem, tvPercent, tvRecord, tvReduce, tvTargetIds, tvValid } from "./trialVideoRules.js";
import { TV_REPLACE_CONFIRM_TEXT, TV_REPLACE_REASON_TEXT, tvMachineReady, tvReason, tvReplaceGate } from "./trialVideoRules.js";
import { createTrialVideoUploader } from "./trialVideoUpload.js";
import { tcGroupPeerIds } from "./trialGroupCert.js";
// 2026-12-21 (owner 18:18, approved: "vide upload me bahot zyada time lag uraha he") — a big phone clip is first made
// smaller on the phone (trialVideoShrink.jsx via the on-demand TcPhoneEasy.jsx chunk, only for files of 20 MB and more);
// any problem → the original goes.
const TV_SHRINK_FROM = 20 * 1048576;

const mb = (n) => `${Math.max(0, Math.round((Number(n) || 0) / 1048576))} MB`;

// Keep the phone screen on while a long upload runs (a sleeping phone stops sending). Best effort.
function useWakeLock(on) {
  useEffect(() => {
    if (!on || typeof navigator === "undefined" || !navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return undefined;
    let lock = null; let gone = false;
    navigator.wakeLock.request("screen").then((l) => { if (gone) l.release().catch(() => {}); else lock = l; }).catch(() => {});
    return () => { gone = true; if (lock) lock.release().catch(() => {}); };
  }, [on]);
}

/** The upload engine + state for one screen. onSaved(video) after the link is saved on the machine(s). */
function useTrialVideoUpload({ machine, members, targetIds, currentUser, onSaveTrialVideo, replace, reason = "", onSaved }) {
  const [st, dispatch] = useReducer(tvReduce, TV_IDLE);
  const pendingRef = useRef(null);   // uploaded file whose link is not saved yet (save Retry)
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const safeDispatch = (ev) => { if (live.current) dispatch(ev); };
  // The uploader is made once; it must still save with the LATEST props (ids, user, handler).
  const latest = useRef(null);
  latest.current = { targetIds, currentUser, onSaveTrialVideo, replace, reason, onSaved };
  const save = async (file) => {
    const L = latest.current;
    pendingRef.current = file;
    const video = tvRecord(file, L.currentUser);
    if (!video) { safeDispatch({ type: "error", code: "failed", error: "Google Drive did not give a link for the video. Upload it again." }); return; }
    safeDispatch({ type: "finished", video });
    const r = L.onSaveTrialVideo ? await L.onSaveTrialVideo(L.targetIds, video, { replace: L.replace, reason: L.reason }) : { success: false, error: "Not available" };
    if (r && r.success) { pendingRef.current = null; safeDispatch({ type: "saved", video }); if (live.current && latest.current.onSaved) latest.current.onSaved(video); return; }
    safeDispatch({ type: "error", code: "save", error: (r && r.error) || "The video link was not saved. Press Retry." });
  };
  const upRef = useRef(null);
  if (!upRef.current) upRef.current = createTrialVideoUploader({ dispatch: safeDispatch, onUploaded: save });
  useEffect(() => () => { if (upRef.current) upRef.current.stop(); }, []);
  const [shrink, setShrink] = useState(null);   // { pct } while the video is made smaller
  const pick = async (f) => {
    if (!f || tvBusy(st)) return;
    const bad = tvFileProblem(f);
    if (bad) { dispatch({ type: "error", code: "bad_file", error: bad }); return; }
    let send = f;
    if ((Number(f.size) || 0) >= TV_SHRINK_FROM) {
      try { send = (await (await import("./TcPhoneEasy.jsx")).shrinkForUpload(f, live, setShrink)) || f; } catch { /* the original is uploaded */ }
      if (!live.current) return;
      setShrink(null);
    }
    upRef.current.start(send, tvFileName({ machine, members, fileName: send.name, mime: send.type }));
  };
  const retry = () => {
    if (pendingRef.current) { save(pendingRef.current); return; }
    upRef.current.resume();
  };
  const probe = async () => {
    dispatch({ type: "checking" });
    const res = await upRef.current.probe();
    if (!live.current) return;
    dispatch(res === "ok" ? { type: "probed" } : { type: "skip", reason: res });
  };
  const canRetry = st.phase === "paused" || (st.phase === "error" && (st.code === "save" || (st.code !== "expired" && st.code !== "bad_file" && st.code !== "not_connected" && st.code !== "no_permission" && upRef.current.canResume)));
  return { st, pick, retry, canRetry, probe, shrink };
}

function Progress({ st, sh }) {
  if (sh) return <sh.m.Shrinking pct={sh.pct} />;   // 2026-12-21: first "Making the video smaller…", then the upload
  const pct = tvPercent(st.sent, st.total, st.phase === "done");
  const label = st.phase === "starting" ? "Connecting to Google Drive…"
    : st.phase === "retrying" ? `Weak Wi-Fi — trying again (${st.tries})…`
    : st.phase === "finishing" ? "Finishing in Google Drive…"
    : st.phase === "saving" ? "Saving the video link…"
    : `Uploading… ${pct}%`;
  return (
    <div data-tv-progress={pct} className="space-y-1.5" role="status" aria-live="polite">
      <div className="h-3 w-full rounded-full bg-slate-200 overflow-hidden">
        <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-[13px] text-slate-700">
        <span className="font-semibold" data-tv-phase={st.phase}>{label}</span>
        <span className="tabular-nums text-slate-500">{mb(st.sent)} of {mb(st.total)}</span>
      </div>
      <div className="text-[12px] text-slate-500">Keep this screen open until the upload finishes.</div>
    </div>
  );
}

function Pickers({ onPick, disabled, big, labelMain = "Upload trial video", tall = false }) {   // tall: 44 px floor (Replace video, 2026-12-21)
  const camRef = useRef(null);
  const galRef = useRef(null);
  const take = (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) onPick(f); };
  return (
    <div className={big ? "space-y-2" : "flex flex-wrap items-center gap-2"}>
      <input ref={camRef} type="file" accept="video/*" capture="environment" className="hidden" onChange={take} data-tv-input="camera" />
      <input ref={galRef} type="file" accept="video/*" className="hidden" onChange={take} data-tv-input="gallery" />
      <button type="button" disabled={disabled} onClick={() => camRef.current && camRef.current.click()} data-tv-upload
              className={TC_BTN_PRIMARY + " inline-flex items-center justify-center gap-1.5" + (big ? " w-full !py-4 !text-[16px]" : "") + (tall ? " min-h-[44px] !text-[13px]" : "")} style={{ color: "#fff" }}>
        <LeadIcon e="📷" />{labelMain}
      </button>
      <button type="button" disabled={disabled} onClick={() => galRef.current && galRef.current.click()} data-tv-gallery
              className={TC_BTN_GHOST + " inline-flex items-center justify-center" + (big ? " w-full !py-3 !text-[14px]" : "") + (tall ? " min-h-[44px] !text-[13px]" : "")}>
        Choose from gallery
      </button>
    </div>
  );
}

function Problem({ st, canRetry, onRetry }) {
  if (st.phase !== "error" && st.phase !== "paused") return null;
  const amber = st.phase === "paused";
  return (
    <div data-tv-error={st.code || st.phase} className={`rounded-lg border px-3 py-2.5 text-[13px] ${amber ? "border-amber-300 bg-amber-50 text-amber-900" : "border-red-300 bg-red-50 text-red-700"}`}>
      <div className="font-semibold"><LeadIcon e="⚠" />{st.error}</div>
      {canRetry && (
        <button type="button" onClick={onRetry} data-tv-retry className={TC_BTN_GHOST + " mt-2 !py-2"}>Retry</button>
      )}
    </div>
  );
}

function VideoLink({ video }) {
  return (
    <a href={video.url} target="_blank" rel="noopener noreferrer" data-tv-open
       className="text-[13px] font-semibold text-slate-900 underline underline-offset-2 break-all">
      Open video
    </a>
  );
}

const BTN44 = " min-h-[44px] inline-flex items-center justify-center";

/**
 * "Replace video" (owner 2026-12-21 15:09): tap → confirm inside the page (no browser dialog; a reason box when
 * the machine is Ready) → "Record new video" / "Choose from gallery". The parent shows the old video until the
 * new one is saved; then the old one is never shown again (kept in Drive, listed as superseded).
 */
function ReplaceVideo({ needReason, reason, onReason, onPick, disabled }) {
  const [step, setStep] = useState("idle");   // idle | confirm | pick
  const [bad, setBad] = useState(false);
  const reasonRef = useRef(null);
  const yes = () => {
    if (needReason && !tvReason(reason)) { setBad(true); if (reasonRef.current) { reasonRef.current.focus(); reasonRef.current.scrollIntoView({ block: "center" }); } return; }
    setStep("pick");
  };
  const cancel = () => { setStep("idle"); setBad(false); };
  if (step === "idle") {
    return (
      <button type="button" onClick={() => setStep("confirm")} disabled={disabled} data-tv-replace
              className={TC_BTN_GHOST + BTN44 + " gap-1.5 !text-[13px]"}>
        <LeadIcon e="🔁" />Replace video
      </button>
    );
  }
  if (step === "confirm") {
    return (
      <div data-tv-replace-confirm role="group" aria-label="Replace the trial video" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 space-y-2.5">
        <div className="text-[13px] font-semibold text-amber-900"><LeadIcon e="⚠" />{TV_REPLACE_CONFIRM_TEXT}</div>
        {needReason && (
          <label className="block space-y-1">
            <span className="block text-[12px] font-semibold text-slate-700">Reason (required — the machine is Ready)</span>
            <textarea ref={reasonRef} rows={2} value={reason} data-tv-replace-reason
                      onChange={(e) => { onReason(e.target.value); if (bad) setBad(false); }}
                      className={"w-full rounded-lg border px-3 py-2 text-[14px] text-slate-900 " + (bad ? "field-bad border-red-500" : "border-slate-300")} />
            {bad && <span data-tv-replace-reason-error className="block text-[12px] font-semibold text-red-700">{TV_REPLACE_REASON_TEXT}</span>}
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={yes} data-tv-replace-yes className={TC_BTN_PRIMARY + BTN44 + " !text-[13px]"} style={{ color: "#fff" }}>Yes, replace</button>
          <button type="button" onClick={cancel} data-tv-replace-no className={TC_BTN_GHOST + BTN44 + " !text-[13px]"}>Keep this video</button>
        </div>
      </div>
    );
  }
  return (
    <div data-tv-replace-pick className="space-y-2">
      <div className="text-[12px] font-semibold text-slate-600">Record or choose the correct video. It will replace the old one.</div>
      <Pickers onPick={onPick} disabled={disabled} labelMain="Record new video" tall />
      <button type="button" onClick={cancel} data-tv-replace-cancel className={TC_BTN_GHOST + BTN44 + " !text-[13px]"}>Cancel</button>
    </div>
  );
}

/** Replace permission for a screen: the machine + its joined trial; canUpload = the first upload's gate. */
function useReplaceGate({ machine, members, currentUser, canUpload }) {
  const ready = tvMachineReady(machine) || (Array.isArray(members) && members.some(tvMachineReady));
  return tvReplaceGate({ user: currentUser, canUpload, ready });
}

/**
 * Step 1 of a NEW Trial → Ready: upload the trial video, then "Fill trial report".
 * members: the joined trial group (2+ machines share ONE video), or null / [machine].
 */
// 2027-01-02 (owner 13:36 "पहले ट्रायल रिपोर्ट भरेगा उसके बाद वो वीडियो अपलोड करेगा, देन सर्टिफिकेट जनरेट होगा"): `after` = the report is
// already filled (new order: 1 report → 2 video → 3 certificate). Same upload / skip / replace rules; only the words change.
export function TcVideoGate({ machine, members, currentUser, onSaveTrialVideo, video, onVideo, onContinue, onBusy, canUploadVideo = null, after = false }) {
  const targetIds = useMemo(() => tvTargetIds(machine, members), [machine, members]);
  const have = tvValid(video);
  // Whoever reached this step could upload (Finish Trial → Ready is a Finish & Transfer button), so they may
  // also replace — unless the caller says they cannot (canUploadVideo === false). The handler checks again.
  const rg = useReplaceGate({ machine, members, currentUser, canUpload: canUploadVideo !== false });
  const [reason, setReason] = useState("");
  const { st, pick, retry, canRetry, probe, shrink } = useTrialVideoUpload({ machine, members, targetIds, currentUser, onSaveTrialVideo, replace: !!have, reason, onSaved: (v) => { setReason(""); if (onVideo) onVideo(v); } });
  const busy = tvBusy(st) || !!shrink;
  useWakeLock(busy);
  useEffect(() => { if (onBusy) onBusy(busy); }, [busy, onBusy]);
  // Is Drive connected / the server reachable? Asked once when the step opens (only while no video is saved).
  useEffect(() => { if (!have) probe(); }, []);
  const group = targetIds.length > 1;
  const skipped = !have && st.phase === "skipped";
  const checking = st.phase === "checking";
  return (
    <div className="space-y-4" data-tv-gate={have ? "done" : skipped ? "skipped" : "todo"}>
      <section className={TC_CARD}>
        <div className="text-[12px] font-bold uppercase tracking-wide text-slate-500">{after ? "Step 2 of 3 · Trial video" : "Step 1 of 2 · Trial video"}</div>
        <h3 className="mt-1 text-[18px] font-black text-slate-900">Upload the machine's trial video</h3>
        <p className="mt-1 text-[13px] text-slate-600">
          {after ? "The trial report is filled. Record the machine running (or choose the video from the gallery), then check and confirm the certificate."
                 : "Record the machine running (or choose the video from the gallery). The trial report opens after the upload."}
          {group ? ` One video covers all ${targetIds.length} joined machines.` : ""}
        </p>
        <div className="mt-4 space-y-3">
          {have && !busy && (
            <div data-tv-done className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-[13px] text-emerald-900">
              <div className="font-semibold"><LeadIcon e="✅" />Trial video saved in Google Drive</div>
              <div className="mt-0.5 break-all text-emerald-800">{have.name}</div>
              <div className="mt-1"><VideoLink video={have} /></div>
            </div>
          )}
          {checking && <div data-tv-checking className="text-[13px] font-semibold text-slate-600" role="status">Checking Google Drive…</div>}
          {skipped && (
            <div data-tv-skipped={st.code} role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
              <div className="font-semibold"><LeadIcon e="⚠" />{st.error}</div>
              <div className="mt-1 text-amber-800">{after ? "You can confirm the certificate now." : "You can fill the trial report now."} The skip is recorded on the certificate.</div>
              <button type="button" onClick={probe} data-tv-recheck className={TC_BTN_GHOST + " mt-2 !py-2"}>Check again</button>
            </div>
          )}
          {busy && <Progress st={st} sh={shrink} />}
          <Problem st={st} canRetry={canRetry} onRetry={retry} />
          {!have && !busy && !skipped && <Pickers big onPick={pick} disabled={busy || checking} />}
          {have && !busy && rg.allowed && !!onSaveTrialVideo && <ReplaceVideo key={have.fileId} needReason={rg.needReason} reason={reason} onReason={setReason} onPick={pick} disabled={busy} />}
        </div>
      </section>
      <button type="button" onClick={() => onContinue(skipped ? st.code : null)} disabled={!(have || skipped) || busy} data-tv-continue
              className={TC_BTN_PRIMARY + " w-full !py-4 !text-[16px] inline-flex items-center justify-center"} style={{ color: "#fff" }}>
        {after ? "Check certificate →" : "Fill trial report →"}
      </button>
      {!have && !skipped && <div className="text-center text-[12px] text-slate-500" data-tv-locked>{after ? "The certificate unlocks after the video is uploaded." : "The trial report unlocks after the video is uploaded."}</div>}
    </div>
  );
}

/** Ids a saved certificate's video covers: the machine + every machine of its joined trial. */
export function tvCertTargets(machine, cert, members) {
  const ids = tvTargetIds(machine, members);
  for (const id of tcGroupPeerIds(cert, machine && machine.id)) if (!ids.some((x) => String(x) === String(id))) ids.push(id);
  return ids;
}

/** Saved certificate: the video line + Admin "Replace video" / "Upload trial video" (old certificates). */
export function TcVideoPanel({ machine, cert, members = null, currentUser, onSaveTrialVideo, video, onVideo, canUploadVideo = false }) {
  const targetIds = useMemo(() => tvCertTargets(machine, cert, members), [machine, cert, members]);
  const have = tvValid(video);
  const isAdmin = tvCanReplace(currentUser) && !!onSaveTrialVideo;
  const rg = useReplaceGate({ machine, members, currentUser, canUpload: canUploadVideo === true });
  const canReplace = !!have && rg.allowed && !!onSaveTrialVideo;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { st, pick, retry, canRetry, shrink } = useTrialVideoUpload({ machine, members, targetIds, currentUser, onSaveTrialVideo, replace: !!have, reason,
    onSaved: (v) => { setOpen(false); setReason(""); if (onVideo) onVideo(v); } });
  const busy = tvBusy(st) || !!shrink;
  useWakeLock(busy);
  if (!have && !isAdmin) return null;
  const replaceUi = canReplace && !busy && <ReplaceVideo key={have.fileId} needReason={rg.needReason} reason={reason} onReason={setReason} onPick={pick} disabled={busy} />;
  return (
    <div data-tv-panel={have ? "has" : "none"} className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-700">
        <span className="font-semibold"><LeadIcon e="📷" />Trial video</span>
        {have ? <><span className="min-w-0 break-all text-slate-500">{have.name}</span><VideoLink video={have} /></> : <span className="text-slate-500">No trial video</span>}
        {isAdmin && !have && !busy && !open && (
          <button type="button" onClick={() => setOpen(true)} data-tv-replace className={TC_BTN_GHOST + " ml-auto !py-1.5"}>
            {have ? "Replace video" : "Upload trial video"}
          </button>
        )}
      </div>
      {busy && <Progress st={st} sh={shrink} />}
      <Problem st={st} canRetry={canRetry} onRetry={retry} />
      {replaceUi}
      {isAdmin && !have && open && !busy && (
        <div className="space-y-1.5">
          <Pickers onPick={pick} disabled={busy} labelMain={have ? "Record new video" : "Upload trial video"} />
          <button type="button" onClick={() => setOpen(false)} className="text-[12px] font-semibold text-slate-500 underline underline-offset-2">Cancel</button>
        </div>
      )}
    </div>
  );
}
