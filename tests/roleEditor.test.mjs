// Pure logic behind the easy role editor (src/utils/roleEditor.js).
import test from "node:test";
import assert from "node:assert/strict";
import {
  ROLE_PAGE_ROWS, ROLE_MODULE_ACTIONS, normalizeRoleForm, setPage, setAction, setRow, rowState,
  copyPermissionsFrom, pageSummary, previewPages, filterRows, isDirty, applyLocks, lockedPagesFor,
} from "../src/utils/roleEditor.js";
import { DEFAULT_ROLES, resolveCanView, resolveCanDo } from "../src/auth/authStore.js";

const blank = () => normalizeRoleForm({ label: "X", pages: ["dashboard"], actions: {} });

test("normalize fills every editor action with false and keeps extra keys", () => {
  const f = normalizeRoleForm({ label: "P", pages: ["machines"], actions: { machines: { accept: true } } });
  for (const [m, acts] of Object.entries(ROLE_MODULE_ACTIONS)) for (const a of acts) assert.equal(typeof f.actions[m][a], "boolean");
  assert.equal(f.actions.machines.accept, true, "hidden key (accept) survives");
});

test("normalize does not mutate its input", () => {
  const src = { label: "A", pages: ["dashboard"], actions: {} };
  normalizeRoleForm(src);
  assert.deepEqual(src.actions, {});
});

test("setPage / setAction keep the same data shape canView / canDo read", () => {
  let f = setPage(blank(), "pipeline", true);
  f = setAction(f, "pipeline", "approve", true);
  const roles = { Test: f };
  const user = { role: "Test" };
  assert.equal(resolveCanView(user, roles, "pipeline"), true);
  assert.equal(resolveCanDo(user, roles, "pipeline", "approve"), true);
  assert.equal(resolveCanDo(user, roles, "pipeline", "create"), false);
  f = setPage(f, "pipeline", false);
  assert.equal(resolveCanView(user, { Test: f }, "pipeline"), false);
});

test("whole-row All / None", () => {
  let f = setRow(blank(), "inventory", true);
  assert.equal(rowState(f, "inventory"), "all");
  assert.ok(ROLE_MODULE_ACTIONS.inventory.every((a) => f.actions.inventory[a] === true));
  f = setAction(f, "inventory", "delete", false);
  assert.equal(rowState(f, "inventory"), "some");
  f = setRow(f, "inventory", false);
  assert.equal(rowState(f, "inventory"), "none");
  assert.ok(!f.pages.includes("inventory"));
  assert.equal(rowState(setRow(blank(), "analytics", true), "analytics"), "all", "page with no actions");
});

test("super_admin can never switch off settings / users / roles", () => {
  assert.deepEqual(lockedPagesFor("super_admin"), ["settings", "users", "roles"]);
  assert.deepEqual(lockedPagesFor("Admin"), []);
  let f = normalizeRoleForm({ label: "SA", pages: [], actions: {} }, "super_admin");
  for (const p of ["settings", "users", "roles"]) assert.ok(f.pages.includes(p));
  f = setPage(f, "users", false, "super_admin");
  assert.ok(f.pages.includes("users"));
  f = setRow(f, "roles", false, "super_admin");
  assert.ok(f.pages.includes("roles"));
  f = copyPermissionsFrom(f, DEFAULT_ROLES.Production, "super_admin");
  for (const p of ["settings", "users", "roles"]) assert.ok(f.pages.includes(p));
  assert.ok(applyLocks({ pages: [] }, "super_admin").pages.includes("settings"));
  // other roles can switch them off
  assert.ok(!setPage(setPage(blank(), "users", true), "users", false, "Admin").pages.includes("users"));
});

test("copy from role takes pages and ALL actions, keeps name / icon / colour", () => {
  const f = copyPermissionsFrom({ ...blank(), label: "Mine", icon: "🔧", color: "#123456" }, DEFAULT_ROLES["Store Manager"]);
  assert.equal(f.label, "Mine"); assert.equal(f.icon, "🔧"); assert.equal(f.color, "#123456");
  assert.deepEqual(f.pages, DEFAULT_ROLES["Store Manager"].pages);
  assert.equal(f.actions.machines.finishTransfer, true, "keys the grid does not show are copied too");
  f.actions.inventory.adjust = false;
  assert.equal(DEFAULT_ROLES["Store Manager"].actions.inventory.adjust, true, "source not mutated");
  assert.equal(copyPermissionsFrom(blank(), undefined).label, "X");
});

test("summary chip and preview follow sidebar order", () => {
  const f = { pages: ["roles", "dashboard", "machines", "not_a_page"] };
  assert.equal(pageSummary(f).on, 3);
  assert.equal(pageSummary(f).total, ROLE_PAGE_ROWS.length);
  assert.equal(pageSummary(f).text, `Sees 3 of ${ROLE_PAGE_ROWS.length} pages`);
  assert.deepEqual(previewPages(f), ["Dashboard", "Machine Tracker", "Role Management"]);
  assert.deepEqual(previewPages({}), []);
});

test("every page a default role uses has a row", () => {
  const rows = new Set(ROLE_PAGE_ROWS.map((r) => r.page));
  for (const r of Object.values(DEFAULT_ROLES)) for (const p of r.pages || []) assert.ok(rows.has(p), p);
});

test("search filters by page name, key or action label", () => {
  assert.deepEqual(filterRows("").length, ROLE_PAGE_ROWS.length);
  assert.deepEqual(filterRows("vend").map((r) => r.page), ["vendors"]);
  assert.ok(filterRows("approve").some((r) => r.page === "pipeline"));
  assert.deepEqual(filterRows("zzz"), []);
});

test("isDirty ignores page order and spots real changes", () => {
  const a = blank();
  assert.equal(isDirty(a, { ...a }), false);
  assert.equal(isDirty({ ...a, pages: ["a", "b"] }, { ...a, pages: ["b", "a"] }), false);
  assert.equal(isDirty(a, setAction(a, "pending", "clear", true)), true);
  assert.equal(isDirty(a, { ...a, label: "Y" }), true);
  assert.equal(isDirty(null, a), false);
});
