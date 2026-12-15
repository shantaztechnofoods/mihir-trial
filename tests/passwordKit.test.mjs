// feat/user-mgmt-world-class (2026-12-07): the password + username helpers and
// the sign-in reasons. The accept / refuse rules themselves are unchanged
// (passwordError, usernameRuleError); these tests prove the new helpers agree
// with them and that the login page names the server's real reasons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as K from "../src/auth/passwordKit.js";
import * as R from "../src/auth/userRules.js";
import { passwordError } from "../src/auth/userEditLogic.js";

// ── Username checklist ⇔ the server's rule ─────────────────────────────────
test("username checklist: all ticks ⇔ usernameRuleError is null (and the name is free)", () => {
  const samples = ["", "k", "ki", "kiran", "kiran.", "kiran..p", ".kiran", "_k", "k_1", "ramesh.p", "a".repeat(30), "a".repeat(31),
    "Kiran", "kiran patel", "kiran-p", "9to5", "x.y.z", "ab", "a.", "-ab", "ab-", "a__b"];
  // plus random strings from the allowed + a few disallowed characters
  const chars = "abcz09._-A ";
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 400; i++) { let s = ""; const n = Math.floor(rnd() * 8); for (let j = 0; j < n; j++) s += chars[Math.floor(rnd() * chars.length)]; samples.push(s); }
  for (const s of samples) {
    const list = K.usernameChecklist(s, []);
    const allOk = list.every((r) => r.ok);
    assert.equal(allOk, R.usernameRuleError(s) === null, `"${s}": checklist ${allOk} vs rule ${R.usernameRuleError(s)}`);
  }
});

test("username checklist: 'Not used by another login' is case-blind and has one row per rule", () => {
  const list = K.usernameChecklist("Ramesh", ["ramesh", "suresh"]);
  assert.deepEqual(list.map((r) => r.id), ["length", "chars", "start", "dots", "free"]);
  assert.equal(list.find((r) => r.id === "free").ok, false);
  assert.equal(K.usernameChecklist("kiran", ["ramesh"]).find((r) => r.id === "free").ok, true);
  assert.ok(K.usernameChecklist("", []).every((r) => !r.ok), "empty box: nothing ticked");
});

// ── Strength bar ────────────────────────────────────────────────────────────
test("strength: empty, too short, easy to guess, weak, good, strong", () => {
  assert.equal(K.passwordStrength("").score, 0);
  assert.equal(K.passwordStrength("abc").label, "Too short");
  for (const pw of ["123456", "password", "admin123", "Admin123", "qwerty123", "aaaaaaaa"]) {
    assert.equal(K.passwordStrength(pw).label, "Easy to guess", pw);
  }
  assert.equal(K.passwordStrength("ramesh2026", { username: "ramesh" }).label, "Easy to guess", "the username inside");
  assert.ok(K.passwordStrength("kitchen").score <= 2);
  assert.ok(K.passwordStrength("Kitchen-77").score >= 3);
  assert.equal(K.passwordStrength("River-Lamp-4827").label, "Strong");
  assert.ok(K.passwordStrength("abcd1234").score <= 2, "a run like abcd / 1234 is weak");
});

// ── Generator ───────────────────────────────────────────────────────────────
test("generator: Word-Word-1234, accepted by the same rule the server runs, never a repeat word", () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const pw = K.generatePassword();
    assert.match(pw, /^[A-Z][a-z]+-[A-Z][a-z]+-[1-9]\d{3}$/, pw);
    assert.equal(passwordError(pw, { required: true, confirm: pw, needConfirm: true }), null, pw);
    const [a, b] = pw.split("-");
    assert.notEqual(a, b);
    assert.equal(K.passwordStrength(pw).label, "Strong", pw);
    seen.add(pw);
  }
  assert.ok(seen.size > 490, `random enough (${seen.size}/500 distinct)`);
  assert.ok(K.WORDS.length >= 200, "enough words");
  assert.equal(new Set(K.WORDS).size, K.WORDS.length, "no duplicate words");
  assert.ok(K.WORDS.every((w) => /^[A-Z][a-z]{1,7}$/.test(w)), "short, plain words");
});

test("generator: uses crypto (no Math.random) unless a test rng is given", () => {
  const src = readFileSync("src/auth/passwordKit.js", "utf8");
  assert.match(src, /getRandomValues/);
  let n = 0; const rng = () => [0, 0.5, 0.25][n++ % 3];
  assert.match(K.generatePassword({ rng }), /^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/);
});

// ── Copy text ───────────────────────────────────────────────────────────────
test("copy text holds the website, username and password, and a privacy line", () => {
  const t = K.loginShareText({ username: " Ramesh ", password: "River-Lamp-4827", url: "https://erp.example" });
  assert.equal(t, "ERP login\nWebsite: https://erp.example\nUsername: ramesh\nPassword: River-Lamp-4827\nKeep this private. Do not share it with anyone else.");
});

// ── Last login + list filter ────────────────────────────────────────────────
test("last login in plain words", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  assert.equal(K.lastLoginText(null, now), "Never");
  assert.equal(K.lastLoginText("nonsense", now), "Never");
  assert.equal(K.lastLoginText("2026-12-07T11:59:30Z", now), "Just now");
  assert.equal(K.lastLoginText("2026-12-07T11:20:00Z", now), "40m ago");
  assert.equal(K.lastLoginText("2026-12-07T09:00:00Z", now), "3h ago");
  assert.equal(K.lastLoginText("2026-12-06T10:00:00Z", now), "Yesterday");
  assert.match(K.lastLoginText("2026-11-30T12:00:00Z", now), /30 Nov 2026/);
  assert.match(K.lastLoginText("2026-01-02T12:00:00Z", now), /2026/);
});

test("list filter: search (name, username, department, role), role and status", () => {
  const users = [
    { id: 1, username: "admin", fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: 2, username: "ramesh", fullName: "Ramesh Patel", role: "dept_staff", status: "active", departments: ["Mechanical"] },
    { id: 3, username: "mahesh", fullName: "Mahesh", role: "Store Manager", status: "disabled" },
  ];
  const label = (u) => ({ super_admin: "Super Admin", dept_staff: "Department Staff", "Store Manager": "Store Manager" })[u.role];
  const ids = (f) => K.filterUsers(users, { roleLabel: label, ...f }).map((u) => u.id);
  assert.deepEqual(ids({}), [1, 2, 3]);
  assert.deepEqual(ids({ q: "patel" }), [2]);
  assert.deepEqual(ids({ q: "MECH" }), [2]);
  assert.deepEqual(ids({ q: "department staff" }), [2]);
  assert.deepEqual(ids({ status: "disabled" }), [3]);
  assert.deepEqual(ids({ status: "active" }), [1, 2]);
  assert.deepEqual(ids({ role: "dept_staff" }), [2]);
  assert.deepEqual(ids({ role: "dept_staff", status: "disabled" }), []);
});

// ── Sign-in reasons = the server's codes (#507 / Supabase Auth) ─────────────
test("sign-in reasons: wrong password, disabled, no internet, cannot reach, server busy", () => {
  const c = R.classifyLoginError;
  assert.equal(c({ status: 400, code: "invalid_credentials", message: "Invalid login credentials" }), "wrong_password");
  assert.equal(c({ status: 400, code: "user_banned", message: "User is banned" }), "disabled");
  assert.equal(c({ status: 400, message: "User is banned" }), "disabled");
  assert.equal(c({ name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 }, { online: false }), "offline");
  assert.equal(c({ name: "TypeError", message: "Failed to fetch" }, { online: true }), "unreachable");
  assert.equal(c({ name: "TypeError", message: "Failed to fetch" }), "unreachable", "unknown online state: never claim 'no internet'");
  assert.equal(c({ status: 429, code: "over_request_rate_limit", message: "Request rate limit reached" }), "busy");
  assert.equal(c({ status: 503, message: "Service Unavailable" }), "busy");
  assert.equal(c({ status: 500, message: "Internal server error" }), "busy");
  assert.equal(c({ status: 400, code: "email_not_confirmed", message: "Email not confirmed" }), "unconfirmed");
  assert.equal(c(null), "wrong_password");
});

test("each reason has a plain title + next step; wording the e2e and the Disable flow rely on", () => {
  for (const [code, e] of Object.entries(R.LOGIN_ERRORS)) {
    assert.ok(e.title && e.hint && ["bad", "warn"].includes(e.tone), code);
    assert.ok(e.title.split(" ").length <= 5, `${code}: short title`);
    const f = R.loginFailure(code);
    assert.equal(f.success, false); assert.equal(f.code, code); assert.equal(f.error, `${e.title}. ${e.hint}`);
  }
  assert.equal(R.LOGIN_ERRORS.wrong_password.title, "Wrong username or password");
  assert.equal(R.LOGIN_ERRORS.disabled.title, "Account disabled");
  assert.equal(R.LOGIN_ERRORS.offline.title, "No internet");
  assert.equal(R.LOGIN_ERRORS.busy.title, "Server busy");
  // Not the worker's fault → amber, and the boxes do not turn red.
  for (const k of ["offline", "unreachable", "busy", "slow"]) assert.equal(R.LOGIN_ERRORS[k].tone, "warn", k);
  assert.equal(R.loginFailure("no-such-code").code, "wrong_password");
});

test("AuthContext uses the reasons on both paths; LoginPage shows title + hint and keeps boxes calm for 'warn'", () => {
  const auth = readFileSync("src/auth/AuthContext.jsx", "utf8");
  assert.doesNotMatch(auth, /error: "Invalid username or password\."/, "no old one-size message");
  assert.ok((auth.match(/loginFailure\("wrong_password"\)/g) || []).length >= 2, "local path");
  assert.ok((auth.match(/loginFailure\("disabled"\)/g) || []).length >= 2, "disabled: banned + profile status (Supabase) and local");
  assert.match(auth, /loginFailure\(online === false \? "offline" : "unreachable"\)/);
  const page = readFileSync("src/app/LoginPage.jsx", "utf8");
  assert.match(page, /className="lg-error-title"/);
  assert.match(page, /error\.tone !== "warn" \? " is-bad" : ""/);
  assert.match(page, /data-login-error=/);
});

// ── User Management page: new flows keep the old rules ──────────────────────
test("User Management: confirm before Disable / Enable, delete refusal offers Disable, details shown once", () => {
  const page = readFileSync("src/modules/users-roles/UserManagementPage.jsx", "utf8");
  // The row button only ASKS; the change runs from the confirm's button.
  assert.match(page, /onClick=\{\(\) => askStatus\(user\)\}/);
  assert.match(page, /const done = await handleToggleStatus\(user\);/);
  assert.match(page, /will be signed out on all devices and cannot log in/);
  // A refused delete (server code has_history) points to Disable.
  assert.match(page, /deleteCode === "has_history"/);
  assert.match(page, /Disable instead/);
  // Reset: enter → confirm (names the person) → done.
  assert.match(page, /resetStep === "confirm"/);
  assert.match(page, /Yes, change password/);
  // The created login is kept only in memory for the success card.
  assert.match(page, /setCreated\(\{ username, password: form\.password/);
  assert.doesNotMatch(page, /localStorage\.setItem\([^)]*password/i, "the shown-once password is never stored");
  // Same gates as before (pinned in tests/userEditSave.test.mjs too).
  assert.match(page, /\{!isSelf && !isSA && canManage && \(isSuperAdmin \|\| canDo\?\.\("users", "edit"\)\) && \(/);
  assert.match(page, /\{!isSelf && !isSA && canManage && \(isSuperAdmin \|\| canDo\?\.\("users", "delete"\)\) && \(/);
});

// feat/roles-organize (2026-12-15): the password RULES are shown as a live checklist
// (before: only a placeholder, then an error after Save). The list must say exactly
// what passwordError / the server accept — never more, never less.
import { passwordChecklist, PASSWORD_MIN, PASSWORD_MAX } from "../src/auth/passwordKit.js";
import { MIN_PASSWORD_LENGTH } from "../src/auth/userEditLogic.js";
import * as UA from "../supabase/functions/admin-create-user/userAdmin.js";
import { readFileSync as readSrc } from "node:fs";

test("password checklist: all ticked ⇔ passwordError accepts it (same limits as the server)", () => {
  assert.equal(PASSWORD_MIN, MIN_PASSWORD_LENGTH);
  assert.equal(PASSWORD_MIN, UA.MIN_PASSWORD_LENGTH);
  assert.equal(PASSWORD_MAX, UA.MAX_PASSWORD_LENGTH);
  const cases = ["", "a", "12345", "123456", " secret1", "secret1 ", "River-Lamp-4827", "x".repeat(72), "x".repeat(73), "pass word", "abcdef"];
  for (const pw of cases) for (const confirm of [pw, pw + "x", ""]) {
    const allOk = passwordChecklist(pw, { confirm, needConfirm: true }).every((r) => r.ok);
    assert.equal(allOk, passwordError(pw, { required: true, confirm, needConfirm: true }) === null, JSON.stringify([pw, confirm]));
    const serverOk = UA.passwordRuleError(pw) === null;
    assert.equal(passwordChecklist(pw, { needConfirm: false }).every((r) => r.ok), serverOk, `server ${JSON.stringify(pw)}`);
  }
  assert.deepEqual(passwordChecklist("abc", { needConfirm: false }).map((r) => r.id), ["length", "spaces"]);
});

test("password rules are shown next to every password box; the Add / Edit form forgets the password on close", () => {
  const parts = readSrc(new URL("../src/modules/users-roles/UserMgmtParts.jsx", import.meta.url), "utf8");
  assert.ok(parts.includes("<PasswordRules value={value} confirm={confirm} needConfirm={false} />"));
  assert.ok(parts.includes('aria-label="Password rules"'));
  // own attribute: data-rule="length" belongs to the Username checklist (e2e user-lifecycle reads it)
  const pr = parts.slice(parts.indexOf("export function PasswordRules"), parts.indexOf("// ── Strength bar"));
  assert.ok(pr.includes("data-pw-rule={r.id}") && !pr.includes("data-rule="), "PasswordRules must not reuse data-rule");
  const page = readSrc(new URL("../src/modules/users-roles/UserManagementPage.jsx", import.meta.url), "utf8");
  assert.match(page, /if \(showModal\) return;\s*\n\s*setForm\(\(f\) => \(f\.password \|\| f\.confirm \? \{ \.\.\.f, password: "", confirm: "" \} : f\)\);\s*\n\s*\}, \[showModal\]\);/);
  // never log a typed password
  for (const src of [parts, page]) assert.ok(!/console\.(log|warn|error)\([^)]*password/i.test(src), "no password in console output");
});
