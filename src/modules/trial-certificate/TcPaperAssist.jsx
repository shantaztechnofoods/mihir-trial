// src/modules/trial-certificate/TcPaperAssist.jsx — 2027-01-02 (owner 13:46 "फटाफट, अच्छे से, बिना गलती के"). Filling help for the
// paper-format certificate, loaded on demand: the sticky progress line ("14 of 42 filled"), "Show empty" with a tap-to-jump list,
// and the "N boxes are empty" list before Confirm. Warn only — the certificate can always be confirmed (nothing is mandatory but
// the main signer).
import React from "react";
import { pfEmpty, pfFill } from "../../utils/trialPaperFormat.js";

const CSS = `
.tcp-hint{display:block;margin-top:2px;font-size:11px;font-weight:700;color:#b45309;text-align:center}
.tc-form input[data-hint="1"]{border-color:#f59e0b !important}
.tcp-sh{position:sticky;top:50px;z-index:2;background:#fff;margin:-4px -4px 8px;padding:6px 4px;font-size:12px;font-weight:900;letter-spacing:.04em;text-transform:uppercase;color:#0f172a;border-bottom:2px solid #0f172a}
.tcp-prog{position:sticky;top:-16px;z-index:3;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:8px 12px;box-shadow:0 4px 14px rgba(15,23,42,.08)}
.tcp-prog-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.tcp-prog b{font-size:14px;color:#0f172a;font-variant-numeric:tabular-nums}
.tcp-prog-bar{height:6px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:8px}
.tcp-prog-bar i{display:block;height:100%;background:#15803d;border-radius:999px}
.tcp-prog button,.tcp-jump button{min-height:40px;padding:0 12px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;font-size:13px;font-weight:700;color:#1D3187}
.tcp-jump{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;max-height:168px;overflow:auto}
.tcp-jump button{font-weight:600;color:#92400e;border-color:#fcd34d;background:#fffbeb;text-align:left}
[data-tcp-mark="1"] [data-empty="1"]{border-color:#f59e0b !important;background:#fffbeb !important;box-shadow:0 0 0 2px rgba(245,158,11,.25) !important}
`;

/** Put the cursor in an empty box (key from pfEmpty: a data-tcp-cell value, or "head:<id>"). */
export function tcpJump(key, root = document) {
  const el = root && root.querySelector(key.startsWith("head:") ? `[data-tcp-head="${key.slice(5)}"]` : `[data-tcp-cell="${key}"]`);
  if (!el) return false;
  const target = el.tagName === "INPUT" ? el : el.querySelector("button") || el;
  try { el.scrollIntoView({ block: "center" }); target.focus({ preventScroll: true }); } catch { /* focus is a nicety */ }
  return true;
}

/** Empty boxes as tap-to-jump buttons (the form, and the review before Confirm). Warn only: Confirm is never blocked. */
export function TcPaperEmpty({ cert, fmt, onJump, max = 60 }) {
  const list = pfEmpty(cert, fmt);
  if (!list.length) return null;
  return (
    <div className="tcp-jump" data-tcp-empty-list={list.length}>
      {list.slice(0, max).map((x) => <button key={x.key} type="button" onClick={() => onJump(x.key)} data-tcp-jump={x.key}>{x.label}</button>)}
      {list.length > max && <span className="text-[12px] text-slate-500 self-center">+{list.length - max} more</span>}
    </div>
  );
}

/** Before Confirm (preview): "N boxes are empty" with tap-to-jump; the certificate can still be confirmed. */
export function TcPaperReviewEmpty({ cert, fmt, onJump }) {
  const n = pfEmpty(cert, fmt).length;
  if (!n) return <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-[13px] font-semibold text-emerald-900" data-tcp-review-full="">Every box is filled.</div>;
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900" data-tcp-review-empty={n}>
      <style>{CSS}</style>
      <b>{n === 1 ? "1 box is empty" : `${n} boxes are empty`}</b> — tap one to fill it, or confirm as it is.
      <TcPaperEmpty cert={cert} fmt={fmt} onJump={onJump} max={24} />
    </div>
  );
}

/** The sticky progress line + Show empty (marks the empty boxes, lists them). */
export function TcPaperProgress({ cert, fmt, mark, setMark }) {
  const f = pfFill(cert, fmt);
  const left = f.total - f.done;
  return (<>
    <style>{CSS}</style>
    <div className="tcp-prog" data-tcp-progress={`${f.done}/${f.total}`}>
      <div className="tcp-prog-row">
        <b>{f.done} of {f.total} filled</b>
        <span className="flex-1" />
        {left > 0 && <button type="button" aria-pressed={mark ? "true" : "false"} onClick={() => setMark((x) => !x)} data-tcp-show-empty="">{mark ? "Hide empty" : `Show empty (${left})`}</button>}
      </div>
      <div className="tcp-prog-bar" aria-hidden="true"><i style={{ width: `${f.total ? Math.round((f.done / f.total) * 100) : 0}%` }} /></div>
    </div>
    {mark && <TcPaperEmpty cert={cert} fmt={fmt} onJump={(k) => tcpJump(k)} />}
  </>);
}
