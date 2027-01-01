// Login rules for the User Management form (fix/user-management-pro, 2026-12-07).
// The SAME rules run on the server in supabase/functions/*/userAdmin.js; the
// form checks them first so the Super Admin sees the problem before anything
// is sent. tests/userRules.test.mjs proves client and server agree.
// Pure: no React, no Supabase.

export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 30;
export const MAX_PASSWORD_LENGTH = 72;   // Supabase Auth (bcrypt) maximum
export const DEPT_STAFF_ROLE = "dept_staff";

export function normalizeUsername(raw) {
  return String(raw ?? "").trim().toLowerCase();
}

/** What the Username box keeps while typing: lower case, allowed characters only. */
export function cleanUsernameInput(raw) {
  return String(raw ?? "").toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, USERNAME_MAX_LENGTH);
}

export function usernameRuleError(raw) {
  const u = normalizeUsername(raw);
  if (!u) return "Username is required";
  if (/[^a-z0-9_.-]/.test(u)) return "Username can use only letters, numbers, dot (.), dash (-) and underscore (_)";
  if (u.length < USERNAME_MIN_LENGTH) return `Username must be at least ${USERNAME_MIN_LENGTH} characters`;
  if (u.length > USERNAME_MAX_LENGTH) return `Username can be at most ${USERNAME_MAX_LENGTH} characters`;
  if (!/^[a-z0-9]/.test(u)) return "Username must start with a letter or a number";
  if (u.endsWith(".")) return "Username cannot end with a dot";
  if (u.includes("..")) return "Username cannot have two dots in a row";
  return null;
}

/** Department rule for a role: Department Staff needs at least one (owner 2027-01-01: 2+ allowed); others any known ones. */
export function departmentRuleError(roleKey, departments, workDepartments) {
  const list = Array.isArray(departments) ? departments : [];
  const bad = list.find((d) => !workDepartments.includes(d));
  if (bad !== undefined) return `Unknown department "${bad}"`;
  if (roleKey === DEPT_STAFF_ROLE && list.length < 1) return "Pick at least one department for Department Staff";   // owner 2027-01-01 12:15: a worker may have 2+ departments
  return null;
}

/**
 * Where a failed admin call's message belongs on the form.
 * Uses the server's `field` when given; otherwise a best guess from the text.
 * @returns {"username"|"password"|"role"|"department"|"form"}
 */
export function errorField(res) {
  const f = res && res.field;
  if (["username", "password", "role", "department", "form"].includes(f)) return f;
  const t = String(res?.error || "");
  if (/password/i.test(t)) return "password";
  if (/username/i.test(t)) return "username";
  if (/department/i.test(t)) return "department";
  if (/role/i.test(t)) return "role";
  return "form";
}

/** Role choices for the form: Super Admin once, then every role from the roles table. */
export function roleChoices(roles) {
  return [
    { value: "super_admin", label: "Super Admin" },
    ...Object.entries(roles || {}).filter(([k]) => k !== "super_admin").map(([k, v]) => ({ value: k, label: v?.label || k })),
  ];
}

// ── Sign-in (used by src/auth/AuthContext.jsx) ───────────────────────────────
export const DISABLED_LOGIN_MSG = "Account disabled. Contact your administrator.";

/** Usernames are compared without case or surrounding spaces (as in Supabase mode). */
export function normalizeLoginName(raw) {
  return normalizeUsername(raw);
}

/** Supabase Auth refuses a disabled (banned) login with code "user_banned". */
export function isBannedLoginError(err) {
  if (!err) return false;
  if (String(err.code || "") === "user_banned") return true;
  return /\bbanned\b/i.test(String(err.message || ""));
}

// ── Sign-in messages (feat/user-mgmt-world-class) ────────────────────────────
// One plain title + one plain next step per reason. The reasons follow what the
// server really says (fix/user-management-pro, #507):
//   wrong_password  Supabase Auth 400 "invalid_credentials" / "Invalid login credentials"
//   disabled        Supabase Auth "user_banned" (admin-deactivate-user bans the login, #428),
//                   or the profile row says status = "disabled"
//   offline         the request never left the device and the browser says it is offline
//   unreachable     the request failed although the device is online (server down / blocked)
//   busy            HTTP 429 "over_request_rate_limit" or a 5xx from the sign-in service
//   slow            no answer within the time limit
//   unconfirmed     Supabase Auth "email_not_confirmed"
//   server          signed in, but the profile / permissions could not be loaded
export const LOGIN_ERRORS = Object.freeze({
  wrong_password: { title: "Wrong username or password", hint: "Check both and try again. Capital and small letters matter in the password.", tone: "bad" },
  disabled:       { title: "Account disabled", hint: "This login has been turned off. Ask your admin to turn it on again.", tone: "bad" },
  offline:        { title: "No internet", hint: "Turn on Wi-Fi or mobile data, then press Sign In again.", tone: "warn" },
  unreachable:    { title: "Cannot reach the server", hint: "Check the internet. If other websites open, tell your admin.", tone: "warn" },
  busy:           { title: "Server busy", hint: "Too many tries or the server is busy. Wait one minute, then try again.", tone: "warn" },
  slow:           { title: "Network is slow", hint: "The server did not answer in time. Please try again.", tone: "warn" },
  unconfirmed:    { title: "Login not ready", hint: "This login is not confirmed yet. Ask your admin.", tone: "bad" },
  server:         { title: "Could not open your account", hint: "Signed in, but your details did not load. Please try again.", tone: "warn" },
});

/** { success:false, code, title, hint, error } for a sign-in failure reason. */
export function loginFailure(code) {
  const e = LOGIN_ERRORS[code] || LOGIN_ERRORS.wrong_password;
  const c = LOGIN_ERRORS[code] ? code : "wrong_password";
  return { success: false, code: c, title: e.title, hint: e.hint, tone: e.tone, error: `${e.title}. ${e.hint}` };
}

/**
 * Which reason a Supabase Auth sign-in error is.
 * @param {object} err   the error supabase-js returned (or threw)
 * @param {{ online?: boolean }} [env] navigator.onLine (undefined = unknown)
 */
export function classifyLoginError(err, { online } = {}) {
  if (!err) return "wrong_password";
  if (isBannedLoginError(err)) return "disabled";
  const msg = String(err.message || "");
  const code = String(err.code || "");
  const status = Number(err.status) || 0;
  const name = String(err.name || "");
  if (code === "email_not_confirmed" || (status === 400 && /email.*not.*confirm/i.test(msg))) return "unconfirmed";
  if (code === "invalid_credentials" || (status === 400 && /invalid.*(login|credential|grant)/i.test(msg))) return "wrong_password";
  if (status === 429 || /rate.?limit|too many requests/i.test(code + " " + msg)) return "busy";
  if (status >= 500) return "busy";
  const network = !status
    && (/fetch|network|failed to fetch|load failed|abort|resolve|dns|ENOTFOUND|ECONNREFUSED|ECONNRESET|getaddrinfo/i.test(msg)
        || /AuthRetryableFetchError|TypeError|NetworkError/.test(name));
  if (network) return online === false ? "offline" : "unreachable";
  return "wrong_password";
}
