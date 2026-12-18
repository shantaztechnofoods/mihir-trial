// Regression-hunt 13 (Settings / Users & Roles), owner-approved restores 2026-12-07:
//   #1 an ok account re-check (tab refocus / 5 min) reloads roles + users again,
//      while the deactivated-session check stays
//   #2 the Edit form cannot disable another Super Admin (UI + Edge Function)
//   #3 Backup Now is open to any role with Settings access, as before #406
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reloadRolesAndUsers, sameData, decideAccountCheck, DEACTIVATED_MSG } from "../src/auth/sessionDecisions.js";
import { planUserEdit, canEditStatus } from "../src/auth/userEditLogic.js";
import { canBackupData } from "../src/modules/settings/backupData.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── #1 ─────────────────────────────────────────────────────────────────────
test("#1 reloadRolesAndUsers returns the fresh roles map and user list", async () => {
  const roles = { Admin: { pages: ["settings"] }, Custom: { pages: ["inventory"] } };
  const users = [{ id: "u1" }, { id: "u2-new" }];
  const r = await reloadRolesAndUsers({ fetchRoles: async () => roles, fetchUsers: async () => users });
  assert.deepEqual(r, { rolesMap: roles, users });
});

test("#1 a failed, slow or empty read keeps what is on screen (null = do not apply)", async () => {
  const boom = async () => { throw new Error("network"); };
  assert.deepEqual(await reloadRolesAndUsers({ fetchRoles: boom, fetchUsers: boom }), { rolesMap: null, users: null });
  assert.deepEqual(await reloadRolesAndUsers({ fetchRoles: async () => ({}), fetchUsers: async () => [] }), { rolesMap: null, users: null });
  const hang = () => new Promise(() => {});
  assert.deepEqual(await reloadRolesAndUsers({ fetchRoles: hang, fetchUsers: hang, timeoutMs: 20 }), { rolesMap: null, users: null });
  // one side failing does not drop the other
  const r = await reloadRolesAndUsers({ fetchRoles: boom, fetchUsers: async () => [{ id: "u1" }] });
  assert.deepEqual(r, { rolesMap: null, users: [{ id: "u1" }] });
});

test("#1 AuthContext reloads roles + users on an ok re-check (at most every 5 min since 2026-12-17), deactivated check kept", () => {
  const auth = read("src/auth/AuthContext.jsx");
  const okBranch = auth.slice(auth.indexOf('if (decision.action === "ok") {'), auth.indexOf('if (decision.action !== "signout") return;'));
  assert.ok(okBranch.length > 0, "ok branch of checkAccount found");
  assert.match(okBranch, /reloadRolesAndUsers\(\{\s*fetchRoles: fetchAllRoles, fetchUsers: fetchAllUsers/);
  assert.match(okBranch, /if \(rolesMap\) setRolesState\(\(prev\) => sameData\(prev, rolesMap\) \? prev : rolesMap\);/);
  assert.match(okBranch, /if \(allUsers\) setUsersState\(\(prev\) => sameData\(prev, allUsers\) \? prev : allUsers\);/);
  // no early return before the reload when the user's own row did not change
  assert.doesNotMatch(okBranch, /if \(!changed\) return;/);
  // 2026-12-17 (owner 16:45 / 18:22, scale): the reload is gated to once per 5 minutes,
  // and an admin's edit to this user's own row is still applied when it is skipped.
  assert.match(okBranch, /if \(!rolesUsersReloadDue\(\{ now: Date\.now\(\), lastReload: accountFreshAt\.current\.roles \}\)\) \{\s*if \(changed\) setSupaUser\(profile\);\s*return;/);
  // refocus + timer still drive the re-check; a disabled row still signs out
  assert.match(auth, /window\.addEventListener\("focus", onFocus\)/);
  assert.match(auth, /setInterval\(\(\) => \{ if \(isVisible\(\)\) checkAccount\(\{ trigger: "timer" \}\); else missedTick = true; \}, ACCOUNT_RECHECK_MS\)/);
  assert.deepEqual(
    decideAccountCheck({ loadedUserId: "u1", authUserId: "u1", profile: { id: "u1", status: "disabled" } }),
    { action: "signout", message: DEACTIVATED_MSG },
  );
});

test("#1 an unchanged reload keeps the old objects (no re-render on refocus)", () => {
  assert.equal(sameData({ a: [1] }, { a: [1] }), true);
  assert.equal(sameData([{ id: "u1" }], [{ id: "u1" }, { id: "u2" }]), false);
  const cyc = {}; cyc.self = cyc;
  assert.equal(sameData(cyc, {}), false);
});

// fix/user-management-pro (#507): the handler moved from the inline index.ts to
// handleSetStatus in userAdmin.js (index.ts only wires the clients). Same two
// 403 guards; behavioural proof in tests/userAdminHandlers.test.mjs.
const setStatusSrc = () => {
  const all = read("supabase/functions/admin-deactivate-user/userAdmin.js");
  assert.match(read("supabase/functions/admin-deactivate-user/index.ts"), /import \{ serveAdmin, handleSetStatus \} from "\.\/userAdmin\.js";/);
  return all.slice(all.indexOf("export async function handleSetStatus"), all.indexOf("export async function handleDeleteUser"));
};

test("#2 admin-deactivate-user refuses self-disable with 403", () => {
  assert.match(setStatusSrc(),
    /if \(userId === user\.id && status === "disabled"\) return fail\(403, "You cannot disable your own login\.", "self"\);/);
});

// ── #2 ─────────────────────────────────────────────────────────────────────
test("#2 the Edit form never changes a Super Admin's (or your own) status", () => {
  const sa2 = { id: "sa2", role: "super_admin", status: "active", username: "boss2" };
  const worker = { id: "w1", role: "Production", status: "active", username: "w1" };
  assert.equal(canEditStatus(sa2, "sa1"), false);
  assert.equal(canEditStatus(worker, "w1"), false);
  assert.equal(canEditStatus(worker, "sa1"), true);
  assert.equal(canEditStatus(null, "sa1"), false);
  assert.equal(planUserEdit(sa2, { ...sa2, status: "disabled" }, { currentUserId: "sa1" }).statusChange, null);
  assert.equal(planUserEdit(sa2, { ...sa2, role: "Admin", status: "disabled" }, { currentUserId: "sa1" }).statusChange, null);
  assert.equal(planUserEdit(worker, { ...worker, status: "disabled" }, { currentUserId: "sa1" }).statusChange, "disabled");
});

test("#2 UserManagementPage hides the Status select and guards both save paths", () => {
  const src = read("src/modules/users-roles/UserManagementPage.jsx");
  assert.match(src, /\{editUser && canEditStatus\(editUser, currentUser\?\.id\) && \(/);
  assert.match(src, /planUserEdit\(editUser, form, \{ currentUserId: currentUser\?\.id \}\)/);
  assert.match(src, /const status = canEditStatus\(editUser, currentUser\?\.id\) \? form\.status : editUser\.status;/);
});

test("#2 admin-deactivate-user refuses to disable a Super Admin (static check; needs a redeploy)", () => {
  const fn = setStatusSrc();
  assert.match(fn, /loadProfile\(service, userId, "id, full_name, username, status, role_key"\)/);
  const guard = fn.indexOf('target.role_key === "super_admin"');
  assert.ok(guard > 0, "target role check present");
  assert.match(fn, /if \(status === "disabled" && target\.role_key === "super_admin"\) return fail\(403, "A Super Admin login cannot be disabled\.", "super_admin"\);/);
  // the guard runs before any ban / row update
  assert.ok(guard < fn.indexOf("ban_duration: \"none\""));
  assert.ok(guard < fn.indexOf('.update({ status })'));
  assert.ok(guard < fn.indexOf("ban_duration: BAN_FOREVER"));
});

// ── #3 ─────────────────────────────────────────────────────────────────────
test("#3 Backup Now is shown to any signed-in role that opens Settings", () => {
  for (const role of ["super_admin", "Admin", "Purchase Manager", "Store Manager", "Production Head", "custom_role"]) {
    assert.equal(canBackupData({ role }), true, role);
  }
  assert.equal(canBackupData(null), false);
  const src = read("src/modules/settings/SettingsPage.jsx");
  assert.match(src, /const canBackup = canBackupData\(currentUser\);/);
  assert.doesNotMatch(src, /Only Super Admin or Admin can download a full backup/);
  assert.doesNotMatch(read("src/modules/settings/backupData.js"), /role !== "super_admin" && role !== "Admin"/);
});
