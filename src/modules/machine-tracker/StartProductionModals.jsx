// src/modules/machine-tracker/StartProductionModals.jsx — the Production Rack "Fill <slot>" modal and the
// "Start Production" modal (select rack machines → Assembly). Moved out of MachinePage.jsx unchanged
// (pure move, 2026-12-17, chaukidar 16 size cap): same JSX, classes, data attributes, text and handlers.
// MachinePage passes its own state and handlers under the same names; the Remove-from-rack confirm
// modal stays in MachinePage. No store call lives here.
import React from "react";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { physicalRackFamily, slotLabel } from "../../utils/rackSlots.js";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { holdBlockMsg } from "../../utils/holdRule.js";

export function FillSlotModal({ fillSlot, setFillSlot, fillErr, setFillErr, rackBomsFor, rackView, canDo, onAssignRackSlot, onReserveRackSlot, bomSection, bomOpen, toggleBom, showToast }) {
        const f = fillSlot.family;
        const famBoms = rackBomsFor(f);
        const famValid = famBoms.filter((b) => b.valid);
        const famKeys = famValid.map((b) => b.key);
        const candidates = rackView
          .filter((m) => m.status !== "completed" && m.stage === "BOM Issued" && physicalRackFamily(m.bomKey)?.id === f.id && m.rackSlot !== fillSlot.slotId)
          // Only sets of a valid mapped BOM may be placed (brief: no incompatible BOMs).
          .filter((m) => famKeys.includes(m.bomKey))
          .sort((a, b) => (a.createdDate || "").localeCompare(b.createdDate || ""));
        return (
        <div className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4"
             style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
             onClick={(e) => e.target === e.currentTarget && setFillSlot(null)}>
          <FocusDialog aria-label="Fill rack" className="w-full max-w-md rounded-2xl p-6 space-y-4"
               style={{ background: "var(--surface-elevated)", border: `1px solid ${f.color}66`, boxShadow: "0 40px 80px rgba(17,24,39,0.22)" }}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg" style={{ background: f.color + "22", color: f.color }}>＋</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-black" style={{ color: "var(--text-strong)" }}>Fill {slotLabel(fillSlot.slotId)}</div>
                <div className="text-[10px] mt-0.5" style={{ color: "var(--text-dim)" }}>
                  {famValid.length
                    ? `Mapped BOM: ${famValid.map((b) => `${b.key} — ${b.label} (${b.components} components)`).join(" / ")} · one machine per slot`
                    : `No valid BOM is mapped to the ${f.label} racks — create a ${f.boms.join(" / ")} BOM with Item Master components first`}
                </div>
                {famBoms.filter((b) => !b.valid).map((b) => (
                  <div key={b.key} className="text-[10px] mt-0.5 font-semibold" style={{ color: "#b45309" }}>
                    <LeadIcon e="⚠" />{b.key} also maps to these racks but {b.components === 0 ? "has no components" : `${b.missing} of ${b.components} components are not in the Item Master`} — do not use it for rack builds.
                  </div>
                ))}
              </div>
              <button onClick={() => setFillSlot(null)} className="text-slate-500 hover:text-slate-900 transition-colors text-lg leading-none">✕</button>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wide mb-1.5" style={{ color: "var(--text-dim)" }}>Machines on the rack without this slot</div>
              {!canDo("machines", "updateStage") ? (
                <div className="text-[11px] rounded-lg px-3 py-2.5" style={{ background: "rgba(17,24,39,0.03)", color: "var(--text-muted)" }}>Moving a set between slots needs the Machines → Update Stage permission. You can still reserve this slot for the next BOM set below.</div>
              ) : candidates.length === 0 ? (
                <div className="text-[11px] rounded-lg px-3 py-2.5" style={{ background: "rgba(17,24,39,0.03)", color: "var(--text-muted)" }}>No {f.label} set is waiting to be placed.</div>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {candidates.map((m) => (
                    <div key={m.id} className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ background: "rgba(17,24,39,0.03)", border: "1px solid rgba(17,24,39,0.08)" }}>
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-mono font-bold truncate" style={{ color: "var(--text-strong)" }}>{m.serialNo || "(no serial)"}</div>
                        <div className="text-[9px]" style={{ color: "var(--text-dim)" }}>{m.bomKey} · issued {m.createdDate}{m.rackSlot ? ` · now in ${slotLabel(m.rackSlot)}` : " · auto-placed"}</div>
                      </div>
                      <button type="button"
                              onClick={async () => {
                                setFillErr("");
                                const r = onAssignRackSlot ? await onAssignRackSlot(m.id, fillSlot.slotId) : { success: false, error: "This action is not available. Tell your admin." };
                                if (!r || r.success === false) { setFillErr((r && r.error) || "Could not assign"); return; }
                                showToast(`${m.bomKey} — ${m.serialNo || ""}`, `Placed in ${slotLabel(fillSlot.slotId)}`);
                                setFillSlot(null);
                              }}
                              disabled={!!holdBlockMsg(m)} data-hold-blocked={holdBlockMsg(m) ? "assign" : undefined} title={holdBlockMsg(m) || undefined}
                              className="text-[10px] font-bold px-2.5 py-1.5 rounded-md text-white flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed" style={{ background: f.color }}>Assign here</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {bomSection && canDo("outward", "bom") && (
              <div className="rounded-xl p-3" style={{ background: "rgba(17,24,39,0.03)", border: "1px dashed rgba(17,24,39,0.15)" }}>
                <div className="text-[11px] font-bold" style={{ color: "var(--text-strong)" }}>Issue a new BOM set into this slot</div>
                <div className="text-[10px] mt-0.5 mb-2" style={{ color: "var(--text-muted)" }}>Open the {famKeys[0] || f.label} BOM above and Save To Rack — the new set is placed in {slotLabel(fillSlot.slotId)}.</div>
                <button type="button"
                        onClick={() => {
                          if (onReserveRackSlot) onReserveRackSlot(fillSlot.slotId, famKeys.length === 1 ? famKeys[0] : null);
                          if (!bomOpen) toggleBom();
                          setFillSlot(null);
                          showToast(`${slotLabel(fillSlot.slotId)} reserved`, `Issue the ${famKeys[0] || f.label} BOM and choose Save To Rack`);
                          setTimeout(() => { try { document.getElementById("mt-bom-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch {} }, 50);
                        }}
                        className="text-[10px] font-bold px-2.5 py-1.5 rounded-md" style={{ background: "var(--surface-card)", color: f.color, border: `1px solid ${f.color}55` }}>Reserve slot & open BOM →</button>
              </div>
            )}
            {fillErr && <div className="text-[11px] font-semibold" style={{ color: "#b91c1c" }}><LeadIcon e="⚠" />{fillErr}</div>}
          </FocusDialog>
        </div>
        );
}

export function StartProdModal({ startProd, setStartProd, startSel, toggleStartSel, startErr, setStartErr, rackMachinesFor, pendingForMachine, confirmStartProd, onRemoveRackMachine, setRemoveRackConfirm, canDo }) {
  return (
        <div className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4"
             style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
             onClick={(e) => e.target === e.currentTarget && setStartProd(null)}>
          <FocusDialog aria-label="Start production" className="w-full max-w-md rounded-2xl p-6 space-y-4"
               style={{ background: "var(--surface-elevated)", border: "1px solid rgba(34,197,94,0.4)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)" }}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg" style={{ background: "rgba(34,197,94,0.15)" }}>▶</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-black text-slate-900">Start Production</div>
                <div className="text-[10px] text-slate-500 mt-0.5 truncate">{startProd.key} — {startProd.label}</div>
              </div>
              <button onClick={() => setStartProd(null)} className="text-slate-500 hover:text-slate-900 transition-colors text-lg leading-none">✕</button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl text-center" style={{ background: "rgba(34,197,94,0.06)", border: "1px solid rgba(34,197,94,0.22)" }}>
                <div className="text-[9px] font-bold text-emerald-400 uppercase tracking-wide">Available on Rack</div>
                <div className="text-2xl font-black text-emerald-400 mt-1">{startProd.ready}</div>
              </div>
              <div className="p-3 rounded-xl text-center" style={{ background: "rgba(17,24,39,0.03)", border: "1px solid rgba(17,24,39,0.10)" }}>
                <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wide">Rack Capacity</div>
                <div className="text-2xl font-black text-slate-500 mt-1">{startProd.configured ? startProd.capacity : "—"}</div>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1.5">Select Machine(s) to Start</label>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {rackMachinesFor(startProd.key).map((m) => {
                  const sel = startSel.has(m.id);
                  const stillPending = pendingForMachine(m);
                  return (
                    <div key={m.id}
                         className="w-full rounded-lg text-left transition-all"
                         style={{ background: sel ? "rgba(34,197,94,0.1)" : "rgba(17,24,39,0.03)", border: `1px solid ${sel ? "rgba(34,197,94,0.45)" : stillPending.length ? "rgba(217,119,6,0.35)" : "rgba(17,24,39,0.10)"}` }}>
                    <div className="w-full flex items-center gap-3 px-3 py-2.5">
                      <button onClick={() => { toggleStartSel(m.id); setStartErr(""); }}
                              disabled={!!holdBlockMsg(m)} data-hold-blocked={holdBlockMsg(m) ? "start" : undefined} title={holdBlockMsg(m) || undefined}
                              className="flex items-center gap-3 flex-1 min-w-0 text-left disabled:opacity-50 disabled:cursor-not-allowed">
                        <span className="w-4 h-4 rounded flex items-center justify-center flex-shrink-0 text-[10px] font-black"
                              style={{ background: sel ? "#16a34a" : "transparent", border: `1.5px solid ${sel ? "#16a34a" : "rgba(17,24,39,0.22)"}`, color: "var(--text)" }}>
                          {sel ? "✓" : ""}
                        </span>
                        <span className="text-[12px] font-mono font-bold text-slate-900 flex-1 truncate">{m.serialNo || "(no serial)"}</span>
                        {stillPending.length > 0 && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded flex-shrink-0"
                                style={{ background: "rgba(217,119,6,0.14)", color: "#b45309", border: "1px solid rgba(217,119,6,0.3)" }}>
                            <LeadIcon e="⚠" />{stillPending.length} pending
                          </span>
                        )}
                        {holdBlockMsg(m) && <span className="text-[9px] font-black flex-shrink-0" style={{ color: "#dc2626" }}>{holdBlockMsg(m)}</span>}
                        <span className="text-[9px] text-slate-500 flex-shrink-0">Issued {m.createdDate}</span>
                      </button>
                      {/* Feature 3: remove from rack — stock is reversed via the
                          engine and audit is logged. Only shown when prop is
                          provided. */}
                      {onRemoveRackMachine && canDo("outward","delete") && (
                        <button
                          onClick={(e) => { e.stopPropagation(); setRemoveRackConfirm({ machineId: m.id, serialNo: m.serialNo, bomKey: m.bomKey }); }}
                          disabled={!!holdBlockMsg(m)} data-hold-blocked={holdBlockMsg(m) ? "remove" : undefined} title={holdBlockMsg(m) || "Remove from rack (restore materials to stock)"}
                          className="disabled:opacity-50 disabled:cursor-not-allowed w-6 h-6 rounded flex items-center justify-center text-[10px] font-black text-red-600 hover:text-red-800 hover:bg-red-500/20 transition-all flex-shrink-0"
                          style={{ border: "1px solid rgba(239,68,68,0.25)" }}>
                          🗑
                        </button>
                      )}
                    </div>

                    {/* Which components this rack machine is still waiting for.
                        The store needs this before production starts on it. */}
                    {stillPending.length > 0 && (
                      <div className="px-3 pb-2.5 pt-0.5" style={{ borderTop: "1px dashed rgba(217,119,6,0.3)" }}>
                        <div className="text-[9px] font-black uppercase tracking-wide mt-1.5 mb-1" style={{ color: "#b45309" }}>
                          These items are still to be collected
                        </div>
                        {stillPending.map((p, i) => (
                          <div key={`${p.code}-${i}`} className="flex items-center justify-between gap-2 py-0.5">
                            <span className="text-[10px] text-slate-700 truncate">{p.item || p.name || p.code}</span>
                            <span className="text-[10px] font-bold flex-shrink-0" style={{ color: "#b45309", fontVariantNumeric: "tabular-nums" }}>
                              {p.pendingQty} {p.unit || ""}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    </div>
                  );
                })}
              </div>
              <div className="text-[10px] text-slate-500 mt-1.5">
                {startSel.size} selected · will move from rack → Assembly stage.
              </div>
              {startErr && <div className="text-[10px] text-red-600 mt-1">{startErr}</div>}
            </div>

            <div className="flex gap-2">
              <button onClick={() => setStartProd(null)}
                className="mt-cancel flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition-all"
                style={{ background: "rgba(17,24,39,0.04)", border: "1px solid var(--border-rim)" }}>
                Cancel
              </button>
              <button onClick={confirmStartProd}
                className="flex-1 py-2.5 rounded-xl text-xs font-black text-slate-900 transition-all"
                style={{ background: "#15803d", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
                ▶ Start Production
              </button>
            </div>
          </FocusDialog>
        </div>
  );
}
