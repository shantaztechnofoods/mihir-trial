import React from "react";
import { ringState, ringTimerInput } from "./timeRing.js";
import "./timeRing.css";

// Ring around the machine photo on a Machine Tracker card: how much of the
// department's target time is used. Visual only — the "18h left" chip next to
// it stays the text. No timer (no target / not started) → just the photo.
// 76px box: the 64px photo sits in the middle untouched; the ring (r 35,
// stroke 4 → 33..37 from the centre) is drawn just OUTSIDE the photo.
const R = 35;
const C = 2 * Math.PI * R;

export function TimeRing({ timer, held, mid, children }) {
  const s = ringState(ringTimerInput(timer, held));
  if (!s) return children;
  const offset = C * (1 - s.percent / 100);
  return (
    <div className={`mt-tring is-${s.tone}`} role="img" aria-label={s.label} data-time-ring={mid} data-ring-tone={s.tone}>
      <svg viewBox="0 0 76 76" aria-hidden="true" focusable="false">
        <circle className="mt-tring-track" cx="38" cy="38" r={R} />
        <circle className="mt-tring-val" cx="38" cy="38" r={R}
                style={{ strokeDasharray: C.toFixed(2), strokeDashoffset: offset.toFixed(2) }} />
      </svg>
      <div className="mt-tring-photo" aria-hidden="true">{children}</div>
    </div>
  );
}
