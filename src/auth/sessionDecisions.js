// Pure auth-session decision helpers (2026-12-06, fix/phone-session).
//
// Factory workers use the ERP on phones with weak Wi-Fi. supabase-js fires
// SIGNED_IN again whenever the tab regains focus, and a reload during a brief
// network drop returns empty / errored results. These helpers decide what the
// AuthProvider does in those moments, so the rules are unit-tested
// (tests/phoneSession.test.mjs) instead of living inline in AuthContext.jsx.
//
// Rule: a worker who is already signed in is NEVER signed out because a reload
// failed or came back empty. Only an explicit server answer — the profile row is
// gone (deleted) or its status is "disabled" — may sign them out.

export const AUTH_TIMEOUT_MS = 15000;
export const LOGOUT_TIMEOUT_MS = 5000;
export const SLOW_NETWORK_MSG = "Network is slow — please try again";
export const SUPABASE_SESSION_KEY = "erp_supabase_session";

// Events that never change who is signed in.
const PASSIVE_EVENTS = new Set(["TOKEN_REFRESHED", "USER_UPDATED", "PASSWORD_RECOVERY"]);

/**
 * What to do with a supabase onAuthStateChange event.
 * Returns "ignore" or "load".
 *  - TOKEN_REFRESHED / USER_UPDATED / PASSWORD_RECOVERY → ignore.
 *  - SIGNED_IN while login() is running → ignore (login loads it itself).
 *  - SIGNED_IN / INITIAL_SESSION for the SAME user that is already loaded
 *    (tab refocus) → ignore, exactly like TOKEN_REFRESHED.
 *  - anything else (first sign-in, a different user, SIGNED_OUT) → load.
 */
export function authEventAction(event, sessUserId, loadedUserId, loginBusy = 0) {
  if (PASSIVE_EVENTS.has(event)) return "ignore";
  if (event === "SIGNED_IN" && loginBusy > 0) return "ignore";
  if ((event === "SIGNED_IN" || event === "INITIAL_SESSION")
      && sessUserId && loadedUserId && sessUserId === loadedUserId) return "ignore";
  return "load";
}

function isEmptyRoles(rolesMap) {
  return !rolesMap || typeof rolesMap !== "object" || Object.keys(rolesMap).length === 0;
}

/**
 * Decide the outcome of a profile + roles + users reload.
 *
 * Input:
 *   loadedUserId — id of the user currently signed in on screen (or null)
 *   sessUserId   — id in the supabase session being loaded
 *   failed       — the loads threw / timed out
 *   profile      — mapped profile row, or null
 *   profileError — the profile query returned an error (network / RLS / 5xx)
 *   rolesMap     — roles map, or null when the roles query failed
 *
 * Returns { action, message? } with action one of:
 *   "accept"  — apply the loaded profile / roles / users.
 *   "keep"    — keep the current user + permissions untouched, retry quietly.
 *   "error"   — nobody loaded yet: show a retryable message, do NOT sign out.
 *   "signout" — explicit server answer (deleted / disabled): sign out + message.
 */
export function decideSessionLoad({ loadedUserId = null, sessUserId = null, failed = false, profile = null, profileError = null, rolesMap = null } = {}) {
  const sameUserLoaded = !!loadedUserId && loadedUserId === sessUserId;
  const transient = (msg) => (sameUserLoaded ? { action: "keep" } : { action: "error", message: msg });

  if (failed || profileError) {
    return transient("Could not load your account. Check the network and press Retry.");
  }
  if (!profile) {
    // The server answered without error and there is no row → user deleted.
    return { action: "signout", message: "User profile missing in database. Contact your administrator." };
  }
  if (profile.status === "disabled") {
    return { action: "signout", message: "Account disabled. Contact your administrator." };
  }
  if (isEmptyRoles(rolesMap) && profile.role !== "super_admin") {
    return transient("Could not load permission data. Please retry.");
  }
  return { action: "accept" };
}

/** Quiet-retry delay: 5 s, 10 s, 20 s, 40 s, then 60 s. */
export function quietRetryDelay(attempt) {
  const n = Math.max(0, Number(attempt) || 0);
  return Math.min(60000, 5000 * 2 ** n);
}

export class AuthTimeoutError extends Error {
  constructor(message = SLOW_NETWORK_MSG) {
    super(message);
    this.name = "AuthTimeoutError";
  }
}

/** Reject with AuthTimeoutError when `promise` does not settle within `ms`. */
export function withTimeout(promise, ms = AUTH_TIMEOUT_MS, message = SLOW_NETWORK_MSG) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new AuthTimeoutError(message)), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

export function isAuthTimeout(err) {
  return !!err && (err instanceof AuthTimeoutError || err.name === "AuthTimeoutError");
}

/**
 * Remove the stored supabase session from this device, whatever the network
 * did. Used by logout so a shared phone never stays signed in as the previous
 * worker. Returns the keys removed.
 */
export function clearStoredSupabaseSession(storage) {
  const removed = [];
  if (!storage) return removed;
  const keys = [SUPABASE_SESSION_KEY, `${SUPABASE_SESSION_KEY}-code-verifier`, `${SUPABASE_SESSION_KEY}-user`];
  for (const k of keys) {
    try {
      if (storage.getItem(k) !== null) { storage.removeItem(k); removed.push(k); }
    } catch { /* storage blocked — nothing more we can do */ }
  }
  return removed;
}
