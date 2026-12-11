// Pure rules for the User Management Add / Edit form (no React, no Supabase).
// Used by src/modules/users-roles/UserManagementPage.jsx and unit-tested in
// tests/userEditSave.test.mjs.
//
// Database facts these rules follow (see supabase/migrations):
// * RLS policy `users_update` on public.users (006, re-created in 058, last
//   rewritten in 074): USING / WITH CHECK `is_super_admin() OR id = auth.uid()`.
//   So only a Super Admin can update ANOTHER user's row; for anyone else the
//   UPDATE matches 0 rows and PostgREST returns no error.
// * Trigger `users_update_guard` (053): a Super Admin (or the service role)
//   may change any column; nobody else may grant super_admin, touch a super
//   admin, or change their own role / status / departments.
// * The admin-* Edge Functions (create, reset password, enable/disable,
//   delete) answer 403 "Super Admin only" for every other caller.

// Supabase Auth's default minimum; admin-reset-password also refuses < 6.
export const MIN_PASSWORD_LENGTH = 6;

export const SUPER_ADMIN_ONLY_NOTE = "Only Super Admin can manage logins";

/**
 * Password check for the Add / Edit form.
 * @param {string} pw
 * @param {{ required?: boolean, confirm?: string, needConfirm?: boolean }} opts
 * @returns {string|null} the message to show under the Password field, or null.
 */
export function passwordError(pw, { required = false, confirm = "", needConfirm = false } = {}) {
  const p = String(pw || "");
  if (!p) return required ? "Password is required" : null;
  if (p.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  // Same limits as the server (supabase/functions/*/userAdmin.js passwordRuleError).
  if (p.length > 72) return "Password can be at most 72 characters";
  if (p !== p.trim()) return "Password cannot start or end with a space";
  if (needConfirm && p !== String(confirm || "")) return "Passwords do not match";
  return null;
}

const normDepts = (d) =>
  (Array.isArray(d) ? d : []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim());
const sameList = (a, b) => [...normDepts(a)].sort().join("|") === [...normDepts(b)].sort().join("|");

/**
 * Work out what an Edit actually changes.
 * @param {object} oldUser client user ({ role, fullName, mobile, status, departments, username })
 * @param {object} form    form state ({ role, fullName, mobile, status, departments, password })
 * @returns {{ profilePatch: object|null, localPatch: object, statusChange: string|null, passwordChange: boolean }}
 *   profilePatch uses public.users column names and holds only changed columns
 *   (null when nothing changed); localPatch is the same change in client shape.
 */
export function planUserEdit(oldUser, form, { currentUserId = null } = {}) {
  const o = oldUser || {};
  const f = form || {};
  const patch = {};
  const local = {};
  const role = f.role || o.role;
  if (role !== o.role) { patch.role_key = role; local.role = role; }
  const fullName = String(f.fullName ?? "").trim() || o.fullName || o.username || "";
  if (fullName !== (o.fullName || "")) { patch.full_name = fullName; local.fullName = fullName; }
  const mobile = String(f.mobile ?? "").trim();
  if (mobile !== String(o.mobile || "")) { patch.mobile = mobile || null; local.mobile = mobile; }
  if (!sameList(o.departments, f.departments)) {
    patch.departments = normDepts(f.departments);
    local.departments = [...patch.departments];
  }
  // A Super Admin (or yourself) is never enabled / disabled from the Edit form
  // (regression-hunt 13 #2); admin-deactivate-user refuses it too.
  const statusChange = canEditStatus(o, currentUserId) && f.status && f.status !== o.status ? f.status : null;
  return {
    profilePatch: Object.keys(patch).length ? patch : null,
    localPatch: local,
    statusChange,
    passwordChange: !!f.password,
  };
}

/**
 * May the Edit form change this user's status (Active / Disabled)?
 * Never for a Super Admin row and never for your own login — the same rule
 * as the row's Enable / Disable button (`!isSelf && !isSA`). The Edge Function
 * admin-deactivate-user enforces it on the server.
 */
export function canEditStatus(target, currentUserId = null) {
  if (!target) return false;
  if (target.role === "super_admin") return false;
  if (currentUserId && target.id === currentUserId) return false;
  return true;
}

/**
 * Who may use the login buttons (Add, Reset PW, Enable/Disable, Delete, Edit).
 * With Supabase on, only a Super Admin: the Edge Functions and the
 * users_update policy refuse everyone else. Local (offline) mode keeps the
 * old canDo-only behaviour. The caller still ANDs this with canDo(...).
 */
export function canManageLogins({ supabase, isSuperAdmin }) {
  return !supabase || !!isSuperAdmin;
}

/**
 * 2026-12-11 (owner yes 11:47, item 4) — tables whose write policies allow
 * ONLY a Super Admin: public.roles (roles_insert/update/delete) and another
 * user's public.users row (users_update: is_super_admin() OR id = auth.uid()).
 * With Supabase on, a button that writes them is shown to a Super Admin only,
 * so Admin no longer sees Edit / New Role / Delete or the department-member
 * pickers that the database then refuses. Offline mode keeps canDo-only.
 */
export function canWriteSuperAdminOnly({ supabase, isSuperAdmin }) {
  return !supabase || !!isSuperAdmin;
}

export const ROLES_SUPER_ADMIN_ONLY_NOTE = "Only Super Admin can create, edit or delete roles.";
export const DEPT_MEMBERS_SUPER_ADMIN_ONLY_NOTE = "Only Super Admin can change who is in a department.";

/**
 * 2026-12-11 (owner yes 11:47, item 6) — the "Change Password" form in the
 * profile menu used a 4-character minimum while Create user, Reset password,
 * Supabase Auth and the admin-* Edge Functions all need MIN_PASSWORD_LENGTH (6).
 * One rule everywhere now.
 * @returns {string|null} the message to show, or null when the form is fine.
 */
export function changePasswordError({ currentPw = "", newPw = "", confirmPw = "" } = {}) {
  if (!currentPw) return "Enter your current password";
  const p = String(newPw || "");
  if (p.length < MIN_PASSWORD_LENGTH) return `New password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (p.length > 72) return "New password can be at most 72 characters";
  if (p !== String(confirmPw || "")) return "New passwords do not match";
  if (p === currentPw) return "New password must differ from current";
  return null;
}

/** Message for an UPDATE that the users_update policy silently filtered out. */
export const NO_ROW_UPDATED_ERROR =
  "Not saved: the database changed nothing. Only a Super Admin can edit another user's login (policy users_update).";

/** Turn the per-step results of an Edit into one toast. */
export function summariseEdit(username, steps) {
  const failed = steps.filter((s) => !s.ok);
  if (!failed.length) return { type: "success", text: `Updated ${username}` };
  const saved = steps.filter((s) => s.ok).map((s) => s.label);
  const why = failed.map((s) => `${s.label} failed: ${s.error}`).join("; ");
  return { type: "error", text: saved.length ? `${why}. Saved: ${saved.join(", ")}.` : why };
}
