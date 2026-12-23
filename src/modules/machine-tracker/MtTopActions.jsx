// 2026-12-18 (owner 11:04) — one row of icon + label buttons under the primary
// next step in the staff "Your machines" top card. Which buttons show comes
// from topActionsFor (mtTopActions.js), with the same gates as the full card;
// each tap calls the full card's own opener (ctx.run[key]) — same sheet, same
// handler. No "More" menu: every action stays visible and wraps on a phone.
// Styles: the existing .mtx-sec-row / .mtx-sec (world-ui.css: 44px, 14px, 2 per row under 640px) —
// no new CSS, so the Machine Tracker CSS chunk stays inside its size budget.
import React from "react";
import { ArrowRight, ClipboardList, AlertTriangle, ListChecks, FileCheck, CirclePause } from "lucide-react";
import { topActionsFor } from "./mtTopActions.js";

const ICON = { finish: ArrowRight, checklist: ClipboardList, issue: AlertTriangle, jobs: ListChecks, cert: FileCheck, hold: CirclePause };

export function MtTopActions({ m, step, toAccept, ctx }) {
  const acts = topActionsFor({ m, step, toAccept, ctx });
  if (!acts.length) return null;
  return (
    <div className="mtx-sec-row mtx-top-acts" data-top-acts={m.id}>
      {acts.map((a) => {
        const Icon = ICON[a.key];
        return (
          <button key={a.key} type="button" data-needs-net={a.key === "finish" || a.key === "hold" ? "" : undefined}
                  data-top-act={a.key} data-top-mid={m.id}
                  className={`mtx-sec mtx-top-act disabled:opacity-50 disabled:cursor-not-allowed${a.bad ? " mtx-sec-bad" : ""}`}
                  disabled={!!a.blocked} title={a.blocked || undefined} data-hold-blocked={a.blocked && a.key !== "finish" ? a.key : undefined} data-ready-blocked={a.blocked && a.key === "finish" ? "1" : undefined}
                  onClick={() => { const fn = ctx.run && ctx.run[a.key]; if (fn) fn(m); }}>
            <Icon size={16} strokeWidth={2.2} aria-hidden="true" /><span>{a.label}</span>
          </button>
        );
      })}
    </div>
  );
}
