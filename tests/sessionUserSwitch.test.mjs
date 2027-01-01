// fix/session-user-race-0101 (owner 2027-01-01 10:15: "अपने लॉग आउट वाला ... या लॉगिन वाला, वो तो होना ही
// नहीं चाहिए ... उसके ऊपर ध्यान से काम करो। और ये एक ही वक्त लॉगिन वाला भी वो कर दो").
//
// Security audit on main 1ca2f611 (MEDIUM): on a shared PC worker A's login drops and A's tab
// reconnects, holding A's saves; worker B signs in in another tab (one browser = ONE stored
// session). A's reconnect refreshed the STORED session — B's — and released A's held saves with
// B's token. Also A's open tab quietly became B's (or kept saving with B's token).
//
// These tests drive the REAL code: sessionRecovery.js (reconnect loop + hold), supabase/sessionGate.js,
// supabase/timeoutFetch.js and the new auth/sessionUserGuard.js, plus the real AuthProvider
// (tests/helpers/authProviderHarness.mjs). On origin/main the AuthProvider tests fail on BEHAVIOUR
// (A's tab turns into B / the held save goes out with B's token); the guard module does not exist.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { loadAuthContext, tick } from "./helpers/authProviderHarness.mjs";

const A = "worker-a";
const B = "worker-b";
const MSG_RE = /another user signed in on this computer/;
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const jwt = (sub, n = 1) => `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub, role: "authenticated", n })}.sig${n}`;
const REST = "https://x.supabase.co/rest/v1/inward_log";

// ── a browser: ONE stored session shared by every tab, auth-js-like ─────────────────────────
function browser() {
  const server = { valid: new Map(), n: 0 };   // refresh token → user id
  const mint = (uid) => { server.n += 1; const rt = `rt-${server.n}`; server.valid.set(rt, uid); return { access_token: jwt(uid, server.n), refresh_token: rt, user: { id: uid } }; };
  const st = { session: null, cbs: [], log: [], mode: "ok" };
  const emit = (ev, s) => st.cbs.slice().forEach((cb) => cb(ev, s));
  const client = {
    auth: {
      async getSession() { return { data: { session: st.session }, error: null }; },
      onAuthStateChange(cb) { st.cbs.push(cb); return { data: { subscription: { unsubscribe() { st.cbs = st.cbs.filter((x) => x !== cb); } } } }; },
      async refreshSession(arg) {
        const token = arg?.refresh_token || st.session?.refresh_token;
        st.log.push(`refresh:${token || "none"}`);
        if (!token) return { data: { session: null }, error: { name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" } };
        if (st.mode === "network") return { data: { session: null }, error: { name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" } };
        const uid = server.valid.get(token);
        if (!uid) return { data: { session: null }, error: { name: "AuthApiError", status: 400, code: "refresh_token_not_found", message: "Invalid Refresh Token" } };
        server.valid.delete(token);
        st.session = mint(uid);
        emit("TOKEN_REFRESHED", st.session);       // auth-js notifies this tab's listeners before returning
        return { data: { session: st.session }, error: null };
      },
    },
  };
  // Another tab signs in: the stored session becomes that user's (this tab hears it later, if at all).
  const otherTabSignsIn = (uid) => { st.session = mint(uid); return st.session; };
  return { client, st, emit, mint, otherTabSignsIn };
}

// ── pure pieces ──────────────────────────────────────────────────────────────────────────────
test("guard helpers: user ids from tokens, stored sessions and request headers", async () => {
  const g = await import("../src/auth/sessionUserGuard.js");
  assert.equal(g.isUserSwitch(A, B), true);
  assert.equal(g.isUserSwitch(A, A), false);
  assert.equal(g.isUserSwitch(null, B), false, "nobody on screen → never a switch");
  assert.equal(g.isUserSwitch(A, null), false, "no user in the session → not a switch");
  assert.equal(g.tokenUserId(jwt(B)), B);
  assert.equal(g.tokenUserId("not-a-jwt"), null);
  assert.equal(g.tokenUserId(null), null);
  assert.equal(g.storedSessionUserId(JSON.stringify({ access_token: jwt(B), user: { id: B } })), B);
  assert.equal(g.storedSessionUserId(JSON.stringify({ access_token: jwt(B) })), B, "falls back to the token's sub");
  assert.equal(g.storedSessionUserId("{broken"), null);
  assert.equal(g.requestUserId(REST, { headers: new Headers({ Authorization: `Bearer ${jwt(B)}` }) }), B);
  assert.equal(g.requestUserId(REST, { headers: { Authorization: `Bearer ${jwt(A)}` } }), A);
  assert.equal(g.requestUserId(REST, {}), null);
  assert.match(g.USER_SWITCHED_MSG, /^Not saved — another user signed in on this computer/);
});

// The client.js fetch path: makeTimeoutFetch(base, { hold: () => holder.guard || holder.wait }).
async function fetchPath() {
  const { makeTimeoutFetch } = await import("../src/supabase/timeoutFetch.js");
  const holder = { wait: null, guard: null };
  const sent = [];
  const base = async (input, init) => { sent.push({ url: String(input), auth: new Headers(init?.headers).get("Authorization") }); return { ok: true }; };
  const f = makeTimeoutFetch(base, { hold: () => holder.guard || holder.wait });
  return { holder, sent, f };
}

test("idle tab: while A is on screen a save carrying B's token is NOT sent (fails, A's tab signs out)", async () => {
  const g = await import("../src/auth/sessionUserGuard.js");
  const { holder, sent, f } = await fetchPath();
  const br = browser();
  const ref = { current: A };
  const switches = [];
  const stop = g.watchUser(br.client, ref, (m) => { switches.push(m); ref.current = null; }, holder, null);
  assert.equal(typeof holder.guard, "function", "the request check is installed");
  await f(REST, { method: "POST", headers: new Headers({ Authorization: `Bearer ${jwt(A)}` }) });
  assert.equal(sent.length, 1, "A's own save goes out");
  await assert.rejects(f(REST, { method: "POST", headers: new Headers({ Authorization: `Bearer ${jwt(B)}` }) }), MSG_RE);
  assert.equal(sent.length, 1, "B's token never leaves the browser for A's save");
  assert.equal(switches.length, 1, "A's tab is signed out once");
  // With nobody on screen (login page) requests behave exactly as before.
  await f(REST, { method: "GET", headers: new Headers({ Authorization: `Bearer ${jwt(B)}` }) });
  await f("https://x.supabase.co/auth/v1/token?grant_type=password", { method: "POST" });
  assert.equal(sent.length, 3);
  stop();
  assert.equal(holder.guard, null, "stop() removes the check");
});

test("auth event / storage event for another user → A's tab signs out; same user or Logout → nothing", async () => {
  const g = await import("../src/auth/sessionUserGuard.js");
  const br = browser();
  const listeners = {};
  const win = { addEventListener: (k, fn) => { listeners[k] = fn; }, removeEventListener: (k) => { delete listeners[k]; } };
  const ref = { current: A };
  const seen = [];
  const stop = g.watchUser(br.client, ref, (m) => seen.push(m), { wait: null }, win);
  br.emit("SIGNED_IN", { user: { id: A } });          // tab refocus, same worker
  br.emit("TOKEN_REFRESHED", { user: { id: A } });
  listeners.storage({ key: g.SESSION_STORAGE_KEY, newValue: JSON.stringify({ access_token: jwt(A), user: { id: A } }) });
  listeners.storage({ key: g.SESSION_STORAGE_KEY, newValue: null });   // a Logout in another tab (handled elsewhere)
  listeners.storage({ key: "something_else", newValue: JSON.stringify({ user: { id: B } }) });
  assert.deepEqual(seen, [], "no false alarm");
  br.emit("SIGNED_IN", { user: { id: B } });          // supabase-js BroadcastChannel from B's tab
  assert.equal(seen.length, 1);
  assert.match(seen[0], MSG_RE);
  listeners.storage({ key: g.SESSION_STORAGE_KEY, newValue: JSON.stringify({ access_token: jwt(B), user: { id: B } }) });
  assert.equal(seen.length, 2, "the storage event is caught too (browsers without BroadcastChannel)");
  stop();
  assert.equal(listeners.storage, undefined, "stop() removes the storage listener");
  assert.equal(br.st.cbs.length, 0, "stop() removes the auth listener");
});

// ── the audited race, with the REAL reconnect loop + gate + hold ─────────────────────────────
async function raceSetup({ emitsRefresh = true } = {}) {
  const g = await import("../src/auth/sessionUserGuard.js");
  const rec = await import("../src/auth/sessionRecovery.js");
  const { holder, sent, f } = await fetchPath();
  rec.sessionGate.open();                              // a clean gate for each test
  const br = browser();
  if (!emitsRefresh) {   // worst case: this tab hears NO auth event at all for B
    const orig = br.client.auth.refreshSession;
    br.client.auth.refreshSession = async (a) => { const cbs = br.st.cbs; br.st.cbs = []; try { return await orig(a); } finally { br.st.cbs = cbs; } };
  }
  br.st.session = br.mint(A);
  const ref = { current: A };
  const events = [];
  const onSwitch = (m) => { events.push(["switch", m]); ref.current = null; };
  const stop = g.watchUser(br.client, ref, onSwitch, holder, null);
  // AuthContext.recoverUnexpectedSignOut: close the gate, hold saves, run the loop.
  holder.wait = (i, n, s) => rec.hold(br.client, i, n, s);
  const loop = (uid) => rec.reconnectLoop({
    c: br.client, token: () => null, delay: () => 5,
    live: () => ref.current === uid,
    timer: (fn, ms) => setTimeout(fn, ms),
    onOk: () => { events.push(["ok"]); holder.wait = null; rec.endGate(true); },
    onAbort: () => { events.push(["abort"]); holder.wait = null; rec.endGate(false); },
    onSignedOut: () => { events.push(["signedout"]); holder.wait = null; rec.endGate(false); },
  });
  return { g, rec, holder, sent, f, br, ref, events, loop, stop };
}

test("RACE: A's held save is never sent with B's token; it fails with the plain message (auth event path)", async () => {
  const t = await raceSetup();
  t.br.st.mode = "network";
  const pending = t.loop(A);                           // A's login dropped; the gate closes
  const save = t.f(REST, { method: "POST", headers: new Headers({ Authorization: "Bearer anon" }) });
  let err = null; save.catch((e) => { err = e; });
  await tick(5);
  assert.equal(t.sent.length, 0, "A's save is held");
  t.br.otherTabSignsIn(B);                             // worker B signs in in another tab
  const logAtB = t.br.st.log.length;
  t.br.st.mode = "ok";                                 // network back: the loop refreshes the STORED session (B's)
  await pending; await tick(40);
  assert.ok(err, "the held save failed");
  assert.match(err.message, MSG_RE);
  assert.ok(!t.sent.some((s) => s.auth === `Bearer ${t.br.st.session.access_token}`), "B's token was never used for A's save");
  assert.equal(t.sent.length, 0, "nothing was sent at all");
  assert.equal(t.events.filter((e) => e[0] === "switch").length, 1, "A's tab is signed out (once)");
  assert.ok(!t.events.some((e) => e[0] === "ok"), "the reconnect is not reported as ok for A");
  assert.ok(!t.br.st.log.slice(logAtB).includes("refresh:rt-1"), "A's old refresh token was not used afterwards (that would throw B out)");
  t.stop(); t.rec.endGate(false);
});

test("RACE, worst case: no auth event reaches this tab, the gate opens — the save still refuses B's token", async () => {
  const t = await raceSetup({ emitsRefresh: false });
  t.br.st.mode = "network";
  const pending = t.loop(A);
  const save = t.f(REST, { method: "POST", headers: new Headers({ Authorization: "Bearer anon" }) });
  let err = null; save.catch((e) => { err = e; });
  await tick(5);
  t.br.otherTabSignsIn(B);
  t.br.st.mode = "ok";
  await pending; await tick(40);
  assert.ok(t.events.some((e) => e[0] === "ok"), "the old loop reported ok (B's session) — the last check must catch it");
  assert.ok(err, "the held save failed");
  assert.match(err.message, MSG_RE);
  assert.equal(t.sent.length, 0, "never sent with B's login");
  assert.equal(t.events.filter((e) => e[0] === "switch").length, 1, "A's tab is signed out");
  t.stop();
});

test("same worker recovers: A's held save goes out once, with A's FRESH token (no false alarm)", async () => {
  const t = await raceSetup();
  t.br.st.mode = "network";
  const pending = t.loop(A);
  const save = t.f(REST, { method: "POST", headers: new Headers({ Authorization: "Bearer anon" }) });
  await tick(5);
  assert.equal(t.sent.length, 0);
  t.br.st.mode = "ok";
  await pending;
  await save;
  assert.equal(t.sent.length, 1);
  assert.equal(t.sent[0].auth, `Bearer ${t.br.st.session.access_token}`, "sent with A's fresh login");
  assert.equal(t.g.tokenUserId(t.sent[0].auth.slice(7)), A);
  assert.ok(!t.events.some((e) => e[0] === "switch"), "no user switch");
  t.stop();
});

test("a save waiting at the gate when B signs in fails with the user-switch message, not 'session ended'", async () => {
  const t = await raceSetup();
  t.br.st.mode = "network";
  t.loop(A);
  const save = t.f(REST, { method: "POST", headers: new Headers({ Authorization: "Bearer anon" }) });
  let err = null; save.catch((e) => { err = e; });
  await tick(5);
  t.br.emit("SIGNED_IN", t.br.otherTabSignsIn(B));     // B's tab broadcasts SIGNED_IN
  t.rec.endGate(false);                                // AuthContext ends the reconnect (session-ended text)
  await tick(10);
  assert.ok(err);
  assert.match(err.message, MSG_RE);
  assert.equal(t.sent.length, 0);
  t.stop();
});

// ── the real AuthProvider ────────────────────────────────────────────────────────────────────
function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() };
}
function providerSupa() {
  const br = browser();
  br.st.session = br.mint(A);
  const rows = {
    users: [{ id: A, username: "worker_a", full_name: "Worker A", role_key: "store_manager", status: "active" }],
    roles: [{ key: "store_manager", label: "Store Manager", pages: ["dashboard"], actions: {} }],
  };
  const query = (table) => {
    const q = { _single: false, select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; }, insert() { return q; }, update() { return q; }, upsert() { return q; }, maybeSingle() { q._single = true; return q; },
      then(res, rej) { const data = q._single ? (rows[table] || [])[0] || null : rows[table] || []; return Promise.resolve({ data, error: null }).then(res, rej); } };
    return q;
  };
  const auth = br.client.auth;
  const onAuth = auth.onAuthStateChange.bind(auth);
  auth.onAuthStateChange = (cb) => { const r = onAuth(cb); setTimeout(() => cb("INITIAL_SESSION", br.st.session), 0); return r; };
  auth.getUser = async () => ({ data: { user: br.st.session ? { id: br.st.session.user.id } : null }, error: null });
  auth.signOut = async () => { br.st.log.push("signOut"); br.st.session = null; br.emit("SIGNED_OUT", null); return { error: null }; };
  auth.signInWithPassword = async () => ({ data: { user: null }, error: { status: 400, message: "Invalid login credentials" } });
  br.client.from = query;
  return br;
}
async function mountProvider() {
  globalThis.localStorage = memStorage();
  globalThis.sessionStorage = memStorage();
  globalThis.__sessionHold = globalThis.__sessionHold || { wait: null };
  globalThis.__sessionHold.wait = null;
  const br = providerSupa();
  globalThis.__fakeSupa = br.client;
  const mod = await loadAuthContext();
  const value = globalThis.__mount(mod.AuthProvider, { children: null });
  await tick(60);
  return { br, value };
}

test("AuthProvider: B signs in on this browser → A's tab goes to the login page with the message, B is NOT signed out (fails on main)", async () => {
  const { br, value } = await mountProvider();
  assert.equal(value()?.currentUser?.id, A, "A is signed in");
  br.emit("SIGNED_IN", br.otherTabSignsIn(B));         // B's tab signs in; supabase-js broadcasts it here
  await tick(60);
  assert.equal(value()?.currentUser, null, "A's tab must NOT silently become B's (and must not keep A's screen)");
  assert.match(String(value()?.authLoadError || ""), MSG_RE);
  assert.ok(!br.st.log.includes("signOut"), "B's stored session is not signed out by A's tab");
  assert.equal(br.st.session?.user?.id, B, "B stays signed in");
});

test("AuthProvider: tab refocus for the SAME worker (SIGNED_IN for A) keeps A signed in", async () => {
  const { br, value } = await mountProvider();
  br.emit("SIGNED_IN", br.st.session);
  await tick(40);
  assert.equal(value()?.currentUser?.id, A);
  assert.equal(value()?.authLoadError, null);
  assert.equal(typeof globalThis.__sessionHold.guard, "function", "the request check is on while A is signed in");
});

test("AuthProvider RACE: A reconnecting, B signs in elsewhere, refresh returns B → A's held save fails unsent, A's tab signs out (fails on main)", async () => {
  const { br, value } = await mountProvider();
  const { makeTimeoutFetch } = await import("../src/supabase/timeoutFetch.js");
  const sent = [];
  const f = makeTimeoutFetch(async (input, init) => { sent.push(new Headers(init?.headers).get("Authorization")); return { ok: true }; },
    { hold: () => globalThis.__sessionHold.guard || globalThis.__sessionHold.wait });
  // The reconnect loop waits 5 s between tries (quietRetryDelay): run those waits fast here.
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => realSetTimeout(fn, ms >= 5000 && ms <= 60000 ? 5 : ms, ...a);
  after(() => { globalThis.setTimeout = realSetTimeout; });
  br.st.mode = "network";
  br.st.session = null; br.emit("SIGNED_OUT", null);   // supabase-js dropped A's login on its own
  await tick(40);
  assert.equal(value()?.sessionReconnecting, true, "reconnecting, A still on screen");
  const save = f(REST, { method: "POST", headers: new Headers({ Authorization: "Bearer anon" }) });
  let err = null; save.catch((e) => { err = e; });
  await tick(10);
  assert.equal(sent.length, 0, "held");
  br.otherTabSignsIn(B);                               // B signs in in another tab (no broadcast reaches us yet)
  br.st.mode = "ok";
  await tick(400);                                     // the loop's next attempt refreshes the stored (B's) session
  assert.ok(err, "A's held save failed");
  assert.match(err.message, MSG_RE);
  assert.ok(!sent.some((a) => a && /Bearer /.test(a) && a !== "Bearer anon"), "never sent with B's login");
  assert.equal(value()?.currentUser, null, "A's tab shows the login page");
  assert.match(String(value()?.authLoadError || ""), MSG_RE);
  assert.equal(br.st.session?.user?.id, B, "B stays signed in");
});

after(() => { if (globalThis.__unmount) globalThis.__unmount(); });
