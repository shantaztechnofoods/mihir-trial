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
//     or the stored session changing (the `storage` event) — saves still waiting fail
//     with USER_SWITCHED_MSG, the realtime channels are dropped and A's tab does a FULL
//     reload with the notice "Now signed in as <name>" (never an in-place load).
//  3. B's stored session is NOT cleared, so B stays signed in in B's tab. A reconnect
//     refresh with A's old token never overwrites B's stored login (guardRefresh).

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
 * auth.refreshSession with an explicit refresh token (the reconnect's fallback when
 * this browser had no stored login) can take up to 20 s. If another worker signs in
 * meanwhile, the normal call would then SAVE this tab's refreshed login over theirs
 * (and broadcast it), throwing them out. This wrapper runs that call without
 * touching the shared storage or the other tabs, and saves the result only if the
 * stored login is still empty or still this worker's; otherwise it keeps theirs and
 * answers with a non-rejection error (this tab then signs out via onForeign).
 * Calls without an explicit token (refresh the stored login) are unchanged.
 */
export function guardRefresh(auth, onForeign) {
  const orig = auth && auth.refreshSession;
  if (!auth) return;
  auth.onForeignLogin = onForeign;   // the latest watcher signs this tab out
  if (typeof orig !== "function" || orig.guarded) return;
  const wrapped = async function (arg) {
    if (!arg || !arg.refresh_token || !auth.storage || !auth.storageKey) return orig.call(auth, arg);
    const real = auth.storage, bc = auth.broadcastChannel, mem = new Map();
    auth.storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, v); }, removeItem: (k) => { mem.delete(k); } };
    auth.broadcastChannel = null;
    let res;
    try { res = await orig.call(auth, arg); } finally { auth.storage = real; auth.broadcastChannel = bc; }
    const got = res && res.data && res.data.session && res.data.session.user && res.data.session.user.id;
    if (!got) return res;
    let now = null;
    try { now = storedSessionUserId(await real.getItem(auth.storageKey)); } catch { now = null; }
    if (isUserSwitch(got, now)) {                       // another worker's login is stored now: keep it
      try { auth.onForeignLogin(); } catch { /* still refuse */ }
      return { data: { session: null, user: null }, error: switchedError() };
    }
    for (const [k, v] of mem) await real.setItem(k, v);
    return res;
  };
  wrapped.guarded = true;
  auth.refreshSession = wrapped;   // stays installed: it only ever protects the stored login
}

const switchedError = () => Object.assign(new Error(USER_SWITCHED_MSG), { name: "UserSwitchedError", status: 409, code: "user_switched" });

/** Key of the one-time notice the reloaded tab shows (App.jsx reads and removes it). */
export const SWITCH_NOTICE_KEY = "erp_user_switched_notice";

/** A readable name for the login that took over: full name, else the user name. */
export function loginName(sess) {
  const u = (sess && sess.user) || {};
  const md = u.user_metadata || {};
  return String(md.full_name || md.fullName || md.username || String(u.email || "").split("@")[0] || "another user");
}

/** What the reloaded tab says (owner 2027-01-01: one worker per browser). */
export const switchNotice = (name) => `Now signed in as ${name}. Another user signed in on this computer — the previous login's unsaved work was NOT saved.`;

/**
 * Watch this tab for another user signing in while uidRef.current is on screen, and
 * install the request check (client.js sessionHold.guard). On a switch: saves still
 * waiting fail with USER_SWITCHED_MSG, this tab's realtime channels are dropped (the
 * socket does not go through fetch), a one-time notice "Now signed in as <name>" is
 * kept in sessionStorage and the tab does a FULL reload — never an in-place load, so
 * nothing of the previous worker's screen (open page, popups, typed input) carries
 * over to the new login. The other worker's stored login is never touched.
 * dead() — true once AuthContext's effect is gone: everything switches itself off.
 * env = { win, store (sessionStorage), reload() } — injectable for tests.
 * Returns stop().
 */
export function watchUser(c, uidRef, holder, dead = () => false, env = {}) {
  const win = env.win !== undefined ? env.win : (typeof window !== "undefined" ? window : null);
  const store = env.store !== undefined ? env.store : (typeof sessionStorage !== "undefined" ? sessionStorage : null);
  const reload = env.reload || (() => { try { win.location.reload(); } catch { /* not a browser */ } });
  const getUid = () => (dead() ? null : uidRef.current);   // AuthContext's loadedUserId ref
  const state = { switches: 0 };
  let gone = false;
  const switched = (sess) => {
    if (gone || !getUid()) return;
    gone = true;
    state.switches += 1;
    try { c.removeAllChannels(); } catch { /* no realtime */ }
    try { if (store) store.setItem(SWITCH_NOTICE_KEY, switchNotice(loginName(sess))); } catch { /* still reload */ }
    Promise.resolve().then(reload);   // after the refused / failed saves have settled
  };
  const check = (sess) => { if (isUserSwitch(getUid(), sess && sess.user && sess.user.id)) switched(sess); };
  let sub = null;
  const onAuth = (_event, sess) => { if (dead()) { stop(); return; } check(sess); };
  try { sub = c.auth.onAuthStateChange(onAuth).data.subscription; } catch { sub = null; }
  const onStorage = (e) => {
    if (!e || e.key !== SESSION_STORAGE_KEY || !e.newValue) return;
    let sess = null;
    try { const v = JSON.parse(e.newValue); sess = (v && (v.currentSession || v)) || null; } catch { sess = null; }
    if (sess && !(sess.user && sess.user.id)) sess = { ...sess, user: { id: tokenUserId(sess.access_token) } };
    check(sess);
  };
  if (win && win.addEventListener) win.addEventListener("storage", onStorage);
  guardRefresh(c.auth, () => switched(null));
  const guard = guardFetch(getUid, () => switched(null), state, holder);
  holder.guard = guard;
  function stop() {
    try { if (sub) sub.unsubscribe(); } catch { /* already gone */ }
    if (win && win.removeEventListener) win.removeEventListener("storage", onStorage);
    if (holder.guard === guard) holder.guard = null;
  }
  return stop;
}
