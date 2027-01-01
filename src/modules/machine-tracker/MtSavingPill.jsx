// 2027-01-01 (owner 16:08 IST) — fast buttons: the small "Saving…" pill shown while an Accept or a
// Finish & Transfer is still saving in the background (the sheet already closed on Confirm).
// Display only. Words carry the meaning (no motion needed); aria-live announces it politely.
import React, { useSyncExternalStore } from "react";
import { mtSaving } from "./fastCore.js";

export function MtSavingPill() {
  const list = useSyncExternalStore(mtSaving.subscribe, mtSaving.list, mtSaving.list);
  if (!list.length) return null;
  const text = list.length === 1 ? list[0] : `Saving ${list.length} machines…`;
  return (
    <div data-mt-saving={list.length} role="status" aria-live="polite"
         className="fixed left-1/2 -translate-x-1/2 z-[60] pointer-events-none rounded-full px-3 py-1.5 text-[12px] font-bold text-white shadow-md"
         style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 76px)", background: "#1e3a8a", maxWidth: "90vw", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
      {text}
    </div>
  );
}
