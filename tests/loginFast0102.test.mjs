// perf/login-fast-0102 (owner 2027-01-01 19:35: "log in hone me sayad time le raha he zyada … trial or live mein").
// Proves in numbers that Sign In and app reopen wait for fewer Supabase round-trips (RTs) in series, with a fake
// Supabase where every call takes a fixed 300 ms (Sydney ↔ India), and that no security check was loosened.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  loadAccountCritical, sessionTokenReady, sessionTokenDropped, onSessionTokenReady, resetSessionTokenBridge,
  EARLY_DATA_MAX_AGE_MS, signingIn, onSigningIn,
} from "../src/auth/loginPipeline.js";
import { startEarlyHydration, takeEarlyHydration, dropEarlyHydration } from "../src/app/earlyHydration.js";
import { landingGuess, writeLandingHint, LANDING_HINT_KEY } from "../src/app/landingHint.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const RT = 300;   // ms per Supabase call
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fake Supabase: each call resolves after its delay and is counted.
function fakeSupa({ usersDelay = RT, profile = { id: "u1", role: "Operator", status: "active", username: "ram" } } = {}) {
  const calls = [];
  const call = (name, value, ms = RT) => async () => { calls.push(name); await sleep(ms); return value; };
  return {
    calls,
    signIn: call("signIn", { data: { user: { id: "u1" } }, error: null }),
    fetchProfile: call("profile", profile),
    fetchRoles: call("roles", { Operator: { label: "Operator" } }),
    fetchUsers: call("users", [{ id: "u1" }, { id: "u2" }], usersDelay),
    hydrate: call("tables16", ["settings", "vendors", "items"]),
  };
}

// ── BEFORE: the exact order on origin/main (AuthContext.jsx login + loadFromSession, App.jsx hydration effect) ──
async function loginBefore(f) {
  await f.signIn();
  await Promise.all([f.fetchProfile("u1"), f.fetchRoles(), f.fetchUsers()]);
  return f.hydrate();                       // App.jsx effect starts only once currentUser is set
}
async function restoreBefore(f) {          // getSession() reads localStorage: no RT
  await Promise.all([f.fetchProfile("u1"), f.fetchRoles(), f.fetchUsers()]);
  return f.hydrate();
}

// ── AFTER: the same steps through the real new modules, in the order AuthContext.jsx / App.jsx now use ──
function registerApp(f) {   // what App.jsx does at module load
  return onSessionTokenReady((uid) => startEarlyHydration(uid, f.hydrate), dropEarlyHydration);
}
async function acceptAndShow(f, uid) {
  const acc = loadAccountCritical({ uid, fetchProfile: f.fetchProfile, fetchRoles: f.fetchRoles, fetchUsers: f.fetchUsers });
  const [profile, roles] = await acc.critical;
  if (!profile || profile.status === "disabled" || !roles) { sessionTokenDropped(); return { refused: true, acc }; }
  const early = takeEarlyHydration(profile.id);          // App.jsx hydration effect (currentUser.id)
  const data = await (early || f.hydrate());
  return { data, usedEarly: !!early, acc };
}
async function loginAfter(f) {
  const { data } = await f.signIn();
  sessionTokenReady(data.user.id);
  return acceptAndShow(f, data.user.id);
}
async function restoreAfter(f) {
  sessionTokenReady("u1");                  // loadFromSession, first load of this user
  return acceptAndShow(f, "u1");
}

const timed = async (fn) => { const t = Date.now(); const r = await fn(); return { ms: Date.now() - t, r }; };
const rts = (ms) => Math.round(ms / RT);

beforeEach(() => { resetSessionTokenBridge(); dropEarlyHydration(); });

test("Sign In: 3 round-trips in series before → 2 after (300 ms per call)", async () => {
  const before = await timed(() => loginBefore(fakeSupa()));
  const f = fakeSupa();
  registerApp(f);
  const after = await timed(() => loginAfter(f));
  console.log(`  login  before ${before.ms} ms (${rts(before.ms)} RT) → after ${after.ms} ms (${rts(after.ms)} RT)`);
  assert.equal(rts(before.ms), 3);
  assert.equal(rts(after.ms), 2);
  assert.equal(after.r.usedEarly, true, "App used the read started with the JWT");
  assert.equal(f.calls.filter((c) => c === "tables16").length, 1, "the 16 tables are read ONCE (no duplicate)");
  assert.ok(f.calls.includes("users"), "the user list is still read (in the background)");
});

test("App reopen (session restore): 2 round-trips before → 1 after", async () => {
  const before = await timed(() => restoreBefore(fakeSupa()));
  const f = fakeSupa();
  registerApp(f);
  const after = await timed(() => restoreAfter(f));
  console.log(`  restore before ${before.ms} ms (${rts(before.ms)} RT) → after ${after.ms} ms (${rts(after.ms)} RT)`);
  assert.equal(rts(before.ms), 2);
  assert.equal(rts(after.ms), 1);
});

test("a big user list (slow read) no longer holds the login up", async () => {
  const before = await timed(() => loginBefore(fakeSupa({ usersDelay: 900 })));
  const f = fakeSupa({ usersDelay: 900 });
  registerApp(f);
  const after = await timed(() => loginAfter(f));
  console.log(`  login, 900 ms user list: before ${before.ms} ms → after ${after.ms} ms`);
  assert.ok(before.ms >= 1450, `before waited for the user list (${before.ms})`);
  assert.ok(after.ms < 800, `after did not (${after.ms})`);
  assert.equal((await after.r.acc.users).length, 2, "the list still arrives");
});

test("App chunk not run yet when the JWT arrives: the uid waits and is handed over", async () => {
  const f = fakeSupa();
  sessionTokenReady("u1");                 // before App.jsx registered
  registerApp(f);                          // App chunk runs now → read starts
  assert.ok(f.calls.includes("tables16"));
  const r = await acceptAndShow(f, "u1");
  assert.equal(r.usedEarly, true);
});

test("security: a disabled user is still refused and the early read is never used", async () => {
  const f = fakeSupa({ profile: { id: "u1", role: "Operator", status: "disabled" } });
  registerApp(f);
  sessionTokenReady("u1");
  const r = await acceptAndShow(f, "u1");
  assert.equal(r.refused, true);
  assert.equal(takeEarlyHydration("u1"), null, "dropped: nothing read for that token can be shown");
});

test("security: no roles → refused (roles still come from the server and are awaited)", async () => {
  const f = fakeSupa();
  f.fetchRoles = async () => { await sleep(10); return null; };
  registerApp(f);
  const r = await loginAfter(f);
  assert.equal(r.refused, true);
});

test("early read is only ever given to the same user, once, while fresh", async () => {
  startEarlyHydration("u1", async () => "data", 1000);
  assert.equal(takeEarlyHydration("u2", 1001), null, "another user never gets it");
  startEarlyHydration("u1", async () => "data", 1000);
  assert.equal(takeEarlyHydration("u1", 1000 + EARLY_DATA_MAX_AGE_MS), null, "too old → read again");
  startEarlyHydration("u1", async () => "data", 1000);
  assert.equal(await takeEarlyHydration("u1", 1001), "data");
  assert.equal(takeEarlyHydration("u1", 1002), null, "one-shot");
});

test("a failed early read is not reused", async () => {
  startEarlyHydration("u1", async () => { throw new Error("net"); });
  await sleep(5);
  assert.equal(takeEarlyHydration("u1"), null);
});

test("user list failure → null, never rejects (login no longer fails on it)", async () => {
  const acc = loadAccountCritical({ uid: "u1", fetchProfile: async () => ({ id: "u1" }), fetchRoles: async () => ({}), fetchUsers: async () => { throw new Error("x"); } });
  assert.equal(await acc.users, null);
});

test("Sign In name reaches the landing warm-up whether App.jsx registered before or after Sign In", () => {
  const seen = [];
  signingIn("ram");                          // Sign In pressed before the App chunk ran
  onSigningIn((n) => seen.push(n));          // App chunk runs → warm-up for "ram"
  signingIn("sita");                         // a later Sign In on the same page load
  assert.deepEqual(seen, ["ram", "sita"]);
  onSigningIn(() => { throw new Error("x"); });
  signingIn("x");                            // a failing warm-up never breaks the login
});

test("landing page guess: last landing for this login, else Dashboard", () => {
  const mem = new Map();
  const s = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  const tab = { getItem: () => null };
  const ids = ["dashboard", "machines", "inward"];
  assert.equal(landingGuess({ username: "Ram", validIds: ids }, s, tab), "dashboard");
  writeLandingHint({ username: "Ram ", uid: "u1", page: "machines" }, s);
  assert.ok(mem.has(LANDING_HINT_KEY));
  assert.equal(landingGuess({ username: "ram", validIds: ids }, s, tab), "machines");
  assert.equal(landingGuess({ uid: "u1", validIds: ids }, s, tab), "machines");
  const tabOpen = { getItem: () => JSON.stringify({ uid: "u1", page: "inward" }) };
  assert.equal(landingGuess({ uid: "u1", validIds: ids }, s, tabOpen), "inward", "the page open in this tab wins on reopen");
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(landingGuess({ username: "ram", validIds: ids }, broken, tab), "dashboard");
  writeLandingHint({ username: "x", page: "inward" }, broken);   // never throws
});

// ── Wiring guards (fail on origin/main) ──
const auth = read("src/auth/AuthContext.jsx");
const app = read("src/app/App.jsx");
const um = read("src/modules/users-roles/UserManagementPage.jsx");

test("wiring: AuthContext announces the JWT before waiting for profile + roles; users not awaited", () => {
  const login = auth.slice(auth.indexOf("const login = useCallback"), auth.indexOf("// ── logout"));
  assert.ok(login.indexOf("sessionTokenReady(data.user.id)") > 0);
  assert.ok(login.indexOf("sessionTokenReady(data.user.id)") < login.indexOf("await withTimeout(account.critical"));
  assert.doesNotMatch(auth, /Promise\.all\(\[[^\]]*fetchAllUsers\(\)/, "fetchAllUsers is never inside an awaited Promise.all on the critical path");
  const restore = auth.slice(auth.indexOf("const loadFromSession"), auth.indexOf("loadRef.current = loadFromSession"));
  assert.ok(restore.indexOf("sessionTokenReady(sess.user.id)") > 0 && restore.indexOf("sessionTokenReady(sess.user.id)") < restore.indexOf("await withTimeout(account.critical"));
  // every refusal drops the early read
  for (const s of ['profile.status === "disabled"', "if (!profile) {", "!rolesMap && profile.role !== \"super_admin\""]) {
    const i = login.indexOf(s);
    assert.ok(i > 0, s);
    assert.ok(login.slice(i, i + 200).includes("sessionTokenDropped()"), `drop after ${s}`);
  }
  assert.match(restore, /decision\.action === "signout"\) \{\s*sessionTokenDropped\(\)/);
  // the old checks are all still there
  assert.match(login, /profile\.status === "disabled"[\s\S]*loginFailure\("disabled"\)/);
  assert.match(restore, /decideSessionLoad\(/);
});

test("wiring: App.jsx reuses the early read for currentUser.id and warms the landing page", () => {
  assert.match(app, /await loginWarm\.then\(\(m\) => m \? m\.readTables\(currentUser\.id\) : hydrateAllTables\(\)\)/);
  assert.match(read("src/app/loginWarm.js"), /export const readTables = \(uid\) => takeEarlyHydration\(uid\) \|\| cfg\.hydrate\(\)/);
  assert.match(app, /m\.startLoginWarm\(hydrateAllTables, prefetchPage, NAV_PAGE_IDS\)/);
  assert.match(read("src/app/loginWarm.js"), /onSessionTokenReady\(/);
  assert.match(auth, /signingIn\(raw\);/);
  assert.match(read("src/app/loginWarm.js"), /onSigningIn\(\(username\) => warmLanding\(\{ username \}\)\)/);
  assert.match(um, /usersLoading \? "Loading logins…" : "No users found"/);
});
