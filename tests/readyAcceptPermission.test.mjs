// Owner 2026-12-15 16:01 IST: accepting a machine INTO Ready is Admin / Super Admin only by default;
// the owner can give "Accept into Ready" (machines.acceptReady) to any role in Role Management.
// Every other department's Accept is unchanged. Fails on main before this change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canAcceptHandover, canAcceptIntoReady, READY_ACCEPT_ACTION, READY_ACCEPT_DENIED_TEXT } from "../src/utils/handoverLogic.js";
import { DEFAULT_ROLES, resolveCanDo } from "../src/auth/authStore.js";
import { ROLE_MODULE_ACTIONS, ACTION_LABELS, normalizeRoleForm, setRow } from "../src/utils/roleEditor.js";

const roleCan = (role) => (m, a) => resolveCanDo({ id: "u", role }, DEFAULT_ROLES, m, a);

test("permission key is machines.acceptReady, labelled 'Accept into Ready' in Role Management", () => {
  assert.equal(READY_ACCEPT_ACTION, "acceptReady");
  assert.ok(ROLE_MODULE_ACTIONS.machines.includes("acceptReady"), "shown in the Machine Tracker row");
  assert.ok(ROLE_MODULE_ACTIONS.machines.includes("updateStage"), "existing chip kept");
  assert.equal(ACTION_LABELS.acceptReady, "Accept into Ready");
});

test("default: only Admin (and Super Admin) may accept into Ready", () => {
  assert.equal(DEFAULT_ROLES.Admin.actions.machines.acceptReady, true);
  for (const [key, role] of Object.entries(DEFAULT_ROLES)) {
    if (key === "Admin") continue;
    assert.notEqual(role.actions?.machines?.acceptReady, true, `${key} must not have acceptReady by default`);
    assert.equal(canAcceptHandover(roleCan(key), "Ready"), false, `${key} cannot accept into Ready`);
  }
  assert.equal(canAcceptHandover(roleCan("Admin"), "Ready"), true);
  assert.equal(canAcceptHandover(roleCan("super_admin"), "Ready"), true);
});

test("other departments' Accept is unchanged", () => {
  for (const key of ["Production", "dept_staff", "Store Manager", "Admin"]) {
    for (const dept of ["Assembly", "Mechanical", "Electrical", "Trial", undefined]) {
      assert.equal(canAcceptHandover(roleCan(key), dept), true, `${key} → ${dept}`);
    }
  }
  // 2027-01-01 (owner 18:39 "प्रोडक्शन हेड के पास सारी अथॉरिटी रहनी चाहिए मशीन ट्रैकर की", migration 124): the Production Head now
  // accepts for any department — but Accept into Ready stays admin-only (owner rule 15).
  assert.equal(canAcceptHandover(roleCan("Production Head"), "Mechanical"), true);
  assert.equal(canAcceptHandover(roleCan("Production Head"), "Ready"), false, "rule 15: Accept into Ready stays admin-only");
  assert.equal(canAcceptHandover(roleCan("Purchase Manager"), "Assembly"), false);
});

test("the owner can give Accept into Ready to any role (role grid) or one user (override)", () => {
  const roles = JSON.parse(JSON.stringify(DEFAULT_ROLES));
  roles.dept_staff.actions.machines.acceptReady = true;
  assert.equal(canAcceptHandover((m, a) => resolveCanDo({ role: "dept_staff" }, roles, m, a), "Ready"), true);
  const user = { role: "Production", overrides: { actions: { machines: { acceptReady: true } } } };
  assert.equal(canAcceptHandover((m, a) => resolveCanDo(user, DEFAULT_ROLES, m, a), "Ready"), true);
  const off = { role: "Admin", overrides: { actions: { machines: { acceptReady: false } } } };
  assert.equal(canAcceptHandover((m, a) => resolveCanDo(off, DEFAULT_ROLES, m, a), "Ready"), false, "can be taken away from one admin");
  const f = normalizeRoleForm({ label: "X", pages: [], actions: { machines: { accept: true } } });
  assert.equal(f.actions.machines.acceptReady, false, "editor shows it unticked for a role without it");
  assert.equal(setRow(f, "machines", true).actions.machines.acceptReady, true, "row 'All' ticks it");
  assert.equal(canAcceptIntoReady(null), false);
});

test("handler refuses Accept into Ready without the permission, naming an admin", () => {
  const h = readFileSync(new URL("../src/modules/machine-tracker/handlers.js", import.meta.url), "utf8");
  assert.match(h, /if \(!canAcceptHandover\(authCanDo, handover\.toDepartment\)\) \{\s*return \{ success: false, error: handover\.toDepartment === "Ready" \? READY_ACCEPT_DENIED_TEXT : /);
  assert.match(READY_ACCEPT_DENIED_TEXT, /admin/i);
  assert.match(READY_ACCEPT_DENIED_TEXT, /Accept into Ready/);
});

test("UI: department board hides the Ready Accept button and says only an admin can accept", () => {
  const p = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(p, /\{canAccept && canAcceptHandover\(canDo, h\.toDepartment\) && !\(m && m\.holdActive\) && \(\s*<NextStepButton data-needs-net step=\{\{ kind: "accept"/);
  assert.match(p, /Only an admin can accept into Ready/);
});

test("database: migration 110 gives Admin acceptReady and adds a restrictive Ready-accept policy", () => {
  const sql = readFileSync(new URL("../supabase/migrations/110_ready_accept_permission.sql", import.meta.url), "utf8");
  assert.match(sql, /jsonb_set\(actions, '\{machines,acceptReady\}', 'true'::jsonb, true\)\s*WHERE key = 'Admin'/);
  assert.match(sql, /CREATE POLICY handover_events_accept_ready ON public\.handover_events\s*AS RESTRICTIVE FOR UPDATE TO authenticated/);
  assert.match(sql, /has_permission\('machines', 'acceptReady'\)/);
  assert.doesNotMatch(sql, /DROP POLICY IF EXISTS handover_events_accept\b(?!_ready)/, "existing accept policy untouched");
});
