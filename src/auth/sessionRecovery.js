// fix/idle-logout-1231 (owner 2026-12-31) — loaded on demand by AuthContext.jsx
// (dynamic import) so the entry chunk does not grow. Pure: unit-tested in
// tests/idleLogout.test.mjs with a fake supabase client.
import { AUTH_TIMEOUT_MS, withTimeout, isDefinitiveAuthRejection } from "./sessionDecisions.js";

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
export async function recoverSession({ refresh, refreshToken = null, timeoutMs = AUTH_TIMEOUT_MS } = {}) {
  if (typeof refresh !== "function") return { action: "stay" };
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
