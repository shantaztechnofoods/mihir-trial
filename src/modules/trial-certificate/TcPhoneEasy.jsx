// SHANTAZ ERP — easy Trial Report on a phone (owner 2026-12-21 18:15, approved: "trial repor feel karne me to
// bahot zyada diikat ho rahi he uske lie best output aaye or easy to oprate banao"). Loaded on demand by
// TrialCertificateModal only on a phone (< 640 px), so the desktop form and the trial-certificate chunk keep
// their size. Layout and flow only:
//   * one thin progress bar for the whole job (video → report steps → review);
//   * the keyboard's Next key walks box to box, and from the last box into the next step's first box (no aiming at
//     small boxes); a step opened by a tap does not pop the keyboard (owner 2027-01-01 11:35);
//   * a draft kept on this phone when the worker leaves (Draft restored · Discard);
//   * the main signer's name offered from the login (the worker can change it);
//   * a clear review list before Confirm (every step, how full, Edit jumps back);
//   * the box itself says what is missing (inline error next to the field).
// Never fills a test result. Every field, signature, rule and permission is unchanged.
import React from "react";
import { Check } from "lucide-react";
import { tcMainSignMissing } from "./certRules.js";
import { clearStdDraft, readStdDraft, tcDraftId, tcJourney, tcNextBox, tcReviewRows, tcTypingStep, tcUserName, writeStdDraft } from "./tcPhoneEasy.js";

export { readStdDraft, writeStdDraft, clearStdDraft, tcUserName, tcJourney, tcDraftId } from "./tcPhoneEasy.js";
// The trial-video shrink (owner 18:18) rides in this same on-demand chunk (TcVideoGate imports it for big files).
export { shrinkForUpload } from "./trialVideoShrink.jsx";

// Phone-only styles (one string, scoped to max-width 639.98 px). Text never under 12 px; targets ≥ 44 px.
export const TC_EASY_CSS = [
  "@media (max-width:639.98px){",
  ".tc-form [data-tc-nav]{box-shadow:0 -6px 18px -12px rgba(15,23,42,.35)}",
  ".tc-form [data-tc-nav] [data-tc-next]{min-height:52px;font-size:16px !important;border-radius:14px;letter-spacing:.01em}",
  ".tc-form [data-tc-nav] [data-tc-back]{min-height:52px;border-radius:14px}",
  ".tc-form [data-tc-nav] [data-tc-save]{font-size:13px !important}",
  ".tc-form [data-tc-phone-checks] label{border-radius:12px;transition:background-color .16s ease,border-color .16s ease}",
  ".tc-form [data-tc-phone-checks] label:has(input:checked){border-color:#059669}",
  ".tc-form [data-tc-phone-checks] label:has(input:checked){background:#ecfdf5}",
  ".tc-form [data-tc-phone-checks] label:has(input:checked) span{color:#065f46}",
  ".tc-form [data-tc-main-sign] button{min-height:56px;width:100%;font-size:15px !important;border-style:dashed;border-radius:14px}",
  ".tc-form [data-tc-main-name]{font-size:16px !important;font-weight:700}",
  ".tc-form input[data-tc-field]:focus{border-color:#0f172a !important;box-shadow:0 0 0 3px rgba(15,23,42,.14) !important}",
  ".tc-form footer:has([data-cert-submit]){display:grid !important;grid-template-columns:1fr 1fr;gap:8px !important;padding-bottom:max(.75rem,env(safe-area-inset-bottom)) !important}",
  ".tc-form footer:has([data-cert-submit])>button{min-height:44px}",
  ".tc-form footer:has([data-cert-submit])>div{grid-column:1/-1;margin:0 !important;display:grid !important;gap:8px !important}",
  ".tc-form footer:has([data-cert-submit]) label{min-height:52px;padding:0 14px;border:1px solid #cbd5e1;border-radius:14px;font-size:15px !important;font-weight:700;color:#0f172a !important}",
  ".tc-form footer:has([data-cert-submit]) label:has(input:checked){border-color:#047857;background:#ecfdf5}",
  ".tc-form footer:has([data-cert-submit]) label input{width:24px !important;height:24px !important}",
  ".tc-form footer:has([data-cert-submit]) span:has(>[data-cert-submit]),.tc-form footer:has([data-cert-submit]) [data-cert-submit]{display:block;width:100%}",
  ".tc-form footer:has([data-cert-submit]) [data-cert-submit]{min-height:56px;font-size:16px !important;border-radius:14px}",
  ".tc-form footer:has([data-cert-submit]) [data-cert-incomplete],.tc-form footer:has([data-cert-submit]) [data-cert-main-missing],.tc-form footer:has([data-cert-submit]) [data-cert-reason-needed]{font-size:12px !important}",
  ".tc-form [data-tv-upload]{min-height:76px;font-size:17px !important;border-radius:16px}",
  ".tc-form [data-tv-upload] svg{width:26px !important;height:26px !important}",
  ".tc-form [data-tv-gallery]{min-height:52px;border-radius:14px}",
  ".tc-form .tcj-banner{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:8px 16px 0 !important;font-size:13px !important;background:#eef2ff !important}",
  ".tc-form .tcj-long{display:none}",
  ".tc-easy-bar{height:4px;border-radius:99px;background:#e2e8f0;overflow:hidden}",
  ".tc-easy-bar>i{display:block;height:100%;border-radius:99px;background:#047857;transform-origin:left center}",
  ".tc-easy-err{display:flex;align-items:center;gap:6px;margin-top:4px;font-size:13px;font-weight:700;color:#b91c1c}",
  ".tc-rv-row{display:flex;align-items:center;gap:12px;min-height:56px;padding:6px 0;border-top:1px solid #f1f5f9}",
  ".tc-rv-row:first-child{border-top:0}",
  ".tc-rv-dot{flex:0 0 28px;height:28px;border-radius:99px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800}",
  ".tc-rv-edit{min-height:44px;min-width:64px;padding:0 14px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;font-size:14px;font-weight:700;color:#0f172a}",
  "}",
  "@media (max-width:639.98px) and (prefers-reduced-motion:no-preference){.tc-easy-bar>i{transition:width .32s cubic-bezier(.2,.8,.2,1)}}",
].join("");

// The modal hands over a ref: { id, on (Standard / template, new certificate), user, cert, setCert, dirtyRef, setEz,
// blank() (empty form), busy, goStep, … } and ref.sub (true once Confirm was pressed). Returns the clean-up.
/** Form opened: bring back this phone's draft, or offer the login's name as the main signer. */
export function mount(ref) {
  const a = ref.current;
  if (a.on) {
    const d = readStdDraft(tcDraftId(a.id, a.user));
    if (d) { a.dirtyRef.current = true; a.setCert((p) => ({ ...p, ...d.cert })); a.setEz({ draft: true }); }
    else {
      const nm = tcUserName(a.user);
      if (nm && !String(a.cert.trialByName || "").trim()) { a.setCert((p) => ({ ...p, trialByName: nm })); a.setEz({ name: nm }); }
    }
  }
  // Closed after a successful Confirm (the form closes while still saving): the draft is done with.
  // Closed any other way (Cancel, ✕, a failed save then Cancel): the draft stays.
  return () => { const c = ref.current; if (ref.sub && c.busy && c.on) clearStdDraft(tcDraftId(c.id, c.user)); };
}
/** Every change the worker makes is kept on this phone. */
export function save(a) { if (a.on && a.dirtyRef.current) writeStdDraft(tcDraftId(a.id, a.user), a.cert); }
/** Draft bar → Discard: start again from an empty form (name offered again). */
export function discard(a) {
  clearStdDraft(tcDraftId(a.id, a.user));
  a.dirtyRef.current = false;
  const b = a.blank(); const nm = tcUserName(a.user);
  if (nm && !String(b.trialByName || "").trim()) b.trialByName = nm;
  a.setCert(b); a.setEz(nm && b.trialByName === nm ? { name: nm } : {}); a.goStep(0);
}

/** Under the main signer's name / signature: the inline error, or the "your name is filled in" hint. */
export function SignHelp({ p: part, a }) {
  const ez = a.ez || {};
  if (a.bad && tcMainSignMissing(a.cert).includes(part)) return <TcEasyErr id={part}>{part === "name" ? "Write the name" : "Draw the signature"}</TcEasyErr>;
  if (part === "name" && ez.name && a.cert.trialByName === ez.name) return <div data-tc-name-hint className="text-[12px] text-slate-500">Your name is filled in. Change it if someone else did the trial.</div>;
  return null;
}

const visible = (el) => !!el && el.offsetParent !== null && !el.disabled;
// Typed boxes of the step on screen, in order (number boxes and short text; never ticks, dates, the name or notes).
function typedBoxes(body) {
  if (!body) return [];
  return [...body.querySelectorAll("input")].filter((el) => visible(el)
    && !["checkbox", "radio", "date", "file", "hidden"].includes(el.type)
    && el.inputMode === "decimal");
}

// 2027-01-01 (owner 11:35, "ट्रायल वाला पार्ट बहुत इजी टू ऑपरेट होना चाहिए"): a step opened by a TAP (Next, a step chip) never
// pops the keyboard by itself; only the keyboard's own Next key, typing on from the last box, carries the cursor on.
let kbCarry = false;
/** When a step opens: the keyboard's Enter key says "next"; the cursor moves on only when the worker was already typing. */
export function focusStep(a) {
  if (a.stage !== "edit" || a.gate) return false;
  const sid = a.sid;
  const boxes = typedBoxes(a.body.current);
  for (const el of boxes) el.setAttribute("enterkeyhint", "next");
  const carry = kbCarry; kbCarry = false;
  if (!carry || !tcTypingStep(sid) || !boxes.length) return false;
  const first = boxes.find((el) => !String(el.value || "").trim()) || boxes[0];
  try { first.focus({ preventScroll: true }); first.scrollIntoView({ block: "center" }); } catch { /* focus is a nicety */ }
  return true;
}

/** Keyboard Next / Enter in a number box: go to the next box; after the last one, to the next step. */
export function onEnterKey(e, a) {
  if (e.key !== "Enter" || e.isComposing || a.stage !== "edit") return false;
  const body = a.body.current;
  const goNextStep = a.step < a.n - 1 ? () => a.goStep(a.step + 1) : null;
  const t = e.target;
  if (!t || t.tagName !== "INPUT") return false;
  const boxes = typedBoxes(body);
  const idx = boxes.indexOf(t);
  if (idx < 0) return false;
  e.preventDefault();
  const n = tcNextBox(idx, boxes.length);
  if (n >= 0) { boxes[n].focus({ preventScroll: true }); boxes[n].scrollIntoView({ block: "center" }); return true; }
  t.blur();
  if (goNextStep) { kbCarry = true; goNextStep(); }
  return true;
}

/** One thin bar at the top: how far along the whole job is (video → report steps → review). */
export function TcEasyProgress({ a }) {
  const pct = Math.round(tcJourney({ video: a.video, atVideo: a.gate, step: a.step, steps: a.n, review: a.stage !== "edit" }) * 100);
  return (
    <div className="tc-easy-bar mb-2" role="progressbar" aria-label="Trial report progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} data-tc-easy-progress={pct}>
      <i style={{ width: `${pct}%` }} />
      <style>{TC_EASY_CSS}</style>
    </div>
  );
}

/** Inline error under a field. */
export function TcEasyErr({ children, id }) {
  return <div className="tc-easy-err" role="alert" data-tc-err={id}><span aria-hidden="true">!</span>{children}</div>;
}

/** Draft kept on this phone. */
export function TcDraftBar({ a }) {
  if (!(a.ez && a.ez.draft)) return null;
  const onDiscard = () => discard(a);
  return (
    <div data-tc-draft className="rounded-xl border border-slate-200 bg-white px-4 py-2 flex items-center gap-3 text-[13px] text-slate-700">
      <span className="flex-1 min-w-0">Draft restored · your entries are back.</span>
      <button type="button" onClick={onDiscard} data-tc-draft-discard className="tc-rv-edit">Discard</button>
    </div>
  );
}

/** Review before Confirm: every step, how full it is, and Edit to go back to it. */
export function TcPhoneReview({ a, fills, onEdit }) {
  const rows = tcReviewRows(a.steps, fills || {});
  const signMissing = tcMainSignMissing(a.cert);
  return (
    <section data-tc-review className="rounded-xl border border-slate-200 bg-white px-4 py-2">
      <div className="pt-2 pb-1 text-[16px] font-black text-slate-900">Check before you confirm</div>
      <div className="text-[13px] text-slate-600 pb-1">Empty boxes can be filled later from the Machine Tracker.</div>
      {rows.map((r) => {
        const signBad = r.sign && signMissing.length > 0;
        const st = signBad ? "bad" : r.state;
        return (
          <div key={r.id} className="tc-rv-row" data-tc-review-row={r.id} data-state={st}>
            <span className={"tc-rv-dot " + (st === "done" ? "bg-emerald-50 text-emerald-700" : st === "bad" ? "bg-red-50 text-red-700" : st === "part" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-500")} aria-hidden="true">
              {st === "done" ? <Check size={16} strokeWidth={2.6} /> : st === "bad" ? "!" : r.i + 1}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold text-slate-900 truncate">{r.label}</span>
              <span className={"block text-[12px] tabular-nums " + (signBad ? "text-red-700 font-semibold" : "text-slate-500")}>
                {signBad ? `Missing: ${signMissing.join(" and ")}` : r.total ? `${r.done} of ${r.total} filled` : "Done"}
              </span>
            </span>
            <button type="button" className="tc-rv-edit" onClick={() => onEdit(r.i)} data-tc-review-edit={r.id} aria-label={`Edit ${r.label}`}>Edit</button>
          </div>
        );
      })}
    </section>
  );
}
