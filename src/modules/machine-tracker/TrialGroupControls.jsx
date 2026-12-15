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

const CHIP = "text-[10px] font-bold px-2.5 py-1.5 rounded-lg border transition-all disabled:opacity-50 disabled:cursor-not-allowed";
const LINK = { background: "rgba(79,70,229,0.08)", border: "1px solid rgba(79,70,229,0.35)", color: "#4338ca" };

/** "Joined with SZKR101126159" — shown on every machine of a Trial group, any stage. */
export function TrialGroupBadge({ machine, machineLog }) {
  const partners = trialGroupPartners(machineLog, machine);
  if (!machine || !machine.trialGroupId || !partners.length) return null;
  return (
    <span data-trial-joined={machine.id} className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-1.5 rounded-lg border" style={LINK}
          title="Joined for one trial — one Trial Certificate covers these machines">
      <span aria-hidden="true">🔗</span>Joined with {partners.map(machineShortLabel).join(", ")}
    </span>
  );
}

function JoinSheet({ machine, machineLog, onClose, onPick, busy }) {
  const rows = trialJoinCandidates(machineLog, machine);
  return createPortal(
    <div data-trial-join-sheet className="modal-backdrop fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(10px)" }}
         onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <FocusDialog aria-labelledby="mt-trial-join-title" className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 max-h-[85vh] overflow-y-auto"
                   style={{ background: "var(--surface-raised, #fff)", border: "1px solid rgba(79,70,229,0.3)", boxShadow: "0 24px 70px rgba(17,24,39,0.2)", paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose}
                className="absolute top-3 right-3 w-11 h-11 rounded-xl text-slate-500 hover:bg-slate-100 text-lg font-black">×</button>
        <h3 id="mt-trial-join-title" className="text-base font-black text-slate-800 mb-1 pr-12">Join machine for one trial</h3>
        <p className="text-[12px] text-slate-500 mb-3">
          {machine.bomKey}{machine.serialNo ? ` · S/N ${machine.serialNo}` : ""} · One Trial Certificate will cover the joined machines, and they go to Ready together.
        </p>
        {rows.length === 0 ? (
          <p data-trial-join-empty className="text-[12px] text-slate-600 rounded-xl p-3" style={{ background: "rgba(148,163,184,0.12)" }}>
            No other machine is waiting in Trial right now. Accept the other machine into Trial first, then join it here.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map(({ machine: x, suggested }) => (
              <li key={x.id}>
                <button type="button" data-trial-join-pick={x.id} disabled={busy} onClick={() => onPick(x)}
                        className="w-full min-h-[48px] text-left rounded-xl border px-3 py-2.5 flex items-center gap-3 hover:bg-indigo-50 disabled:opacity-50"
                        style={{ borderColor: suggested ? "rgba(79,70,229,0.55)" : "rgba(148,163,184,0.45)" }}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-black text-slate-800 truncate">{x.serialNo || `#${x.id}`}</span>
                    <span className="block text-[11px] text-slate-500 truncate">{x.bomKey}{x.bomLabel ? ` · ${x.bomLabel}` : ""}{x.trialGroupId ? " · already joined" : ""}</span>
                  </span>
                  {suggested && <span data-trial-join-suggested className="text-[10px] font-black px-2 py-1 rounded-lg shrink-0" style={LINK}>Suggested · serial matches</span>}
                  <span className="text-[12px] font-black text-indigo-700 shrink-0">Join</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-slate-400 mt-3">Up to {TRIAL_GROUP_MAX} machines can be joined. Unjoin is possible while they are still in Trial.</p>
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
  if (!machine) return null;
  const badge = <TrialGroupBadge machine={machine} machineLog={machineLog} />;
  if (!api || !api.onJoin) return badge;
  const allowed = canJoinTrialGroup({ currentUser: api.currentUser, canDo: api.canDo, myDepartments: (api.currentUser && api.currentUser.departments) || [], unscoped: trialGroupUnscoped(api.canDo) });
  if (!allowed || !inTrialAccepted(machine) || machine.holdActive) return badge;
  const groupSize = machine.trialGroupId ? 1 + trialGroupPartners(machineLog, machine).length : 1;
  const canMore = groupSize < TRIAL_GROUP_MAX;
  const leaveOk = canLeaveTrialGroup(machineLog, machine) || canLeavePartlySentTrialGroup(machineLog, machine, api.currentUser);   // 2026-12-15: Admin unjoins a half-sent group

  const pick = async (partner) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.onJoin({ machineId: machine.id, partnerId: partner.id });
      if (!r || r.success === false) { toast.error("Could not join", { description: (r && r.error) || "Check your internet and try again." }); return; }
      setOpen(false);
      toast.success("Machines joined", { description: `${machineShortLabel(machine)} + ${machineShortLabel(partner)} · one Trial Certificate covers both` });
    } finally { setBusy(false); }
  };
  const leave = async () => {
    if (busy) return;
    const names = trialGroupPartners(machineLog, machine).map(machineShortLabel).join(", ");
    if (typeof window !== "undefined" && window.confirm && !window.confirm(`Unjoin ${machineShortLabel(machine)} from ${names}? Each machine will then need its own Trial Certificate.`)) return;
    setBusy(true);
    try {
      const r = await api.onLeave({ machineId: machine.id });
      if (!r || r.success === false) { toast.error("Could not unjoin", { description: (r && r.error) || "Check your internet and try again." }); return; }
      toast.success("Machine unjoined", { description: `${machineShortLabel(machine)} now needs its own Trial Certificate` });
    } finally { setBusy(false); }
  };

  return (
    <>
      {badge}
      {canMore && (
        <button type="button" data-needs-net data-trial-join={machine.id} disabled={busy} onClick={() => setOpen(true)} className={CHIP} style={LINK}
                title="Join another machine waiting in Trial — one Trial Certificate for both">
          🔗 Join machine
        </button>
      )}
      {machine.trialGroupId && leaveOk && (
        <button type="button" data-needs-net data-trial-unjoin={machine.id} disabled={busy} onClick={leave} className={CHIP}
                style={{ background: "rgba(148,163,184,0.10)", border: "1px solid rgba(148,163,184,0.45)", color: "#475569" }}
                title="Remove this machine from the joined trial">
          Unjoin
        </button>
      )}
      {open && <JoinSheet machine={machine} machineLog={machineLog} busy={busy} onClose={() => setOpen(false)} onPick={pick} />}
    </>
  );
}
