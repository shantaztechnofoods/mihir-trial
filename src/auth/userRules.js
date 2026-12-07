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

/** Department rule for a role: Department Staff needs exactly one; others any known ones. */
export function departmentRuleError(roleKey, departments, workDepartments) {
  const list = Array.isArray(departments) ? departments : [];
  const bad = list.find((d) => !workDepartments.includes(d));
  if (bad !== undefined) return `Unknown department "${bad}"`;
  if (roleKey === DEPT_STAFF_ROLE && list.length !== 1) return "Pick exactly one department for Department Staff";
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
