// src/modules/machine-tracker/SonuStaff.jsx — 2026-12-31 (owner 14:16 / 16:53 / 16:56 IST, Assembly staff "Sonu"):
//   14:16 "सोनू असेंबल करके रैक में रखना चाहिए तो वो फिर से रैक में डाल सकना चाहिए, फिर मैकेनिकल वाला वहां से उठा जाएगा"
//   16:53 "सोनू का काम वो कैसे इजी कर सकता है, रैक से उठा के रैक में फिर से डाल सकता है ... मोबाइल फ्रेंडली"
//   16:56 "... रैक के सिवाय के मशीन उतना अच्छा इजी ऑपरेशन होना चाहिए"
// Loaded in its own small chunk through deptPhoneLazy.jsx (the tracker page chunk stays inside its size budget).
//   * RackStart — the rack machines waiting for Assembly, as cards on the staff first screen, each with ONE
//     "Start assembly" button: the SAME handler + permission as the rack crate's Assemble (startWithChecklist →
//     Before Starting Work checklist when the BOM has one → onStartProduction; canStartAssembly). Material still
//     to collect or ON HOLD keeps the button off with the reason in words (as the crate does).
//   * RackBadge — on every Assembly card: "Rack <slot>" or "Direct — no rack" (display only).
// RENDERING ONLY: no rule, count or data changes; every write is the existing handler.
import React, { useState } from "react";
import { Layers, Wrench, Zap, Hourglass } from "lucide-react";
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

export function RackStart({ log, pend, held, start, notify: toast, fail, bomDefs = null, ready = true }) {
  const [busy, setBusy] = useState(null);
  const rows = rackStartList(log, pend, held);
  if (!ready || !rows.length) return null;
  const go = (m) => {
    if (busy) return;
    setBusy(m.id);
    setTimeout(() => setBusy((b) => (b === m.id ? null : b)), 4000);   // the Before Starting Work checklist may be closed without saving
    try {
      start([m.id], (out) => Promise.resolve(out).then((res) => {
        setBusy(null);
        if (res && res.busy === true) return;   // a second tap while the first is saving (mtReliability isBusyResult)
        if (res && res.success === false) { toast("Could not start assembly", fail(res), "urgent"); return; }
        toast(`${m.rackSlot ? slotLabel(m.rackSlot) : "Rack"} — ${m.serialNo || m.bomKey}`, "Assembly started. The machine keeps this rack until it is sent to Mechanical.");
      }));
    } catch (e) { setBusy(null); toast("Could not start assembly", fail(e), "urgent"); }
  };
  return (
    <div className="wu-section snx-rack" data-staff-section="Ready to assemble">
      <div className="wu-section-head">
        <h2 className="wu-section-title">Ready to assemble</h2>
        <span className="wu-count is-on"><span className="sr-only">{rows.length} machines</span><span aria-hidden="true">{rows.length}</span></span>
        <span className="wu-section-hint">on the rack — start here</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {rows.map(({ m, why }) => {
          const url = (bomDefs || {})[m.bomKey]?.photoUrl;
          return (
            <div key={m.id} className="mt-card no-lift wu-card snx-card" data-tone="rack" data-mt-mid={m.id} data-snx-rack-card={m.id}>
              <div className="snx-top">
                {url ? <img src={url} alt="" width={56} height={56} className="snx-ph" loading="lazy" />
                  : <span className="snx-ph snx-ph-ic" aria-hidden="true"><Wrench size={22} strokeWidth={1.8} /></span>}
                <div className="min-w-0 flex-1">
                  <div className="wu-title">{title(m)}</div>
                  {m.bomLabel && <div className="wu-meta">{m.bomLabel}</div>}
                  <div className="mt-1.5"><RackBadge m={m} /></div>
                </div>
              </div>
              <button type="button" data-needs-net data-snx-start={m.id} disabled={!!why || busy === m.id} onClick={() => go(m)}
                      className="mtx-next mtx-next-accept snx-start">
                {why ? <Hourglass size={18} strokeWidth={2.2} aria-hidden="true" /> : <Wrench size={18} strokeWidth={2.2} aria-hidden="true" />}
                <span>{busy === m.id ? "Please wait…" : "Start assembly"}</span>
              </button>
              {why && <div className="snx-why" data-snx-why={m.id}>{why}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
