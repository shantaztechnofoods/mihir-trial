// 2026-12-17 (owner 16:45 / 18:22, scale to 200 people online) — phase 1, client side only.
// Pure helpers (timers and Math.random injectable) used by useRealtimeTables.js,
// src/supabase/client.js and the local-mode storage sync in src/app/App.jsx.
//
//  1. realtimeReconnectDelay — the realtime socket's reconnect wait, with random
//     jitter, so 200 tablets that lost the socket together do not all knock again
//     in the same second.
//  2. makeCatchUpScheduler — the catch-up refetch (tab visible / back online /
//     channel back): 0–5 s random jitter, never twice within 60 s. A request inside
//     the 60 s gap is not dropped: it runs once when the gap ends (no missed update).
//     `{ immediate: true }` (an explicit user refresh) runs at once.
//  3. makeHiddenTabPauser — a tab hidden for 2 minutes leaves the realtime channel;
//     when it is visible again it rejoins (a new channel) and catches up once.

// ── 1. reconnect jitter ────────────────────────────────────────────────────
// realtime-js default: 1 s, 2 s, 5 s, 10 s, then 10 s forever, identical on every
// device. Same steps (slower tail, ≤ 30 s), each multiplied by 0.5–1.5 at random.
export const RECONNECT_STEPS_MS = Object.freeze([1000, 2000, 5000, 10000, 20000, 30000]);
export const RECONNECT_MAX_MS = 30000;
export function realtimeReconnectDelay(tries, random = Math.random) {
  const n = Math.max(1, Math.floor(Number(tries) || 1));
  const base = RECONNECT_STEPS_MS[Math.min(n, RECONNECT_STEPS_MS.length) - 1];
  const r = Math.min(1, Math.max(0, Number(random()) || 0));
  return Math.min(Math.round(RECONNECT_MAX_MS * 1.5), Math.round(base * (0.5 + r)));
}

// ── 2. catch-up scheduler ──────────────────────────────────────────────────
export const CATCHUP_JITTER_MS = 5000;
export const CATCHUP_MIN_GAP_MS = 60000;

export function makeCatchUpScheduler(run, {
  jitterMs = CATCHUP_JITTER_MS, minGapMs = CATCHUP_MIN_GAP_MS,
  random = Math.random, setT = setTimeout, clearT = clearTimeout, now = () => Date.now(),
  lastRunAt = 0,
} = {}) {
  let last = Number(lastRunAt) || 0;
  let timer = null;
  let why = "";
  const fire = () => {
    timer = null;
    last = now();
    const w = why; why = "";
    run(w);
  };
  const request = (reason = "", { immediate = false } = {}) => {
    if (immediate) {
      if (timer) { clearT(timer); timer = null; }
      why = reason;
      fire();
      return "now";
    }
    why = why ? (why.includes(reason) ? why : `${why}+${reason}`) : reason;
    if (timer) return "queued";            // one run already planned — it covers this request
    const t = now();
    const gapLeft = last ? Math.max(0, minGapMs - (t - last)) : 0;
    const jitter = Math.floor(Math.min(1, Math.max(0, Number(random()) || 0)) * jitterMs);
    timer = setT(fire, gapLeft + jitter);
    return gapLeft > 0 ? "deferred" : "scheduled";
  };
  return {
    request,
    cancel() { if (timer) clearT(timer); timer = null; why = ""; },
    pending: () => !!timer,
    lastRunAt: () => last,
  };
}

// Pull-to-refresh (PR #700, liveStatus.registerRefresher) is an explicit user request:
// it must run AT ONCE — never wait for the 0–5 s jitter or the 60 s gap. Wrap the
// catch-up request with this before registering it (watcher round 1 on #705, finding 2).
export function pullRefreshCatchUp(catchUp) {
  return (why = "pull") => catchUp(why, { immediate: true });
}

// ── 3. hidden-tab pauser ───────────────────────────────────────────────────
export const HIDDEN_UNSUBSCRIBE_MS = 2 * 60 * 1000;

// state: "live" (subscribed) → hidden() → "hiding" (timer) → "paused" (onPause ran)
// visible(): "hiding" → "live" (nothing to do) · "paused" → "live" (onResume runs once).
export function makeHiddenTabPauser({ hideAfterMs = HIDDEN_UNSUBSCRIBE_MS, onPause, onResume, setT = setTimeout, clearT = clearTimeout } = {}) {
  let state = "live";
  let timer = null;
  const call = (fn) => { try { if (typeof fn === "function") fn(); } catch (e) { console.error("[realtime] pause/resume threw", e); } };
  return {
    hidden() {
      if (state !== "live") return state;
      state = "hiding";
      timer = setT(() => { timer = null; if (state !== "hiding") return; state = "paused"; call(onPause); }, hideAfterMs);
      return state;
    },
    visible() {
      if (state === "hiding") { if (timer) clearT(timer); timer = null; state = "live"; return state; }
      if (state === "paused") { state = "live"; call(onResume); }
      return state;
    },
    dispose() { if (timer) clearT(timer); timer = null; state = "disposed"; },
    state: () => state,
  };
}

// ── test seam (e2e only, same idea as window.__erpTrialVideo) ───────────────
// A test may set window.__erpRealtimeSim = { hideAfterMs, log: [] } before the app
// loads: the hidden-tab wait is then hideAfterMs instead of 2 minutes, and every
// leave / rejoin is appended to log. Nothing reads or writes it otherwise.
export function realtimeSim() {
  try {
    const s = typeof window !== "undefined" ? window.__erpRealtimeSim : null;
    return s && typeof s === "object" ? s : null;
  } catch { return null; }
}
export function hiddenUnsubscribeMs() {
  const s = realtimeSim();
  const v = s ? Number(s.hideAfterMs) : NaN;
  return Number.isFinite(v) && v > 0 ? v : HIDDEN_UNSUBSCRIBE_MS;
}
export function reportRealtimeSim(entry) {
  const s = realtimeSim();
  if (!s) return;
  try { if (!Array.isArray(s.log)) s.log = []; s.log.push({ at: Date.now(), ...entry }); } catch { /* test seam only */ }
}

// ── 4. "this rejoin is expected" flag (for PR #698's self-heal reporter) ─────
// 2026-12-17 (watcher round 1 on #705, finding 4). The hidden-tab pause above LEAVES the
// realtime channel on purpose after 2 minutes hidden; the socket then closes by itself.
// When the phone wakes, the socket is down and has to connect again — that is the normal
// path after this PR, not an error. PR #698 (self-heal) reports `realtime_reconnect` as a
// full Sentry event whenever a wake finds the socket down; without this flag every phone
// that slept > 2 minutes would send one.
//
// Contract: isExpectedRealtimeRejoin() is true from the moment the hidden-tab pause leaves
// the channel until the rejoined channel is SUBSCRIBED (or the 10 s slow-rejoin fallback
// fires, or the hook unmounts). #698's reporter must check it at wake time and send a
// breadcrumb instead of an event, i.e. in useRealtimeTables.js:
//   const expected = isExpectedRealtimeRejoin();
//   reportSelfHeal(reconnected && !expected ? "realtime_reconnect" : "catch_up_refetch", { ...d, expected_rejoin: expected }, { breadcrumbOnly: !reconnected || expected });
// Read-only for everyone except useRealtimeTables.js, which calls setExpectedRealtimeRejoin.
let expectedRejoin = false;
export function setExpectedRealtimeRejoin(on) { expectedRejoin = !!on; }
export function isExpectedRealtimeRejoin() { return expectedRejoin; }
