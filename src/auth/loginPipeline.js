// src/auth/loginPipeline.js — perf/login-fast-0102 (owner 2027-01-01 19:35: "log in hone me sayad time le raha he
// zyada"). Supabase is in Sydney, users are in India: every round-trip (RT) is ~250–350 ms, so the login and the
// session restore (app reopen / refresh) are only as fast as the number of RTs they wait for IN SERIES.
//
// Before (login):   signIn ─► [profile + roles + ALL users] ─► App mounts ─► [16 tables]      = 3 RTs in series
// Before (restore): getSession (local) ─► [profile + roles + ALL users] ─► [16 tables]       = 2 RTs in series
// After  (login):   signIn ─► [profile + roles] ∥ [16 tables] ∥ [all users, background]       = 2 RTs
// After  (restore): getSession (local) ─► [profile + roles] ∥ [16 tables] ∥ [users, bg]      = 1 RT
//
// Nothing is checked less than before:
//  • roles + the user's own profile still come from the server and are still AWAITED before anyone is let in
//    (a disabled / deleted / role-less user is still refused exactly as before — AuthContext decides as before);
//  • the 16 tables are only READ early (with the user's own JWT, so RLS is the guard as always) and are only
//    SHOWN once AuthContext has accepted that same user id (App.jsx takes them for currentUser.id only);
//  • the full user list is only used by User Management / Audit lookups, never by a permission check, so it
//    arrives a moment later in the background (a failed read keeps [] as before, and no longer fails the login).
// Pure helpers + a tiny bridge (no imports), so the entry chunk stays small and the unit test can fake Supabase.

/** Early table reads older than this are never used (App.jsx reads again instead). */
export const EARLY_DATA_MAX_AGE_MS = 20000;

/**
 * Start the account reads for a signed-in auth user.
 *  critical — [profile, rolesMap]: what the login / restore decision needs (awaited, time-boxed by the caller).
 *  users    — the full user list; resolves to null on any failure (never rejects), so it never blocks or fails a login.
 */
export function loadAccountCritical({ uid, fetchProfile, fetchRoles, fetchUsers }) {
  const users = Promise.resolve()
    .then(() => (typeof fetchUsers === "function" ? fetchUsers() : null))
    .then((list) => (Array.isArray(list) ? list : null), () => null);
  // started in a microtask (no extra round-trip) so a synchronous throw becomes a rejection the caller's try/catch sees
  const critical = Promise.resolve().then(() => Promise.all([fetchProfile(uid), fetchRoles()]));
  return { critical, users };
}

// ── Session-token bridge (AuthContext → App.jsx) ─────────────────────────────
// AuthContext lives in the small entry chunk; the table reads live in the App chunk. As soon as a JWT exists
// (right after signInWithPassword, or after getSession on an app reopen) AuthContext calls sessionTokenReady(uid);
// App.jsx listens (onSessionTokenReady) and starts its reads. If the App chunk has not run yet, the uid waits here
// (max EARLY_DATA_MAX_AGE_MS) and is handed over when App.jsx registers. sessionTokenDropped() cancels it (failed
// login, sign-out, disabled account) so nothing read for that token is ever used.
let pending = null;            // { uid, at } waiting for App.jsx
let readyFn = null;
let dropFn = null;

export function sessionTokenReady(uid, now = Date.now()) {
  if (!uid) return;
  if (readyFn) { try { readyFn(String(uid)); } catch { /* never breaks the login */ } return; }
  pending = { uid: String(uid), at: now };
}

export function sessionTokenDropped() {
  pending = null;
  if (dropFn) { try { dropFn(); } catch { /* ignore */ } }
}

export function onSessionTokenReady(onReady, onDrop, now = Date.now()) {
  readyFn = typeof onReady === "function" ? onReady : null;
  dropFn = typeof onDrop === "function" ? onDrop : null;
  const p = pending;
  pending = null;
  if (p && readyFn && now - p.at < EARLY_DATA_MAX_AGE_MS) { try { readyFn(p.uid); } catch { /* ignore */ } }
  return () => { readyFn = null; dropFn = null; };
}

// Sign In pressed (AuthContext login(), before the password check): App.jsx's loginWarm warms the code of the page
// this username is likely to land on, while the password is being checked. Only a hint for a code download.
let signInName = "";
let nameFn = null;
export function signingIn(name) {
  signInName = String(name || "");
  if (nameFn && signInName) { try { nameFn(signInName); } catch { /* only a warm-up */ } }
}
export function onSigningIn(fn) {
  nameFn = typeof fn === "function" ? fn : null;
  if (nameFn && signInName) { try { nameFn(signInName); } catch { /* only a warm-up */ } }
}

/** Test helper: forget everything. */
export function resetSessionTokenBridge() { pending = null; readyFn = null; dropFn = null; signInName = ""; nameFn = null; }
