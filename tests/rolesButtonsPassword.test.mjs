// 2026-12-11 — roles: buttons that showed but the database refused, Store Manager
// pages, Admin Remove From Rack, and one 6-character password rule.
// Owner approval: 2026-12-11 11:47 "हाँ, तो आपको जो भी करने जैसा लग रहा है ना, सब कर दो"
// (items 4, 5, 6, 9 of the 11:45 list). Each test below fails on the code before the fix.
// DB side: tests/db/092_093_role_align_tests.sql.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  changePasswordError, canWriteSuperAdminOnly, MIN_PASSWORD_LENGTH,
  ROLES_SUPER_ADMIN_ONLY_NOTE, DEPT_MEMBERS_SUPER_ADMIN_ONLY_NOTE,
} from "../src/auth/userEditLogic.js";
import { settingsSaveRefusal, SETTINGS_SUPER_ADMIN_ONLY } from "../src/utils/adminSettingsKeys.js";
import { DEFAULT_ROLES } from "../src/auth/authStore.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("item 6 — Change Password needs 6 characters, like Create user and Reset password", () => {
  assert.equal(MIN_PASSWORD_LENGTH, 6);
  const base = { currentPw: "old-pass", confirmPw: "" };
  assert.equal(changePasswordError({ ...base, newPw: "abcd", confirmPw: "abcd" }), "New password must be at least 6 characters");
  assert.equal(changePasswordError({ ...base, newPw: "abcde", confirmPw: "abcde" }), "New password must be at least 6 characters");
  assert.equal(changePasswordError({ ...base, newPw: "abcdef", confirmPw: "abcdef" }), null);
  assert.equal(changePasswordError({ currentPw: "", newPw: "abcdef", confirmPw: "abcdef" }), "Enter your current password");
  assert.equal(changePasswordError({ ...base, newPw: "abcdef", confirmPw: "abcdeg" }), "New passwords do not match");
  assert.equal(changePasswordError({ currentPw: "abcdef", newPw: "abcdef", confirmPw: "abcdef" }), "New password must differ from current");
  assert.equal(changePasswordError({ ...base, newPw: "x".repeat(73), confirmPw: "x".repeat(73) }), "New password can be at most 72 characters");
});

test("item 6 — the profile menu form uses the shared rule, not its old 4-character check", () => {
  const s = src("src/shared/components/UserProfileMenu.jsx");
  assert.ok(!/newPw\.length\s*<\s*4/.test(s), "old 4-character check is gone");
  assert.ok(!s.includes("Min 4 characters"), "placeholder no longer says 4");
  assert.match(s, /changePasswordError\(\{ currentPw, newPw, confirmPw \}\)/);
  assert.match(s, /Min \$\{MIN_PASSWORD_LENGTH\} characters/);
  // Create and Reset already use passwordError (MIN_PASSWORD_LENGTH); keep them on it.
  assert.match(src("src/modules/users-roles/UserManagementPage.jsx"), /passwordError\(resetPw\.pw/);
});

test("item 9 — Admin default role holds outward.delete (Remove From Rack); no other role gains it", () => {
  assert.equal(DEFAULT_ROLES.Admin.actions.outward.delete, true);
  assert.equal(DEFAULT_ROLES.Admin.actions.machines.release, true);
  for (const k of ["Purchase Manager", "Store Manager", "Production", "dept_staff", "Production Head"]) {
    assert.notEqual(DEFAULT_ROLES[k].actions.outward.delete, true, `${k} must not get outward.delete`);
  }
});

test("item 5 — Store Manager default pages have no Machine Tracker; migration 092 aligns the DB row", () => {
  assert.deepEqual(DEFAULT_ROLES["Store Manager"].pages, ["dashboard", "inventory", "inward", "outward", "pending", "history", "reports"]);
  const m = src("supabase/migrations/092_store_manager_pages_align.sql");
  assert.match(m, /UPDATE public\.roles\s+SET pages =/);
  assert.match(m, /WHERE key = 'Store Manager'/);
  assert.match(m, /'"machines"'::jsonb/);
  assert.match(m, /'\["reports"\]'::jsonb/);
  assert.ok(!/POLICY|GRANT|REVOKE|DROP|DELETE FROM|TRUNCATE|ALTER TABLE|SET actions/i.test(m.replace(/^--.*$/gm, "")), "092 changes roles.pages only");
  assert.match(src("supabase/migrations/092_store_manager_pages_align_rollback.sql"), /"machines","history"/);
});

test("items 4 + 9 — migration 093 adds outward.delete + machines.release to the Admin row only", () => {
  const m = src("supabase/migrations/093_admin_rack_release_permissions.sql");
  const sql = m.replace(/^--.*$/gm, "");
  assert.match(sql, /\{"delete": true\}/);
  assert.match(sql, /\{"release": true\}/);
  assert.match(sql, /WHERE key = 'Admin'/);
  assert.equal((sql.match(/UPDATE public\.roles/g) || []).length, 1);
  assert.ok(!/POLICY|GRANT|REVOKE|DROP|DELETE FROM|TRUNCATE|ALTER TABLE|SET pages/i.test(sql), "093 changes the Admin actions only");
});

test("item 4 — Super-Admin-only tables: buttons shown only when the database accepts the write", () => {
  assert.equal(canWriteSuperAdminOnly({ supabase: true, isSuperAdmin: false }), false);
  assert.equal(canWriteSuperAdminOnly({ supabase: true, isSuperAdmin: true }), true);
  assert.equal(canWriteSuperAdminOnly({ supabase: false, isSuperAdmin: false }), true, "offline keeps canDo-only");
  const rm = src("src/modules/users-roles/RoleManagementPage.jsx");
  assert.match(rm, /const rolesWritable = canWriteSuperAdminOnly\(\{ supabase: isSupabaseEnabled\(\), isSuperAdmin \}\)/);
  assert.match(rm, /\{showCreate && \(\s*<button onClick=\{openAdd\}/);
  assert.match(rm, /\{showEdit && \(\s*<button onClick=\{\(\) => openEdit\(key, role\)\}/);
  assert.match(rm, /\{showDelete && \(\s*<button onClick=\{\(\) => setDeleteConfirm\(key\)\}/);
  assert.match(rm, /ROLES_SUPER_ADMIN_ONLY_NOTE/);
  assert.match(ROLES_SUPER_ADMIN_ONLY_NOTE, /^Only Super Admin/);
  const st = src("src/modules/settings/SettingsPage.jsx");
  assert.match(st, /const deptMembersWritable = canWriteSuperAdminOnly\(\{ supabase: isSupabaseEnabled\(\), isSuperAdmin \}\)/);
  assert.match(st, /canConfig=\{canConfig && deptMembersWritable\}/);
  assert.match(st, /DEPT_MEMBERS_SUPER_ADMIN_ONLY_NOTE/);
  assert.match(DEPT_MEMBERS_SUPER_ADMIN_ONLY_NOTE, /^Only Super Admin/);
});

test("item 4 — Settings Save: Admin's non-Admin keys are refused up front with a clear message", () => {
  assert.equal(settingsSaveRefusal({ supabase: false, role: "Admin", adminWrites: null }), null, "offline unchanged");
  assert.equal(settingsSaveRefusal({ supabase: true, role: "super_admin", adminWrites: null }), null);
  assert.equal(settingsSaveRefusal({ supabase: true, role: "Admin", adminWrites: [{ key: "departmentHeads", value: {} }] }), null);
  assert.equal(settingsSaveRefusal({ supabase: true, role: "Admin", adminWrites: [] }), null, "nothing changed is fine");
  assert.equal(settingsSaveRefusal({ supabase: true, role: "Admin", adminWrites: null }), SETTINGS_SUPER_ADMIN_ONLY);
  assert.equal(settingsSaveRefusal({ supabase: true, role: "Store Manager", adminWrites: null }), SETTINGS_SUPER_ADMIN_ONLY);
  const app = src("src/app/App.jsx");
  const i = app.indexOf("const refusal = settingsSaveRefusal(");
  assert.ok(i > 0 && i < app.indexOf("setSettings(newSettings);                            // optimistic UI"), "checked before the optimistic update");
  assert.match(app, /if \(refusal\) return \{ success: false, error: refusal \};/);
});

test("item 4 — BOM Restore uses editBOM (as Archive does); bom_update refuses Store Manager / Production", () => {
  const o = src("src/modules/outward/OutwardPage.jsx");
  assert.match(o, /canRestore=\{!!onRestoreBOM && canDo\("outward","editBOM"\)\}/);
  assert.ok(!o.includes('canRestore={!!onRestoreBOM && canDo("outward","bom")}'));
  for (const k of ["Store Manager", "Production"]) assert.equal(DEFAULT_ROLES[k].actions.outward.editBOM, false);
});

test("item 4 — PO wizard 'Save as Default Rate' is offered only with inventory.edit (items_update)", () => {
  const app = src("src/app/App.jsx");
  assert.match(app, /onSetItemDefaultRate=\{canDo\("inventory", "edit"\) \? handleSetItemDefaultRate : undefined\}/);
  assert.match(src("src/modules/order-pipeline/POModal.jsx"), /if \(!onSetItemDefaultRate\) return null;/);
  assert.equal(DEFAULT_ROLES["Purchase Manager"].actions.inventory.edit, false);
});

test("locked folders untouched by this change: Machine Tracker still gates Remove From Rack on outward.delete", () => {
  assert.match(src("src/modules/machine-tracker/MachinePage.jsx"), /canDo\("outward",\s*"delete"\)/);
});
