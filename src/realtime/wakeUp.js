// 2026-12-17 (feat/self-healing-errors) — owner 16:29: "if an error happens it fixes
// itself". useRealtimeTables.js already refetches every subscribed table when the tab
// becomes visible or the browser comes back online (PR #705's catch-up scheduler in
// scale.js: 0–5 s jitter, >= 60 s apart). Pure helpers for the one missing piece: after the tab slept for more than WAKE_AFTER_HIDDEN_MS (or the
// network came back), make sure the realtime socket is connected again. supabase-js
// connect() is a no-op when the socket is already up or connecting, and the
// existing channel rejoins itself on the new socket, so no subscription is doubled.

export const WAKE_AFTER_HIDDEN_MS = 2 * 60 * 1000;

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

/** Pure: how to report one wake-up. An EXPECTED rejoin (PR #705's hidden-tab pause left the
 *  channel on purpose — scale.js isExpectedRealtimeRejoin) is a breadcrumb only; another
 *  reconnect is a Sentry event at most once per RECONNECT_EVENT_EVERY_MS; no reconnect = the
 *  routine catch-up, a breadcrumb. */
export function reconnectReport({ reconnected, expected, lastEventAt = 0, now = Date.now() }) {
  const kind = reconnected ? "realtime_reconnect" : "catch_up_refetch";
  const event = !!reconnected && !expected && reconnectWantsEvent(lastEventAt, now);
  return { kind, event, expected: !!expected };
}
