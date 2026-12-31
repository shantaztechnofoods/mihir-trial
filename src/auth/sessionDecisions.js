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
export const ACCOUNT_LOAD_MSG = "Could not load your account. Check the network and press Retry.";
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
    return transient(ACCOUNT_LOAD_MSG);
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

// ── Account re-check (fix/deactivated-session) ─────────────────────────────
// Tab refocus no longer reloads the account (see authEventAction), so a user
// the Super Admin deactivated would stay signed in on a tab that was already
// open. AuthContext re-checks the user's own row on refocus and every ~5 min
// while the tab is visible. Same rule as above: ONLY a definitive answer signs
// out — never a network error, a timeout or a 5xx.

export const ACCOUNT_RECHECK_MS = 5 * 60 * 1000;
export const ACCOUNT_RECHECK_MIN_GAP_MS = 30 * 1000;
// 2026-12-17 (owner 16:45 / 18:22, scale to 200 users) — window focus / tab visible
// re-checks the account at most once per 5 minutes (it used to be every 30 s, and
// every ok check also re-downloaded ALL roles and ALL users). The 5-minute timer
// keeps running; a refused write still re-checks after 30 s (ACCOUNT_RECHECK_MIN_GAP_MS).
// Roles + users are re-read at most once per 5 minutes too.
export const ACCOUNT_FOCUS_RECHECK_GAP_MS = 5 * 60 * 1000;
export const ROLES_USERS_RELOAD_GAP_MS = 5 * 60 * 1000;

/**
 * Is an account re-check due?  trigger: "focus" (window focus / tab visible),
 * "timer" (the 5-minute interval) or "denied" (a write was refused — check soon).
 * `lastCheck` = when the account was last checked or loaded (0 = never).
 * `missedTick` = a 5-minute timer tick fell while the tab was hidden (no check ran).
 *
 * Watcher round 1 on #705 (BLOCKER, 2026-12-17): a deactivated user must be signed
 * out within 5 minutes. The timer therefore ALWAYS checks (as before #705) — it is
 * never skipped because a login / session load / focus check happened recently (that
 * made the worst case ~9.9 min, since the interval starts at app open, not at login).
 * A focus / visible after a missed (hidden) tick checks at once. Only focus checks
 * are throttled to once per 5 minutes. Proven by the scenario simulation in
 * tests/scale200Phase1.test.mjs ("deactivation is detected within 5 minutes").
 */
export function accountCheckDue({ now, lastCheck = 0, trigger = "focus", missedTick = false } = {}) {
  if (trigger === "timer") return true;
  const since = now - (Number(lastCheck) || 0);
  if (trigger === "denied") return since >= ACCOUNT_RECHECK_MIN_GAP_MS;
  if (missedTick) return true;
  return since >= ACCOUNT_FOCUS_RECHECK_GAP_MS;
}

/** After an ok re-check: re-read the roles map and the user list only every 5 minutes. */
export function rolesUsersReloadDue({ now, lastReload = 0 } = {}) {
  return now - (Number(lastReload) || 0) >= ROLES_USERS_RELOAD_GAP_MS;
}
export const DEACTIVATED_MSG = "Your account has been deactivated. Contact your administrator.";
export const SESSION_ENDED_MSG = "Your session has ended. Please sign in again.";
export const PROFILE_MISSING_MSG = "User profile missing in database. Contact your administrator.";
// fix/idle-logout-1231 (watcher round 1) — the "Reconnecting…" bar text is in supabase/sessionGate.js.
// Written on a manual Logout; a refresh token seen BEFORE it is never reused (another tab).
export const LOGGED_OUT_KEY = "erp_logged_out_at";
export function writeLogoutMarker(storage, now = Date.now()) {
  try { storage?.setItem(LOGGED_OUT_KEY, String(now)); } catch { /* storage blocked */ }
}

// Supabase Auth error codes that mean "this session / user is gone for good".
const DEFINITIVE_AUTH_CODES = new Set([
  "session_not_found", "user_not_found", "refresh_token_not_found", "user_banned",
]);

/**
 * True only when a supabase auth error is a confirmed rejection of the session:
 * HTTP 401, or one of the codes above. Network failures (no status /
 * AuthRetryableFetchError), timeouts and 5xx are never definitive.
 */
export function isDefinitiveAuthRejection(err) {
  if (!err) return false;
  const name = String(err.name || "");
  if (/RetryableFetch|Timeout|NetworkError|TypeError|AbortError/i.test(name)) return false;
  const status = Number(err.status) || 0;
  if (status === 0 || status >= 500) return false;
  if (status === 401) return true;
  return DEFINITIVE_AUTH_CODES.has(String(err.code || ""));
}

// fix/idle-logout-1231 — refresh-before-verdict helpers live in ./sessionRecovery.js
// (loaded on demand, so the first page load stays as small as before).

/**
 * Decide the outcome of one account re-check.
 *
 * Input:
 *   loadedUserId — id of the user signed in on screen (or null)
 *   failed       — the check threw / timed out
 *   authError    — error from supabase auth.getUser() (or null)
 *   authUserId   — id auth.getUser() returned (or null)
 *   profile      — the user's mapped row, or null when no row came back
 *   profileError — the row query returned an error
 *
 * Returns { action: "ok" | "stay" | "signout", message? }.
 *   "ok"      — account still active.
 *   "stay"    — no definitive answer (network, timeout, 5xx...) — do nothing.
 *   "signout" — row inactive / deleted, or a confirmed 401 / invalid session.
 */
export function decideAccountCheck({ loadedUserId = null, failed = false, authError = null, authUserId = null, profile = null, profileError = null } = {}) {
  if (!loadedUserId || failed) return { action: "stay" };
  if (authError) {
    return isDefinitiveAuthRejection(authError)
      ? { action: "signout", message: SESSION_ENDED_MSG }
      : { action: "stay" };
  }
  // Without a confirmed auth user the row query below may have run without the
  // user's token, so an empty answer would prove nothing.
  if (!authUserId || authUserId !== loadedUserId) return { action: "stay" };
  if (profileError) return { action: "stay" };
  if (!profile) return { action: "signout", message: PROFILE_MISSING_MSG };
  if (profile.status && profile.status !== "active") return { action: "signout", message: DEACTIVATED_MSG };
  return { action: "ok" };
}

// Review #3 (2026-12-06) — an "ok" re-check also carries the user's fresh row.
// When the Super Admin edited this user (role, departments, name...), apply it
// on the open tab without a sign-out. lastLogin is ignored (it changes on every
// login and is not shown). Returns { changed, roleChanged }.
const PROFILE_FIELDS = ["username", "fullName", "mobile", "role", "status", "overrides", "departments"];
export function profileRefresh(current, next) {
  if (!current || !next || current.id !== next.id) return { changed: false, roleChanged: false };
  const norm = (u, k) => {
    const v = u[k];
    if (k === "departments") return JSON.stringify((Array.isArray(v) ? v : []).map(String).slice().sort());
    return JSON.stringify(v === undefined ? null : v);
  };
  const changed = PROFILE_FIELDS.some((k) => norm(current, k) !== norm(next, k));
  return { changed, roleChanged: changed && current.role !== next.role };
}

// Regression-hunt 13 #1 (2026-12-07) — before #401 every tab refocus re-fired
// SIGNED_IN and reloaded profile + roles + users, so an open tab picked up a
// Roles-page permission edit or a new user. The refocus SIGNED_IN is still
// ignored (that is what kept phones signed in), but every "ok" account re-check
// (refocus, or the 5-min timer) now reloads the roles map and the user list
// again. A failed or empty read keeps what is on screen (never signs out).
// Returns { rolesMap, users } — each null when it must not be applied.
export async function reloadRolesAndUsers({ fetchRoles, fetchUsers, timeoutMs = AUTH_TIMEOUT_MS } = {}) {
  const safe = async (fn) => {
    if (typeof fn !== "function") return null;
    try { return await withTimeout(fn(), timeoutMs); } catch { return null; }
  };
  const [rolesMap, users] = await Promise.all([safe(fetchRoles), safe(fetchUsers)]);
  return {
    rolesMap: isEmptyRoles(rolesMap) ? null : rolesMap,
    users: Array.isArray(users) && users.length ? users : null,
  };
}

// True when two plain JSON values hold the same data (used to skip a no-op
// setState after a refocus reload). A value that cannot be serialised counts
// as different, so it is applied.
export function sameData(a, b) {
  if (a === b) return true;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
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
