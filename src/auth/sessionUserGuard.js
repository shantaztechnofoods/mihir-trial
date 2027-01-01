// fix/session-user-race-0101 (owner 2027-01-01 10:15) — one browser, one worker at a time.
// Loaded on demand by AuthContext.jsx as its own small chunk (the entry chunk and the
// sessionRecovery chunk stay within their size budgets). Pure: unit-tested in
// tests/sessionUserSwitch.test.mjs with fake clients and the real reconnect code.
//
// The problem (security audit on main 1ca2f611): every tab of one browser shares ONE
// stored Supabase session. On a shared PC worker A's login drops, A's tab reconnects
// and holds A's saves; meanwhile worker B signs in in another tab. A's reconnect
// refreshed the STORED session — now B's — and released A's held saves with B's
// login. Even without a reconnect, A's open tab kept working (and saving) with B's
// token as soon as B signed in, and then quietly switched to B's account.
//
// The rules here:
//  1. Every data request is checked just before it is sent: while worker A is on
//     screen, a request carrying another user's token is NOT sent; it fails with
//     USER_SWITCHED_MSG. A request held during a reconnect captures A's id when it
//     starts waiting and goes out only if the login that came back is still A's.
//  2. Another user signing in on this browser is detected — an auth event in this
//     tab (supabase-js forwards another tab's SIGNED_IN over its BroadcastChannel,
//     and a reconnect refresh that returns B's session fires TOKEN_REFRESHED for B),
//     or the stored session changing (the `storage` event) — and A's tab goes back to
//     the login page with USER_SWITCHED_MSG. Saves still waiting fail with it too.
//  3. B's stored session is NOT cleared, so B stays signed in in B's tab.

export const USER_SWITCHED_MSG = "Not saved — another user signed in on this computer. Please sign in again to continue.";
export const SESSION_STORAGE_KEY = "erp_supabase_session";   // client.js auth.storageKey

const DATA_URL = /\/(rest|storage|functions|graphql)\/v1\//;   // same as supabase/sessionGate.js isDataRequest
const isData = (input) => DATA_URL.test(typeof input === "string" ? input : String((input && input.url) || input || ""));

/** True when a worker is on screen and the session now belongs to someone else. */
export function isUserSwitch(loadedUid, sessUid) {
  return !!loadedUid && !!sessUid && String(loadedUid) !== String(sessUid);
}

/** The user id (JWT `sub`) inside an access token, or null. Never throws. */
export function tokenUserId(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    const bin = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const json = decodeURIComponent(Array.from(bin, (ch) => "%" + ch.charCodeAt(0).toString(16).padStart(2, "0")).join(""));
    return JSON.parse(json).sub || null;
  } catch {
    return null;
  }
}

/** The user id of a stored-session string (the localStorage value), or null. */
export function storedSessionUserId(raw) {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    const s = v && (v.currentSession || v);
    return (s && s.user && s.user.id) || tokenUserId(s && s.access_token);
  } catch {
    return null;
  }
}

/** The user id of the bearer token on a request (init.headers or a Request), or null. */
export function requestUserId(input, init) {
  try {
    const h = new Headers((init && init.headers) || (input && input.headers) || undefined);
    const m = /^Bearer\s+(.+)$/i.exec(h.get("Authorization") || "");
    return m ? tokenUserId(m[1]) : null;
  } catch {
    return null;
  }
}

/**
 * The request check for client.js (`sessionHold.guard`, which runs around `sessionHold.wait`).
 *  - getUid()   — the worker on screen in this tab (null on the login page).
 *  - onSwitch() — another user's login was seen (watchUser signs this tab out).
 *  - state      — { switches } counter shared with watchUser.
 * A data request captures the worker's id when it starts (before any reconnect
 * wait). When it is finally sent, its token must belong to that worker and no
 * other worker may be on screen; otherwise it fails, unsent, with USER_SWITCHED_MSG.
 * A request that was still waiting when a switch happened fails with
 * USER_SWITCHED_MSG too (not the generic "session ended" text).
 * Auth requests, and requests made with nobody on screen, behave exactly as before.
 */
export function guardFetch(getUid, onSwitch, state, holder) {
  return (input, init, send) => {
    const wait = holder.wait;
    const uid = getUid();
    if (!uid || !isData(input)) return wait ? wait(input, init, send) : send(input, init);
    const gen = state.switches;
    const go = (i, n) => {
      const now = getUid();
      if (isUserSwitch(uid, requestUserId(i, n)) || (now && now !== uid)) {
        onSwitch();
        return Promise.reject(new Error(USER_SWITCHED_MSG));
      }
      return send(i, n);
    };
    if (!wait) return go(input, init);
    return Promise.resolve(wait(input, init, go)).catch((err) => {
      throw state.switches !== gen ? new Error(USER_SWITCHED_MSG) : err;
    });
  };
}

/**
 * Watch this tab for another user signing in while uidRef.current is on screen, and
 * install the request check (client.js sessionHold.guard). onSwitch(USER_SWITCHED_MSG)
 * signs this tab out. Added AFTER AuthContext's own auth listener, so on the same
 * event it runs second: onSwitch's loadFromSession(null) drops the other user's
 * load AuthContext has just started and clears the refresh token it just stored.
 * Returns stop().
 */
export function watchUser(c, uidRef, onSwitch, holder, win = typeof window !== "undefined" ? window : null) {
  const getUid = () => uidRef.current;   // AuthContext's loadedUserId ref
  const state = { switches: 0 };
  const switched = () => {
    if (!getUid()) return;
    state.switches += 1;
    onSwitch(USER_SWITCHED_MSG);
  };
  const check = (sessUid) => { if (isUserSwitch(getUid(), sessUid)) switched(); };
  let sub = null;
  try { sub = c.auth.onAuthStateChange((_e, sess) => check(sess && sess.user && sess.user.id)).data.subscription; } catch { sub = null; }
  const onStorage = (e) => { if (e && e.key === SESSION_STORAGE_KEY && e.newValue) check(storedSessionUserId(e.newValue)); };
  if (win && win.addEventListener) win.addEventListener("storage", onStorage);
  const guard = guardFetch(getUid, switched, state, holder);
  holder.guard = guard;
  return () => {
    try { if (sub) sub.unsubscribe(); } catch { /* already gone */ }
    if (win && win.removeEventListener) win.removeEventListener("storage", onStorage);
    if (holder.guard === guard) holder.guard = null;
  };
}
