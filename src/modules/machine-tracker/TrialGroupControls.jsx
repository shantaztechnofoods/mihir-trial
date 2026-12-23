// src/modules/machine-tracker/TrialGroupControls.jsx — 2026-12-14 (owner 13:48 / 13:54 / 13:57 IST):
// on a machine accepted in Trial: "Join machine" (picker of the other machines waiting in Trial,
// the one whose serial ending matches suggested first), "Unjoin" while still in Trial, and the
// "Joined with <serial>" line on every card of the group. Rendered from MachinePage (one line of
// wiring per card); the writes are handleJoinTrialGroup / handleLeaveTrialGroup (trialGroupHandlers.js).
import React, { useState } from "react";
import { createPortal } from "react-dom";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { toast } from "../../shared/ui/toast.js";
import { inTrialAccepted, trialGroupPartners, trialJoinCandidates, canJoinTrialGroup, canLeaveTrialGroup, canLeavePartlySentTrialGroup, machineShortLabel, trialGroupUnscoped, TRIAL_GROUP_MAX } from "./trialGroupRules.js";
import { failText } from "./failText.js";
import { canLeaveMachineGroup, isPairedMachine, machineJoinLabel } from "./machineJoinRules.js"; import { canShowJoinMachine, machineJoinCandidates } from "./machineJoinView.js";   // 2026-12-21 (owner 12-18 19:08 / 12-21 11:38): paired BOMs + join any Active Build
import { serialEndingMatch, SERIAL_MATCH_MIN } from "./trialGroupRules.js";
import { bomJoinPartnerKey } from "../../utils/bomJoinPair.js";
import { jumpToMachineCard } from "./joinedJump.js"; import { useGroupMembers } from "./groupMembersCache.js";   // 2026-12-21 13:36 (owner): tap "Joined with:" → the partner card
import { joinedWhere } from "./machineJoinView.js";

const CHIP = "text-[12px] font-bold px-3 min-h-[44px] inline-flex items-center gap-1 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed";   // 2026-12-21: 12px text, 44px tap target
const LINK = { background: "rgba(79,70,229,0.08)", border: "1px solid rgba(79,70,229,0.35)", color: "#4338ca" };

/** "Joined with: TM15 · THEPLA MAKING MACHINE (SZTM6000625) — now in Electrical" — one line per partner, on every
 *  machine of a joined group, any stage, every department.
 *  2026-12-21 (owner): model key + model name + serial, not only the serial (paired machines share one serial).
 *  2026-12-21 13:36 (owner): prominent on the card, with the partner's department; a tap scrolls to the partner card
 *  and highlights it (joinedJump.js); ≥ 12 px text, ≥ 44 px tap target, full card width so it fits a phone. */
export function TrialGroupBadge({ machine, machineLog, bomDefs = null }) {
  const log = useGroupMembers(machineLog, machine);   // + members department RLS hides (trial_group_members, migration 115)
  const partners = trialGroupPartners(log, machine);
  if (!machine || !machine.trialGroupId || !partners.length) return null;
  const go = async (x) => {
    const found = await jumpToMachineCard(x.id);
    if (!found) toast.info(`${machineJoinLabel(x, bomDefs)}`, { description: `Not in this list — it is ${joinedWhere(x)}.` });
  };
  return (
    <div data-trial-joined={machine.id} className="flex flex-col gap-1.5 min-w-0 w-full" style={{ flexBasis: "100%", gridColumn: "1 / -1" }}
         title="Joined — one Trial Certificate covers these machines and they go to Ready together">
      {partners.map((x) => (
        <button key={x.id} type="button" data-trial-joined-partner={x.id} onClick={() => go(x)}
                className="w-full text-left rounded-xl border px-3 py-2 flex items-center gap-2 min-w-0 hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
                style={{ ...LINK, minHeight: 44, borderWidth: 1.5 }}
                aria-label={`Joined with: ${machineJoinLabel(x, bomDefs)}, now ${joinedWhere(x)}. Show that machine.`}>
          <span aria-hidden="true" className="text-[16px] shrink-0">🔗</span>
          <span className="min-w-0 flex-1 text-[12px] leading-snug" style={{ overflowWrap: "anywhere" }}>
            <span className="font-black">Joined with: </span><span className="font-bold">{machineJoinLabel(x, bomDefs)}</span>
            <span className="font-semibold text-slate-600" data-trial-joined-where={x.id}> — now {joinedWhere(x)}</span>
          </span>
          <span aria-hidden="true" className="shrink-0 text-[12px] font-black">Show ›</span>
        </button>
      ))}
    </div>
  );
}

/** A paired-BOM machine whose partner machine (same serial) is not issued yet: it joins by itself. */
export function PairedJoinHint({ machine, bomDefs }) {
  const pk = bomJoinPartnerKey(bomDefs, machine && machine.bomKey);
  if (!machine || machine.trialGroupId || !pk) return null;
  return (
    <span data-paired-join-pending={machine.id} className="inline-flex items-center gap-1 text-[12px] font-bold px-2.5 py-1.5 rounded-lg border" style={LINK}
          title={`BOM ${machine.bomKey} always joins with BOM ${pk}: the ${pk} machine with serial ${machine.serialNo || "-"} is joined automatically`}>
      <span aria-hidden="true">🔗</span>Joins {pk} automatically
    </span>
  );
}

// 2026-12-23 (owner 11:26, MT audit M8): "Unjoin …? — Keep joined / Unjoin", the in-page confirm used across Machine
// Tracker (Send from rack, Take back): portal + FocusDialog, backdrop tap / Keep joined closes, nothing is saved until Unjoin.
function UnjoinAsk({ ask, busy, onNo, onYes }) {
  return createPortal(
    <div className="modal-backdrop fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3 sm:p-4" data-unjoin-ask
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)", zIndex: 80 }}
         onClick={(e) => e.target === e.currentTarget && !busy && onNo()}>
      <FocusDialog role="dialog" aria-modal="true" aria-label="Confirm unjoin" onKeyDown={(e) => { if (e.key === "Escape" && !busy) { e.stopPropagation(); onNo(); } }} className="w-full max-w-md rounded-2xl p-5"
                   style={{ background: "var(--surface-raised)", border: "1px solid rgba(148,163,184,0.6)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
        <h3 className="text-[17px] font-black" style={{ color: "var(--text-strong)", overflowWrap: "anywhere" }}>Unjoin {ask.name}{ask.partners ? ` from ${ask.partners}` : ""}?</h3>
        <p className="text-[15px] font-semibold mt-1" style={{ color: "var(--text-strong)" }}>Are you sure?</p>
        <p className="text-[13px] mt-1" style={{ color: "var(--text-dim)" }}>Each machine will then need its own Trial Certificate.</p>
        <div className="flex gap-2 mt-4">
          <button type="button" data-unjoin-no onClick={onNo} disabled={busy}
                  className="flex-1 min-h-[48px] rounded-xl text-[15px] font-bold border transition-all active:scale-[0.97] disabled:opacity-40"
                  style={{ borderColor: "rgba(17,24,39,0.15)", color: "#334155" }}>Keep joined</button>
          <button type="button" data-needs-net data-unjoin-yes onClick={onYes} disabled={busy}
                  className="flex-[2] min-h-[48px] rounded-xl text-[15px] font-black text-white transition-all active:scale-[0.97] disabled:opacity-80"
                  style={{ background: "#475569" }}>{busy ? "⏳ Please wait…" : "Unjoin"}</button>
        </div>
      </FocusDialog>
    </div>,
    document.body,
  );
}

function JoinSheet({ machine, machineLog, onClose, onPick, busy, anyDept = false, bomDefs = null }) {
  const rows = anyDept ? machineJoinCandidates(machineLog, machine, bomDefs, { endingMatch: serialEndingMatch, suggestMin: SERIAL_MATCH_MIN }) : trialJoinCandidates(machineLog, machine);
  return createPortal(
    <div data-trial-join-sheet className="modal-backdrop fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
         onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <FocusDialog aria-labelledby="mt-trial-join-title" className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 max-h-[85vh] overflow-y-auto"
                   style={{ background: "var(--surface-raised, #fff)", border: "1px solid rgba(79,70,229,0.3)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose}
                className="absolute top-3 right-3 w-11 h-11 rounded-xl text-slate-500 hover:bg-slate-100 text-lg font-black">×</button>
        <h3 id="mt-trial-join-title" className="text-base font-black text-slate-800 mb-1 pr-12">{anyDept ? "Join machine" : "Join machine for one trial"}</h3>
        <p className="text-[12px] text-slate-500 mb-3">
          {machine.bomKey}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} · One Trial Certificate will cover the joined machines, and they go to Ready together.
        </p>
        {rows.length === 0 ? (
          <p data-trial-join-empty className="text-[12px] text-slate-600 rounded-xl p-3" style={{ background: "rgba(148,163,184,0.12)" }}>
            {anyDept ? "No other machine in Active Builds can be joined right now. Machines of a paired BOM and machines already joined are not listed."
                     : "No other machine is waiting in Trial right now. Accept the other machine into Trial first, then join it here."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map(({ machine: x, suggested, dept }) => (
              <li key={x.id}>
                <button type="button" data-trial-join-pick={x.id} disabled={busy} onClick={() => onPick(x)}
                        className="w-full min-h-[48px] text-left rounded-xl border px-3 py-2.5 flex items-center gap-3 hover:bg-indigo-50 disabled:opacity-50"
                        style={{ borderColor: suggested ? "rgba(79,70,229,0.55)" : "rgba(148,163,184,0.45)" }}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-black text-slate-800 truncate">{x.serialNo || `#${x.id}`}</span>
                    <span className={`block ${anyDept ? "text-[12px]" : "text-[11px]"} text-slate-500 truncate`}>{x.bomKey}{x.bomLabel ? ` · ${x.bomLabel}` : ""}{x.trialGroupId ? " · already joined" : ""}</span>
                    {anyDept && dept && <span data-trial-join-dept={dept} className="block text-[12px] font-bold text-slate-600 truncate">{dept}{x.pendingHandoverId ? " · being handed over" : ""}</span>}
                  </span>
                  {suggested && <span data-trial-join-suggested className="text-[10px] font-black px-2 py-1 rounded-lg shrink-0" style={LINK}>Suggested · serial matches</span>}
                  <span className="text-[12px] font-black text-indigo-700 shrink-0">Join</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {anyDept ? (
          <p className="text-[12px] text-slate-500 mt-3">Up to {TRIAL_GROUP_MAX} machines can be joined, from any department. Joined machines go to Ready together: Trial can finish only when every joined machine is accepted in Trial. Unjoin is possible until they are sent to Ready.</p>
        ) : (
          <p className="text-[11px] text-slate-400 mt-3">Up to {TRIAL_GROUP_MAX} machines can be joined. Unjoin is possible while they are still in Trial.</p>
        )}
      </FocusDialog>
    </div>,
    document.body
  );
}

/**
 * Card controls. api = { onJoin, onLeave, currentUser, canDo } from App (null: render nothing but the badge).
 */
export function TrialGroupControls({ machine, machineLog, api }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);   // 2026-12-23 (MT audit M8): { name, partners } while "Unjoin …?" is open
  if (!machine) return null;
  const bomDefs = (api && api.bomDefs) || null;
  const anyDept = !!(api && api.onJoinAny);   // 2026-12-21: join any Active Build of an unpaired BOM (migration 115)
  const paired = anyDept && isPairedMachine(bomDefs, machine);   // paired BOM: joined automatically, no Join / Unjoin
  const badge = <><TrialGroupBadge machine={machine} machineLog={machineLog} bomDefs={bomDefs} />{anyDept && <PairedJoinHint machine={machine} bomDefs={bomDefs} />}</>;
  if (!api || !api.onJoin) return badge;
  if (paired) return badge;
  const allowed = canJoinTrialGroup({ currentUser: api.currentUser, canDo: api.canDo, myDepartments: (api.currentUser && api.currentUser.departments) || [], unscoped: trialGroupUnscoped(api.canDo) });
  if (!allowed || machine.holdActive) return badge;
  if (!anyDept && !inTrialAccepted(machine)) return badge;
  const groupSize = machine.trialGroupId ? 1 + trialGroupPartners(machineLog, machine).length : 1;
  const canMore = anyDept ? canShowJoinMachine(machineLog, machine, bomDefs) : groupSize < TRIAL_GROUP_MAX;
  const leaveOk = canLeaveTrialGroup(machineLog, machine) || canLeavePartlySentTrialGroup(machineLog, machine, api.currentUser)   // 2026-12-15: Admin unjoins a half-sent group
    || (anyDept && canLeaveMachineGroup(machineLog, machine, bomDefs));   // 2026-12-21: a group not all in Trial, nothing sent to Ready yet
  const onJoin = anyDept ? api.onJoinAny : api.onJoin;
  const onLeave = anyDept && api.onLeaveAny ? api.onLeaveAny : api.onLeave;

  const pick = async (partner) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await onJoin({ machineId: machine.id, partnerId: partner.id });
      if (!r || r.success === false) { toast.error("Could not join", { description: failText(r) }); return; }
      setOpen(false);
      toast.success("Machines joined", { description: anyDept ? `${machineJoinLabel(machine, bomDefs)} + ${machineJoinLabel(partner, bomDefs)} · one Trial Certificate, Ready together` : `${machineShortLabel(machine)} + ${machineShortLabel(partner)} · one Trial Certificate covers both` });
    } finally { setBusy(false); }
  };
  // 2026-12-23 (owner 11:26, MT audit M8): the Unjoin question is asked inside the page (UnjoinAsk), never window.confirm.
  const lbl = anyDept ? (x) => machineJoinLabel(x, bomDefs) : machineShortLabel;   // 2026-12-21: names, not only the serial
  const askLeave = () => { if (!busy) setAsk({ name: lbl(machine), partners: trialGroupPartners(machineLog, machine).map(lbl).join(", ") }); };
  const leave = async () => {
    if (busy) return;
    setAsk(null);
    setBusy(true);
    try {
      const r = await onLeave({ machineId: machine.id });
      if (!r || r.success === false) { toast.error("Could not unjoin", { description: failText(r) }); return; }
      toast.success("Machine unjoined", { description: `${machineShortLabel(machine)} now needs its own Trial Certificate` });
    } finally { setBusy(false); }
  };

  return (
    <>
      {badge}
      {canMore && (
        <button type="button" data-needs-net data-trial-join={machine.id} disabled={busy} onClick={() => setOpen(true)} className={CHIP} style={{ ...LINK, minHeight: 44 }}
                title={anyDept ? "Join another Active Builds machine — one Trial Certificate, Ready together" : "Join another machine waiting in Trial — one Trial Certificate for both"}>
          🔗 Join machine
        </button>
      )}
      {machine.trialGroupId && leaveOk && (
        <button type="button" data-needs-net data-trial-unjoin={machine.id} disabled={busy} onClick={askLeave} className={CHIP}
                style={{ background: "rgba(148,163,184,0.10)", border: "1px solid rgba(148,163,184,0.45)", color: "#475569", minHeight: 44 }}
                title="Remove this machine from the joined trial">
          Unjoin
        </button>
      )}
      {open && <JoinSheet machine={machine} machineLog={machineLog} busy={busy} onClose={() => setOpen(false)} onPick={pick} anyDept={anyDept} bomDefs={bomDefs} />}
      {ask && <UnjoinAsk ask={ask} busy={busy} onNo={() => setAsk(null)} onYes={leave} />}
    </>
  );
}
