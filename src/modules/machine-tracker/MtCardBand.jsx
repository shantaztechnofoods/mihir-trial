// src/modules/machine-tracker/MtCardBand.jsx — 2026-12-25 10:37 (owner: "same as the video"; keep the structure). The card's
// status band (left colour band + status pill + time ring), split out of MtFlow.jsx so the Factory line / Needs action
// can load on demand (mtFlowLazy.jsx) and the Machine Tracker page chunk stays inside its size budget. DISPLAY ONLY.
import React from "react";
import { bandOf } from "./mtFlow.js";
import { formatDuration } from "../../utils/handoverLogic.js";

/** Progress ring: time in the department vs its target (display only; red past the target). */
export function TimeRing({ timer, tone }) {
  if (!timer || !timer.t || !timer.target) return null;
  const act = Math.max(0, timer.t.actualMinutes || 0);
  const pct = Math.min(1, act / timer.target);
  const over = act > timer.target;
  return (
    <span className={`mtf-ring t-${over ? "stop" : tone}`} role="img" aria-label={`${formatDuration(act)} of ${formatDuration(timer.target)} target`} data-mtf-ring>
      <span className="mtf-ring-t" aria-hidden="true"><b>{formatDuration(act)}</b><small>of {formatDuration(timer.target)}</small></span>
      <span className="mtf-ring-c" aria-hidden="true" style={{ "--mtf-pct": `${Math.round(pct * 360)}deg` }} />
    </span>
  );
}

/** The card's one status band: left colour band + status pill (Late / Waiting / Working / ON HOLD) + time ring. Display only. */
export function CardBand({ machine, handover, late, onRack, dispatched = false, timer = null }) {
  const b = bandOf({ machine, handover, late, onRack, dispatched });
  const word = b.word === "Moving" ? "Working" : b.word;
  return (
    <div className={`mtf-band t-${b.tone}`} data-mtf-band={b.tone}>
      <b className="mtf-band-w"><span className="mtf-band-ic" aria-hidden="true" />{word}</b>
      {b.text && <span className="mtf-band-t">{b.text}</span>}
      <TimeRing timer={timer} tone={b.tone} />
    </div>
  );
}
