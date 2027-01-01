// fix/idle-logout-1231 (owner, Live, 2026-12-31 15:09 / 15:11): a PC left idle for
// ~5 minutes went back to the login page and lost what the worker typed. The owner:
// once signed in, the login page must never come back until the worker presses
// Logout. Only exceptions: the admin disabled / deleted the account, or the
// refresh token is truly revoked.
//
// These tests drive the real decision code with a fake supabase client that
// behaves like auth-js 2.106 (getUser → /user, refreshSession → /token rotation).
// The full AuthProvider behaviour (fails on origin/main by BEHAVIOUR, not a missing
// file) is in tests/idleLogoutProvider.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runAccountCheck, recoverSession, isRefreshRejected, needsRefresh } from "../src/auth/sessionRecovery.js";
import { decideAccountCheck, SESSION_ENDED_MSG, DEACTIVATED_MSG } from "../src/auth/sessionDecisions.js";

const auth = readFileSync(new URL("../src/auth/AuthContext.jsx", import.meta.url), "utf8");
const U = "piyush-1";

const apiErr = (status, code, message = code) => ({ name: "AuthApiError", status, code, message });
const missing = () => ({ name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" });

// A tiny Auth server + client. `server.valid` = refresh tokens the server accepts.
function fakeClient({ accessOk = true, stored = true, refreshMode = "ok", banned = false, row = { id: U, status: "active" } } = {}) {
  const server = { valid: new Set(["rt-1"]), n: 1 };
  const state = { session: stored ? { access_token: "at-1", refresh_token: "rt-1", user: { id: U } } : null, accessOk };
  const log = [];
  const client = {
    auth: {
      async getUser() {
        log.push("getUser");
        if (!state.session) return { data: { user: null }, error: missing() };
        if (banned) return { data: { user: null }, error: apiErr(403, "user_banned", "User is banned") };
        if (!state.accessOk) return { data: { user: null }, error: apiErr(401, undefined, "JWT expired") };
        return { data: { user: { id: U } }, error: null };
      },
      async refreshSession(arg) {
        const token = arg?.refresh_token || state.session?.refresh_token;
        log.push(`refresh:${token || "none"}`);
        if (!token) return { data: { session: null }, error: missing() };
        if (refreshMode === "network") throw Object.assign(new Error("Failed to fetch"), { name: "AuthRetryableFetchError", status: 0 });
        if (refreshMode === "server500") return { data: { session: null }, error: apiErr(500, "unexpected_failure", "Internal error") };
        if (refreshMode === "rate429") return { data: { session: null }, error: apiErr(429, "over_request_rate_limit", "Too many requests") };
        if (banned) return { data: { session: null }, error: apiErr(400, "user_banned", "User is banned") };
        if (!server.valid.has(token)) return { data: { session: null }, error: apiErr(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found") };
        server.valid.delete(token);
        server.n += 1;
        const next = `rt-${server.n}`;
        server.valid.add(next);
        state.session = { access_token: `at-${server.n}`, refresh_token: next, user: { id: U } };
        state.accessOk = true;
        return { data: { session: state.session }, error: null };
      },
    },
  };
  const fetchProfile = async () => ({ user: row, error: null });
  return { client, server, state, log, fetchProfile };
}

const check = async (f, extra = {}) => decideAccountCheck(await runAccountCheck({ client: f.client, uid: U, fetchProfile: f.fetchProfile, timeoutMs: 2000, ...extra }));

test("owner's case: idle 5 min, access token expired, refresh token valid → STAYS signed in", async () => {
  const f = fakeClient({ accessOk: false });
  const d = await check(f);
  assert.equal(d.action, "ok", "must not go back to the login page");
  assert.deepEqual(f.log, ["getUser", "refresh:rt-1", "getUser"]);
  assert.equal(f.state.session.refresh_token, "rt-2", "the session was refreshed");
  // what main did with the same answer: sign out on the first 401
  assert.equal(decideAccountCheck({ loadedUserId: U, authError: apiErr(401, undefined, "JWT expired") }).action, "signout");
});

test("revoked refresh token (Logout elsewhere / password reset) → signs out with a message", async () => {
  const f = fakeClient({ accessOk: false });
  f.server.valid.clear();
  const d = await check(f);
  assert.equal(d.action, "signout");
  assert.equal(d.message, SESSION_ENDED_MSG);
});

test("disabled account → still signs out (banned at Auth, or row disabled)", async () => {
  const banned = await check(fakeClient({ banned: true }));
  assert.equal(banned.action, "signout");
  const rowDisabled = await check(fakeClient({ row: { id: U, status: "disabled" } }));
  assert.equal(rowDisabled.action, "signout");
  assert.equal(rowDisabled.message, DEACTIVATED_MSG);
  const deleted = await check(fakeClient({ row: null }));
  assert.equal(deleted.action, "signout");
});

test("network down / 5xx / 429 while refreshing → stays signed in (retry later)", async () => {
  for (const refreshMode of ["network", "server500", "rate429"]) {
    const d = await check(fakeClient({ accessOk: false, refreshMode }));
    assert.equal(d.action, "stay", refreshMode);
  }
});

test("supabase-js already dropped the stored session → refreshed with the last token seen", async () => {
  const f = fakeClient({ stored: false });
  const d = await check(f, { refreshToken: "rt-1" });
  assert.equal(d.action, "ok");
  assert.deepEqual(f.log, ["getUser", "refresh:none", "refresh:rt-1", "getUser"]);
});

test("recoverSession: ok / stay / signout", async () => {
  const ok = fakeClient({ stored: false });
  assert.equal((await recoverSession({ refresh: (a) => ok.client.auth.refreshSession(a), refreshToken: "rt-1" })).action, "ok");
  const down = fakeClient({ stored: false, refreshMode: "network" });
  assert.equal((await recoverSession({ refresh: (a) => down.client.auth.refreshSession(a), refreshToken: "rt-1" })).action, "stay");
  const gone = fakeClient({ stored: false });
  gone.server.valid.clear();
  assert.equal((await recoverSession({ refresh: (a) => gone.client.auth.refreshSession(a), refreshToken: "rt-1" })).action, "signout");
  // a hung refresh is a timeout → stay
  const hung = await recoverSession({ refresh: () => new Promise(() => {}), refreshToken: "rt-1", timeoutMs: 20 });
  assert.equal(hung.action, "stay");
});

test("isRefreshRejected / needsRefresh: only real server rejections end a session", () => {
  assert.equal(isRefreshRejected(apiErr(400, "refresh_token_not_found")), true);
  assert.equal(isRefreshRejected(apiErr(400, "refresh_token_already_used")), true);
  assert.equal(isRefreshRejected(apiErr(400, "user_banned")), true);
  assert.equal(isRefreshRejected(apiErr(403, "user_not_found")), true);
  assert.equal(isRefreshRejected(missing()), true);
  assert.equal(isRefreshRejected(apiErr(500, "unexpected_failure")), false);
  assert.equal(isRefreshRejected(apiErr(429, "over_request_rate_limit")), false);
  assert.equal(isRefreshRejected({ name: "AuthRetryableFetchError", status: 0 }), false);
  assert.equal(isRefreshRejected({ name: "AuthUnknownError", status: 200, message: "Unexpected token <" }), false);
  assert.equal(isRefreshRejected({ name: "TimeoutError" }), false);
  assert.equal(isRefreshRejected(null), false);
  assert.equal(needsRefresh(apiErr(401, undefined, "JWT expired")), true);
  assert.equal(needsRefresh(apiErr(403, "bad_jwt")), true);
  assert.equal(needsRefresh(missing()), true);
  assert.equal(needsRefresh({ name: "AuthRetryableFetchError", status: 0 }), false);
  assert.equal(needsRefresh(apiErr(502, undefined)), false);
});

test("AuthContext: checkAccount refreshes first; a SIGNED_OUT nobody asked for starts ONE reconnect", () => {
  const chk = auth.slice(auth.indexOf("const checkAccount"), auth.indexOf("accountCheckRef.current = checkAccount"));
  assert.match(chk, /runAccountCheck\(\{ client: c, uid, fetchProfile: fetchUserProfile, refreshToken: usableRefreshToken/);
  assert.doesNotMatch(chk, /withTimeout\(c\.auth\.getUser\(\)/, "no raw getUser verdict any more");
  // listener: remembers the refresh token (+ when) and recovers an unexpected SIGNED_OUT
  assert.match(auth, /lastRefreshToken\.current = \[sess\.refresh_token, Date\.now\(\)\];/);
  assert.match(auth, /if \(event === "SIGNED_OUT" && loadedUserId\.current && loginBusy\.current === 0\) \{\s*recoverUnexpectedSignOut\(\);/);
  const rec = auth.slice(auth.indexOf("const recoverUnexpectedSignOut"), auth.indexOf("const { data: listener }"));
  assert.match(rec, /if \(reconnect\.current\) return;/, "single flight");
  assert.match(rec, /sessionHold\.wait = \(i, n, s\) => ready\.then\(\(m\) => m\.hold\(c, i, n, s\)\);/, "saves wait from the first moment");
  assert.match(rec, /setSessionReconnecting\(true\);/);
  assert.match(rec, /m\.reconnectLoop\(\{/);
  // our own sign-outs are marked, so their SIGNED_OUT stays final
  // (loadedUserId is cleared BEFORE each of our own auth.signOut calls)
  assert.equal((auth.match(/loadedUserId\.current = null;   \/\/ first: the SIGNED_OUT this causes is ours, so it is final\s*try \{ await (withTimeout\()?c\.auth\.signOut\(\{ scope: "local" \}\)/g) || []).length, 3);
  // a page load whose refresh hit the network shows Retry, not the bare login form
  assert.match(auth, /if \(!data\?\.session && \/Retryable\/\.test\(error\?\.name\)\) \{/);
  assert.match(auth, /const loadRecovery = \(\) => import\("\.\/sessionRecovery\.js"\);/);
  // The on-demand chunk failing to load (stale deploy / weak wifi): Vite 5's preload
  // wrapper fires vite:preloadError (utils/selfHeal.js reloads, unsaved-input guard);
  // held saves fail UNSENT, nobody is signed out, and the next 5-minute check reconnects.
  assert.match(rec, /\}\), \(\) => \{\}\);   \/\/ chunk failed: held saves fail unsent; vite:preloadError self-heals; the 5-min check reconnects/);
  assert.match(chk, /\} catch \{\s*checked = \{ loadedUserId: uid, failed: true \};/, "a failed load of the check = stay");
});

test("the sticky Reconnecting bar is in the app shell; saves hold in client.js while it shows", () => {
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /\{sessionReconnecting && \(\s*<div role="status" aria-live="polite" data-testid="session-reconnecting"/);
  // the text lives in App.jsx itself (importing it from sessionGate.js would pull the
  // on-demand chunk into every page chunk's preload list)
  assert.match(app, /\{"Reconnecting… your work is safe — don't close this page"\}/);
  assert.doesNotMatch(app, /from "\.\.\/supabase\/sessionGate\.js"/);
  const client = readFileSync(new URL("../src/supabase/client.js", import.meta.url), "utf8");
  // fix/session-user-race-0101 — the user-switch guard (sessionUserGuard.guardFetch) runs first and
  // itself passes every request through sessionHold.wait, so saves still hold while reconnecting
  // (proven end to end in tests/sessionUserSwitch.test.mjs).
  assert.match(client, /global: \{ fetch: makeTimeoutFetch\(typeof fetch === "function" \? fetch\.bind\(globalThis\) : null, \{ hold: \(\) => sessionHold\.guard \|\| sessionHold\.wait \}\) \}/);
});

test("Logout ends only THIS device's session (scope local), never every PC on the same ID", () => {
  const lo = auth.slice(auth.indexOf("const logout = useCallback"), auth.indexOf("const retryAuthLoad"));
  assert.match(lo, /withTimeout\(c\.auth\.signOut\(\{ scope: "local" \}\), LOGOUT_TIMEOUT_MS\)/);
  assert.doesNotMatch(lo, /c\.auth\.signOut\(\)/, "default scope is global");
  assert.match(lo, /clearStoredSupabaseSession\(safeLocalStorage\(\)\)/, "the shared-phone guard stays");
  assert.match(lo, /localStorage\.setItem\("erp_logged_out_at", Date\.now\(\)\)/, "other tabs never bring this login back");
});
