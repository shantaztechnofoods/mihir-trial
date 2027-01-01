// userAdmin.js — the shared logic of the four User Management Edge Functions
// (admin-create-user, admin-reset-password, admin-deactivate-user,
// admin-delete-user). fix/user-management-pro, 2026-12-07.
//
// ONE FILE, FOUR IDENTICAL COPIES: each function folder holds the same copy so
// every function deploys on its own (Supabase CLI or the Dashboard editor: add
// this file next to index.ts). tests/userAdminHandlers.test.mjs fails when the
// copies differ. Edit supabase/functions/admin-create-user/userAdmin.js, then
//   for f in admin-reset-password admin-deactivate-user admin-delete-user; do
//     cp supabase/functions/admin-create-user/userAdmin.js supabase/functions/$f/; done
//
// Plain JavaScript with NO imports, so it runs in Deno (the Edge runtime) and in
// Node (unit tests with a mocked Supabase client). index.ts injects the clients.
//
// Every reply is JSON { success: true, ... } or { error, code, field? }:
//   error = one clear English sentence for the Super Admin,
//   code  = machine-readable reason, field = the form field it belongs to.
// The rules below are mirrored in src/auth/userRules.js (the form checks the
// same thing before sending); tests/userRules.test.mjs proves they agree.

export const INTERNAL_EMAIL_DOMAIN = "users.shantaz.local";
export const BAN_FOREVER = "876000h"; // 100 years, the documented "ban" value
export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 30;
export const MIN_PASSWORD_LENGTH = 6;   // Supabase Auth default minimum
export const MAX_PASSWORD_LENGTH = 72;  // Supabase Auth (bcrypt) maximum
export const WORK_DEPTS = ["Assembly", "Mechanical", "Electrical", "Trial"];
export const DEPT_STAFF_ROLE = "dept_staff";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const MSG = {
  sessionExpired: "Your sign-in has expired. Sign out, sign in again, and retry.",
  superAdminOnly: "Only an active Super Admin can manage logins.",
  badRequest:     "The request was not understood. Refresh the page and try again.",
  unexpected:     "The server hit an unexpected problem. Refresh the list to see what was saved, then try again.",
  userMissing:    "This user no longer exists (it may have been deleted in another window). The list has been refreshed.",
  damagedLogin:   "This login has no sign-in record (it is damaged). Delete it and create it again.",
};

// ── Rules (mirrored in src/auth/userRules.js) ────────────────────────────────
export function normalizeUsername(raw) {
  return String(raw ?? "").trim().toLowerCase();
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

export function passwordRuleError(pw) {
  const p = typeof pw === "string" ? pw : "";
  if (!p) return "Password is required";
  if (p.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (p.length > MAX_PASSWORD_LENGTH) return `Password can be at most ${MAX_PASSWORD_LENGTH} characters`;
  if (p !== p.trim()) return "Password cannot start or end with a space";
  return null;
}

export function departmentRuleError(roleKey, departments) {
  const list = Array.isArray(departments) ? departments : [];
  const bad = list.find((d) => !WORK_DEPTS.includes(d));
  if (bad !== undefined) return `Unknown department "${bad}"`;
  if (roleKey === DEPT_STAFF_ROLE && list.length < 1) return "Pick at least one department for Department Staff";   // owner 2027-01-01 12:15: a worker may have 2+ departments
  return null;
}

// ── Small helpers ────────────────────────────────────────────────────────────
const ok   = (body = {}) => ({ status: 200, body: { success: true, ...body } });
const fail = (status, error, code, extra = {}) => ({ status, body: { error, code, ...extra } });

export function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

const errText = (e) => String(e?.message || e || "").trim();
const isNotFoundAuthError = (e) =>
  !!e && (e.status === 404 || e.code === "user_not_found" || /user not found/i.test(errText(e)));
const isAlreadyRegistered = (e) =>
  !!e && (e.code === "email_exists" || e.code === "user_already_exists" || /already (been )?registered|already exists/i.test(errText(e)));
const isWeakPassword = (e) =>
  !!e && (e.code === "weak_password" || /password should|password must|weak password|pwned/i.test(errText(e)));

async function writeAudit(service, user, caller, row) {
  try {
    const { error } = await service.from("audit_log").insert({
      user_id: user.id, user_name: caller.full_name, user_role: caller.role_key, module: "User Mgmt", ...row,
    });
    if (error) console.warn("[userAdmin] audit insert failed", error.message);
  } catch (e) {
    console.warn("[userAdmin] audit insert threw", errText(e));
  }
}

async function loadProfile(service, userId, cols = "id, username, full_name, role_key, status, departments, last_login") {
  const { data, error } = await service.from("users").select(cols).eq("id", userId).maybeSingle();
  return { row: data || null, error };
}

// Find an auth user by its internal e-mail (supabase-js has no getUserByEmail).
async function findAuthUserByEmail(service, email) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return { user: null, error };
    const users = data?.users || [];
    const hit = users.find((u) => String(u.email || "").toLowerCase() === email);
    if (hit) return { user: hit, error: null };
    if (users.length < 1000) break;
  }
  return { user: null, error: null };
}

// Every column that points at a login (auth.users / public.users). Deleting the
// login would RESTRICT (handover sent_by / accepted_by) or silently blank the
// name on these records (ON DELETE SET NULL), so a login named on ANY of them is
// never deleted: Disable keeps the history linked (owner rule: nothing may
// disappear). Checked against the Trial catalog on 2026-12-07.
export const HISTORY_LINKS = [
  ["handover_events", ["sent_by", "accepted_by", "main_employee_id", "released_by"]],
  ["machine_log", ["created_by", "hold_by"]],
  ["inward_log", ["created_by"]],
  ["outward_log", ["created_by"]],
  ["purchase_orders", ["created_by"]],
  ["item_history", ["created_by"]],
  ["bom_definitions", ["updated_by"]],
  ["settings", ["updated_by"]],
  ["checklist_templates", ["created_by"]],
  ["checklist_responses", ["submitted_by"]],
  ["pending_handover_items", ["raised_by", "received_by", "resolved_by"]],
  ["pending_item_receipts", ["received_by"]],
  ["pending_item_fits", ["fitted_by"]],
  ["machine_attachments", ["uploaded_by"]],
  ["department_ratings", ["overridden_by"]],
];
// A table / column that does not exist on an older database holds no history.
const isMissingRelation = (e) =>
  !!e && (["42P01", "42703", "PGRST205", "PGRST204"].includes(String(e.code || "")) ||
    /does not exist|could not find the table|schema cache/i.test(errText(e)));

// → { has: true, table } | { has: false } | { error } (fail closed: when a check
// cannot be made the caller refuses the delete).
export async function findHistory(service, userId) {
  // The id goes into a PostgREST filter: only a plain id (uuid) is accepted.
  if (!/^[A-Za-z0-9-]{1,64}$/.test(String(userId || ""))) return { error: { message: "bad user id" }, table: null };
  for (const [table, cols] of HISTORY_LINKS) {
    let res;
    try {
      res = await service.from(table).select("*", { count: "exact", head: true })
        .or(cols.map((c) => `${c}.eq.${userId}`).join(","));
    } catch (e) {
      res = { error: e };
    }
    if (res?.error) {
      if (isMissingRelation(res.error)) continue;
      return { error: res.error, table };
    }
    if (typeof res?.count === "number" && res.count > 0) return { has: true, table };
  }
  return { has: false };
}

// ── Sign a login out of EVERY device (owner, 2026-12-15 16:36) ───────────────
// supabase-js has no admin "sign out by user id": auth.admin.signOut(jwt, scope)
// needs one of that user's own access tokens. So: make a one-time magic-link
// token for the login (generateLink sends no e-mail), exchange it for a session
// on a throw-away client (never the service client: a session on it would
// replace the service-role key), then auth.admin.signOut(thatJwt, "global"),
// which revokes every refresh token of the user — every phone and PC. Their open
// tab then fails its next account check (session_not_found) and signs out
// (src/auth/sessionDecisions.js). Never throws → { ok, error }.
export async function endAllSessions(service, freshClient, userId) {
  try {
    if (typeof freshClient !== "function") return { ok: false, error: "no client for the sign-out" };
    const { data: got, error: getErr } = await service.auth.admin.getUserById(userId);
    const email = got?.user?.email;
    if (getErr || !email) return { ok: false, error: errText(getErr) || "no sign-in e-mail" };
    const { data: link, error: linkErr } = await service.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link?.properties?.hashed_token;
    if (linkErr || !tokenHash) return { ok: false, error: errText(linkErr) || "no one-time token" };
    const { data: ver, error: verErr } = await freshClient().auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
    const jwt = ver?.session?.access_token;
    if (verErr || !jwt) return { ok: false, error: errText(verErr) || "no session" };
    const { error: outErr } = await service.auth.admin.signOut(jwt, "global");
    if (outErr) return { ok: false, error: errText(outErr) };
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: errText(e) || "sign-out failed" };
  }
}

// ── The common front door: CORS, method, caller = active Super Admin, JSON ──
// deps = { userClientFor(authHeader) → supabase client with the caller's JWT,
//          serviceClient() → supabase client with the service-role key,
//          freshClient() → a new anon-key client with no session (endAllSessions) }
export async function serveAdmin(req, deps, handler) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse(405, { error: "Method not allowed", code: "method" });
  try {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader) return jsonResponse(401, { error: MSG.sessionExpired, code: "session" });
    const { data: authData, error: userErr } = await deps.userClientFor(authHeader).auth.getUser();
    const user = authData?.user;
    if (userErr || !user) return jsonResponse(401, { error: MSG.sessionExpired, code: "session" });

    const service = deps.serviceClient();
    const { data: caller, error: callerErr } = await service.from("users")
      .select("role_key, status, full_name, username").eq("id", user.id).maybeSingle();
    if (callerErr) return jsonResponse(500, { error: "Could not check your account. Please try again.", code: "caller_lookup" });
    if (!caller || caller.status !== "active" || caller.role_key !== "super_admin")
      return jsonResponse(403, { error: MSG.superAdminOnly, code: "forbidden" });

    let body;
    try { body = await req.json(); } catch { return jsonResponse(400, { error: MSG.badRequest, code: "bad_json" }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return jsonResponse(400, { error: MSG.badRequest, code: "bad_json" });

    const out = await handler({ body, user, caller, service, freshClient: deps.freshClient });
    return jsonResponse(out.status, out.body);
  } catch (e) {
    console.error("[userAdmin] unexpected", errText(e));
    return jsonResponse(500, { error: MSG.unexpected, code: "unexpected" });
  }
}

// ── admin-create-user ────────────────────────────────────────────────────────
// Body: { username, password, mobile?, roleKey, status?, departments? }
// All-or-nothing: if the profile row cannot be saved, the new auth user is
// deleted again (and that delete is verified), so no half-made login remains.
export async function handleCreateUser({ body, user, caller, service }) {
  const username = normalizeUsername(body.username);
  const uErr = usernameRuleError(username);
  if (uErr) return fail(400, uErr, "username_rule", { field: "username" });
  const pErr = passwordRuleError(body.password);
  if (pErr) return fail(400, pErr, "password_rule", { field: "password" });
  const roleKey = String(body.roleKey || "").trim();
  if (!roleKey) return fail(400, "Pick a role", "role_required", { field: "role" });
  const status = body.status == null || body.status === "" ? "active" : String(body.status);
  if (!["active", "disabled"].includes(status)) return fail(400, "Status must be Active or Disabled", "status_rule", { field: "form" });
  const departments = Array.isArray(body.departments) ? Array.from(new Set(body.departments.map((d) => String(d)))) : [];
  const dErr = departmentRuleError(roleKey, departments);
  if (dErr) return fail(400, dErr, "department_rule", { field: "department" });
  const mobile = String(body.mobile ?? "").trim() || null;

  const { data: roleRow, error: roleErr } = await service.from("roles").select("key").eq("key", roleKey).maybeSingle();
  if (roleErr) return fail(500, "Could not check the role. Please try again.", "role_lookup");
  if (!roleRow) return fail(400, `The role "${roleKey}" does not exist any more. Refresh the page and pick a role from the list.`, "role_missing", { field: "role" });

  const { data: existing, error: lookupErr } = await service.from("users")
    .select("id, role_key, status, last_login").eq("username", username).maybeSingle();
  if (lookupErr) return fail(500, "Could not check the username. Please try again.", "username_lookup");
  if (existing) {
    const halfMade = existing.role_key === "no_access" && existing.status === "disabled" && !existing.last_login;
    return fail(409, halfMade
      ? `Username "${username}" is already taken by a Disabled login with No Access (probably left from an earlier failed attempt). Delete it in the list, then create it again.`
      : `Username "${username}" is already taken. Choose another username.`, "username_taken", { field: "username" });
  }

  const email = `${username}@${INTERNAL_EMAIL_DOMAIN}`;
  // 2026-12-15 (feat/roles-organize): a login created as "Disabled" is also
  // blocked from signing in (the same ban Disable sets later), so it cannot get a
  // session at all until the Super Admin enables it (Enable lifts the ban first).
  const createAuth = () => service.auth.admin.createUser({
    email, password: body.password, email_confirm: true,
    user_metadata: { full_name: username, username },
    ...(status === "disabled" ? { ban_duration: BAN_FOREVER } : {}),
  });
  let { data: authData, error: createErr } = await createAuth();
  let repairedOrphan = false;

  if (createErr && isAlreadyRegistered(createErr)) {
    // A sign-in record with this name exists but has no ERP profile (left by
    // an old delete or a crash). It cannot be used by anyone, so remove it and
    // try once more. If it still has a profile, the name is simply taken.
    const { user: orphan, error: findErr } = await findAuthUserByEmail(service, email);
    if (findErr) return fail(500, "Could not check the old sign-in record for this username. Please try again.", "orphan_lookup");
    if (orphan) {
      const { row: orphanProfile } = await loadProfile(service, orphan.id, "id");
      if (orphanProfile) return fail(409, `Username "${username}" is already taken. Choose another username.`, "username_taken", { field: "username" });
      // Never remove an old sign-in record that factory records still name.
      const hist = await findHistory(service, orphan.id);
      if (hist.error) return fail(500, "Could not check the old sign-in record for this username. Please try again.", "orphan_lookup");
      if (hist.has) return fail(409, `An old login named "${username}" still has factory history and cannot be re-used. Choose a different username.`, "orphan_has_history", { field: "username" });
      const { error: delErr } = await service.auth.admin.deleteUser(orphan.id);
      if (delErr) {
        return fail(409, `An old login named "${username}" still has factory history and cannot be re-used. Choose a different username.`, "orphan_has_history", { field: "username" });
      }
      repairedOrphan = true;
      ({ data: authData, error: createErr } = await createAuth());
    }
  }

  if (createErr || !authData?.user) {
    if (isWeakPassword(createErr)) return fail(400, errText(createErr), "password_policy", { field: "password" });
    if (isAlreadyRegistered(createErr)) return fail(409, `Username "${username}" is already taken. Choose another username.`, "username_taken", { field: "username" });
    console.error("[admin-create-user] auth createUser failed", errText(createErr));
    return fail(500, `Could not create the login: ${errText(createErr) || "the sign-in service did not answer"}. Nothing was saved.`, "auth_create");
  }
  const newId = authData.user.id;

  // The auth.users trigger (migration 009) may already have made a locked
  // profile (no_access / disabled); overwrite it with the requested values.
  const profile = { id: newId, username, full_name: username, mobile, role_key: roleKey, status, departments };
  let saved = null;
  let saveErr = null;
  try {
    const res = await service.from("users").upsert(profile, { onConflict: "id" }).select("id, username, full_name, mobile, role_key, status, departments, last_login").maybeSingle();
    saved = res.data || null;
    saveErr = res.error || (saved ? null : { message: "the profile row was not returned" });
    if (saved && (saved.role_key !== roleKey || saved.status !== status || saved.username !== username)) {
      saveErr = { message: "the saved profile does not match the request" };
    }
  } catch (e) {
    saveErr = { message: errText(e) };
  }

  if (saveErr) {
    // Roll back: do not leave a login without a correct profile behind.
    const { error: rbErr } = await service.auth.admin.deleteUser(newId);
    console.error("[admin-create-user] profile save failed, rolled back", { saveErr: saveErr.message, rollbackError: rbErr ? errText(rbErr) : null });
    if (rbErr) {
      return fail(500, `Could not finish creating "${username}" and could not undo it. Delete "${username}" in the list (if it shows), then create it again.`, "rollback_failed");
    }
    return fail(500, `Could not save the profile for "${username}", so the login was not created. Nothing was saved. Please try again.`, "profile_save");
  }

  await writeAudit(service, user, caller, {
    type: "user_create",
    action: `User Created: ${username} role=${roleKey}`,
    ref: newId,
    new_value: { username, roleKey, status, mobile, departments },
    ...(repairedOrphan ? { details: { repairedOrphanLogin: true } } : {}),
  });

  return ok({ userId: newId, username, user: saved });
}

// ── admin-reset-password ─────────────────────────────────────────────────────
// Body: { userId, newPassword }
export async function handleResetPassword({ body, user, caller, service, freshClient }) {
  const userId = typeof body.userId === "string" ? body.userId : "";
  if (!userId) return fail(400, MSG.badRequest, "user_required");
  const pErr = passwordRuleError(body.newPassword);
  if (pErr) return fail(400, pErr, "password_rule", { field: "password" });

  const { row: target, error: tErr } = await loadProfile(service, userId, "id, full_name, username");
  if (tErr) return fail(500, "Could not load the user. Please try again.", "user_lookup");
  if (!target) return fail(404, MSG.userMissing, "user_missing");

  const { error: resetErr } = await service.auth.admin.updateUserById(userId, { password: body.newPassword });
  if (resetErr) {
    if (isWeakPassword(resetErr)) return fail(400, errText(resetErr), "password_policy", { field: "password" });
    if (isNotFoundAuthError(resetErr)) return fail(409, MSG.damagedLogin, "auth_missing");
    console.error("[admin-reset-password] failed", errText(resetErr));
    return fail(500, `Could not change the password: ${errText(resetErr)}. The old password still works.`, "auth_update");
  }

  // Owner, 2026-12-15 16:36: a reset signs the user out of every device.
  const out = await endAllSessions(service, freshClient, userId);
  if (!out.ok) console.warn("[admin-reset-password] could not sign out everywhere", out.error);

  await writeAudit(service, user, caller, {
    type: "user_password_reset",
    action: `Password Reset (admin): ${target.full_name} (${target.username})`,
    ref: userId,
    details: { signedOutEverywhere: out.ok },
  });
  return ok({ userId, signedOutEverywhere: out.ok,
    ...(out.ok ? {} : { warning: `Password changed, but signing ${target.full_name || target.username} out of other devices could not be confirmed (${out.error}).` }) });
}

// ── admin-deactivate-user ────────────────────────────────────────────────────
// Body: { userId, status }  status = "active" | "disabled"
// Disabling also ends the user's sessions: supabase-js has no admin "sign out
// by user id", so the auth user is banned (ban_duration). A banned user's
// refresh token is refused and they cannot sign in; the ERP tab also re-checks
// the users row on refocus / every 5 min and signs out on "disabled".
// Enabling lifts the ban (ban_duration "none") BEFORE the row turns active.
export async function handleSetStatus({ body, user, caller, service, freshClient }) {
  const userId = typeof body.userId === "string" ? body.userId : "";
  const status = body.status;
  if (!userId) return fail(400, MSG.badRequest, "user_required");
  if (!["active", "disabled"].includes(status)) return fail(400, MSG.badRequest, "status_rule");
  if (userId === user.id && status === "disabled") return fail(403, "You cannot disable your own login.", "self");

  const { row: target, error: tErr } = await loadProfile(service, userId, "id, full_name, username, status, role_key");
  if (tErr) return fail(500, "Could not load the user. Please try again.", "user_lookup");
  if (!target) return fail(404, MSG.userMissing, "user_missing");
  // A Super Admin is never disabled by another Super Admin; the ERP hides the
  // button and this is the server-side guard.
  if (status === "disabled" && target.role_key === "super_admin") return fail(403, "A Super Admin login cannot be disabled.", "super_admin");

  if (status === "active") {
    // Lift the ban first: an "active" row whose auth user is still banned could
    // not sign in at all.
    const { error: unbanErr } = await service.auth.admin.updateUserById(userId, { ban_duration: "none" });
    if (unbanErr) {
      if (isNotFoundAuthError(unbanErr)) return fail(409, MSG.damagedLogin, "auth_missing");
      return fail(500, `Could not re-enable sign-in: ${errText(unbanErr)}. The login stays disabled.`, "auth_update");
    }
  }

  const { data: updRows, error: updErr } = await service.from("users").update({ status }).eq("id", userId).select("id");
  if (updErr) return fail(500, `Could not save the new status: ${errText(updErr)}. Nothing was changed.`, "status_save");
  if (Array.isArray(updRows) && updRows.length === 0) return fail(404, MSG.userMissing, "user_missing");

  // End the disabled user's sessions. The row is already "disabled" (RLS refuses
  // their writes), so a failure here is reported but does not undo the disable.
  let sessionsEnded = null;
  let sessionError = null;
  let signedOutEverywhere = null;
  if (status === "disabled") {
    // Owner, 2026-12-15 16:36: also sign out every device now (before the ban:
    // a banned login can no longer get the one-time session endAllSessions uses).
    const out = await endAllSessions(service, freshClient, userId);
    signedOutEverywhere = out.ok;
    if (!out.ok) console.warn("[admin-deactivate-user] could not sign out everywhere", out.error);
    const { error: banErr } = await service.auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
    sessionsEnded = !banErr;
    if (banErr) {
      sessionError = errText(banErr);
      console.warn("[admin-deactivate-user] could not end sessions", sessionError);
    }
  }

  await writeAudit(service, user, caller, {
    type: status === "disabled" ? "user_disabled" : "user_enabled",
    action: `User ${status === "disabled" ? "Disabled" : "Enabled"}: ${target.full_name} (${target.username})`,
    ref: userId,
    old_value: { status: target.status }, new_value: { status, sessionsEnded, signedOutEverywhere },
  });

  return ok({
    userId, status, sessionsEnded, signedOutEverywhere,
    ...(sessionError ? { warning: `Login disabled, but a phone or PC that is already signed in may keep working until it is refreshed (${sessionError}).` } : {}),
  });
}

// ── admin-delete-user ────────────────────────────────────────────────────────
// Body: { userId }
// Deletes the sign-in record; the profile row goes with it (FK ON DELETE
// CASCADE). A user named on any factory record (HISTORY_LINKS: handovers are
// ON DELETE RESTRICT, the rest ON DELETE SET NULL, which would blank the name)
// cannot be deleted: nothing is changed and the reply says to use Disable
// instead, which keeps the history linked to their name.
export async function handleDeleteUser({ body, user, caller, service }) {
  const userId = typeof body.userId === "string" ? body.userId : "";
  if (!userId) return fail(400, MSG.badRequest, "user_required");
  if (userId === user.id) return fail(403, "You cannot delete your own login.", "self");

  const { row: target, error: tErr } = await loadProfile(service, userId, "id, full_name, username, role_key");
  if (tErr) return fail(500, "Could not load the user. Please try again.", "user_lookup");
  if (!target) return fail(404, MSG.userMissing, "user_missing");
  if (target.role_key === "super_admin") return fail(403, "A Super Admin login cannot be deleted.", "super_admin");

  const historyMsg = `"${target.username}" has factory history (machine, stock or purchase records), so the login cannot be deleted. Use Disable instead: the login stops working and the history keeps their name.`;

  // Pre-check every record that names this login, before anything changes.
  const hist = await findHistory(service, userId);
  if (hist.error) {
    console.error("[admin-delete-user] history check failed", hist.table, errText(hist.error));
    return fail(500, `Could not check the history of "${target.username}", so nothing was deleted. Please try again, or use Disable.`, "history_lookup");
  }
  if (hist.has) return fail(409, historyMsg, "has_history");

  const { error: authErr } = await service.auth.admin.deleteUser(userId);
  let authMissing = false;
  if (authErr) {
    if (isNotFoundAuthError(authErr)) {
      authMissing = true; // damaged login: profile without a sign-in record
    } else if (/database error/i.test(errText(authErr))) {
      return fail(409, historyMsg, "has_history");
    } else {
      console.error("[admin-delete-user] auth delete failed", errText(authErr));
      return fail(500, `Could not delete "${target.username}": ${errText(authErr)}. Nothing was deleted.`, "auth_delete");
    }
  }

  // Verify: the profile must be gone (cascade). A damaged login (no auth row)
  // has nothing to cascade from, so its profile is removed explicitly.
  let { row: still } = await loadProfile(service, userId, "id");
  if (still) {
    const { error: delErr } = await service.from("users").delete().eq("id", userId);
    if (delErr) console.error("[admin-delete-user] profile delete failed", errText(delErr));
    ({ row: still } = await loadProfile(service, userId, "id"));
  }
  if (still) {
    return fail(500, `"${target.username}" could not be removed completely. Use Disable instead, and tell the developer (profile row still present).`, "profile_left");
  }

  await writeAudit(service, user, caller, {
    type: "user_delete",
    action: `User Deleted: ${target.full_name || target.username} (${target.username})`,
    ref: userId,
    old_value: { fullName: target.full_name, username: target.username, roleKey: target.role_key },
    details: { authRecordWasMissing: authMissing },
  });
  return ok({ userId, profileDeleted: true, authDeleted: true });
}
