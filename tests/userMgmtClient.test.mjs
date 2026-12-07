// fix/user-management-pro (2026-12-07): the browser side of User Management.
// Each test names the bug it pins; they fail on origin/main 5361d80.
// Mock-based (needs --experimental-test-module-mocks; scripts/run-tests.mjs does that).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => true, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co",
    SUPABASE_ANON_KEY: "stub-anon-key", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});

const api = await import("../src/stores/adminApi.js");
const R = await import("../src/auth/userRules.js");
const UE = await import("../src/auth/userEditLogic.js");
const S = await import("../supabase/functions/admin-create-user/userAdmin.js");
const { DEPARTMENT_SEQUENCE } = await import("../src/utils/handoverLogic.js");

const quiet = async (fn) => {
  const real = { info: console.info, error: console.error, warn: console.warn };
  console.info = console.error = console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, real); }
};
const httpErr = (status, body, name = "FunctionsHttpError") => ({
  name, message: "Edge Function returned a non-2xx status code",
  context: { status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) },
});
const clientWith = (invoke, extra = {}) => ({ functions: { invoke }, auth: { refreshSession: async () => ({ data: { session: null }, error: { message: "no" } }) }, ...extra });

// ── Client rules == server rules ─────────────────────────────────────────────
test("username / password / department rules: the form and the server agree on every case", () => {
  const names = ["", " ", "a", "ab", "Ramesh", " ramesh ", "ramesh patel", "mihir.shantaz", "john_doe", "a-b", ".x", "-x", "_x",
    "x.", "a..b", "x".repeat(30), "x".repeat(31), "रमेश", "ram@sh", "o'neil", "9to5"];
  for (const n of names) assert.equal(R.usernameRuleError(n), S.usernameRuleError(n), JSON.stringify(n));
  for (const n of names) assert.equal(R.normalizeUsername(n), S.normalizeUsername(n));
  const pws = ["", "1", "12345", "123456", " 123456", "123456 ", "pass word", "x".repeat(72), "x".repeat(73)];
  for (const p of pws) {
    const client = UE.passwordError(p, { required: true });
    assert.equal(client, S.passwordRuleError(p), JSON.stringify(p));
  }
  const WORK = DEPARTMENT_SEQUENCE.filter((d) => d !== "BOM Issued" && d !== "Ready");
  assert.deepEqual(WORK, S.WORK_DEPTS, "the department list is the same on both sides");
  for (const [role, deps] of [["dept_staff", []], ["dept_staff", ["Assembly"]], ["dept_staff", ["Assembly", "Trial"]], ["Admin", ["Paint"]], ["Admin", []], ["Production", ["Trial", "Assembly"]]]) {
    assert.equal(R.departmentRuleError(role, deps, WORK), S.departmentRuleError(role, deps), `${role} ${deps}`);
  }
  assert.equal(UE.MIN_PASSWORD_LENGTH, S.MIN_PASSWORD_LENGTH);
  assert.equal(R.MAX_PASSWORD_LENGTH, S.MAX_PASSWORD_LENGTH);
  assert.equal(R.USERNAME_MAX_LENGTH, S.USERNAME_MAX_LENGTH);
});

test("typing in the Username box keeps only allowed characters and the max length", () => {
  assert.equal(R.cleanUsernameInput("Ramesh Patel!"), "rameshpatel");
  assert.equal(R.cleanUsernameInput("x".repeat(40)).length, 30);
});

test("role list shows Super Admin once (roles table also has super_admin → duplicate React key)", () => {
  const list = R.roleChoices({ super_admin: { label: "Super Admin" }, Admin: { label: "Admin" }, dept_staff: { label: "Department Staff" } });
  assert.equal(list.filter((r) => r.value === "super_admin").length, 1);
  assert.deepEqual(list.map((r) => r.value), ["super_admin", "Admin", "dept_staff"]);
});

test("errors land under the right field", () => {
  assert.equal(R.errorField({ field: "role", error: "x" }), "role");
  assert.equal(R.errorField({ error: "Password should be at least 8 characters." }), "password");
  assert.equal(R.errorField({ error: 'Username "a" is already taken.' }), "username");
  assert.equal(R.errorField({ error: "Cannot reach the server." }), "form");
});

test("a disabled (banned) login is told 'Account disabled', not 'Invalid username or password'", () => {
  assert.equal(R.isBannedLoginError({ status: 400, code: "user_banned", message: "User is banned" }), true);
  assert.equal(R.isBannedLoginError({ status: 400, message: "User is banned" }), true);
  assert.equal(R.isBannedLoginError({ status: 400, message: "Invalid login credentials" }), false);
  const auth = readFileSync("src/auth/AuthContext.jsx", "utf8");
  // feat/user-mgmt-world-class: the banned check lives in classifyLoginError
  // (first rule), and the Supabase path returns its reason.
  assert.equal(R.classifyLoginError({ status: 400, code: "user_banned", message: "User is banned" }), "disabled");
  assert.match(auth, /return loginFailure\(classifyLoginError\(error, \{ online \}\)\);/);
  assert.match(R.loginFailure("disabled").error, /^Account disabled\./);
  // local mode: case/space-insensitive username, disabled told after the password check
  assert.match(auth, /normalizeLoginName\(u\.username\) === wanted/);
  assert.ok(auth.indexOf("if (!checkPassword(password, user.password))") < auth.indexOf('if (user.status === "disabled") {'));
});

// ── adminApi: no raw JSON, no false "not deployed", no endless spinner ───────
test("404 from OUR function (user gone) is shown as its message — not 'Edge Function not deployed'", async () => {
  CLIENT = clientWith(async () => ({ data: null, error: httpErr(404, { error: S.MSG.userMissing, code: "user_missing" }) }));
  const r = await quiet(() => api.adminResetPassword({ userId: "u1", newPassword: "abcdef" }));
  assert.equal(r.success, false);
  assert.equal(r.error, S.MSG.userMissing);
  assert.equal(r.code, "user_missing");
  assert.ok(!r.notDeployed);
});

test("a function that really is missing (gateway 404) is named as not installed", async () => {
  CLIENT = clientWith(async () => ({ data: null, error: httpErr(404, { code: "NOT_FOUND", message: "Requested function was not found" }) }));
  const r = await quiet(() => api.adminCreateUser({ username: "x" }));
  assert.equal(r.notDeployed, true);
  assert.match(r.error, /not installed/);
  assert.doesNotMatch(r.error, /[{}]/, "no JSON on screen");
});

test("offline / blocked request = 'Cannot reach the server' (was: 'not deployed')", async () => {
  CLIENT = clientWith(async () => ({ data: null, error: { name: "FunctionsFetchError", message: "Failed to send a request to the Edge Function", context: {} } }));
  const r = await quiet(() => api.adminCreateUser({ username: "x" }));
  assert.equal(r.error, api.ADMIN_MSG.network);
  assert.ok(!r.notDeployed);
  CLIENT = clientWith(async () => { throw new TypeError("Failed to fetch"); });
  assert.equal((await quiet(() => api.adminCreateUser({ username: "x" }))).error, api.ADMIN_MSG.network);
});

test("gateway 401 'Invalid JWT' → refresh once and retry; if still refused, a plain sentence (was raw JSON)", async () => {
  let calls = 0, refreshed = 0;
  CLIENT = clientWith(async () => (++calls === 1 ? { data: null, error: httpErr(401, { code: 401, message: "Invalid JWT" }) } : { data: { success: true, userId: "u9" }, error: null }),
    { auth: { refreshSession: async () => { refreshed++; return { data: { session: { access_token: "t" } }, error: null }; } } });
  const ok = await quiet(() => api.adminCreateUser({ username: "x" }));
  assert.equal(ok.success, true);
  assert.equal(calls, 2); assert.equal(refreshed, 1);
  CLIENT = clientWith(async () => ({ data: null, error: httpErr(401, { code: 401, message: "Invalid JWT" }) }));
  const r = await quiet(() => api.adminCreateUser({ username: "x" }));
  assert.equal(r.error, api.ADMIN_MSG.session);
  assert.doesNotMatch(r.error, /[{}]/);
});

test("a 5xx with an HTML / text body shows a sentence, never the body", async () => {
  CLIENT = clientWith(async () => ({ data: null, error: httpErr(502, "<html>Bad gateway</html>") }));
  const r = await quiet(() => api.adminDeleteUser({ userId: "u1" }));
  assert.equal(r.error, api.ADMIN_MSG.server);
});

test("a call that never answers ends after the time-out (button stops spinning)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  CLIENT = clientWith(() => new Promise(() => {}));
  const p = quiet(() => api.adminResetPassword({ userId: "u1", newPassword: "abcdef" }));
  await Promise.resolve(); await Promise.resolve();
  t.mock.timers.tick(api.ADMIN_TIMEOUT_MS + 1);
  const r = await p;
  assert.equal(r.success, false);
  assert.equal(r.timedOut, true);
  assert.equal(r.error, api.ADMIN_MSG.timeout);
});

test("the server's field / code reach the form", async () => {
  CLIENT = clientWith(async () => ({ data: null, error: httpErr(400, { error: "Pick exactly one department for Department Staff", code: "department_rule", field: "department" }) }));
  const r = await quiet(() => api.adminCreateUser({ username: "x" }));
  assert.equal(r.field, "department");
  assert.equal(R.errorField(r), "department");
});

// ── UserManagementPage wiring ────────────────────────────────────────────────
const page = readFileSync("src/modules/users-roles/UserManagementPage.jsx", "utf8");
const between = (a, b) => page.slice(page.indexOf(a), page.indexOf(b, page.indexOf(a)));

test("no double submit: every action runs through the one-submit lock (a ref, not state)", () => {
  assert.match(page, /lockRef\.current = makeInFlight\(\)/);
  assert.match(page, /const handleSave = \(\) => lock\.run\("form", saveForm\);/);
  assert.match(page, /const handleResetPassword = \(\) => lock\.run\("reset", resetPassword\);/);
  assert.match(page, /const handleDelete = \(user\) => lock\.run\(`delete:\$\{user\?\.id\}`/);
  assert.match(page, /const handleToggleStatus = \(user\) => lock\.run\(`status:\$\{user\?\.id\}`/);
});

test("the list is re-read from the database after every action, success or failure", () => {
  assert.match(page, /const refreshUsers = useCallback\(/);
  for (const [a, b] of [["const saveForm = async", "const handleDelete ="], ["const deleteUser = async", "const handleToggleStatus ="],
    ["const toggleStatus = async", "const openReset ="], ["const resetPassword = async", "const roleOptions ="]]) {
    assert.ok((between(a, b).match(/refreshUsers\(\)/g) || []).length >= 1, a);
  }
  assert.ok((between("const toggleStatus = async", "const openReset =").match(/refreshUsers\(\)/g) || []).length >= 2, "toggle: on failure and on success");
});

test("create shows the new login at once and does not write departments twice", () => {
  const c = between("} else if (isSupabaseEnabled()) {", "} else {\n        const username = normalizeUsername");
  assert.match(c, /mapSupabaseUser\(res\.user\)/);
  assert.match(c, /savedDepts !== \[\.\.\.form\.departments\]\.sort\(\)\.join\("\|"\)/);
  assert.match(c, /showFieldError\(res, /);
  assert.doesNotMatch(c, /\.length > 80/, "no more 'long error → toast only' guess");
});

test("form checks the same rules as the server before sending; errors are visible in the popups", () => {
  assert.match(page, /usernameRuleError\(u\)/);
  assert.match(page, /departmentRuleError\(form\.role, deps, WORK_DEPARTMENTS\)/);
  assert.match(page, /e\.role = "Pick a role from the list"/);
  assert.match(page, /\{resetError && <div role="alert"/);
  assert.match(page, /\{deleteError && <p role="alert"/);
  assert.match(page, /\{errors\.role && <div role="alert"/);
  assert.match(page, /type === "error" \? 8000 : 3000/, "errors stay long enough to read");
});

test("you cannot change your own role, and status stays for Super Admin rows / yourself", () => {
  assert.match(page, /disabled=\{isEditingSelf\}/);
  // status: one implementation, canEditStatus (#498) — pinned in tests/settingsUsersRegressions.test.mjs
  assert.doesNotMatch(page, /statusEditable/, "no second status rule next to canEditStatus");
  assert.match(page, /planUserEdit\(editUser, form, \{ currentUserId: currentUser\?\.id \}\)/);
});
