// src/modules/bom/BomJoinPairField.jsx — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST):
// "बाद में जाके एक ही मशीन बनते, TM और TR, वो अलग से ट्रायल में मर्ज होके जाना चाहिए".
// "Always joins with BOM: [pick another BOM]" on BOM Create and BOM Edit (Linked machines tab).
// Two paired BOMs (TM15 + TR15) become one machine: their machines with the same serial are joined
// automatically in Machine Tracker and have no "Join machine" button. Optional; "None" = not paired.
// The write is handleSetBomJoinPair (bomJoinPairHandlers.js; DB bom_set_join_pair, migration 115).
import React, { useEffect, useId, useState } from "react";
import { bomJoinPairOptions, bomJoinPartnerKey } from "../../utils/bomJoinPair.js";

const SEL = "w-full min-h-[44px] bg-white border border-slate-300 rounded-lg px-3 text-[14px] text-slate-900 outline-none modal-input";
// Page fields are 42 px on desktop (consistency.css, !important); this picker is a tap target, so it stays 44 px
// everywhere — an inline !important (set on mount) is the only thing that outranks that rule.
const tall44 = (el) => { if (el) { el.style.setProperty("height", "44px", "important"); el.style.setProperty("min-height", "44px", "important"); } };

/** The picker alone (BOM Create). value = partner BOM key or "". */
export function BomJoinPairSelect({ bomKey = "", bomDefs = {}, value = "", onChange, disabled = false, id = null }) {
  const auto = useId();
  const sid = id || `bjp-${auto}`;
  const opts = bomJoinPairOptions(bomDefs, bomKey);
  const taken = value ? bomJoinPartnerKey(bomDefs, value) : "";
  return (
    <div className="space-y-1.5" data-bom-join-pair="">
      <label htmlFor={sid} className="block text-[12px] font-bold text-slate-700">Always joins with BOM <span className="font-normal text-slate-500">(optional)</span></label>
      <select id={sid} ref={tall44} data-bom-join-pair-select="" className={SEL} value={value} disabled={disabled} onChange={(e) => onChange && onChange(e.target.value)}>
        <option value="">None — not paired</option>
        {opts.map((k) => (
          <option key={k} value={k}>{k}{bomDefs[k] && bomDefs[k].label ? ` · ${bomDefs[k].label}` : ""}{bomJoinPartnerKey(bomDefs, k) && bomJoinPartnerKey(bomDefs, k) !== bomKey ? ` (now with ${bomJoinPartnerKey(bomDefs, k)})` : ""}</option>
        ))}
      </select>
      <p className="text-[12px] text-slate-500">
        Pick the model that always becomes one machine with this one (for example TM15 with TR15). Their machines with the same serial are joined automatically and share one Trial Certificate.
      </p>
      {taken && taken !== bomKey && (
        <p data-bom-join-pair-replace="" className="text-[12px] font-semibold rounded-lg px-3 py-2" style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 14%, transparent)", color: "var(--fl-warn, #8A5A00)" }}>
          {value} is paired with {taken} now. On save, that pairing is removed.
        </p>
      )}
    </div>
  );
}

/** BOM Edit → Linked machines: picker + "Save pairing" (written at once, both BOMs). */
export function BomJoinPairStep({ bomKey, bomDefs = {}, canEdit = false, onSave = null }) {
  const current = bomJoinPartnerKey(bomDefs, bomKey);
  const [picked, setPicked] = useState(current);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => { setPicked(current); }, [current]);
  const changed = picked !== current;
  const save = async () => {
    if (!onSave || busy || !changed) return;
    setBusy(true); setMsg(null);
    try {
      const r = await onSave(bomKey, picked);
      if (!r || r.success === false) { setMsg({ bad: true, text: `Pairing not saved. ${(r && r.error) || "Please try again."}` }); return; }
      setMsg({ bad: false, text: picked ? `${bomKey} always joins with ${picked}. Shown on both BOMs.` : `${bomKey} is no longer paired.` });
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 pt-4 mt-4 border-t border-slate-200" data-bom-join-pair-step="">
      <div className="flex flex-wrap items-center gap-2" data-bom-join-pair-current="">
        <span className="text-[12px] font-bold text-slate-700">Always joins with now:</span>
        <span className="org-step-pill" data-done={current ? "1" : "0"} style={{ fontSize: 12 }}>{current ? `🔗 ${current}` : "Not paired"}</span>
      </div>
      {canEdit && onSave ? (
        <>
          <BomJoinPairSelect bomKey={bomKey} bomDefs={bomDefs} value={picked} onChange={(v) => { setMsg(null); setPicked(v); }} disabled={busy} />
          {msg && <div role="status" data-bom-join-pair-msg="" className="text-[12px] font-semibold rounded-lg px-3 py-2" style={msg.bad ? { background: "color-mix(in srgb, var(--fl-stuck, #B93420) 14%, transparent)", color: "var(--fl-stuck, #B93420)" } : { background: "color-mix(in srgb, var(--fl-ok, #0B5D44) 14%, transparent)", color: "var(--fl-ok, #0B5D44)" }}>{msg.text}</div>}
          <div className="flex justify-end">
            <button type="button" data-bom-join-pair-save="" disabled={busy || !changed} onClick={save}
                    className="min-h-[44px] px-4 rounded-lg text-[14px] font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed" style={{ background: "var(--fl-action, #0B5D44)", minHeight: 44 }}>
              {busy ? "Saving…" : "Save pairing"}
            </button>
          </div>
        </>
      ) : (
        <p className="text-[12px] text-slate-500">Only an admin with BOM edit permission can pair BOMs.</p>
      )}
    </div>
  );
}
