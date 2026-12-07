// SHANTAZ ERP — phone Back inside a half-filled entry screen (2026-12-07, stress run E: F1).
//
// Before: Back in the New PO wizard or the BOM issue screen left the ERP (the
// previous site, or the browser closed) and the half-filled entry was lost.
// Machine Tracker popups already close on Back (MachinePage, back-closes-popup).
//
// Now, while the screen is open there is one spare history entry. Back pops it:
//   * nothing typed yet → the screen closes, the user stays in the ERP;
//   * something typed  → an in-page "Discard this entry?" box (never
//     window.confirm). "Keep editing" keeps everything; "Discard" closes it.
// While the screen is saving, Back is ignored (the entry is pushed again).
// No trap: a second Back while "Discard this entry?" is showing leaves the screen.
// Phone / touch only: on a desktop (fine pointer, wide screen) the hook does nothing.
//
// The listener runs in the CAPTURE phase and stops the event, so a screen
// opened inside a Machine Tracker popup (Fill Rack → BOM issue) answers Back
// itself and the popup underneath stays open with its own history entry.
import React, { useEffect, useRef, useState } from "react";

export const DISCARD_TITLE = "Discard this entry?";

const isPhoneLike = () => {
  try { return !!(window.matchMedia && window.matchMedia("(max-width: 767px), (pointer: coarse)").matches); } catch { return false; }
};

export function useBackGuard({ active, dirty, busy = false, onLeave }) {
  const [asking, setAsking] = useState(false);
  const state = useRef({ dirty, busy, onLeave, armed: false, asking: false });
  state.current.dirty = dirty; state.current.busy = busy; state.current.onLeave = onLeave; state.current.asking = asking;

  useEffect(() => {
    if (!active || !isPhoneLike()) { setAsking(false); return undefined; }
    const arm = () => {
      try { window.history.pushState({ erpEntryGuard: 1 }, ""); state.current.armed = true; } catch { /* ignore */ }
    };
    arm();
    const onPop = (e) => {
      if (!state.current.armed) return;
      state.current.armed = false;
      try { e.stopImmediatePropagation(); } catch { /* ignore */ }
      const s = state.current;
      if (s.busy) { arm(); return; }
      if (s.dirty && !s.asking) { arm(); s.asking = true; setAsking(true); return; }
      // Second Back while asking (or nothing typed): leave the screen — never a trap.
      if (s.asking) { s.asking = false; setAsking(false); }
      if (s.onLeave) s.onLeave();
    };
    window.addEventListener("popstate", onPop, true);
    return () => {
      window.removeEventListener("popstate", onPop, true);
      // The spare entry stays (like Machine Tracker): the next Back just uses it up.
      state.current.armed = false;
    };
  }, [active]);

  return {
    asking,
    keep: () => setAsking(false),
    discard: () => { setAsking(false); const f = state.current.onLeave; if (f) f(); },
  };
}

export function DiscardEntryConfirm({ guard, what = "entry" }) {
  const keepRef = useRef(null);
  useEffect(() => { if (guard.asking) setTimeout(() => keepRef.current?.focus(), 0); }, [guard.asking]);
  if (!guard.asking) return null;
  return (
    <div className="modal-backdrop fixed inset-0 z-[300] flex items-center justify-center p-4" data-discard-confirm=""
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(8px)" }}
         onClick={(e) => e.target === e.currentTarget && guard.keep()}>
      <div role="alertdialog" aria-modal="true" aria-label={DISCARD_TITLE} className="w-full max-w-sm rounded-2xl p-6 space-y-3"
           style={{ background: "var(--surface-elevated)", border: "1px solid rgba(17,24,39,0.12)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)" }}
           onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); guard.keep(); } }}>
        <div className="text-sm font-black" style={{ color: "var(--text-strong)" }}>{DISCARD_TITLE}</div>
        <div className="text-[12px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
          What you typed in this {what} has not been saved. Discard it and go back?
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button ref={keepRef} type="button" data-discard-keep="" onClick={guard.keep}
                  className="text-xs font-bold px-4 py-2.5 rounded-lg border border-slate-200" style={{ minHeight: 44 }}>
            Keep editing
          </button>
          <button type="button" data-discard-yes="" onClick={guard.discard}
                  className="text-xs font-bold px-4 py-2.5 rounded-lg text-white" style={{ background: "#b91c1c", minHeight: 44 }}>
            Discard
          </button>
        </div>
      </div>
    </div>
  );
}
