// User Management Edit really saves (2026-12-06). Before this, in Supabase mode
// Edit saved only departments yet showed "Updated"; role, name, mobile,
// status and the New Password field were dropped.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  passwordError, planUserEdit, canManageLogins, summariseEdit,
  MIN_PASSWORD_LENGTH, NO_ROW_UPDATED_ERROR, SUPER_ADMIN_ONLY_NOTE,
} from "../src/auth/userEditLogic.js";

const page = readFileSync("src/modules/users-roles/UserManagementPage.jsx", "utf8");
const old = { id: "u1", username: "ramesh", fullName: "ramesh", mobile: "", role: "dept_staff", status: "active", departments: ["Assembly"] };

test("password rules: min 6, confirm must match, blank allowed on edit", () => {
  assert.equal(MIN_PASSWORD_LENGTH, 6);
  assert.equal(passwordError("", { required: true }), "Password is required");
  assert.equal(passwordError("", { required: false }), null);
  assert.match(passwordError("12345", { required: true }), /at least 6/);
  assert.equal(passwordError("123456", { required: true, confirm: "123457", needConfirm: true }), "Passwords do not match");
  assert.equal(passwordError("123456", { required: true, confirm: "123456", needConfirm: true }), null);
});

test("planUserEdit sends only changed public.users columns", () => {
  const same = planUserEdit(old, { ...old, password: "" });
  assert.equal(same.profilePatch, null);
  assert.equal(same.statusChange, null);
  assert.equal(same.passwordChange, false);

  const p = planUserEdit(old, { ...old, role: "Production", fullName: " Ramesh Patel ", mobile: "98765", departments: ["Trial"], status: "disabled", password: "secret1" });
  assert.deepEqual(p.profilePatch, { role_key: "Production", full_name: "Ramesh Patel", mobile: "98765", departments: ["Trial"] });
  assert.deepEqual(p.localPatch, { role: "Production", fullName: "Ramesh Patel", mobile: "98765", departments: ["Trial"] });
  assert.equal(p.statusChange, "disabled");
  assert.equal(p.passwordChange, true);

  // department order does not count as a change; blank name keeps the old one
  const q = planUserEdit({ ...old, departments: ["A", "B"] }, { ...old, departments: ["B", "A"], fullName: "" });
  assert.equal(q.profilePatch, null);
});

test("only a Super Admin manages logins when Supabase is on", () => {
  assert.equal(canManageLogins({ supabase: true, isSuperAdmin: true }), true);
  assert.equal(canManageLogins({ supabase: true, isSuperAdmin: false }), false);
  assert.equal(canManageLogins({ supabase: false, isSuperAdmin: false }), true);
  assert.equal(SUPER_ADMIN_ONLY_NOTE, "Only Super Admin can manage logins");
});

test("summariseEdit reports the real failure, never a false success", () => {
  assert.deepEqual(summariseEdit("ramesh", [{ label: "Details", ok: true }]), { type: "success", text: "Updated ramesh" });
  const r = summariseEdit("ramesh", [{ label: "Details", ok: true }, { label: "Password", ok: false, error: "Super Admin only" }]);
  assert.equal(r.type, "error");
  assert.match(r.text, /Password failed: Super Admin only/);
  assert.match(r.text, /Saved: Details/);
});

test("updateUserProfile: 0 rows (users_update RLS) is a failure; errors pass through", async () => {
  const calls = [];
  let reply = { data: [{ id: "u1" }], error: null };
  mock.module("../src/config/env.js", { namedExports: { isSupabaseEnabled: () => true } });
  mock.module("../src/supabase/client.js", { namedExports: { getSupabase: () => ({
    from: (t) => ({ update: (payload) => ({ eq: (k, v) => ({ select: async () => { calls.push({ t, payload, k, v }); return reply; } }) }) }),
  }) } });
  const { updateUserProfile } = await import("../src/auth/authStore.js?profile");
  const ok = await updateUserProfile("u1", { role_key: "Production", full_name: "R", mobile: "9", departments: [], status: "x", password: "y" });
  assert.equal(ok.success, true);
  assert.deepEqual(calls[0], { t: "users", payload: { role_key: "Production", full_name: "R", mobile: "9", departments: [] }, k: "id", v: "u1" });
  reply = { data: [], error: null };
  const none = await updateUserProfile("u1", { role_key: "Admin" });
  assert.equal(none.success, false);
  assert.equal(none.error, NO_ROW_UPDATED_ERROR);
  reply = { data: null, error: { message: "Only a super admin can grant the super admin role" } };
  const bad = await updateUserProfile("u1", { role_key: "super_admin" });
  assert.deepEqual(bad, { success: false, error: "Only a super admin can grant the super admin role" });
});

test("Edit page wiring: real saves, Edge Functions for status/password, Super Admin gate", () => {
  assert.match(page, /updateUserProfile\(editUser\.id, plan\.profilePatch\)/);
  assert.match(page, /adminDeactivateUser\(\{ userId: editUser\.id, status: plan\.statusChange \}\)/);
  assert.match(page, /adminResetPassword\(\{ userId: editUser\.id, newPassword: form\.password \}\)/);
  assert.match(page, /if \(plan\.passwordChange\)/);   // blank password is never sent
  assert.match(page, /Confirm password/);
  assert.match(page, /e\.password = pwErr/);           // password errors go under Password, not Username
  assert.match(page, /\/password\/i\.test\(res\.error/);
  assert.match(page, /SUPER_ADMIN_ONLY_NOTE/);
  for (const re of [/canManage && \(isSuperAdmin \|\| canDo\?\.\("users", "create"\)\)/,
                    /canManage && \(isSuperAdmin \|\| canDo\?\.\("users", "delete"\)\)/]) assert.match(page, re);
  assert.equal((page.match(/canManage && \(isSuperAdmin \|\| canDo\?\.\("users", "edit"\)\)/g) || []).length, 3);
  // the false "Updated" after a departments-only save is gone
  assert.doesNotMatch(page, /sameDepts\(editUser\.departments/);
});
