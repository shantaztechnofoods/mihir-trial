// 2026-12-17 (feat/self-healing-errors) — owner 16:29: "if an error happens it fixes
// itself". useRealtimeTables.js already refetches every subscribed table once when
// the tab becomes visible or the browser comes back online (debounced: the two
// events together cost ONE round of fetches). Pure helpers for that, plus the one
// missing piece: after the tab slept for more than WAKE_AFTER_HIDDEN_MS (or the
// network came back), make sure the realtime socket is connected again. supabase-js
// connect() is a no-op when the socket is already up or connecting, and the
// existing channel rejoins itself on the new socket, so no subscription is doubled.

export const CATCH_UP_DELAY_MS = 400;
export const WAKE_AFTER_HIDDEN_MS = 2 * 60 * 1000;

/** One debounced catch-up: many triggers inside `delayMs` run `run(why)` once. */
export function makeCatchUp(run, { delayMs = CATCH_UP_DELAY_MS, setT = setTimeout, clearT = clearTimeout } = {}) {
  let timer = null;
  let whys = [];
  return {
    trigger(why) {
      whys.push(String(why || ""));
      if (timer) clearT(timer);
      timer = setT(() => {
        timer = null;
        const all = whys; whys = [];
        run(all[all.length - 1], all);
      }, delayMs);
    },
    cancel() { if (timer) clearT(timer); timer = null; whys = []; },
    get pending() { return !!timer; },
  };
}

/** Tracks how long the tab was hidden. `wake()` returns the hidden time in ms (0 if it was not hidden). */
export function makeHiddenClock(now = () => Date.now()) {
  let hiddenSince = null;
  return {
    hide() { if (hiddenSince === null) hiddenSince = now(); },
    wake() { const ms = hiddenSince !== null ? Math.max(0, now() - hiddenSince) : 0; hiddenSince = null; return ms; },
  };
}

/** Pure: should waking (visible after `hiddenMs`, or "online") check the realtime socket? */
export function shouldReconnect(why, hiddenMs = 0, thresholdMs = WAKE_AFTER_HIDDEN_MS) {
  return why === "online" || hiddenMs > thresholdMs;
}

/** Reconnect the realtime socket if it dropped. Returns true when it had to reconnect. Never throws. */
export function ensureRealtimeConnected(client) {
  try {
    const rt = client && client.realtime;
    if (!rt || typeof rt.isConnected !== "function" || typeof rt.connect !== "function") return false;
    if (rt.isConnected()) return false;
    rt.connect();
    return true;
  } catch { return false; }
}

/** At most one realtime_reconnect Sentry EVENT per tab per this window; the rest are breadcrumbs only. */
export const RECONNECT_EVENT_EVERY_MS = 10 * 60 * 1000;
/** Pure: may this reconnect be sent as a Sentry event (vs a breadcrumb)? */
export function reconnectWantsEvent(lastEventAt, now = Date.now(), everyMs = RECONNECT_EVENT_EVERY_MS) {
  return !lastEventAt || now - lastEventAt >= everyMs || now < lastEventAt;
}
