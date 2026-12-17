// 2026-12-17 (data-safety hunt #1, owner 16:40) — audit rows for the User Management writes.
//
// With Supabase on, Delete, Disable / Enable, Reset password, and the status / password parts of
// the Edit window wrote NO audit row: appendAuditWithUser sat only in the localStorage branch
// (the Edge Functions do not write one either). Every write now builds its row here and writes it
// in BOTH modes, after the write succeeded. tests/userMgmtAudit17.test.mjs checks every mutation
// function of UserManagementPage.jsx for this.
//
// A password is NEVER logged: sanitizeUserAudit drops any password-like value (string / number)
// anywhere in the row; a plain true/false flag such as passwordChanged stays.
const SECRET_KEY = /^(pw|pass|password|newpassword|new_password|confirm|confirmpassword|secret|token|hash|passwordhash|password_hash)$/i;

function clean(v, depth = 0) {
  if (depth > 4 || v == null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if (SECRET_KEY.test(k) && typeof val !== "boolean") continue;
    out[k] = clean(val, depth + 1);
  }
  return out;
}

export function sanitizeUserAudit(entry) {
  return clean(entry && typeof entry === "object" ? entry : {});
}

const nameOf = (user, fallback) => (user && user.username) || fallback || "";

export function userCreatedAudit(user) {
  const u = user || {};
  return {
    type: "user_create", module: "User Mgmt",
    action: `User Created: ${nameOf(u)}`, ref: u.id,
    newValue: { username: u.username, role: u.role, status: u.status, mobile: u.mobile || "", departments: [...(u.departments || [])] },
  };
}

export function userDeletedAudit(user) {
  const u = user || {};
  return {
    type: "user_delete", module: "User Mgmt",
    action: `User Deleted: ${nameOf(u)}`, ref: u.id,
    oldValue: { username: u.username, role: u.role, status: u.status },
  };
}

// via: "toggle" (Disable / Enable button) or "edit" (the Status field of the Edit window).
export function userStatusAudit(user, oldStatus, newStatus, via = "toggle") {
  const u = user || {};
  return {
    type: newStatus === "disabled" ? "user_disabled" : "user_enabled",
    module: "User Mgmt",
    action: `User ${newStatus === "disabled" ? "Disabled" : "Enabled"}: ${nameOf(u)}`,
    ref: u.id, oldValue: { status: oldStatus }, newValue: { status: newStatus },
    ...(via === "edit" ? { details: { via: "edit" } } : {}),
  };
}

// via: "reset" (Reset password window) or "edit" (the password of the Edit window). No password value.
export function userPasswordAudit(user, userId, via = "reset") {
  const id = (user && user.id) || userId;
  return {
    type: "user_password_reset", module: "User Mgmt",
    action: `Password Reset (admin): ${nameOf(user, userId)}`,
    ref: id,
    ...(via === "edit" ? { details: { via: "edit", passwordChanged: true } } : {}),
  };
}
