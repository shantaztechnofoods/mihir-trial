// fix/phone-session (2026-12-06) — factory workers on phones must not be signed
// out by a tab refocus or a brief network drop; logout must clear the stored
// session on the device even offline; Sign In must time out with a clear message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  authEventAction, decideSessionLoad, quietRetryDelay, withTimeout, isAuthTimeout,
  clearStoredSupabaseSession, SLOW_NETWORK_MSG, AUTH_TIMEOUT_MS, SUPABASE_SESSION_KEY,
} from "../src/auth/sessionDecisions.js";

const auth = readFileSync(new URL("../src/auth/AuthContext.jsx", import.meta.url), "utf8");
const ROLES = { operator: { label: "Operator", pages: ["machines"], actions: {} } };
const worker = { id: "u1", role: "operator", status: "active" };

test("auth event: SIGNED_IN for the user already loaded (tab refocus) is ignored", () => {
  assert.equal(authEventAction("SIGNED_IN", "u1", "u1"), "ignore");
  assert.equal(authEventAction("INITIAL_SESSION", "u1", "u1"), "ignore");
  assert.equal(authEventAction("TOKEN_REFRESHED", "u1", "u1"), "ignore");
  assert.equal(authEventAction("USER_UPDATED", "u1", null), "ignore");
  assert.equal(authEventAction("SIGNED_IN", "u1", null, 1), "ignore"); // login() running
});

test("auth event: a first sign-in, a different user or a sign-out still loads", () => {
  assert.equal(authEventAction("SIGNED_IN", "u1", null), "load");
  assert.equal(authEventAction("SIGNED_IN", "u2", "u1"), "load");
  assert.equal(authEventAction("SIGNED_OUT", undefined, "u1"), "load");
  assert.equal(authEventAction("INITIAL_SESSION", "u1", null), "load");
});

test("reload with a loaded user: network failure / timeout keeps the user (no sign-out)", () => {
  assert.deepEqual(decideSessionLoad({ loadedUserId: "u1", sessUserId: "u1", failed: true }), { action: "keep" });
  assert.deepEqual(decideSessionLoad({ loadedUserId: "u1", sessUserId: "u1", profileError: "Failed to fetch", rolesMap: ROLES }), { action: "keep" });
});

test("reload with a loaded user: empty or failed roles keeps the user and permissions", () => {
  assert.deepEqual(decideSessionLoad({ loadedUserId: "u1", sessUserId: "u1", profile: worker, rolesMap: null }), { action: "keep" });
  assert.deepEqual(decideSessionLoad({ loadedUserId: "u1", sessUserId: "u1", profile: worker, rolesMap: {} }), { action: "keep" });
});

test("explicit server answers still sign out: deleted or disabled", () => {
  const del = decideSessionLoad({ loadedUserId: "u1", sessUserId: "u1", profile: null, rolesMap: ROLES });
  assert.equal(del.action, "signout");
  assert.match(del.message, /profile missing/i);
  const dis = decideSessionLoad({ loadedUserId: "u1", sessUserId: "u1", profile: { ...worker, status: "disabled" }, rolesMap: ROLES });
  assert.equal(dis.action, "signout");
  assert.match(dis.message, /disabled/i);
});

test("nobody loaded yet: failures show a retryable error and never sign out", () => {
  const a = decideSessionLoad({ sessUserId: "u1", failed: true });
  assert.equal(a.action, "error");
  const b = decideSessionLoad({ sessUserId: "u1", profile: worker, rolesMap: null });
  assert.equal(b.action, "error");
  assert.match(b.message, /permission/i);
  // a different user than the one loaded is not "the same user" → error, not keep
  assert.equal(decideSessionLoad({ loadedUserId: "u9", sessUserId: "u1", failed: true }).action, "error");
});

test("good reload is accepted; super_admin needs no roles", () => {
  assert.deepEqual(decideSessionLoad({ sessUserId: "u1", profile: worker, rolesMap: ROLES }), { action: "accept" });
  assert.deepEqual(decideSessionLoad({ sessUserId: "s", profile: { id: "s", role: "super_admin", status: "active" }, rolesMap: {} }), { action: "accept" });
});

test("quiet retry backs off and caps at 60 s", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(quietRetryDelay), [5000, 10000, 20000, 40000, 60000, 60000]);
});

test("withTimeout: resolves fast promises, rejects slow ones with the English message", async () => {
  assert.equal(AUTH_TIMEOUT_MS, 15000);
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
  await assert.rejects(withTimeout(new Promise(() => {}), 20), (err) => isAuthTimeout(err) && err.message === SLOW_NETWORK_MSG);
  assert.equal(SLOW_NETWORK_MSG, "Network is slow — please try again");
});

test("clearStoredSupabaseSession removes the stored session (shared phone)", () => {
  const m = new Map([[SUPABASE_SESSION_KEY, "{}"], [`${SUPABASE_SESSION_KEY}-code-verifier`, "x"], ["erp_other", "keep"]]);
  const storage = { getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => m.delete(k) };
  assert.deepEqual(clearStoredSupabaseSession(storage), [SUPABASE_SESSION_KEY, `${SUPABASE_SESSION_KEY}-code-verifier`]);
  assert.equal(m.get("erp_other"), "keep");
  assert.deepEqual(clearStoredSupabaseSession(null), []);
  const blocked = { getItem: () => { throw new Error("blocked"); }, removeItem: () => {} };
  assert.deepEqual(clearStoredSupabaseSession(blocked), []);
});

test("AuthContext wires the helpers in (refocus, reload, retry, logout, login timeout)", () => {
  assert.match(auth, /authEventAction\(event, sess\?\.user\?\.id, loadedUserId\.current, loginBusy\.current\) === "ignore"/);
  assert.match(auth, /decideSessionLoad\(\{/);
  assert.match(auth, /fetchUserProfile\(sess\.user\.id\)/);
  assert.match(auth, /loadRef\.current\(data\?\.session\)/);               // retryAuthLoad shares the same rules
  assert.match(auth, /clearStoredSupabaseSession\(safeLocalStorage\(\)\);\s*loadedUserId\.current = null;/);
  assert.match(auth, /withTimeout\(c\.auth\.signInWithPassword\(\{ email, password \}\), AUTH_TIMEOUT_MS\)/);
  // the reload path no longer signs a loaded worker out on its own
  const load = auth.slice(auth.indexOf("const loadFromSession"), auth.indexOf("loadRef.current = loadFromSession"));
  assert.equal((load.match(/auth\.signOut/g) || []).length, 1, "only the explicit deleted/disabled branch signs out");
});
