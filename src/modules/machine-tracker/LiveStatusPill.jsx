// src/modules/machine-tracker/LiveStatusPill.jsx — calm connection pill in the Machine Tracker header
// and the phone pull-to-refresh indicator (owner 2026-12-17 16:26, MT premium item 1). Display only.
import React, { useEffect, useRef, useState } from "react";
import { useLiveStatus, liveStatusView, liveSim, requestRefresh } from "../../realtime/liveStatus.js";
import { useOnline } from "../../shared/components/OfflineBanner.jsx";
import { isSupabaseEnabled } from "../../config/env.js";
import "./mtPremiumLive.css";

export function LiveStatusPill() {
  const status = useLiveStatus();
  const online = useOnline();
  const sim = liveSim();
  const v = liveStatusView({ supabase: sim ? true : isSupabaseEnabled(), status: sim ? sim.status : status, online });
  return (
    <span className="mtl-pill-row">
      <span className="mtl-pill" data-mt-live={v.key} data-tone={v.tone} role="status" aria-live="polite" title={v.title}>
        <span className="mtl-pill-dot" aria-hidden="true" />
        <span className="mtl-pill-text">{v.text}</span>
      </span>
    </span>
  );
}

// ── Pull to refresh (phones only, < 768 px) ──────────────────────────────
// Touch listeners are passive and never cancel the touch, so native scroll always wins: the
// pull only starts when the page is already at the very top and the finger moves DOWN more than
// sideways. Releasing past PULL_AT runs requestRefresh() exactly once (a busy flag blocks a second
// one until the spinner is gone). The indicator is absolutely positioned and narrower than the
// screen, so it can never cause sideways scroll.
export const PULL_AT = 72;          // px of finger travel that arms a refresh
const PULL_MAX = 110;
const PHONE_MAX = 767;
const SPIN_MS = 900;

export function usePullToRefresh(scrollRef) {
  const [pull, setPull] = useState(0);        // px shown
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);      // refreshes run (data-ptr-count, e2e)
  const st = useRef({ y0: null, x0: 0, active: false, busy: false, d: 0 });
  useEffect(() => {
    const el = scrollRef && scrollRef.current;
    if (!el || typeof window === "undefined") return undefined;
    const phone = () => window.innerWidth <= PHONE_MAX;
    const onStart = (e) => {
      const s = st.current;
      if (s.busy || !phone() || !e.touches || e.touches.length !== 1 || el.scrollTop > 0) { s.y0 = null; return; }
      s.y0 = e.touches[0].clientY; s.x0 = e.touches[0].clientX; s.active = false; s.d = 0;
    };
    const onMove = (e) => {
      const s = st.current;
      if (s.y0 == null || !e.touches || !e.touches.length) return;
      const dy = e.touches[0].clientY - s.y0; const dx = e.touches[0].clientX - s.x0;
      if (!s.active) {
        if (el.scrollTop > 0 || dy <= 8 || Math.abs(dx) > dy) { if (dy < -4 || Math.abs(dx) > 12) s.y0 = null; return; }
        s.active = true;
      }
      s.d = Math.max(0, Math.min(PULL_MAX, dy * 0.55));
      setPull(s.d);
    };
    const onEnd = () => {
      const s = st.current;
      const fire = s.active && s.d >= PULL_AT * 0.55 && !s.busy;
      s.y0 = null; s.active = false; s.d = 0;
      if (!fire) { setPull(0); return; }
      s.busy = true; setBusy(true); setPull(PULL_AT * 0.55);
      requestRefresh("pull");
      setCount((c) => c + 1);
      setTimeout(() => { s.busy = false; setBusy(false); setPull(0); }, SPIN_MS);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart); el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd); el.removeEventListener("touchcancel", onEnd);
    };
  }, [scrollRef]);
  return { pull, busy, count };
}

export function PullToRefreshIndicator({ pull, busy, count }) {
  const armed = busy || pull >= PULL_AT * 0.55;
  const shown = busy || pull > 0;
  return (
    <div className="mtl-ptr" data-mt-ptr data-ptr-count={count} data-ptr-state={busy ? "refreshing" : armed ? "armed" : shown ? "pulling" : "idle"}
         aria-hidden={shown ? undefined : "true"} role={busy ? "status" : undefined}
         style={{ "--ptr-y": `${Math.round(pull)}px`, opacity: shown ? 1 : 0 }}>
      <span className="mtl-ptr-chip">
        <span className={`mtl-ptr-spin${busy ? " is-busy" : ""}`} style={{ "--ptr-turn": `${Math.round(pull * 4)}deg` }} aria-hidden="true" />
        <span className="mtl-ptr-text">{busy ? "Refreshing…" : armed ? "Release to refresh" : "Pull to refresh"}</span>
      </span>
    </div>
  );
}

// One-line mount for the page: the hook + its indicator.
export function PullToRefresh({ scrollRef }) {
  const { pull, busy, count } = usePullToRefresh(scrollRef);
  return <PullToRefreshIndicator pull={pull} busy={busy} count={count} />;
}
