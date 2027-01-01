// fix/idle-logout-1231 (owner 2026-12-31) — loaded on demand by AuthContext.jsx
// (dynamic import) so the entry chunk does not grow. Pure: unit-tested in
// tests/idleLogout.test.mjs with a fake supabase client.
import { AUTH_TIMEOUT_MS, withTimeout, isDefinitiveAuthRejection, LOGGED_OUT_KEY, SESSION_ENDED_MSG } from "./sessionDecisions.js";
import { sessionGate, holdRequest, isDataRequest } from "../supabase/sessionGate.js";
export { sessionGate, holdRequest };
// fix/session-user-race-0101 (owner 2027-01-01 10:15) — one browser, one worker at a time:
// sessionUserGuard.js (its own on-demand chunk). One install per tab (uid ref); a failed load is retried next call.
let watching = null;
export const watchUser = (...a) => (watching && watching.r === a[1] ? watching.p : (watching = { r: a[1], p: import("./sessionUserGuard.js").then((m) => m.watchUser(...a), (e) => { watching = null; throw e; }) }).p);

// ── Stay signed in until Logout (fix/idle-logout-1231, owner 2026-12-31 15:09/15:11) ──
// A PC left idle for ~5 min went back to the login page. supabase-js removes the
// stored session (and fires SIGNED_OUT) whenever ONE refresh attempt fails with a
// non-network error (a 500 / 429 / gateway HTML page, a missing-session answer),
// and checkAccount treated an expired-token 401 as the end of the session. Now an
// expired / missing session is first refreshed with the refresh token; only a
// refresh token the server truly rejects (revoked, user banned = disabled, user
// deleted) ends the session. Anything else keeps the worker signed in.

// Codes the Auth server uses when the refresh token / session / user is gone for good.
const REFRESH_REJECTED_CODES = new Set([
  "refresh_token_not_found", "refresh_token_already_used", "session_not_found",
  "session_expired", "user_not_found", "user_banned",
]);

/** True when a supabase error is a network / timeout / server-side problem (retry later). */
function isTransientAuthError(err) {
  if (!err) return false;
  const name = String(err.name || "");
  if (/RetryableFetch|Timeout|NetworkError|TypeError|AbortError|AuthUnknownError/i.test(name)) return true;
  const status = Number(err.status) || 0;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/**
 * True only when the Auth server rejected the REFRESH token itself: the session
 * was revoked (Logout / password reset), the user is banned (disabled) or deleted.
 * A network error, timeout, 429 or 5xx is never a rejection.
 */
export function isRefreshRejected(err) {
  if (!err || isTransientAuthError(err)) return false;
  if (String(err.name || "") === "AuthSessionMissingError") return true;   // server answered session_not_found
  if (REFRESH_REJECTED_CODES.has(String(err.code || ""))) return true;
  const status = Number(err.status) || 0;
  return (status === 400 || status === 401 || status === 403)
    && /refresh token|session|banned|not found/i.test(String(err.message || ""));
}

/** The session is expired / missing on this device — worth one refresh before deciding. */
export function needsRefresh(err) {
  if (!err || isTransientAuthError(err)) return false;
  if (String(err.name || "") === "AuthSessionMissingError") return true;
  const status = Number(err.status) || 0;
  return status === 401 || status === 403 || isDefinitiveAuthRejection(err);
}

/**
 * Try to refresh the session once. `refresh(arg?)` is auth.refreshSession.
 * First the session stored on this device is refreshed (other tabs share it, so
 * the newest token is used). Only when this device has no stored session any
 * more (supabase-js removed it) the last refresh token seen is used.
 * Returns { action: "ok" | "stay" | "signout", error? }.
 */
export async function recoverSession({ refresh, refreshToken: given = null, timeoutMs = AUTH_TIMEOUT_MS } = {}) {
  if (typeof refresh !== "function") return { action: "stay" };
  const refreshToken = pickRefreshToken(given);
  const attempt = async (arg) => {
    try {
      const res = await withTimeout(arg ? refresh(arg) : refresh(), timeoutMs);
      if (res?.data?.session && !res?.error) return { action: "ok" };
      return { action: "fail", error: res?.error || null };
    } catch (err) {
      return { action: "fail", error: err };
    }
  };
  let r = await attempt(null);
  if (r.action === "ok") return r;
  // No stored session on this device (or it was just removed) → use the last token we saw.
  const missing = !r.error || String(r.error.name || "") === "AuthSessionMissingError";
  if (missing && refreshToken) r = await attempt({ refresh_token: refreshToken });
  if (r.action === "ok") return r;
  if (!r.error) return { action: "stay" };            // no answer either way → keep the worker
  if (isRefreshRejected(r.error)) return { action: "signout", error: r.error };
  return { action: "stay", error: r.error };
}

/**
 * One account re-check, end to end (getUser → refresh once if expired → own row).
 * `client` is the supabase client; `fetchProfile(uid)` returns { user, error }.
 * Returns the input for decideAccountCheck().
 */
export async function runAccountCheck({ client, uid, fetchProfile, refreshToken = null, timeoutMs = AUTH_TIMEOUT_MS } = {}) {
  let failed = false, authError = null, authUserId = null, profile = null, profileError = null;
  try {
    let { data, error } = await withTimeout(client.auth.getUser(), timeoutMs);
    if (error && needsRefresh(error)) {
      const rec = await recoverSession({ refresh: (a) => client.auth.refreshSession(a), refreshToken, timeoutMs });
      if (rec.action === "ok") {
        ({ data, error } = await withTimeout(client.auth.getUser(), timeoutMs));
        if (error && !isRefreshRejected(error)) return { loadedUserId: uid, failed: true };
      } else if (rec.action === "signout") {
        return { loadedUserId: uid, authError: { status: 401, code: "session_not_found", message: String(rec.error?.message || "session ended") } };
      } else {
        return { loadedUserId: uid, failed: true };   // network / server trouble → stay
      }
    }
    authError = error || null;
    authUserId = data?.user?.id || null;
    if (!authError && authUserId === uid) {
      const prof = await withTimeout(fetchProfile(uid), timeoutMs);
      profile = prof?.user || null;
      profileError = prof?.error || null;
    }
  } catch {
    failed = true;
  }
  return { loadedUserId: uid, failed, authError, authUserId, profile, profileError };
}

/**
 * The reconnect loop for a login supabase-js dropped (AuthContext keeps ONE per tab).
 * live() — false once the loop must stop (finished, user changed, Logout, unmount).
 * ok → onOk(); server rejected the refresh token → onSignedOut(); network / 5xx /
 * 429 → try again after delay(attempt) (5 s … 60 s), the worker stays signed in.
 */
export async function runRecoveryLoop({ attempt = 0, live, refresh, refreshToken, timeoutMs = AUTH_TIMEOUT_MS, onOk, onSignedOut, onAbort, schedule, delay }) {
  if (!live()) { onAbort(); return "abort"; }
  const rec = await recoverSession({ refresh, refreshToken, timeoutMs });
  if (!live()) { onAbort(); return "abort"; }
  if (rec.action === "ok") { onOk(); return "ok"; }
  if (rec.action === "signout") { onSignedOut(); return "signout"; }
  schedule(() => runRecoveryLoop({ attempt: attempt + 1, live, refresh, refreshToken, timeoutMs, onOk, onSignedOut, onAbort, schedule, delay }), delay(attempt));
  return "stay";
}

/**
 * A request holder for client.js `sessionHold.wait`: an auth request goes straight
 * out; a data request waits for the gate and is sent with the fresh token.
 */
export const hold = (c, input, init, send) => (isDataRequest(input)
  ? holdRequest(sessionGate, input, init, () => c.auth.getSession().then((r) => r?.data?.session?.access_token || null)).then(([i, n]) => send(i, n))
  : send(input, init));

/**
 * The refresh token to fall back on: a string, or AuthContext's getter returning
 * [token, whenSeen]. A token seen BEFORE a manual Logout on this device (the
 * erp_logged_out_at marker, written by any tab) is never reused.
 */
export function pickRefreshToken(v, storage = (typeof localStorage !== "undefined" ? localStorage : null)) {
  const got = typeof v === "function" ? v() : v;
  if (!Array.isArray(got)) return typeof got === "string" ? got : null;
  const [token, seenAt] = got;
  let marker = 0;
  try { marker = Number(storage?.getItem(LOGGED_OUT_KEY)) || 0; } catch { marker = 0; }
  return token && Number(seenAt) > marker ? token : null;
}

/** End the reconnect: waiting saves go out with the fresh login (ok) or fail, unsent. */
export function endGate(ok) {
  if (ok) sessionGate.open(); else sessionGate.fail(SESSION_ENDED_MSG);
}

/**
 * Start the reconnect for AuthContext: close the gate (saves wait) and run the loop.
 * h = { c, token(), live(), timer(fn, ms), delay(attempt), onOk, onAbort, onSignedOut }.
 */
export function reconnectLoop(h) {
  sessionGate.close();
  return runRecoveryLoop({
    live: h.live, refresh: (a) => h.c.auth.refreshSession(a), refreshToken: h.token,
    onOk: h.onOk, onSignedOut: h.onSignedOut, onAbort: h.onAbort, schedule: h.timer, delay: h.delay,
  });
}
