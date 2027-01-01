// src/modules/machine-tracker/SonuStaff.jsx — 2026-12-31 (owner 14:16 / 16:53 / 16:56 IST, Assembly staff "Sonu"):
//   14:16 "सोनू असेंबल करके रैक में रखना चाहिए तो वो फिर से रैक में डाल सकना चाहिए, फिर मैकेनिकल वाला वहां से उठा जाएगा"
//   16:53 "सोनू का काम वो कैसे इजी कर सकता है, रैक से उठा के रैक में फिर से डाल सकता है ... मोबाइल फ्रेंडली"
//   16:56 "... रैक के सिवाय के मशीन उतना अच्छा इजी ऑपरेशन होना चाहिए"
// Loaded in its own small chunk through deptPhoneLazy.jsx (the tracker page chunk stays inside its size budget).
//   * RackJump + CrateStart (2027-01-01 owner 11:05, replacing the first-screen RackStart cards) — see below.
//   * RackBadge — on every Assembly card: "Rack <slot>" or "Direct — no rack" (display only).
// RENDERING ONLY: no rule, count or data changes; every write is the existing handler.
import React, { useState } from "react";
import { Layers, Zap } from "lucide-react";
import { slotLabel } from "../../utils/rackSlots.js";
import { rackStartList, rackBadgeOf } from "./sonuRackCards.js";
import "./sonuStaff.css";

const title = (m) => `${m.bomKey || "Machine"}${m.serialNo ? ` · S/N ${m.serialNo}` : ""}`;

export function RackBadge({ m, h = null, row = false, inline = false }) {
  const b = rackBadgeOf(m, h);
  if (!b) return null;
  const Icon = b.kind === "rack" ? Layers : Zap;
  const el = (
    <span className={`snx-badge is-${b.kind}${inline ? " is-inline" : ""}`} data-snx-badge={b.kind} data-snx-mid={m ? m.id : undefined}>
      <Icon size={inline ? 12 : 14} strokeWidth={2.4} aria-hidden="true" />{b.text}
    </span>
  );
  return row ? <span className="snx-badge-row">{el}</span> : el;
}

// 2027-01-01 (owner 11:05 IST): "स्टार्ट असेंबली वो ऑप्शन मत रखो, रैक में से ही पता चलना चाहिए कि इसका असेंबल होना बाकी है
// या हो गया है। वो रैक से ही क्लिक करेगा स्टार्ट असेंबली". The first-screen "Ready to assemble" cards (RackStart, #756) are
// gone. Instead: RackJump — one short line near the top ("N to assemble on the rack" + Go to rack, scrolls to the Production
// Rack View), and CrateStart — "Start assembly" ON the rack crate (the SAME handler + permission as the crate's Assemble:
// startWithChecklist → Before Starting Work checklist → onStartProduction; material still to collect or ON HOLD keeps it
// off with the reason in words).
export function RackJump({ log, pend, held, ready = true }) {
  const rows = rackStartList(log, pend, held);
  if (!ready || !rows.length) return null;
  const go = () => { try { document.querySelector("[data-mt-rack-section]")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* ignore */ } };
  return (
    <div className="wu-section snx-rack" data-staff-section="On the rack to assemble">
      <button type="button" className="mt-card no-lift wu-card snx-jump" data-snx-go-rack onClick={go}>
        <Layers size={20} strokeWidth={2.2} aria-hidden="true" />
        <span className="snx-jump-t"><b>{rows.length}</b> to assemble on the rack</span>
        <span className="snx-jump-go">Go to rack</span>
      </button>
    </div>
  );
}

export function CrateStart({ m, pend, held, start, notify: toast, fail }) {
  const [busy, setBusy] = useState(false);
  const row = rackStartList([m], pend, held)[0];
  if (!row) return null;
  const why = row.why;
  const go = (e) => {
    e.stopPropagation();
    if (busy || why) return;
    setBusy(true);
    setTimeout(() => setBusy(false), 4000);   // the Before Starting Work checklist may be closed without saving
    try {
      start([m.id], (out) => Promise.resolve(out).then((res) => {
        setBusy(false);
        if (res && res.busy === true) return;   // a second tap while the first is saving (mtReliability isBusyResult)
        if (res && res.success === false) { toast("Could not start assembly", fail(res), "urgent"); return; }
        toast(`${m.rackSlot ? slotLabel(m.rackSlot) : "Rack"} — ${m.serialNo || m.bomKey}`, "Assembly started. The machine keeps this rack until it is sent to Mechanical.");
      }));
    } catch (err) { setBusy(false); toast("Could not start assembly", fail(err), "urgent"); }
  };
  return (
    <span className="snx-crate-start" onClick={(e) => e.stopPropagation()}>
      <button type="button" data-needs-net data-snx-start={m.id} disabled={!!why || busy} onClick={go} title={why || "Start assembly"}
              className="mt-1.5 w-full min-h-[44px] rounded-lg px-2 py-1.5 text-[12px] font-black text-white disabled:cursor-not-allowed"
              style={{ background: why ? "#475569" : "#b45309" }}>
        {busy ? "Please wait…" : "Start assembly"}
      </button>
      {why && <span className="snx-why block" data-snx-why={m.id}>{why}</span>}
    </span>
  );
}
