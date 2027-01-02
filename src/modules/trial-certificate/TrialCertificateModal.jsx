// src/modules/trial-certificate/TrialCertificateModal.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useRef, useEffect, useMemo } from "react";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { machineDeptTimer, formatDuration } from "../../utils/handoverLogic.js";
import { trialGroupOverrun } from "../../utils/handoverLogic.js";   // 2026-12-16: a joined machine over ITS OWN target also needs the reason
import { TC_BTN_GHOST, TC_BTN_PRIMARY, TC_CARD, TC_CELL, TC_FRQ_FIELDS, TC_INP, TC_SHEET_CSS, TC_SPEEDS, TC_TD, TC_TH, TC_TIMING_FIELDS, TRIAL_CHECKPOINTS, TcLabel, TcPreviewFrame, TcReadOnly, TcSectionHead, TcStepper, TrialCertificateSheet, mkTrialCert, printTrialCertificate, tcFmtDate, tcSigSrc } from "./TrialCertificateSheet.jsx";
import { SignaturePad } from "../../shared/ui/SignaturePad.jsx";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";   // 2026-12-15 (owner 23:37): every MT / TC pop-up traps Tab and gives focus back
import { TC_MAIN_SIGNER_TITLE, TC_MAIN_SIGN_TEXT, TC_REASON_REQUIRED_TEXT, tcConfirmBlock, tcMainSignMissing, tcNeedsReason, tcStampSigned } from "./certRules.js";
import { TC_PHONE_CSS, TcPhoneCheckPoints, TcPhoneModeFields, TcPhoneStepBar, tcStepFills, useTcPhone } from "./TcPhoneForm.jsx";
import { tcClampStep, tcPhoneSteps } from "./tcPhoneSteps.js";
import { tcWithGroup } from "./trialGroupCert.js";   // 2026-12-14 (owner 13:54 / 13:57): joined trial (migration 104)
import { TcTemplateFields, TcTemplateSignExtras } from "./TcTemplateFields.jsx";   // 2026-12-14 (owner 14:07): trial report template per BOM (migration 105)
import { ttCertWithTemplate, ttLabel, ttPhoneSteps, ttSignerOn, ttStepFills, ttTemplateForFill } from "../../utils/trialTemplate.js";
import { TcVideoGate, TcVideoPanel } from "./TcVideoGate.jsx";   // 2026-12-14 (owner 17:56 / 17:58): trial video (Google Drive) before the certificate
import { tvCanReplace, tvCertWithVideo, tvExisting, tvGateOn, tvSkipRecord, tvSkipText, tvTargetIds, tvValid } from "./trialVideoRules.js";
import { trialVideoServerOn } from "./trialVideoUpload.js";
import { tcGridKeyDown } from "./tcGridNav.js";
import { pfCertWithFormat, pfFill, pfFormatForFill, pfStripPaperBom } from "../../utils/trialPaperFormat.js";   // 2027-01-02 (owner 11:32): the BOM's paper certificate format
import { SRM_NG_TEXT, TC_FORM_SRM, clearSrmDraft, readSrmDraft, srmCopyFromLast, srmIncomplete, srmInitialCert, srmMarkAllOk, srmMedians, srmNgMissing, srmPeerCerts, tcFormOf, writeSrmDraft } from "./srmCertRules.js";

const NoBanner = () => null;
export function TrialCertificateModal({ machine, nowTick, workflow, busy, onClose, onSubmit, initialCert = null, editOnly = false, company = null, bomDef = null, machineLog = [], trialGroup = null, currentUser = null, onSaveTrialVideo = null, onSkipTrialVideo = null, canUploadVideo = null, bomDefs = null }) {   // bomDefs: 2027-01-02 (owner 11:32) the app's BOM list — a joined partner's paper format   // canUploadVideo: 2026-12-21 (owner 15:09) Replace video — the upload gate (canFinishTransfer)
  // 2026-12-14 (owner 17:56, approved 17:58) — a NEW Trial → Ready first asks for the trial VIDEO
  // (uploaded to Google Drive); the form opens only after it is saved. A correction (editOnly) shows the
  // saved video with Admin "Replace video". The certificate carries the link (QR code on preview / print).
  const [video, setVideo] = useState(() => tvExisting(machine, trialGroup, initialCert));
  const [videoOn] = useState(() => tvGateOn({ editOnly, serverOn: trialVideoServerOn() }));
  const [gateDone, setGateDone] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  // 2027-01-02 (owner 13:36) — new order: 1) fill the trial report, 2) the video (same TcVideoGate + rules), 3) check & confirm
  // the certificate. The video step is the stage "video" between "edit" and "preview"; a correction (editOnly) has none.
  const [stage, setStage] = useState("edit");        // "edit" | "video" | "preview"
  const gate = videoOn && !gateDone && stage === "video";
  // Drive not connected / server unreachable → the video is skipped (never blocks the factory); recorded on the certificate.
  const [videoSkip, setVideoSkip] = useState(null);
  const withVideo = (c) => tvCertWithVideo(c, tvValid(video) ? video : videoSkip);
  // While the video uploads, the first ✕ / Cancel only warns (inline, no browser dialog); the second one closes.
  const [stopArmed, setStopArmed] = useState(false);
  useEffect(() => { if (!videoBusy) setStopArmed(false); }, [videoBusy]);
  // 2027-01-02 (review L1 of #788): the report is filled BEFORE the video now, so on the video step Cancel / ✕ (also the 2nd press
  // during an upload) asks "Discard trial report?" when the report has unsaved changes, instead of closing at once.
  const closeAsk = () => { if (busy) return; if (videoBusy && !stopArmed) { setStopArmed(true); return; } if (stage === "video" && escRef.current && escRef.current.dirty()) { setDiscardAsk(true); return; } onClose(); };
  // 2026-10-31 — editOnly: complete / correct a certificate already saved
  // with the Trial → Ready transfer, from the Machine Tracker. Same form,
  // same preview and print; onSubmit then only saves, no transfer.
  // 2026-12-07 — the BOM chooses the form (Standard or SRM). Only the fields
  // differ; stepper, sign-off, preview, print, confirm and editOnly are shared.
  const [isSrm] = useState(() => tcFormOf(bomDef, initialCert) === TC_FORM_SRM);
  const [srmDraft] = useState(() => (isSrm ? readSrmDraft(machine.id) : null));
  const [cert, setCert] = useState(() => (isSrm ? (srmDraft ? srmDraft.cert : srmInitialCert(initialCert))
                                                : { ...mkTrialCert(), ...(initialCert || {}) }));
  const [narration, setNarration] = useState("");
  // 2026-12-14 (owner 14:07) — the BOM's trial report template (null = today's full form, screens unchanged).
  // 2027-01-02 (owner 11:32) — the paper format (BOM → Trial report → Paper format; M-20 / R-20 seeded). A joined set uses
  // the format of its BOMs and its ONE certificate (a saved certificate keeps its own copy). null = the forms below, unchanged.
  const [pf] = useState(() => pfFormatForFill({ bomKey: machine.bomKey, bomDef, members: trialGroup, bomDefs, initialCert, editOnly, isSrm }));
  const [tpl] = useState(() => (isSrm || pf ? null : ttTemplateForFill(pfStripPaperBom(bomDef), initialCert, editOnly)));
  const tplOn = !!tpl;
  const tplHide = (key) => (tplOn && !ttSignerOn(tpl, key) ? { display: "none" } : undefined);
  const withTpl = (c) => (pf ? pfCertWithFormat(c, pf) : tplOn ? ttCertWithTemplate(c, tpl) : c);
  const [trialSigOpen, setTrialSigOpen] = useState(false);
  const [checkSigOpen, setCheckSigOpen] = useState(false);
  const [helper2SigOpen, setHelper2SigOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const bodyRef = useRef(null);
  const reasonRef = useRef(null);
  // SRM helpers: draft autosave, copy from the last SRM machine, median hints, NG reasons.
  const dirtyRef = useRef(false);
  const submittedRef = useRef(false);
  const [draftBar, setDraftBar] = useState(() => !!srmDraft);
  const [copiedFrom, setCopiedFrom] = useState("");
  const [jumpTo, setJumpTo] = useState(null);
  const peers = useMemo(() => (isSrm ? srmPeerCerts(machineLog, machine.bomKey, machine.id) : []), [isSrm, machineLog, machine.bomKey, machine.id]);
  const medians = useMemo(() => srmMedians(peers), [peers]);
  const ngMissing = isSrm ? srmNgMissing(cert) : [];
  useEffect(() => { if (isSrm && dirtyRef.current) writeSrmDraft(machine.id, cert); }, [isSrm, cert, machine.id]);
  // Draft cleared only after a successful confirm: the modal closes while busy.
  // A failed save keeps the modal open, so busy goes back to false here.
  useEffect(() => { if (!busy) submittedRef.current = false; }, [busy]);
  useEffect(() => () => { if (isSrm && submittedRef.current) clearSrmDraft(machine.id); }, [isSrm, machine.id]);
  useEffect(() => {
    if (stage !== "edit" || !jumpTo || !bodyRef.current) return;
    const el = bodyRef.current.querySelector(`[data-srm-remark="${jumpTo}"]`);
    if (el) { el.scrollIntoView({ block: "center" }); el.focus(); }
    setJumpTo(null);
  }, [stage, jumpTo]);
  // 2026-12-14 (owner, layout only) — on a phone the form is filled one small step at a time.
  const phone = useTcPhone();
  const pSteps = pf ? [["paper", "Trial record"]] : tplOn ? ttPhoneSteps(tpl) : tcPhoneSteps(isSrm);   // paper format: ONE scrolling page
  const [pStep, setPStep] = useState(0);
  const sid = phone ? pSteps[pStep][0] : null;
  const ph = (...ids) => (phone && !pf && !ids.includes(sid) ? { display: "none" } : undefined);
  const goStep = (i) => { setPStep(tcClampStep(i, pSteps.length)); if (bodyRef.current) bodyRef.current.scrollTop = 0; };
  const goStepId = (id) => { const i = pSteps.findIndex((x) => x[0] === id); if (i >= 0) goStep(i); };
  const [coOpen, setCoOpen] = useState(false);
  // 2026-12-21 (owner 18:15, approved) — easy Trial Report on a phone: loaded on demand (TcPhoneEasy.jsx), phone only.
  // Keyboard Next walks the boxes, a draft is kept on this phone, the login's name is offered as the main signer,
  // a review list before Confirm, inline errors. Never fills a test result; desktop unchanged.
  const [easy, setEasy] = useState(null);
  const [ez, setEz] = useState({});
  const ezApi = useRef({});
  ezApi.current = { id: machine.id, on: !isSrm && !editOnly, user: currentUser, cert, setCert, dirtyRef, setEz, blank: () => ({ ...mkTrialCert(), ...(initialCert || {}) }), busy, goStep, body: bodyRef, sid, step: pStep, n: pSteps.length, steps: pSteps, video: videoOn, gate, stage, ez, bad: formError === TC_MAIN_SIGN_TEXT };
  const E = phone ? easy : null;
  useEffect(() => { if (phone && !easy) import("./TcPhoneEasy.jsx").then(setEasy).catch(() => {}); }, [phone, easy]);
  // 2026-12-31 (owner 16:56): a joined set — the banner (same words as TcJoinedMachines.jsx TcJoinedBanner) and one Details block per machine (TcJoinedDetails.jsx, on demand)
  const [J, setJ] = useState(null);
  useEffect(() => { if (trialGroup && trialGroup[1]) import("./TcJoinedDetails.jsx").then(setJ, NoBanner); }, [trialGroup]);
  const TcJoinedBanner = J ? J.JoinedBanner : NoBanner;
  // 2026-12-31: the SRM form fields (SRM BOMs only) load on demand from their own chunk — room in the certificate chunk for the joined-set blocks
  const [S, setS] = useState(null);
  useEffect(() => { if (isSrm) import("./SrmCertFields.jsx").then(setS, NoBanner); }, [isSrm]);
  const SrmCertFields = S ? S.SrmCertFields : NoBanner;
  // 2027-01-02: the paper-format form loads on demand (TcPaperFields.jsx), only when the BOM has one.
  const [P, setP] = useState(null);
  useEffect(() => { if (pf) import("./TcPaperFields.jsx").then(setP, NoBanner); }, [pf]);
  const TcPaperFields = P ? P.TcPaperFields : NoBanner;
  const [PA, setPA] = useState(null);   // owner 13:46: the "N boxes are empty" list before Confirm (TcPaperAssist.jsx)
  useEffect(() => { if (pf) import("./TcPaperAssist.jsx").then(setPA, NoBanner); }, [pf]);
  useEffect(() => (easy ? easy.mount(ezApi) : undefined), [easy]);
  useEffect(() => { if (easy) easy.save(ezApi.current); }, [easy, cert]);
  useEffect(() => { if (E) E.focusStep(ezApi.current); }, [E, pStep, stage, gate]);
  // 2026-12-15 (owner 23:37, a11y pack; UX audit #02) — Esc on the Standard form with typed changes no longer
  // throws them away: it asks first, in the page (no browser dialog): "Keep editing" (default) or "Discard".
  // A form with no changes closes on Esc as before; the SRM form keeps its own draft. While saving, Esc does nothing.
  const [discardAsk, setDiscardAsk] = useState(false);
  const escRef = useRef(null);
  escRef.current = { ask: discardAsk, busy, videoBusy, dirty: () => !isSrm && (dirtyRef.current || !!String(narration || "").trim()) };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      const st = escRef.current;
      if (st.ask) { e.stopImmediatePropagation(); e.preventDefault(); setDiscardAsk(false); return; }
      if (st.busy || st.videoBusy) { e.stopImmediatePropagation(); e.preventDefault(); return; }   // review L2: Esc does nothing while the video uploads
      if (!st.dirty()) return;
      e.stopImmediatePropagation(); e.preventDefault(); setDiscardAsk(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const srmUpdate = (fn) => { dirtyRef.current = true; setCert(fn); };
  const discardDraft = () => { clearSrmDraft(machine.id); dirtyRef.current = false; setCert(srmInitialCert(initialCert)); setDraftBar(false); setCopiedFrom(""); };
  const copyLast = () => {
    const p = peers[0];
    if (!p) return;
    srmUpdate((prev) => srmCopyFromLast(prev, p.cert));
    setCopiedFrom(p.machine.serialNo ? `S/N ${p.machine.serialNo}` : p.machine.bomKey);
  };

  const upd = (path, val) => {
    dirtyRef.current = true;
    setCert((prev) => {
      const next = { ...prev };
      const keys = path.split(".");
      let cur = next;
      for (let i = 0; i < keys.length - 1; i++) {
        cur[keys[i]] = { ...cur[keys[i]] };
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = val;
      return next;
    });
  };

  const fromDepartment = machine.currentDepartment || machine.stage;
  const expectedCfg = (machine.deptDurations && machine.deptDurations[fromDepartment])
                    || (workflow && workflow.dept_durations && workflow.dept_durations[fromDepartment]);
  const expectedDurationMinutes = (expectedCfg && expectedCfg.minutes) || 0;
  const { actualMinutes, overrunMinutes, isOverrun } = machineDeptTimer(
    machine, expectedDurationMinutes, nowTick
  );

  // 2026-12-09 — EXCEPT the main signer (name + signature), required again on
  // Confirm (owner); see mainMissing below.
  // 2026-10-31 — nothing on the certificate is mandatory any more: an
  // incomplete certificate is saved with the transfer and can be completed
  // later from the Machine Tracker. "I have checked this certificate" is the
  // only required confirmation. (The list is kept for the advisory note.)
  const incomplete = [];
  if (!String(cert.trialByName || "").trim()) incomplete.push("Trial By name");
  if (!cert.trialBySignature) incomplete.push("Trial By signature");
  if (isSrm) incomplete.splice(0, incomplete.length, ...srmIncomplete(cert));
  // Trial → Ready over the limit needs a typed reason (same as Finish &
  // Transfer; the DB rejects an empty one). A correction (editOnly) has none.
  const groupOver = trialGroupOverrun(trialGroup, machine, workflow, nowTick);   // 2026-12-16: joined machines still in Trial, each against its own target
  const needReason = tcNeedsReason({ isOverrun: isOverrun || groupOver.isOverrun, editOnly });
  const reasonBlock = tcConfirmBlock({ isOverrun: isOverrun || groupOver.isOverrun, editOnly, narration });
  const missing = [];
  // 2026-12-09 (owner) — the main signer (Machine Set and Trial By) is required
  // again: a new Confirm needs the name AND the signature. The two co-signers stay optional.
  const mainMissing = tcMainSignMissing(cert);
  // The main-signer error goes away as soon as the name and signature are in.
  useEffect(() => { if (mainMissing.length === 0) setFormError((e) => (e === TC_MAIN_SIGN_TEXT ? "" : e)); }, [mainMissing.length]);
  // The "complete later" note never lists the main signer (that one blocks Confirm).
  const advisory = incomplete.filter((x) => !/^Trial By /.test(x) && !(x === "Sign-off" && mainMissing.length > 0));
  const flagSignoff = (sel) => {
    setTimeout(() => {
      const el = bodyRef.current && bodyRef.current.querySelector(sel);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("field-bad"); void el.offsetWidth; el.classList.add("field-bad");
      setTimeout(() => el.classList.remove("field-bad"), 2600);
    }, 60);
  };

  // "Preview Certificate →": the video step first when it is still due (owner 13:36), then the preview.
  const toPreview = () => showStage(videoOn && !gateDone ? "video" : "preview");
  const showStage = (next) => {
    setFormError("");
    setConfirmed(false);
    setStage(next);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  // Only this button transfers the machine. Preview and Print never do.
  const handleConfirm = () => {
    if (busy) return;
    if (missing.length > 0) {
      showStage("edit");
      setFormError(`Complete before confirming: ${missing.join(", ")}.`);
      return;
    }
    if (mainMissing.length > 0) {
      showStage("edit");
      setFormError(TC_MAIN_SIGN_TEXT);
      if (phone) goStepId("sign");
      flagSignoff(mainMissing[0] === "name" ? "[data-tc-main-name]" : "[data-tc-main-sign]");
      return;
    }
    if (reasonBlock) {
      setFormError(reasonBlock);
      if (reasonRef.current) { reasonRef.current.scrollIntoView({ block: "center" }); reasonRef.current.focus(); }
      return;
    }
    if (ngMissing.length > 0) {
      setFormError(SRM_NG_TEXT);
      return;
    }
    if (!confirmed) return;
    if (videoOn && !tvValid(video) && !videoSkip) { setFormError("Upload the trial video first."); return; }
    submittedRef.current = isSrm;
    ezApi.sub = true;
    onSubmit({ cert: withVideo(withTpl(tcStampSigned(initialCert, cert, new Date().toISOString()))), narration: needReason ? narration.trim() : "", actualDurationMinutes: actualMinutes, expectedDurationMinutes });
  };

  const renderCpEntry = (cp) => {
    if (cp.type === "cb") {
      return (
        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input type="checkbox" checked={!!cert.checkPoints[cp.key]}
                 onChange={(e) => upd("checkPoints." + cp.key, e.target.checked)}
                 className="h-4 w-4 accent-slate-900" aria-label={`${cp.label}: checked / OK`} />
          <span className="text-[12px] text-slate-600">Checked / OK</span>
        </label>
      );
    }
    if (cp.type === "range") {
      return (
        <div className="flex items-center gap-2 flex-wrap">
          <input value={cert.checkPoints.thicknessWeightFrom ?? ""}
                 onChange={(e) => upd("checkPoints.thicknessWeightFrom", e.target.value)}
                 placeholder="From" className={TC_CELL + " !w-28"} aria-label={`${cp.label} from`} />
          <span className="text-[12px] text-slate-400">to</span>
          <input value={cert.checkPoints.thicknessWeightTo ?? ""}
                 onChange={(e) => upd("checkPoints.thicknessWeightTo", e.target.value)}
                 placeholder="To" className={TC_CELL + " !w-28"} aria-label={`${cp.label} to`} />
          {cp.unit && <span className="text-[11px] text-slate-500">{cp.unit}</span>}
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2">
        <input value={cert.checkPoints[cp.key] ?? ""}
               onChange={(e) => upd("checkPoints." + cp.key, e.target.value)}
               placeholder="Enter value" className={TC_CELL + " !w-40"} aria-label={cp.label} />
        {cp.unit && <span className="text-[11px] text-slate-500">{cp.unit}</span>}
      </div>
    );
  };

  const renderSig = (field, open, setOpen, alt) => {
    if (open) {
      return (
        <SignaturePad light
          onSave={(svg) => { upd(field, svg); setOpen(false); }}
          onCancel={() => setOpen(false)} />
      );
    }
    if (cert[field]) {
      return (
        <div className="flex items-center gap-3">
          <div className="rounded-md border border-slate-200 bg-white p-2">
            <img src={tcSigSrc(cert[field])} alt={alt} className="h-10" />
          </div>
          <button type="button" onClick={() => { upd(field, ""); setOpen(true); }}
                  className="text-[11px] font-semibold text-slate-600 underline underline-offset-2 hover:text-slate-900">
            Re-draw
          </button>
        </div>
      );
    }
    return (
      <button type="button" onClick={() => setOpen(true)} className={TC_BTN_GHOST + " !py-1.5"}>
        <LeadIcon e="✍" />Draw signature
      </button>
    );
  };

  const renderReason = () => needReason && (
    <section data-cert-reason className="rounded-xl border border-amber-300 bg-amber-50 p-4 md:p-5">
      <div className="text-[12px] font-bold text-amber-900 mb-2">
        <LeadIcon e="⚠" />Over the target by {formatDuration(Math.max(overrunMinutes, groupOver.overrunMinutes))} — reason required
      </div>
      {groupOver.labels.length > 0 && <div data-cert-reason-group className="text-[11px] text-amber-800 mb-1.5">Joined machine over its own target: {groupOver.labels.join(", ")}</div>}
      <textarea ref={reasonRef} value={narration} onChange={(e) => { setNarration(e.target.value); setFormError(""); }} rows={2}
                data-cert-reason-input placeholder="Why did the Trial take longer than the target?"
                className="w-full bg-white border border-amber-300 rounded-md px-3 py-2 text-[12px] text-slate-900 placeholder-slate-400 outline-none focus:border-amber-600 resize-none" />
      {reasonBlock && <div data-cert-reason-missing className="mt-1.5 text-[11px] font-semibold text-amber-800">{TC_REASON_REQUIRED_TEXT}</div>}
    </section>
  );

  // NG points still without a reason, each with a link back to its row.
  const renderNgMissing = () => ngMissing.length > 0 && (
    <div data-srm-ng-missing className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-[12px] text-red-700">
      <div className="font-semibold"><LeadIcon e="⚠" />{SRM_NG_TEXT}</div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
        {ngMissing.map((x) => (
          <button key={x.list + x.key} type="button" data-srm-jump={`${x.list}-${x.key}`}
                  onClick={() => { showStage("edit"); if (phone) goStepId(x.list === "checks" ? "checks" : "inspection"); setJumpTo(`${x.list}-${x.key}`); }}
                  className="text-[11px] font-semibold underline underline-offset-2 hover:text-red-900">
            {x.list === "checks" ? "Check point" : "Inspection"} {x.no}: {x.label} →
          </button>
        ))}
      </div>
    </div>
  );

  const fills = phone && pf ? { paper: pfFill(cert, pf) } : phone && tplOn ? ttStepFills(cert, tpl) : phone ? tcStepFills({ cert, isSrm, frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS, checkpoints: TRIAL_CHECKPOINTS }) : null;
  const phoneSpeed = sid && sid.startsWith("speed") ? sid : "speed1";
  const coHas = !!(cert.checkByName || cert.checkBySignature || cert.helper2Name || cert.helper2Signature);
  const coHide = phone && !coOpen && !coHas ? { display: "none" } : undefined;

  const renderEdit = () => (
    <>
      {phone && !pf && <TcPhoneStepBar steps={pSteps} step={pStep} fills={fills} onPick={goStep} />}
      {E && <E.TcDraftBar a={ezApi.current} />}
      {isSrm && draftBar && (
        <div data-srm-draft className="rounded-lg border border-slate-200 bg-white px-4 py-2 flex items-center gap-3 text-[12px] text-slate-700">
          <span className="flex-1 min-w-0">Draft restored · your unsaved entries are back.</span>
          <button type="button" onClick={discardDraft} className={TC_BTN_GHOST + " !px-3 !py-1"} data-srm-draft-discard>Discard</button>
        </div>
      )}
      {J && <J.JoinedDetails members={trialGroup} style={ph("details")} />}
      {isSrm && (
        <SrmCertFields machine={machine} cert={cert} upd={upd} medians={medians} last={peers[0] || null} phoneStep={sid}
                       copiedFrom={copiedFrom} onCopy={copyLast} onMarkAllOk={(id) => srmUpdate((prev) => srmMarkAllOk(prev, id))} />
      )}
      {!isSrm && pf && <TcPaperFields machine={machine} cert={cert} upd={upd} fmt={pf} phone={phone} />}
      {!isSrm && tplOn && <TcTemplateFields machine={machine} cert={cert} upd={upd} tpl={tpl} phone={phone} sid={sid} ph={ph} />}
      {!isSrm && !tplOn && !pf && (<>
      <section className={TC_CARD} style={ph("details")}>
        <TcSectionHead title="Machine & Trial Details" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <TcReadOnly label="BOM Key" value={machine.bomKey} />
          <TcReadOnly label="Serial No" value={machine.serialNo} />
          <TcReadOnly label="BOM Label" value={machine.bomLabel} />
          <div>
            <TcLabel>Trial Date</TcLabel>
            <input type="date" value={cert.trialDate} aria-label="Trial Date"
                   onChange={(e) => upd("trialDate", e.target.value)} className={TC_INP} />
          </div>
        </div>
      </section>

      {phone && (
        <section className={TC_CARD} data-tc-phone-step="khakhra" style={ph("speed1", "speed2", "speed3")}>
          <TcSectionHead title={"Khakhra Mode · " + (TC_SPEEDS.find(([s]) => s === phoneSpeed) || [, ""])[1]} />
          <TcPhoneModeFields key={phoneSpeed} cert={cert} upd={upd} base={`khakhraMode.${phoneSpeed}`} frqFields={TC_FRQ_FIELDS} timingFields={TC_TIMING_FIELDS} />
        </section>
      )}
      {phone && (
        <section className={TC_CARD} data-tc-phone-step="bhakhri" style={ph("bhakhri")}>
          <TcSectionHead title="Bhakhri Mode" />
          <TcPhoneModeFields cert={cert} upd={upd} base="bakhriMode" frqFields={TC_FRQ_FIELDS} timingFields={TC_TIMING_FIELDS} />
        </section>
      )}
      {phone && (
        <section className={TC_CARD} data-tc-phone-step="checks" style={ph("checks")}>
          <TcSectionHead title="Check Points" />
          <TcPhoneCheckPoints cert={cert} upd={upd} checkpoints={TRIAL_CHECKPOINTS} />
        </section>
      )}
      {!phone && (<>
      <section className={TC_CARD}>
        <TcSectionHead title="Parameter Set Value — Khakhra Mode" />
        <div className="overflow-x-auto" onKeyDown={tcGridKeyDown} data-tc-grid="khakhra">
          <table className="w-full min-w-[520px] border-collapse text-[12px]">
            <thead>
              <tr>
                <th className={TC_TH}>Parameter</th>
                {TC_SPEEDS.map(([, label]) => <th key={label} className={TC_TH + " text-center"}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {TC_FRQ_FIELDS.map(([f, label]) => (
                <tr key={f}>
                  <td className={TC_TD + " font-semibold text-slate-700 whitespace-nowrap"}>{label}</td>
                  {TC_SPEEDS.map(([s, sl]) => (
                    <td key={s} className={TC_TD}>
                      <input value={cert.khakhraMode[s][f]} inputMode="decimal"
                             onChange={(e) => upd(`khakhraMode.${s}.${f}`, e.target.value)} className={TC_CELL} aria-label={`Khakhra ${label} – ${sl}`} />
                    </td>
                  ))}
                </tr>
              ))}
              {TC_TIMING_FIELDS.map(([p, sf, label]) => (
                <tr key={p + sf}>
                  <td className={TC_TD + " font-semibold text-slate-700 whitespace-nowrap"}>{label}</td>
                  {TC_SPEEDS.map(([s, sl]) => (
                    <td key={s} className={TC_TD}>
                      <input value={cert.khakhraMode[s][p][sf]} inputMode="decimal"
                             onChange={(e) => upd(`khakhraMode.${s}.${p}.${sf}`, e.target.value)} className={TC_CELL} aria-label={`Khakhra ${label} – ${sl}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={TC_CARD}>
        <TcSectionHead title="Bhakhri Mode" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[280px] max-w-xl border-collapse text-[12px]">
            <thead>
              <tr>
                <th className={TC_TH}>Parameter</th>
                <th className={TC_TH + " text-center"}>Value</th>
              </tr>
            </thead>
            <tbody>
              {TC_FRQ_FIELDS.map(([f, label]) => (
                <tr key={f}>
                  <td className={TC_TD + " font-semibold text-slate-700 whitespace-nowrap"}>{label}</td>
                  <td className={TC_TD}>
                    <input value={cert.bakhriMode[f]}
                           onChange={(e) => upd(`bakhriMode.${f}`, e.target.value)} className={TC_CELL} aria-label={`Bhakhri ${label}`} />
                  </td>
                </tr>
              ))}
              {TC_TIMING_FIELDS.map(([p, sf, label]) => (
                <tr key={p + sf}>
                  <td className={TC_TD + " font-semibold text-slate-700 whitespace-nowrap"}>{label}</td>
                  <td className={TC_TD}>
                    <input value={cert.bakhriMode[p][sf]}
                           onChange={(e) => upd(`bakhriMode.${p}.${sf}`, e.target.value)} className={TC_CELL} aria-label={`Bhakhri ${label}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={TC_CARD}>
        <TcSectionHead title="Check Points" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse text-[12px]">
            <thead>
              <tr>
                <th className={TC_TH + " text-center w-12"}>No.</th>
                <th className={TC_TH}>Check point</th>
                <th className={TC_TH}>Result / Value</th>
              </tr>
            </thead>
            <tbody>
              {TRIAL_CHECKPOINTS.map((cp, idx) => (
                <tr key={cp.key}>
                  <td className={TC_TD + " text-center text-slate-500 tabular-nums"}>{idx + 1}</td>
                  <td className={TC_TD + " font-semibold text-slate-800"}>{cp.label}</td>
                  <td className={TC_TD}>{renderCpEntry(cp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </>)}

      <section className={TC_CARD} style={ph("electrical")}>
        <TcSectionHead title="Electrical Load (AMP)" />
        <div className="grid grid-cols-3 gap-3 max-w-md">
          {[["rPhase", "R Phase"], ["yPhase", "Y Phase"], ["bPhase", "B Phase"]].map(([k, l]) => (
            <div key={k}>
              <TcLabel>{l} (AMP)</TcLabel>
              <input value={cert.electricalLoad[k] ?? ""}
                     onChange={(e) => upd("electricalLoad." + k, e.target.value)}
                     placeholder="0.0" className={TC_CELL} inputMode="decimal" data-tc-field={"electricalLoad." + k} aria-label={`Electrical load – ${l} (AMP)`} />
            </div>
          ))}
        </div>
      </section>
      </>)}

      {(!phone || pf || sid === "sign") && renderReason()}

      <section className={TC_CARD} style={ph("sign")}>
        <TcSectionHead title="Sign-off" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-2" data-tc-signer="main">
            <TcLabel>{TC_MAIN_SIGNER_TITLE} (main sign)</TcLabel>
            <input value={cert.trialByName} onChange={(e) => upd("trialByName", e.target.value)} data-tc-main-name
                   placeholder="Name (required)" className={TC_INP} aria-label={`${TC_MAIN_SIGNER_TITLE} name`} />
            {E && <E.SignHelp p="name" a={ezApi.current} />}
            <div data-tc-main-sign className="rounded-md">
              {renderSig("trialBySignature", trialSigOpen, setTrialSigOpen, "Trial By signature")}
            </div>
            {E && <E.SignHelp p="signature" a={ezApi.current} />}
            <div className="text-[11px] text-slate-500">Required: name and signature.</div>
          </div>
          {phone && !coOpen && !coHas && !(tplOn && !ttSignerOn(tpl, "check") && !ttSignerOn(tpl, "assist")) && (
            <button type="button" onClick={() => setCoOpen(true)} data-tc-co-open className={TC_BTN_GHOST + " w-full !py-3"}>
              + Add co-signers (optional)
            </button>
          )}
          <div className="space-y-2" data-tc-signer="check" style={tplHide("check") || coHide}>
            {tplOn ? <TcLabel>{ttLabel(tpl, "sign", "check", "Check By Service Engineer")} <span className="font-normal text-slate-500">(optional)</span></TcLabel> : (
            <TcLabel>Check By Service Engineer <span className="font-normal text-slate-500">(optional)</span></TcLabel>)}
            <input value={cert.checkByName} onChange={(e) => upd("checkByName", e.target.value)}
                   placeholder="Name (optional)" className={TC_INP} aria-label="Check By Service Engineer name" />
            {renderSig("checkBySignature", checkSigOpen, setCheckSigOpen, "Check By signature")}
          </div>
          <div className="space-y-2" data-tc-signer="assist" style={tplHide("assist") || coHide}>
            {tplOn ? <TcLabel>{ttLabel(tpl, "sign", "assist", "Assisted By (Technician)")} <span className="font-normal text-slate-500">(optional)</span></TcLabel> : (
            <TcLabel>Assisted By (Technician) <span className="font-normal text-slate-500">(optional)</span></TcLabel>)}
            <input value={cert.helper2Name || ""} onChange={(e) => upd("helper2Name", e.target.value)}
                   placeholder="Technician name (optional)" className={TC_INP} aria-label="Assisted By (Technician) name" />
            {renderSig("helper2Signature", helper2SigOpen, setHelper2SigOpen, "Assisted By signature")}
          </div>
        </div>
        <div className="mt-4" style={tplHide("note")}>
          <TcLabel>{isSrm ? "Note / trial observations (optional)" : tplOn ? `${ttLabel(tpl, "sign", "note", "Note")} (optional)` : "Note (optional)"}</TcLabel>
          <textarea value={cert.note} onChange={(e) => upd("note", e.target.value)} rows={2}
                    placeholder="Any additional remarks…"
                    className="w-full bg-white border border-slate-300 rounded-md px-3 py-2 text-[12px] text-slate-900 placeholder-slate-400 outline-none focus:border-slate-700 resize-none" />
        </div>
        {tplOn && <TcTemplateSignExtras cert={cert} upd={upd} tpl={tpl} />}
      </section>

      {formError && !(isSrm && formError === SRM_NG_TEXT) && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-[12px] font-semibold text-red-700">
          <LeadIcon e="⚠" />{formError}
        </div>
      )}
      {isSrm && formError === SRM_NG_TEXT && renderNgMissing()}
    </>
  );

  const renderPreview = () => (
    <>
      {pf && PA && <PA.TcPaperReviewEmpty cert={cert} fmt={pf} onJump={(k) => { showStage("edit"); setTimeout(() => PA.tcpJump(k, bodyRef.current || document), 80); }} />}{/* owner 13:46: empty boxes before Confirm, tap to jump; never blocks */}
      {E && <E.TcPhoneReview a={ezApi.current} fills={fills} onEdit={(i) => { showStage("edit"); goStep(i); }} />}
      {missing.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-900">
          <b>Incomplete:</b> {missing.join(", ")}. Use “Back to Edit” to complete it before confirming.
        </div>
      )}
      {renderReason()}
      {renderNgMissing()}
      {formError && formError !== SRM_NG_TEXT && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-[12px] font-semibold text-red-700">
          <LeadIcon e="⚠" />{formError}
        </div>
      )}
      <div className="rounded-xl bg-slate-200/70 p-3 md:p-5">
        <TcPreviewFrame>
          <TrialCertificateSheet machine={machine} cert={withVideo(tcWithGroup(withTpl(cert), trialGroup))} remarks={narration.trim()} company={company} />
        </TcPreviewFrame>
      </div>
    </>
  );

  return (
    // A tap outside the form does NOT close it (it used to, losing everything
    // typed). Close only with Cancel or the ✕ button.
    <div className="tc-form fixed inset-0 z-[90] flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-sm" data-tc-fill>
      <style>{TC_SHEET_CSS}</style>
      <style>{TC_PHONE_CSS}</style>
      <FocusDialog aria-label="Machine Trial Certificate" className="w-full bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
           style={{ maxWidth: 980, maxHeight: "94vh" }}>

        <header className="px-5 md:px-6 py-3.5 border-b border-slate-200 bg-white flex items-center gap-4 flex-shrink-0">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-black text-slate-900">Machine Trial Certificate</div>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
              {machine.bomKey}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} · Trial → Ready{isSrm ? " · SRM form" : ""}{pf ? " · Paper format" : ""}
            </div>
          </div>
          <TcStepper active={stage === "preview" ? 1 : 0} />
          <button type="button" aria-label="Close" onClick={closeAsk}
                  className="text-slate-600 hover:text-slate-900 text-xl leading-none px-1 transition-colors">✕</button>
        </header>
        <TcJoinedBanner members={trialGroup} />

        <div ref={bodyRef} className="flex-1 overflow-y-auto bg-slate-50 p-4 md:p-5 space-y-4"
             onKeyDown={E ? (e) => E.onEnterKey(e, ezApi.current) : undefined}>
          {E && <E.TcEasyProgress a={ezApi.current} />}
          {gate ? (
            <TcVideoGate after machine={machine} members={trialGroup} currentUser={currentUser} onSaveTrialVideo={onSaveTrialVideo} canUploadVideo={canUploadVideo}
                         video={video} onVideo={setVideo} onBusy={setVideoBusy}
                         onContinue={(skip) => {
                           if (tvValid(video)) setVideoSkip(null);
                           else if (skip) { setVideoSkip(tvSkipRecord(skip, currentUser)); if (onSkipTrialVideo) onSkipTrialVideo(tvTargetIds(machine, trialGroup), skip); }
                           else return;
                           setGateDone(true); showStage("preview");
                         }} />
          ) : (<>
            {videoSkip && stage !== "video" && (
              <div data-tv-skip-banner className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-[12px] font-semibold text-amber-900">
                <LeadIcon e="⚠" />{tvSkipText(videoSkip.reason)}
              </div>
            )}
            {editOnly && stage === "edit" && (
              <TcVideoPanel machine={machine} cert={initialCert} members={trialGroup} currentUser={currentUser} canUploadVideo={canUploadVideo === true}
                            onSaveTrialVideo={onSaveTrialVideo} video={video} onVideo={setVideo} />
            )}
            {stage === "edit" ? renderEdit() : renderPreview()}
          </>)}
        </div>

        {gate ? (
          <footer data-tv-footer className="px-4 md:px-6 py-3 border-t border-slate-200 bg-white flex items-center gap-3 flex-shrink-0">
            {stopArmed ? (
              <div data-tv-stop-warn className="text-[12px] font-semibold text-amber-800">The video is still uploading. Press Cancel again to stop and close.</div>
            ) : (
              <div className="text-[11px] text-slate-500 hidden sm:block">Step 2 of 3 — upload the trial video, then check and confirm the certificate.</div>
            )}
            <button type="button" onClick={() => showStage("edit")} disabled={busy || videoBusy} data-tv-back className={TC_BTN_GHOST + " ml-auto"}>
              ← Back to report
            </button>
            <button type="button" onClick={closeAsk} disabled={busy} className={TC_BTN_GHOST}>
              Cancel
            </button>
          </footer>
        ) : stage === "edit" && phone ? (
          <footer data-tc-nav className="px-4 pt-3 border-t border-slate-200 bg-white flex-shrink-0 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => goStep(pStep - 1)} disabled={busy || pStep === 0} data-tc-back
                      className={TC_BTN_GHOST + " !py-3 !text-[15px]"}>← Back</button>
              {pStep < pSteps.length - 1 ? (
                <button type="button" onClick={() => goStep(pStep + 1)} disabled={busy} data-tc-next
                        className={TC_BTN_PRIMARY + " !py-3 !text-[15px]"} style={{ color: "#fff" }}>
                  Next
                </button>
              ) : (
                <button type="button" onClick={toPreview} disabled={busy} data-tc-next
                        className={TC_BTN_PRIMARY + " !py-3 !text-[15px]"} style={{ color: "#fff" }}>
                  Preview Certificate →
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => !busy && onClose()} disabled={busy} className={TC_BTN_GHOST + " !border-0 !px-2"}>
                Cancel
              </button>
              {pStep < pSteps.length - 1 && (
                <button type="button" onClick={toPreview} disabled={busy} data-tc-save
                        className={TC_BTN_GHOST + " ml-auto"}>
                  {"Preview Certificate & Save"}
                </button>
              )}
            </div>
          </footer>
        ) : stage === "edit" ? (
          <footer className="px-4 md:px-6 py-3 border-t border-slate-200 bg-white flex items-center gap-3 flex-shrink-0">
            <div className="text-[11px] text-slate-500 hidden sm:block">Nothing is saved until you confirm the certificate.</div>
            <div className="ml-auto flex items-center gap-2">
              <button type="button" onClick={() => !busy && onClose()} disabled={busy} className={TC_BTN_GHOST}>
                Cancel
              </button>
              <button type="button" onClick={toPreview} disabled={busy} className={TC_BTN_PRIMARY} style={{ color: "#fff" }}>
                Preview Certificate →
              </button>
            </div>
          </footer>
        ) : (
          <footer className="px-4 md:px-6 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center gap-2 flex-shrink-0">
            <button type="button" onClick={() => showStage("edit")} disabled={busy} className={TC_BTN_GHOST}>
              ← Back to Edit
            </button>
            <button type="button" onClick={() => printTrialCertificate(machine, withVideo(tcWithGroup(withTpl(cert), trialGroup)), narration.trim(), company)} className={TC_BTN_GHOST}>
              <LeadIcon e="🖨" />Print / Save as PDF
            </button>
            <div className="ml-auto flex flex-wrap items-center gap-3">
              {reasonBlock && (
                <span data-cert-reason-needed className="text-[11px] font-semibold text-amber-800">{TC_REASON_REQUIRED_TEXT}</span>
              )}
              {mainMissing.length > 0 && (
                <span data-cert-main-missing className="text-[11px] font-semibold text-red-700">Main signer required: {mainMissing.join(" and ")}.</span>
              )}
              {advisory.length > 0 && (
                <span data-cert-incomplete className="text-[11px] text-amber-700">Incomplete: {advisory.join(", ")} — can be completed later from the Machine Tracker.</span>
              )}
              <label className="inline-flex items-center gap-2 text-[12px] text-slate-700 cursor-pointer select-none">
                <input type="checkbox" checked={confirmed} disabled={busy} data-cert-confirm
                       onChange={(e) => setConfirmed(e.target.checked)}
                       className="h-4 w-4 accent-slate-900" />
                I have checked this certificate
              </label>
              <span onClick={() => { if (!busy && reasonBlock) handleConfirm(); }}>
              <button type="button" onClick={handleConfirm} data-cert-submit
                      disabled={busy || !confirmed || !!reasonBlock}
                      style={{ color: "#fff", pointerEvents: (!busy && reasonBlock) ? "none" : undefined }}
                      className={TC_BTN_PRIMARY}>
                {busy ? "Saving…" : editOnly ? "Save certificate" : "Confirm & Transfer to Ready"}
              </button>
              </span>
            </div>
          </footer>
        )}
      </FocusDialog>
      {discardAsk && (
        <div className="fixed inset-0 z-[91] flex items-center justify-center p-4" style={{ background: "rgba(15,23,42,0.45)" }} data-tc-discard-ask
             onClick={(e) => e.target === e.currentTarget && setDiscardAsk(false)}>
          <FocusDialog aria-labelledby="tc-discard-title" className="w-full max-w-sm bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 p-5">
            <div id="tc-discard-title" className="text-[16px] font-black text-slate-900">Discard trial report{machine.serialNo ? ` for S/N ${machine.serialNo}` : ""}?</div>
            <p className="text-[13px] text-slate-600 mt-1">What you typed in this form will be lost.</p>
            <div className="flex gap-2 mt-4">
              <button type="button" autoFocus onClick={() => setDiscardAsk(false)} data-tc-keep-editing
                      className="flex-[2] min-h-[44px] rounded-xl text-[14px] font-black text-white bg-slate-900" style={{ color: "#fff" }}>Keep editing</button>
              <button type="button" onClick={() => { setDiscardAsk(false); if (easy) easy.clearStdDraft(easy.tcDraftId(machine.id, currentUser)); onClose(); }} data-tc-discard
                      className="flex-1 min-h-[44px] rounded-xl text-[14px] font-bold text-red-700 bg-white border border-red-300">Discard</button>
            </div>
          </FocusDialog>
        </div>
      )}
    </div>
  );
}

// Read-only view of an already-saved certificate. Print/PDF never saves.
export function TrialCertificatePrintModal({ machine, onClose, company = null, currentUser = null, onSaveTrialVideo = null, members = null, canUploadVideo = false }) {
  // 2026-12-14 (owner 17:56) — the saved trial video (QR on the sheet); Admin can replace it here too.
  const [video, setVideo] = useState(() => tvExisting(machine, members, machine.trialCertificate));   // 2026-12-15 (owner 13:42): joined trial — same video as the group (#633)
  const saved = machine.trialCertificate;
  if (!saved) return null;
  const cert = tvCertWithVideo(saved, video);
  return (
    <div className="tc-form fixed inset-0 z-[90] flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-sm"
         onClick={(e) => e.target === e.currentTarget && onClose()}>
      <style>{TC_SHEET_CSS}</style>
      <FocusDialog aria-label="Machine Trial Certificate" className="w-full bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
           style={{ maxWidth: 980, maxHeight: "94vh" }}>
        <header className="px-5 md:px-6 py-3.5 border-b border-slate-200 bg-white flex items-center gap-3 flex-shrink-0">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-black text-slate-900">Machine Trial Certificate</div>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
              {machine.bomKey}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} · Trial date {tcFmtDate(cert.trialDate)}
            </div>
          </div>
          <button type="button" onClick={() => printTrialCertificate(machine, cert, "", company)} className={TC_BTN_PRIMARY} style={{ color: "#fff" }}>
            <LeadIcon e="🖨" />Print / Save as PDF
          </button>
          <button type="button" aria-label="Close" onClick={onClose}
                  className="text-slate-600 hover:text-slate-900 text-xl leading-none px-1 transition-colors">✕</button>
        </header>
        <div className="flex-1 overflow-y-auto bg-slate-200/70 p-3 md:p-6">
          {(tvValid(video) || (tvCanReplace(currentUser) && onSaveTrialVideo)) && <div className="mb-3"><TcVideoPanel machine={machine} cert={saved} members={members} currentUser={currentUser} onSaveTrialVideo={onSaveTrialVideo} video={video} onVideo={setVideo} canUploadVideo={canUploadVideo === true} /></div>}
          <TcPreviewFrame>
            <TrialCertificateSheet machine={machine} cert={cert} company={company} />
          </TcPreviewFrame>
        </div>
      </FocusDialog>
    </div>
  );
}
