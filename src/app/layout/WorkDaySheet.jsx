// src/app/layout/WorkDaySheet.jsx — small confirm sheet behind the admin bell's
// off-day reminder (2026-12-06). "Make working day" / "Keep holiday".
// Bottom sheet on a phone, a centred card on a laptop. Logic lives in App
// (handleSetWorkingDay) and src/utils/workDays.js.
import React, { useEffect, useRef, useState } from "react";
import { offDayWord } from "../../utils/workDays.js";

export function WorkDaySheet({ reminder, onClose, onMakeWorking, onKeepOff }) {
  const [busy, setBusy] = useState(false);
  const primaryRef = useRef(null);
  useEffect(() => {
    primaryRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!reminder) return null;
  const past = reminder.kind === "past";
  const why = reminder.name ? `Holiday · ${reminder.name}` : reminder.reason === "weekly" ? "Weekly off day" : "Holiday";
  const go = async () => { if (busy) return; setBusy(true); try { await onMakeWorking(); } finally { setBusy(false); } };
  return (
    <div className="fixed inset-0 z-[96] flex items-end sm:items-center justify-center" style={{ background: "rgba(17,24,39,0.45)" }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="wd-title" data-work-day-sheet={reminder.date}
           className="w-full sm:w-[380px] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 rounded-t-2xl sm:rounded-2xl"
           style={{ background: "var(--surface-card, #fff)", boxShadow: "0 24px 64px rgba(17,24,39,0.25)" }}
           onClick={(e) => e.stopPropagation()}>
        <div className="text-[12px] font-semibold" style={{ color: "var(--text-muted, #64748b)" }}>{why}</div>
        <h2 id="wd-title" className="text-[18px] font-bold mt-0.5" style={{ color: "var(--text, #111827)" }}>
          {past ? `Was ${reminder.label} a working day?` : `${reminder.label} is a ${offDayWord(reminder)}`}
        </h2>
        <p className="text-[14px] mt-2 leading-snug" style={{ color: "var(--text-dim, #475569)" }}>
          {past
            ? "Machines were worked on this day. If the factory was open, mark it so the timers count it."
            : "If the factory works this day, make it a working day so the timers count it."}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <button ref={primaryRef} type="button" onClick={go} disabled={busy} data-work-day-yes
                  className="h-12 rounded-xl text-[15px] font-bold text-white disabled:opacity-60" style={{ background: "#2E50D6" }}>
            {busy ? "Saving…" : past ? "Mark as working day" : "Make working day"}
          </button>
          <button type="button" onClick={onKeepOff} disabled={busy} data-work-day-no
                  className="h-11 rounded-xl text-[14px] font-semibold border" style={{ borderColor: "rgba(17,24,39,0.15)", color: "var(--text, #111827)", background: "transparent" }}>
            {offDayWord(reminder) === "holiday" ? "Keep holiday" : "Keep weekly off"}
          </button>
        </div>
      </div>
    </div>
  );
}
