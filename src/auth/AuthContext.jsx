import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from "react";
import {
  getUsers, saveUsers, getRoles, saveRoles,
  getSession, saveSession, clearSession,
  checkPassword, hashPassword,
  resolveCanDo, resolveCanView,
  getRoleLabel, getRoleColor, getRoleIcon,
  fetchUserById, fetchUserProfile, fetchAllUsers, fetchAllRoles, touchLastLogin,
} from "./authStore.js";
import {
  AUTH_TIMEOUT_MS, LOGOUT_TIMEOUT_MS, SLOW_NETWORK_MSG,
  authEventAction, decideSessionLoad, quietRetryDelay,
  withTimeout, isAuthTimeout, clearStoredSupabaseSession,
  decideAccountCheck, ACCOUNT_RECHECK_MS, profileRefresh, accountCheckDue, rolesUsersReloadDue,
  reloadRolesAndUsers, sameData,
  SESSION_ENDED_MSG, ACCOUNT_LOAD_MSG,
} from "./sessionDecisions.js";
// perf/login-fast-0102 — fewer Sydney round-trips in series on Sign In and on app reopen (see the file header).
import { loadAccountCritical, sessionTokenReady, sessionTokenDropped, signingIn } from "./loginPipeline.js";

// fix/idle-logout-1231 — refresh-before-verdict helpers, loaded on demand (entry chunk stays small).
const loadRecovery = () => import("./sessionRecovery.js");

function safeLocalStorage() {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}
import { appendAudit, setAuditUserCtx } from "./auditStore.js";
import { normalizeLoginName, classifyLoginError, loginFailure } from "./userRules.js";
import { setItemHistoryUserCtx } from "../stores/itemsStore.js";
import { setMovementUserCtx } from "../stores/stockMovementsStore.js";
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase, sessionHold } from "../supabase/client.js";
import { createRole, updateRole, deleteRole } from "../stores/rolesStore.js";

// Exported only so the build can render the login screen into index.html
// (src/app/loginBoot.jsx); the app itself uses AuthProvider + useAuth().
export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // Mode is fixed at mount — flipping VITE_USE_SUPABASE requires a reload.
  const SUPA = isSupabaseEnabled();
  if (typeof console !== "undefined") {
    // eslint-disable-next-line no-console
    console.info("[auth] AuthProvider mounted, mode =", SUPA ? "SUPABASE" : "LOCAL");
  }

  // Local-mode initial state comes from localStorage; Supabase-mode starts empty and loads async.
  const [session,    setSession]    = useState(() => SUPA ? null : getSession());
  const [users,      setUsersState] = useState(() => SUPA ? [] : getUsers());
  // perf/login-fast-0102 — false until the full user list has been read once (Supabase mode: it now arrives in
  // the background after Sign In); User Management shows "Loading logins…" instead of "No users found" meanwhile.
  const [usersReady, setUsersReady] = useState(() => !SUPA);
  const [roles,      setRolesState] = useState(() => SUPA ? {} : getRoles());
  const [supaUser,   setSupaUser]   = useState(null);            // Supabase-mode current user (already mapped)
  const supaUserRef = useRef(null);                                 // latest supaUser for the account re-check
  supaUserRef.current = supaUser;
  const [isLoading,  setIsLoading]  = useState(SUPA);            // true while initial session is restored
  // Set when session restore fails (network/RLS/etc.). Surfaces a retry UI at the app shell
  // instead of the "Invalid username or password" scenario or a silent stuck-on-loading screen.
  const [authLoadError, setAuthLoadError] = useState(null);
  // > 0 while login() runs: it loads the profile / roles / users itself, so the
  // SIGNED_IN event it causes must not fetch the same three tables again.
  const loginBusy = useRef(0);
  // Id of the user currently signed in on screen (Supabase mode). A reload for this
  // same id may never sign them out on a network failure (fix/phone-session).
  const loadedUserId = useRef(null);
  const retryTimer = useRef(null);
  // fix/idle-logout-1231 — [the last refresh token supabase-js gave us, when], so a session
  // the SDK dropped after one failed refresh (idle PC, sleep, weak wifi) can be
  // refreshed again instead of showing the login page. When WE sign out (Logout,
  // disabled / deleted account) loadedUserId is cleared FIRST, so that SIGNED_OUT is final.
  const lastRefreshToken = useRef(null);
  const recoverTimer = useRef(null);
  // { ready } while a dropped login is reconnected — ONE per tab (watcher round 1).
  const reconnect = useRef(null);
  // True while a dropped login is being reconnected: the sticky bar shows and saves wait.
  const [sessionReconnecting, setSessionReconnecting] = useState(false);
  // End the reconnect: waiting saves go out with the fresh login (ok) or fail unsent.
  const endReconnect = (ok) => {
    const r = reconnect.current;
    if (!r) return;
    reconnect.current = null;
    sessionHold.wait = null;
    clearTimeout(recoverTimer.current);
    setSessionReconnecting(false);
    r.ready.then((m) => m.endGate(ok), () => {});
  };
  // The last refresh token, unless a manual Logout on this device (any tab) came after it.
  // ([token, when seen] — sessionRecovery.js pickRefreshToken checks the Logout marker.)
  const usableRefreshToken = () => lastRefreshToken.current;
  const retryAttempt = useRef(0);
  const loadRef = useRef(null);   // loadFromSession, shared with retryAuthLoad
  const accountCheckRef = useRef(null); // checkAccount, shared with recheckAccount
  // 2026-12-17 (scale) — when the account / roles + users were last read (a login
  // or session load counts), so a focus right after login does not read them again.
  const accountFreshAt = useRef({ check: 0, roles: 0 });

  // currentUser derivation:
  // - Supabase mode → supaUser state (set on login / session restore)
  // - Local mode    → users.find(by session.userId)
  const currentUser = SUPA
    ? supaUser
    : (session ? (users.find((u) => u.id === session.userId) || null) : null);

  // Keep audit-user + item-history user context in sync so writes carry attribution.
  useEffect(() => {
    setAuditUserCtx(currentUser, currentUser ? getRoleLabel(currentUser, roles) : "");
    setItemHistoryUserCtx(currentUser?.id || null, currentUser?.fullName || null);
    setMovementUserCtx(currentUser?.id || null, currentUser?.fullName || null);
  }, [currentUser, roles]);

  // ── Supabase: restore session on mount + listen for changes ────────────────
  useEffect(() => {
    if (!SUPA) return;
    const c = getSupabase();
    if (!c) { setIsLoading(false); return; }

    let unsub = () => {};
    let cancelled = false;
    let loadSeq = 0; // guards against stale concurrent loadFromSession() results

    // Quiet background retry while a signed-in worker keeps working (weak signal).
    const scheduleQuietRetry = (sess) => {
      clearTimeout(retryTimer.current);
      const attempt = retryAttempt.current++;
      retryTimer.current = setTimeout(() => {
        if (cancelled) return;
        loadFromSession(sess, { quiet: true });
      }, quietRetryDelay(attempt));
    };

    const loadFromSession = async (sess, { quiet = false } = {}) => {
      const mySeq = ++loadSeq;
      if (!sess?.user) {
        if (cancelled || mySeq !== loadSeq) return;
        sessionTokenDropped();   // perf/login-fast-0102
        clearTimeout(retryTimer.current);
        retryAttempt.current = 0;
        loadedUserId.current = null;
        setSupaUser(null);
        setSession(null);
        setAuthLoadError(null);
        setIsLoading(false);
        return;
      }
      // Fetch profile + roles + users in parallel (time-boxed). The outcome is
      // decided by decideSessionLoad() (src/auth/sessionDecisions.js):
      //  - a worker already signed in is NEVER signed out because a reload failed
      //    or came back empty — we keep their user + permissions and retry quietly;
      //  - nobody loaded yet + failure → retryable error, no sign-out;
      //  - only an explicit server answer (row deleted / status disabled) signs out.
      // Never leave a user "authenticated with an empty roles map" (Access Denied
      // on every module) — the empty-roles case is "keep" or "error", never "accept".
      // perf/login-fast-0102 — a new user's JWT is ready: the App chunk starts its table reads NOW, beside the
      // profile + roles check below (shown only once this same user is accepted). The full user list is read
      // in the background (never a permission input) and set when it arrives.
      const firstLoad = loadedUserId.current !== sess.user.id;
      if (firstLoad) sessionTokenReady(sess.user.id);
      let u = null, profileError = null, rolesMap = null, failed = false;
      const account = loadAccountCritical({ uid: sess.user.id, fetchProfile: () => fetchUserProfile(sess.user.id), fetchRoles: fetchAllRoles, fetchUsers: fetchAllUsers });
      try {
        let prof;
        [prof, rolesMap] = await withTimeout(account.critical, AUTH_TIMEOUT_MS);
        u = prof?.user || null;
        profileError = prof?.error || null;
      } catch {
        failed = true;
      }
      if (cancelled || mySeq !== loadSeq) return;
      const decision = decideSessionLoad({
        loadedUserId: loadedUserId.current, sessUserId: sess.user.id,
        failed, profile: u, profileError, rolesMap,
      });
      if (decision.action === "keep") {
        // Keep everything on screen exactly as it is; try again in the background.
        setIsLoading(false);
        scheduleQuietRetry(sess);
        return;
      }
      if (decision.action === "error") {
        if (firstLoad) sessionTokenDropped();   // perf/login-fast-0102 — Retry reads everything again
        if (!quiet) setAuthLoadError(decision.message);
        setIsLoading(false);
        return;
      }
      if (decision.action === "signout") {
        sessionTokenDropped();   // perf/login-fast-0102 — nothing read early for this login is ever used
        clearTimeout(retryTimer.current);
        retryAttempt.current = 0;
        loadedUserId.current = null;   // first: the SIGNED_OUT this causes is ours, so it is final
        try { await c.auth.signOut({ scope: "local" }); } catch {}
        clearStoredSupabaseSession(safeLocalStorage());
        loadedUserId.current = null;
        lastRefreshToken.current = null;
        setSupaUser(null);
        setSession(null);
        setAuthLoadError(decision.message);
        setIsLoading(false);
        return;
      }
      clearTimeout(retryTimer.current);
      retryAttempt.current = 0;
      if (rolesMap) setRolesState(rolesMap);
      loadedUserId.current = u.id;
      // perf/login-fast-0102 — the user list arrives in the background (was awaited above before).
      account.users.then((allUsers) => {
        if (cancelled || loadedUserId.current !== u.id) return;
        if (allUsers) setUsersState((prev) => sameData(prev, allUsers) ? prev : allUsers);
        setUsersReady(true);
      });
      accountFreshAt.current = { check: Date.now(), roles: Date.now() };   // 2026-12-17 (scale)
      setSupaUser(u);
      setSession({ userId: sess.user.id, loginTime: Date.now() });
      setAuthLoadError(null);
      setIsLoading(false);
    };
    loadRef.current = loadFromSession;

    // ── Account re-check (fix/deactivated-session) ──────────────────────────
    // Tab refocus no longer reloads the account (authEventAction ignores it), so
    // a user the Super Admin deactivated would stay signed in on an open tab.
    // An ok re-check also reloads roles + users (reloadRolesAndUsers).
    // Re-check the user's own row on refocus and every ~5 min while the tab is
    // visible. decideAccountCheck() signs out ONLY on a definitive answer (row
    // inactive / deleted, confirmed 401 / invalid session) — a network error,
    // timeout or 5xx leaves the worker signed in (the #401 phone-session fix).
    let accountChecking = false;
    let lastAccountCheck = 0;
    // 2026-12-17 (scale) — trigger "focus" (focus / visible): at most once per
    // 5 min; "timer": the 5-min interval; "denied": a refused write (30 s gap).
    // Watcher round 1 (BLOCKER): EVERY visible timer tick checks again (as before
    // #705), so a deactivated user is signed out within 5 minutes. A tick that
    // fell while the tab was hidden sets missedTick; the next focus / visible then
    // checks at once, whatever the 5-minute focus gap says.
    let missedTick = false;
    const checkAccount = async ({ trigger = "focus" } = {}) => {
      const uid = loadedUserId.current;
      if (cancelled || !uid || accountChecking || loginBusy.current > 0) return;
      const now = Date.now();
      if (!accountCheckDue({ now, lastCheck: Math.max(lastAccountCheck, accountFreshAt.current.check), trigger, missedTick })) return;
      missedTick = false;
      accountChecking = true;
      lastAccountCheck = now;
      // fix/idle-logout-1231 — an expired / missing session is refreshed ONCE with
      // the refresh token before anything is decided (runAccountCheck); only a
      // refresh token the server rejects, or an inactive / deleted row, signs out.
      let checked;
      try {
        const { runAccountCheck } = await loadRecovery();
        checked = await runAccountCheck({ client: c, uid, fetchProfile: fetchUserProfile, refreshToken: usableRefreshToken, timeoutMs: AUTH_TIMEOUT_MS });
      } catch {
        checked = { loadedUserId: uid, failed: true };
      } finally {
        accountChecking = false;
      }
      const { failed = false, authError = null, authUserId = null, profile = null, profileError = null } = checked;
      if (cancelled || loadedUserId.current !== uid) return;
      const decision = decideAccountCheck({ loadedUserId: uid, failed, authError, authUserId, profile, profileError });
      if (decision.action === "ok") {
        // Regression-hunt 13 #1 — reload the roles map and the user list on
        // an ok re-check (at most every 5 min since 2026-12-17), as the refocus reload did before
        // #401, so Roles-page edits and new users reach an open tab. Review #3 —
        // also apply an admin's edit (departments / role / name) to this user.
        // Never signs anyone out; a failed read keeps what is on screen.
        const { changed } = profileRefresh(supaUserRef.current, profile);
        // 2026-12-17 (scale) — roles + users are re-read at most once per 5 minutes
        // (not on every focus); the user's own row above is still checked.
        if (!rolesUsersReloadDue({ now: Date.now(), lastReload: accountFreshAt.current.roles })) {
          if (changed) setSupaUser(profile);
          return;
        }
        accountFreshAt.current = { ...accountFreshAt.current, roles: Date.now() };
        const { rolesMap, users: allUsers } = await reloadRolesAndUsers({
          fetchRoles: fetchAllRoles, fetchUsers: fetchAllUsers, timeoutMs: AUTH_TIMEOUT_MS,
        });
        if (cancelled || loadedUserId.current !== uid) return;
        // Same data as on screen → keep the old object, so a refocus does not
        // re-render the whole ERP (no flicker, no needless work).
        if (rolesMap) setRolesState((prev) => sameData(prev, rolesMap) ? prev : rolesMap);
        if (allUsers) setUsersState((prev) => sameData(prev, allUsers) ? prev : allUsers);
        if (changed) setSupaUser(profile);
        return;
      }
      if (decision.action !== "signout") return;
      sessionTokenDropped();   // perf/login-fast-0102
      clearTimeout(retryTimer.current);
      retryAttempt.current = 0;
      loadSeq++; // drop any reload still in flight
      loadedUserId.current = null;   // first: the SIGNED_OUT this causes is ours, so it is final
      try { await c.auth.signOut({ scope: "local" }); } catch {}
      clearStoredSupabaseSession(safeLocalStorage());
      loadedUserId.current = null;
      lastRefreshToken.current = null;
      setSupaUser(null);
      setSession(null);
      setAuthLoadError(decision.message);
      setIsLoading(false);
    };
    accountCheckRef.current = checkAccount;
    const hasDom = typeof document !== "undefined" && typeof window !== "undefined";
    const isVisible = () => !hasDom || document.visibilityState !== "hidden";
    const onVisibility = () => { if (isVisible()) checkAccount(); };
    const onFocus = () => checkAccount();
    if (hasDom) {
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("focus", onFocus);
    }
    const accountTimer = setInterval(() => { if (isVisible()) checkAccount({ trigger: "timer" }); else missedTick = true; }, ACCOUNT_RECHECK_MS);
    const stopAccountCheck = () => {
      clearInterval(accountTimer);
      if (hasDom) {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("focus", onFocus);
      }
      accountCheckRef.current = null;
    };

    // Cap the initial-restore wait so a hung fetch doesn't leave the UI stuck on the
    // loading screen forever. If we haven't heard from Supabase in 8s, drop into the
    // login screen so the operator can act.
    const initialTimeout = setTimeout(() => {
      if (cancelled) return;
      setIsLoading((prev) => {
        if (!prev) return prev;
        setAuthLoadError("Session restore timed out. Please sign in.");
        return false;
      });
    }, 8000);

    c.auth.getSession().then(({ data, error }) => {
      clearTimeout(initialTimeout);
      // fix/idle-logout-1231 — the stored session could not be refreshed because of
      // the network / a server error (supabase-js keeps it stored): offer Retry,
      // do not drop the worker on the login form as if they were signed out.
      if (!data?.session && /Retryable/.test(error?.name)) {
        setAuthLoadError(ACCOUNT_LOAD_MSG);
        setIsLoading(false);
        return;
      }
      loadFromSession(data?.session);
    }).catch((err) => {
      clearTimeout(initialTimeout);
      if (cancelled) return;
      // getSession itself failed to reach Supabase → project URL is unreachable.
      // Surface the exact remediation so the operator doesn't chase a phantom
      // credential problem when the project itself is paused/deleted/misconfigured.
      const msg = String(err?.message || err);
      const isNetworkError = /fetch|network|failed to fetch|load failed|abort|resolve|dns|ENOTFOUND/i.test(msg);
      setAuthLoadError(isNetworkError
        ? "Cannot reach the authentication service. The Supabase project URL is unreachable — it may be paused, deleted, or misconfigured. Contact your administrator to restore the Supabase project or update the Vercel environment variables (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) and redeploy."
        : msg || "Failed to restore session.");
      setIsLoading(false);
    });

    // Filter noisy events: TOKEN_REFRESHED means the same session with a fresher token —
    // no need to re-fetch users/roles/profile. USER_UPDATED and PASSWORD_RECOVERY don't
    // affect the auth state we care about here either. Only re-run loadFromSession for
    // real transitions: initial hydration, sign-in, sign-out.
    // fix/idle-logout-1231 — supabase-js fired SIGNED_OUT on its own (one refresh
    // failed after the PC idled / slept, a 5xx / 429, a proxy page...) while a
    // worker is on screen and nobody pressed Logout. Refresh with the last token:
    // ok → stay exactly where they are (typed input kept); the server rejected the
    // refresh token (revoked / banned = disabled / deleted) → sign out with a
    // message; network / server trouble → stay and try again quietly.
    // Watcher round 1: ONE reconnect loop per tab (reconnect ref); while it runs the
    // data gate holds saves until the login is back (supabase/sessionGate.js) and the
    // sticky "Reconnecting…" bar shows (App.jsx). A token seen before a manual Logout
    // on this device (another tab) is never reused (usableRefreshToken). The loop
    // (sessionRecovery.js reconnectLoop) is loaded on demand; a failed load retries.
    const endSignedOut = () => {
      endReconnect(false);
      clearStoredSupabaseSession(safeLocalStorage());
      lastRefreshToken.current = null;
      loadFromSession(null);   // clears the user on screen (runs at once: no session → no await)
      setAuthLoadError(SESSION_ENDED_MSG);
    };
    const recoverUnexpectedSignOut = () => {
      if (reconnect.current) return;   // single flight: a second SIGNED_OUT joins the running loop
      const uid = loadedUserId.current;
      const ready = loadRecovery();
      const r = (reconnect.current = { ready });
      sessionHold.wait = (i, n, s) => ready.then((m) => m.hold(c, i, n, s));
      setSessionReconnecting(true);
      ready.then((m) => m.reconnectLoop({
        c, token: usableRefreshToken, delay: quietRetryDelay,
        live: () => reconnect.current === r && !cancelled && loadedUserId.current === uid,
        timer: (fn, ms) => { recoverTimer.current = setTimeout(fn, ms); },
        onOk: () => endReconnect(true), onAbort: () => endReconnect(false), onSignedOut: endSignedOut,
      }), () => {});   // chunk failed: held saves fail unsent; vite:preloadError self-heals; the 5-min check reconnects
    };

    const { data: listener } = c.auth.onAuthStateChange((event, sess) => {
      if (sess?.refresh_token) {
        lastRefreshToken.current = [sess.refresh_token, Date.now()];
        if (loadedUserId.current === sess.user?.id) endReconnect(true);   // same worker → reconnected
      }
      if (event === "SIGNED_OUT" && loadedUserId.current && loginBusy.current === 0) {
        recoverUnexpectedSignOut();
        return;
      }
      if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED" || event === "PASSWORD_RECOVERY") return;
      if (event === "SIGNED_IN" && loginBusy.current > 0) return;   // login() below loads it (no duplicate round-trips)
      // Tab refocus re-fires SIGNED_IN for the user already on screen → treat like TOKEN_REFRESHED.
      if (authEventAction(event, sess?.user?.id, loadedUserId.current, loginBusy.current) === "ignore") return;
      loadFromSession(sess);
    });
    unsub = () => { try { listener?.subscription?.unsubscribe(); } catch {} };

    return () => { cancelled = true; clearTimeout(initialTimeout); clearTimeout(retryTimer.current); endReconnect(false); loadRef.current = null; stopAccountCheck(); unsub(); };
  }, [SUPA]);

  // ── login ──────────────────────────────────────────────────────────────────
  const login = useCallback(async (username, password) => {
    if (typeof console !== "undefined") {
      console.info("[auth] login() called", { username, mode: SUPA ? "SUPABASE" : "LOCAL" });
    }
    if (SUPA) {
      loginBusy.current += 1;
      try {
      const c = getSupabase();
      if (!c) {
        console.warn("[auth] login: Supabase client null, returning error");
        return { success: false, error: "Supabase client not initialized." };
      }
      // Username-based login. Supabase Auth requires email under the hood, so:
      //   - If the user typed an email (contains '@'), use it as-is (legacy bootstrap admin@erp.shantaz.internal still works)
      //   - Otherwise synthesize the internal email format used by admin-create-user: {username}@users.shantaz.local
      // The synthetic domain is non-routable; users never see it.
      const raw = String(username || "").trim().toLowerCase();
      const email = raw.includes("@") ? raw : `${raw}@users.shantaz.local`;
      console.info("[auth] login: signing in", { input: raw, resolvedEmail: email, passwordLength: password?.length || 0 });
      signingIn(raw);   // perf/login-fast-0102 — the landing page's code warms during the password check
      let data, error;
      try {
        ({ data, error } = await withTimeout(c.auth.signInWithPassword({ email, password }), AUTH_TIMEOUT_MS));
      } catch (thrown) {
        if (isAuthTimeout(thrown)) return loginFailure("slow");
        // Supabase-js normally wraps network failures into `error`, but occasionally
        // the underlying fetch throws (e.g. AbortError, TypeError). Treat these
        // exactly like the SDK's own network-error path below.
        error = thrown;
      }
      console.info("[auth] login: signInWithPassword result", { hasUser: !!data?.user, errorMessage: error?.message, errorStatus: error?.status, errorName: error?.name });
      if (error || !data?.user) {
        // Differentiate infrastructure failures (DNS / project deleted / project
        // paused / offline / CORS / blocked network) from actual credential
        // rejections. Supabase-js returns:
        //   - status 400 + "Invalid login credentials" → real credential failure
        //   - status 400 + "Email not confirmed"       → account state issue
        //   - AuthRetryableFetchError or a plain TypeError with no status →
        //     the auth endpoint could not be reached (project URL doesn't
        //     resolve, project paused/deleted, or network is offline)
        // Prior behavior mapped every one of these to "Invalid username or
        // password", which masked project-outage failures as bad credentials —
        // the exact scenario that produced the current live-site symptom when
        // the Supabase project ref went NXDOMAIN.
        const msg    = String(error?.message || "");
        const status = error?.status;
        const name   = String(error?.name || "");
        const isCredentialError  = status === 400 && /invalid.*(login|credential|grant)/i.test(msg);
        const isEmailUnconfirmed = status === 400 && /email.*not.*confirm/i.test(msg);
        const isNetworkError     = (!status || status === 0)
          && (/fetch|network|failed to fetch|load failed|abort|resolve|dns|ENOTFOUND|ECONNREFUSED|ECONNRESET|getaddrinfo/i.test(msg)
              || /AuthRetryableFetchError|TypeError|NetworkError/.test(name));

        appendAudit({
          type: "login_failed", module: "Auth",
          action: `Failed login attempt: ${username}`,
          ref: username, user: username, userId: "",
          details: { status, name, message: msg }, // no password, ever
        });

        // One plain reason per failure (feat/user-mgmt-world-class): a disabled
        // login is banned in Supabase Auth (isBannedLoginError → "disabled");
        // wrong password, no internet, server busy and the rest each get their
        // own title + next step (LOGIN_ERRORS in userRules.js).
        const online = typeof navigator !== "undefined" && typeof navigator.onLine === "boolean" ? navigator.onLine : undefined;
        if (isEmailUnconfirmed) return loginFailure("unconfirmed");
        if (isNetworkError && !isCredentialError) return loginFailure(online === false ? "offline" : "unreachable");
        return loginFailure(classifyLoginError(error, { online }));
      }
      // Profile, roles and all users in ONE parallel round-trip (2026-11-04
      // perf/login-fast — was profile first, then roles + users).
      // Time-boxed (fix/phone-session): on a slow network show a clear message and
      // drop the half-made session on this device so the button can be pressed again.
      // perf/login-fast-0102 — the JWT exists now: the App chunk starts its table reads beside this check (shown
      // only once this user is accepted below), and the full user list no longer holds the login up (it is
      // set when it arrives; it is never a permission input). Profile + roles are still awaited, as before.
      sessionTokenReady(data.user.id);
      let profile, rolesMap;
      const account = loadAccountCritical({ uid: data.user.id, fetchProfile: () => fetchUserById(data.user.id), fetchRoles: fetchAllRoles, fetchUsers: fetchAllUsers });
      try {
        [profile, rolesMap] = await withTimeout(account.critical, AUTH_TIMEOUT_MS);
      } catch {
        sessionTokenDropped();
        try { await c.auth.signOut({ scope: "local" }); } catch {}
        clearStoredSupabaseSession(safeLocalStorage());
        return loginFailure("slow");
      }
      if (!profile) {
        sessionTokenDropped();
        await c.auth.signOut();
        return { ...loginFailure("server"), hint: "This login has no profile. Ask your admin.", error: "Could not open your account. This login has no profile. Ask your admin." };
      }
      if (profile.status === "disabled") {
        sessionTokenDropped();
        await c.auth.signOut();
        return loginFailure("disabled");
      }
      // Roles + all users (fetched above) are needed by the rest of the app. If roles
      // failed to load for a non-super-admin user, we CANNOT let the login "succeed" —
      // the user would land in a state where canView() returns false for every module
      // (silent lockout). Sign out and report the error so the operator sees a real
      // failure they can act on instead of a broken "logged in but Access Denied
      // everywhere" state.
      if (!rolesMap && profile.role !== "super_admin") {
        sessionTokenDropped();
        try { await c.auth.signOut(); } catch {}
        return loginFailure("server");
      }
      if (rolesMap) setRolesState(rolesMap);
      // perf/login-fast-0102 — the user list (no longer awaited above) is set when it arrives, for this login only.
      account.users.then((allUsers) => {
        if (loadedUserId.current !== profile.id) return;
        if (allUsers) setUsersState(allUsers);
        setUsersReady(true);
      });
      // Update last_login (best-effort)
      touchLastLogin(profile.id);
      // fix/idle-logout-1231 — a fresh login ends any reconnect still running on this tab.
      endReconnect(true);
      loadedUserId.current = profile.id;
      accountFreshAt.current = { check: Date.now(), roles: Date.now() };   // 2026-12-17 (scale)
      setSupaUser(profile);
      setSession({ userId: profile.id, loginTime: Date.now() });
      setAuthLoadError(null);
      appendAudit({
        type: "login", module: "Auth",
        action: `User signed in: ${profile.fullName}`,
        ref: profile.username, user: profile.fullName, userId: profile.id,
        role: rolesMap?.[profile.role]?.label || profile.role,
      });
      return { success: true };
      } finally { loginBusy.current -= 1; }
    }

    // ── Local (localStorage) path ─ unchanged behaviour ─────────────────────
    // Same as Supabase mode: the username is matched without case or spaces,
    // and a disabled login is told so (after the password check, like Supabase).
    const allUsers = getUsers();
    const wanted = normalizeLoginName(username);
    const user = allUsers.find((u) => normalizeLoginName(u.username) === wanted);
    if (!user) {
      appendAudit({
        type: "login_failed", module: "Auth",
        action: `Failed login attempt for username "${username}"`,
        ref: username, user: username, userId: "",
      });
      return loginFailure("wrong_password");
    }
    if (!checkPassword(password, user.password)) {
      appendAudit({
        type: "login_failed", module: "Auth",
        action: `Failed login attempt for "${user.fullName}"`,
        ref: user.username, user: user.fullName, userId: user.id,
      });
      return loginFailure("wrong_password");
    }
    if (user.status === "disabled") {
      appendAudit({
        type: "login_failed", module: "Auth",
        action: `Failed login attempt for "${user.fullName}" (login disabled)`,
        ref: user.username, user: user.fullName, userId: user.id,
      });
      return loginFailure("disabled");
    }
    const newSession = { userId: user.id, loginTime: Date.now() };
    saveSession(newSession);
    setSession(newSession);
    const updated = allUsers.map((u) =>
      u.id === user.id ? { ...u, lastLogin: new Date().toISOString() } : u
    );
    saveUsers(updated);
    setUsersState(updated);
    appendAudit({
      type: "login", module: "Auth",
      action: `User signed in: ${user.fullName}`,
      ref: user.username, user: user.fullName, userId: user.id,
      role: getRoleLabel(user, getRoles()),
    });
    return { success: true };
  }, [SUPA]);

  // ── logout ─────────────────────────────────────────────────────────────────
  const logout = useCallback(async () => {
    if (currentUser) {
      appendAudit({
        type: "logout", module: "Auth",
        action: `User signed out: ${currentUser.fullName}`,
        ref: currentUser.username, user: currentUser.fullName, userId: currentUser.id,
        role: getRoleLabel(currentUser, roles),
      });
    }
    if (SUPA) {
      const c = getSupabase();
      // A shared phone must never stay signed in as the previous worker: try the
      // server sign-out (time-boxed), then ALWAYS drop the session on this device,
      // even when the network call failed or hung (fix/phone-session).
      if (c) {
        // fix/idle-logout-1231 — scope "local": Logout ends THIS device's session
        // (and revokes its refresh token on the server). The default "global" scope
        // also threw every other PC / phone signed in with the same ID back to the
        // login page at its next 5-minute account check.
        // A failed / hung call still ends here: the stored session is cleared below.
        loadedUserId.current = null;   // first: the SIGNED_OUT this causes is ours, so it is final
        try { await withTimeout(c.auth.signOut({ scope: "local" }), LOGOUT_TIMEOUT_MS); } catch {}
      }
      clearStoredSupabaseSession(safeLocalStorage());
      sessionTokenDropped();   // perf/login-fast-0102
      try { localStorage.setItem("erp_logged_out_at", Date.now()); } catch {}   // other tabs: never bring this login back (LOGGED_OUT_KEY)
      loadedUserId.current = null;
      lastRefreshToken.current = null;
      endReconnect(false);
      clearTimeout(retryTimer.current);
      retryAttempt.current = 0;
      setUsersReady(false);   // perf/login-fast-0102 — the next login reads its own list
      setSupaUser(null);
      setSession(null);
      setAuthLoadError(null);
    } else {
      clearSession();
      setSession(null);
    }
  }, [currentUser, roles, SUPA]);

  // Retry initial session restore after a transient failure (used by the auth error screen).
  // Same rules as the automatic reload (decideSessionLoad): a failed or empty
  // retry never signs out a worker who is already loaded.
  const retryAuthLoad = useCallback(async () => {
    if (!SUPA) return;
    const c = getSupabase();
    if (!c) return;
    setAuthLoadError(null);
    if (!loadedUserId.current) setIsLoading(true);
    try {
      const { data } = await withTimeout(c.auth.getSession(), AUTH_TIMEOUT_MS);
      if (loadRef.current) { await loadRef.current(data?.session); return; }
      setIsLoading(false);
    } catch (err) {
      if (!loadedUserId.current) setAuthLoadError(isAuthTimeout(err) ? SLOW_NETWORK_MSG : (err?.message || "Retry failed."));
      setIsLoading(false);
    }
  }, [SUPA]);

  // ── Permissions ────────────────────────────────────────────────────────────
  const canDo = useCallback(
    (module, action) => resolveCanDo(currentUser, roles, module, action),
    [currentUser, roles]
  );
  const canView = useCallback(
    (page) => resolveCanView(currentUser, roles, page),
    [currentUser, roles]
  );

  // ── User / Role mutators (local mode only; Supabase mode needs Edge Functions) ─
  const setUsers = useCallback((updater) => {
    setUsersState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (!SUPA) saveUsers(next);
      return next;
    });
  }, [SUPA]);

  // Legacy bulk setter — kept for backwards compatibility. In Supabase mode this
  // is the diff-based fire-and-forget path (less safe). Prefer the explicit
  // createRoleSupa / updateRoleSupa / deleteRoleSupa methods below.
  const setRoles = useCallback((updater) => {
    setRolesState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (!SUPA) saveRoles(next);
      return next;
    });
  }, [SUPA]);

  // Explicit async role mutators — these AWAIT Supabase, only patch local state on success.
  // Used by RoleManagementPage so create/update/delete reliably persist before UI refreshes.
  const createRoleSupa = useCallback(async (key, role) => {
    if (!SUPA) { setRolesState((prev) => ({ ...prev, [key]: role })); saveRoles({ ...roles, [key]: role }); return { success: true }; }
    const res = await createRole(key, role);
    if (!res.success) return res;
    setRolesState((prev) => ({ ...prev, [key]: role }));
    return res;
  }, [SUPA, roles]);

  const updateRoleSupa = useCallback(async (key, role) => {
    if (!SUPA) { setRolesState((prev) => ({ ...prev, [key]: role })); saveRoles({ ...roles, [key]: role }); return { success: true }; }
    const res = await updateRole(key, role);
    if (!res.success) return res;
    setRolesState((prev) => ({ ...prev, [key]: role }));
    return res;
  }, [SUPA, roles]);

  const deleteRoleSupa = useCallback(async (key) => {
    if (!SUPA) {
      setRolesState((prev) => { const next = { ...prev }; delete next[key]; return next; });
      saveRoles(Object.fromEntries(Object.entries(roles).filter(([k]) => k !== key)));
      return { success: true };
    }
    const res = await deleteRole(key);
    if (!res.success) return res;
    setRolesState((prev) => { const next = { ...prev }; delete next[key]; return next; });
    return res;
  }, [SUPA, roles]);

  const resetPassword = useCallback((userId, newPassword) => {
    if (SUPA) {
      if (typeof console !== "undefined") {
        // eslint-disable-next-line no-console
        console.warn("[auth] resetPassword: Supabase mode requires the admin-reset-password Edge Function. Local state updated for UI only.");
      }
    }
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, password: hashPassword(newPassword) } : u)));
  }, [setUsers, SUPA]);

  // Re-check the signed-in account now (e.g. after the server refused a write).
  // Same rules as the refocus check: only a definitive answer signs out.
  const recheckAccount = useCallback(() => { accountCheckRef.current?.({ trigger: "denied" }); }, []);

  const roleLabel = currentUser ? getRoleLabel(currentUser, roles) : "";
  const roleColor = currentUser ? getRoleColor(currentUser, roles) : "#B01218";
  const roleIcon  = currentUser ? getRoleIcon(currentUser, roles)  : "👤";

  return (
    <AuthContext.Provider
      value={{
        currentUser, session, login, logout,
        canDo, canView,
        users, setUsers, roles, setRoles,
        usersReady,          // perf/login-fast-0102 — the user list has arrived (Supabase: a moment after Sign In)
        createRoleSupa, updateRoleSupa, deleteRoleSupa,
        resetPassword,
        roleLabel, roleColor, roleIcon,
        isLoading,           // true while Supabase restores the initial session
        authLoadError,       // non-null when session restore failed (roles/profile/timeout)
        retryAuthLoad,       // retries the failed session restore
        recheckAccount,      // re-checks the account row (deactivated → sign out)
        supabaseMode: SUPA,  // useful for UI hints
        sessionReconnecting, // fix/idle-logout-1231 — the login is being reconnected (saves wait)
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
