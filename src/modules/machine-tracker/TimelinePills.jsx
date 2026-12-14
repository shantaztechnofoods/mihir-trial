// src/modules/machine-tracker/TimelinePills.jsx — the "stuck here" pills on
// the Active Builds card timeline (owner 2026-12-14 13:37): red HOLD (pause
// icon) on the stage holding the machine, amber "Waiting accept" / red
// "Accept · Late" on the receiving stage of a pending hand-over. Flags come
// from timelineFlags.js. Absolutely placed above the stage dot, so the card
// does not grow; solid fill + white text reads the same in light and dark.
// Display only. Tested by tests/mtTimelineFlags.test.mjs.
import React from "react";

const RED = "#C8282E";
const AMBER = "#b45309";
const pill = "inline-flex items-center gap-0.5 text-[8px] font-black leading-[13px] px-1 rounded-full";

function PauseIcon() {
  return (
    <svg width="7" height="7" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="1.5" y="1" width="2.5" height="8" rx="0.6" fill="currentColor" />
      <rect x="6" y="1" width="2.5" height="8" rx="0.6" fill="currentColor" />
    </svg>
  );
}

export function HoldPill({ tip, mid, style }) {
  return (
    <span data-tl-hold={mid} role="img" aria-label={tip} title={tip} className={pill}
          style={{ background: RED, color: "#fff", boxShadow: "0 1px 3px rgba(200,40,46,0.45)", ...style }}>
      <PauseIcon />HOLD
    </span>
  );
}

// Pills for one stage of the stepper; null when the machine is not stuck there.
// HOLD sits above the stage dot (absolute). The accept pill (owner 2026-12-14 17:48:
// "डिपार्टमेंट के नीचे ही वो एक्सेप्ट एंड लेट वाला होना चाहिए, अच्छे से विजिबल") sits in
// the flow UNDER the department name of the stage that has not accepted, bigger and
// clearly readable — never tucked into the card corner.
export function StagePills({ stage, idx, count, flags, mid }) {
  if (!flags || (flags.holdStage !== stage && flags.acceptStage !== stage)) return null;
  // Edge stages align to their side so the HOLD pill never runs off the card.
  const pos = idx === 0 ? { left: 0 } : idx === count - 1 ? { right: 0 } : { left: "50%", transform: "translateX(-50%)" };
  return (
    <>
      {flags.holdStage === stage && (
        <div className="mt-tl-pills absolute flex items-center gap-0.5" style={{ top: -15, whiteSpace: "nowrap", zIndex: 1, ...pos }}>
          <HoldPill tip={flags.holdTip} mid={mid} />
        </div>
      )}
      {flags.acceptStage === stage && (
        <span data-tl-accept={mid} data-tl-accept-late={flags.acceptLate ? "" : undefined} role="status"
              aria-label={flags.acceptTip} title={flags.acceptTip}
              className="mt-tl-accept inline-flex items-center justify-center text-[10px] font-black leading-[16px] px-1.5 rounded-md text-center"
              style={{ order: 9, marginTop: 2, whiteSpace: "nowrap",
                       background: flags.acceptLate ? RED : AMBER, color: "#fff",
                       boxShadow: flags.acceptLate ? "0 1px 4px rgba(200,40,46,0.5)" : "0 1px 4px rgba(180,83,9,0.45)" }}>
          {flags.acceptLabel}
        </span>
      )}
    </>
  );
}

// A hold in a department before the timeline starts (Assembly): the pill sits
// next to the "Assembly in progress" line instead.
export function OffTimelineHoldPill({ flags, mid }) {
  if (!flags || !flags.holdTip || flags.holdStage) return null;
  return <HoldPill tip={flags.holdTip} mid={mid} style={{ marginLeft: 6, verticalAlign: "middle" }} />;
}
