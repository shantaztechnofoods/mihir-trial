// src/modules/bom/OutwardSaveGuard.jsx — 2026-12-07 (guard, audit finding 1).
//
// By the time BOMDrawer hands the issue to onIssue, the machine exists and the
// stock has left the store. The outward_log row written next is the ONLY record
// of which parts went to which machine (Remove From Rack and the reports read
// it). So the drawer waits for that save and, when it fails, stays open with a
// red "Not saved — retry" message until a Retry succeeds. The issue itself is
// never run again from here: Retry re-sends only the outward row.
//
// `track(result)` takes what onIssue returned: a plain { success } answer
// (local mode — closes at once, as before), a promise of one (Supabase mode),
// or nothing (an older caller — closes as before).
import React, { useRef, useState } from "react";

export function outwardSaveFailed(res) {
  return !!res && res.success === false;
}

export function useOutwardSaveGuard(onClose) {
  const [state, setState] = useState(null);   // { error, retry, busy }
  const closedRef = useRef(false);
  const settle = (res, prevRetry = null) => {
    if (!outwardSaveFailed(res)) {
      if (closedRef.current) return;
      closedRef.current = true;
      setState(null);
      onClose();
      return;
    }
    setState({ error: (res && res.error) || "unknown error", retry: (res && res.retry) || prevRetry, busy: false });
  };
  const track = (result) => {
    if (result && typeof result.then === "function") {
      result.then((r) => settle(r), (e) => settle({ success: false, error: (e && e.message) || String(e) }));
    } else settle(result);
  };
  const retry = async () => {
    if (!state || state.busy || typeof state.retry !== "function") return;
    const again = state.retry;
    setState((s) => (s ? { ...s, busy: true } : s));
    let r;
    try { r = await again(); } catch (e) { r = { success: false, error: (e && e.message) || String(e) }; }
    settle(r, again);
  };
  const alert = state ? <OutwardNotSavedAlert error={state.error} busy={state.busy} canRetry={typeof state.retry === "function"} onRetry={retry} onClose={() => settle({ success: true })} /> : null;
  return { track, alert, unsaved: !!state };
}

function OutwardNotSavedAlert({ error, busy, canRetry, onRetry, onClose }) {
  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4" style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)" }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="outward-unsaved-title" data-outward-unsaved
           className="w-full max-w-md rounded-2xl p-5" style={{ background: "var(--surface-card)", border: "2px solid var(--fl-stuck, #B93420)" }}>
        <div id="outward-unsaved-title" className="text-[15px] font-bold" style={{ color: "var(--fl-stuck, #B93420)" }}>Not saved — retry</div>
        <p className="text-[13px] mt-2" style={{ color: "var(--text)" }}>
          The stock has left the store, but the outward record of this issue was not saved. Do not issue this BOM again — tap Retry until it is saved.
        </p>
        <p className="text-[12px] mt-2 break-words" style={{ color: "var(--fl-stuck, #B93420)" }}>{error}</p>
        <div className="flex justify-end gap-2 mt-4">
          {canRetry ? (
            <button type="button" data-outward-retry onClick={onRetry} disabled={busy} autoFocus
                    className="px-4 py-2 rounded-xl text-[13px] font-semibold text-white" style={{ background: "var(--fl-stuck, #B93420)", minHeight: 44 }}>
              {busy ? "Saving…" : "Retry"}
            </button>
          ) : (
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-[13px] font-semibold" style={{ minHeight: 44 }}>
              Close — tell your admin
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
