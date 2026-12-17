// fix/deactivated-session (2026-12-06) — follow-up to #401. A user the Super
// Admin deactivates must be signed out of a tab that is already open, WITHOUT
// bringing back the #401 bug: weak signal / network errors never sign out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  decideAccountCheck, isDefinitiveAuthRejection,
  ACCOUNT_RECHECK_MS, DEACTIVATED_MSG, SESSION_ENDED_MSG, PROFILE_MISSING_MSG,
} from "../src/auth/sessionDecisions.js";
import { isPermissionDenied, PERMISSION_DENIED_SAVE_MSG } from "../src/utils/failMessage.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const auth = read("src/auth/AuthContext.jsx");
const app = read("src/app/App.jsx");
// fix/user-management-pro: the handler moved to userAdmin.js; index.ts must still use it.
const fnIndex = read("supabase/functions/admin-deactivate-user/index.ts");
const fnAll = read("supabase/functions/admin-deactivate-user/userAdmin.js");
const fn = fnAll.slice(fnAll.indexOf("export async function handleSetStatus"), fnAll.indexOf("export async function handleDeleteUser"));

const U = "u1";
const ok = { loadedUserId: U, authUserId: U };

test("inactive row → sign out with a clear English message", () => {
  const d = decideAccountCheck({ ...ok, profile: { id: U, status: "disabled" } });
  assert.equal(d.action, "signout");
  assert.equal(d.message, DEACTIVATED_MSG);
  assert.match(d.message, /deactivated/i);
});

test("deleted row (server answered, no row) → sign out", () => {
  const d = decideAccountCheck({ ...ok, profile: null, profileError: null });
  assert.equal(d.action, "signout");
  assert.equal(d.message, PROFILE_MISSING_MSG);
});

test("active row → stay signed in", () => {
  assert.equal(decideAccountCheck({ ...ok, profile: { id: U, status: "active" } }).action, "ok");
});

test("network error / timeout → stay signed in", () => {
  // the check threw or timed out
  assert.equal(decideAccountCheck({ loadedUserId: U, failed: true }).action, "stay");
  // auth endpoint unreachable (supabase-js AuthRetryableFetchError, status 0)
  const net = { name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" };
  assert.equal(decideAccountCheck({ loadedUserId: U, authError: net }).action, "stay");
  // fetch TypeError with no status
  assert.equal(decideAccountCheck({ loadedUserId: U, authError: { name: "TypeError", message: "Load failed" } }).action, "stay");
  // the users-row query itself failed (network / RLS / 5xx) → no answer
  assert.equal(decideAccountCheck({ ...ok, profile: null, profileError: "Failed to fetch" }).action, "stay");
});

test("5xx from auth → stay signed in", () => {
  for (const status of [500, 502, 503, 504]) {
    assert.equal(decideAccountCheck({ loadedUserId: U, authError: { name: "AuthApiError", status, message: "upstream" } }).action, "stay", `status ${status}`);
  }
});

test("confirmed 401 / invalid session → sign out", () => {
  const d = decideAccountCheck({ loadedUserId: U, authError: { name: "AuthApiError", status: 401, message: "invalid JWT" } });
  assert.equal(d.action, "signout");
  assert.equal(d.message, SESSION_ENDED_MSG);
  for (const code of ["session_not_found", "user_not_found", "refresh_token_not_found", "user_banned"]) {
    assert.equal(decideAccountCheck({ loadedUserId: U, authError: { name: "AuthApiError", status: 403, code } }).action, "signout", code);
  }
});

test("no confirmed auth user → an empty row proves nothing → stay", () => {
  assert.equal(decideAccountCheck({ loadedUserId: U, authUserId: null, profile: null }).action, "stay");
  assert.equal(decideAccountCheck({ loadedUserId: U, authUserId: "other", profile: null }).action, "stay");
  assert.equal(decideAccountCheck({ loadedUserId: null, authUserId: U, profile: { status: "disabled" } }).action, "stay");
});

test("isDefinitiveAuthRejection: only 401 or known session codes", () => {
  assert.equal(isDefinitiveAuthRejection(null), false);
  assert.equal(isDefinitiveAuthRejection({ status: 401 }), true);
  assert.equal(isDefinitiveAuthRejection({ status: 400, name: "AuthSessionMissingError" }), false);
  assert.equal(isDefinitiveAuthRejection({ status: 403, code: "bad_jwt" }), false);
  assert.equal(isDefinitiveAuthRejection({ name: "AuthTimeoutError", message: "slow" }), false);
});

test("AuthContext re-checks on refocus and every ~5 min while visible", () => {
  assert.equal(ACCOUNT_RECHECK_MS, 5 * 60 * 1000);
  assert.match(auth, /decideAccountCheck\(\{/);
  assert.match(auth, /addEventListener\("visibilitychange", onVisibility\)/);
  assert.match(auth, /addEventListener\("focus", onFocus\)/);
  assert.match(auth, /setInterval\(\(\) => \{ if \(isVisible\(\)\) checkAccount\(\{ trigger: "timer" \}\); else missedTick = true; \}, ACCOUNT_RECHECK_MS\)/);
  assert.match(auth, /removeEventListener\("visibilitychange", onVisibility\)/);
  // checkAccount signs out only after decideAccountCheck said "signout"
  const chk = auth.slice(auth.indexOf("const checkAccount"), auth.indexOf("accountCheckRef.current = checkAccount"));
  assert.match(chk, /if \(decision\.action !== "signout"\) return;/);
  assert.ok(chk.indexOf("decision.action !== \"signout\"") < chk.indexOf("auth.signOut"), "sign-out only after the decision");
  assert.equal((chk.match(/auth\.signOut/g) || []).length, 1);
  // the #401 refocus fix stays in place
  assert.match(auth, /authEventAction\(event, sess\?\.user\?\.id, loadedUserId\.current, loginBusy\.current\) === "ignore"/);
});

test("a write refused by RLS / permission says 'Not saved' plainly and re-checks the account", () => {
  assert.equal(isPermissionDenied({ code: "42501", message: "x" }), true);
  assert.equal(isPermissionDenied('new row violates row-level security policy for table "inward_log"'), true);
  assert.equal(isPermissionDenied("permission denied for table machines"), true);
  assert.equal(isPermissionDenied("Failed to fetch"), false);
  assert.equal(isPermissionDenied(null), false);
  assert.match(PERMISSION_DENIED_SAVE_MSG, /^Not saved/);
  assert.match(PERMISSION_DENIED_SAVE_MSG, /deactivated/);
  // flashSaveError is the one red "not saved" channel (notSaved goes through it)
  const fs = app.slice(app.indexOf("const flashSaveError = useCallback"), app.indexOf("const notSaved = useCallback"));
  assert.match(fs, /if \(isPermissionDenied\(detail\)\) \{\s*detail = PERMISSION_DENIED_SAVE_MSG;\s*recheckAccount\?\.\(\);/);
  assert.match(fs, /\}, \[recheckAccount\]\);/);
  // the network message embeds the store's error text, so an RLS refusal is detected
  assert.equal(isPermissionDenied("Not saved — check the network and try again. (new row violates row-level security policy for table \"pos\")"), true);
});

test("admin-deactivate-user ends the user's sessions (ban) and lifts it on enable", () => {
  assert.match(fnIndex, /serveAdmin, handleSetStatus \} from "\.\/userAdmin\.js"/);
  assert.ok(fn.length > 500, "handleSetStatus found in userAdmin.js");
  assert.match(fn, /auth\.admin\.updateUserById\(userId, \{ ban_duration: BAN_FOREVER \}\)/);
  assert.match(fn, /auth\.admin\.updateUserById\(userId, \{ ban_duration: "none" \}\)/);
  // unban happens before the row turns active; ban after the row is disabled
  assert.ok(fn.indexOf('ban_duration: "none"') < fn.indexOf('.update({ status })'));
  assert.ok(fn.indexOf('.update({ status })') < fn.indexOf("ban_duration: BAN_FOREVER }"));
});
