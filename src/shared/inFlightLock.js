// SHANTAZ ERP — synchronous "one submit at a time" lock (2026-12-07, stress run E: F2 F3 F4).
//
// Why: the submit buttons were guarded only by React state (`submitting`,
// `manualBusy`, `issuing`). State is read from the render the click handler was
// created in, so several clicks dispatched in ONE browser task (a script, an
// assistive tool, a stuck touch screen firing a burst) all saw `false` and all
// ran: 5× "Submit Inward" booked the stock 5 times, 3× "Issue Stock" logged
// 15 Kg out of 5, 3× "Direct Production" made 3 machines with one serial.
//
// The lock is a plain object held in a ref, so the second click sees it at once.
// It is released only AFTER React has rendered the result of the first submit
// (the effect in useInFlightLock), so the next submit validates against the new
// stock, not the stock from before the first one. A fallback timer releases it
// if no render follows (nothing changed on screen), so the button can never
// stay dead. Human double-taps and the success path behave exactly as before.

import { useEffect, useRef } from "react";

export const IN_FLIGHT_FALLBACK_MS = 1500;

export function createInFlightLock({ fallbackMs = IN_FLIGHT_FALLBACK_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let held = false;
  let releasing = false;
  let timer = null;
  const lock = {
    get held() { return held; },
    // true = this caller now owns the lock; false = a submit is already running.
    tryAcquire() {
      if (held) return false;
      held = true; releasing = false;
      return true;
    },
    release() {
      held = false; releasing = false;
      if (timer != null) { clearTimer(timer); timer = null; }
    },
    // Call when the submit has finished (success or not). The lock opens on the
    // next render (onRender) or after the fallback timer, whichever is first.
    releaseAfterRender() {
      if (!held) return;
      releasing = true;
      if (timer != null) clearTimer(timer);
      timer = setTimer(() => { timer = null; lock.release(); }, fallbackMs);
    },
    onRender() { if (releasing) lock.release(); },
  };
  return lock;
}

// One lock per component instance; released after the commit that follows
// releaseAfterRender(). The effect has no dependency list on purpose: it runs
// after every commit and is a no-op unless a release is waiting.
export function useInFlightLock() {
  const ref = useRef(null);
  if (!ref.current) ref.current = createInFlightLock();
  useEffect(() => { ref.current.onRender(); });
  useEffect(() => () => { ref.current.release(); }, []);
  return ref.current;
}
