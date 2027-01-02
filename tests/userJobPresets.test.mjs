// Guided Add user (owner 2027-01-01 09:59 / 10:34: "यूज़र रोल में अच्छे से क्रिएट कर पाऊँ").
// Pins: job → existing role + departments (no new permission logic), the role never
// starts as Admin, Admin only for a Super Admin, and the "This login will be able to:"
// summary read from the role's saved switches.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_ROLES } from "../src/auth/authStore.js";
import { JOBS, jobChoices, jobById, formForJob, toggleJobDepartment, jobFormError, GUIDED_KIND, isFullAccessRole } from "../src/modules/users-roles/jobPresets.js";
import { loginAbilities as rawAbilities } from "../src/modules/users-roles/loginAbilities.js";
import { ROLE_PAGE_ROWS, pageSummary } from "../src/utils/roleEditor.js";
import { actionLabel, orderedActions } from "../src/auth/permissionCatalog.js";
const CATALOG = { ROLE_PAGE_ROWS, pageSummary, actionLabel, orderedActions };
const loginAbilities = (k, r, d = []) => rawAbilities(k, r, d, CATALOG);
import { departmentRuleError } from "../src/auth/userRules.js";

const WORK = ["Assembly", "Mechanical", "Electrical", "Trial"];

test("every job maps to an existing default role; no job invents a role", () => {
  for (const j of JOBS) assert.ok(DEFAULT_ROLES[j.role], `${j.id} → ${j.role} must be a built-in role`);
  const map = Object.fromEntries(JOBS.map((j) => [j.id, j.role]));
  assert.deepEqual(map, { worker: "dept_staff", head: "Production", store: "Store Manager", purchase: "Purchase Manager", prodhead: "Production Head", admin: "Admin" });
});

test("Admin card only for a Super Admin; a job whose role was deleted is not offered", () => {
  assert.ok(!jobChoices(DEFAULT_ROLES, { isSuperAdmin: false }).some((j) => j.id === "admin"));
  assert.ok(jobChoices(DEFAULT_ROLES, { isSuperAdmin: true }).some((j) => j.id === "admin"));
  const { Production: _gone, ...noProd } = DEFAULT_ROLES;
  assert.ok(!jobChoices(noProd, { isSuperAdmin: true }).some((j) => j.id === "head"));
});

test("picking a job fills role + departments from the role definition", () => {
  const w = formForJob("worker", { username: "ramu", departments: ["Mechanical", "Trial"] });
  // owner 2027-01-01 12:15: a Department worker may have 2+ departments (he picks one at a time in the left menu)
  assert.equal(w.role, "dept_staff"); assert.deepEqual(w.departments, ["Mechanical", "Trial"]); assert.equal(w.username, "ramu");
  assert.equal(departmentRuleError(w.role, w.departments, WORK), null, "worker = one or more departments (server rule)");
  assert.equal(departmentRuleError(w.role, ["Mechanical"], WORK), null, "one department still fine");
  assert.match(departmentRuleError(w.role, [], WORK), /at least one department/, "none is refused");
  const h = formForJob("head", { departments: ["Assembly", "Mechanical"] });
  assert.equal(h.role, "Production"); assert.deepEqual(h.departments, ["Assembly", "Mechanical"]);
  assert.deepEqual(formForJob("store", { departments: ["Trial"] }).departments, []);
  assert.deepEqual(formForJob("bogus", { role: "Admin" }), { role: "", job: "", departments: [] });
});

test("department chips: worker and head toggle many (owner 2027-01-01 12:15), office jobs none", () => {
  assert.deepEqual(toggleJobDepartment("worker", ["Electrical"], "Trial"), ["Electrical", "Trial"]);
  assert.deepEqual(toggleJobDepartment("worker", ["Electrical", "Trial"], "Electrical"), ["Trial"]);
  assert.deepEqual(toggleJobDepartment("head", ["Assembly"], "Mechanical"), ["Assembly", "Mechanical"]);
  assert.deepEqual(toggleJobDepartment("head", ["Assembly", "Mechanical"], "Assembly"), ["Mechanical"]);
  assert.deepEqual(toggleJobDepartment("store", [], "Trial"), []);
});

test("Create waits for a job (and the department for floor jobs)", () => {
  assert.equal(jobFormError({ job: "" }).field, "job");
  assert.equal(jobFormError({ job: "worker", departments: [] }).field, "department");
  assert.equal(jobFormError({ job: "head", departments: [] }).field, "department");
  assert.equal(jobFormError({ job: "worker", departments: ["Mechanical"] }), null);
  assert.equal(jobFormError({ job: "purchase", departments: [] }), null);
});

test("the new-user form never starts as Admin and starts on the job question", () => {
  const src = readFileSync(new URL("../src/modules/users-roles/UserManagementPage.jsx", import.meta.url), "utf8");
  const line = src.split("\n").find((l) => l.startsWith("const EMPTY_FORM"));
  assert.ok(line, "EMPTY_FORM present");
  assert.ok(!/role:\s*"Admin"/.test(line), "EMPTY_FORM must not default the role to Admin");
  assert.match(line, /role:\s*""/);
  assert.match(line, /kind:\s*GUIDED_KIND/);
  assert.equal(GUIDED_KIND, "job");
  assert.ok(src.includes(`const GUIDED_KIND = "${GUIDED_KIND}";`), "page and jobPresets agree on the guided kind");
  // Other role path, Department Staff path, Copy / Preview in Role Management stay.
  assert.ok(src.includes('["department", "Department Staff"], ["other", "Other role"]'));
});

test("summary: a Mechanical worker sees Mechanical machines + the floor actions only", () => {
  const a = loginAbilities("dept_staff", DEFAULT_ROLES, ["Mechanical"]);
  assert.equal(a.full, false);
  assert.deepEqual(a.lines, ["See Mechanical machines", "Accept", "Report issue", "Finish & Transfer", "Hold"]);
  assert.equal(a.pagesText, "Sees 1 of 17 pages");
});

test("summary follows the saved role (Role Management changes show here too)", () => {
  const roles = { ...DEFAULT_ROLES, dept_staff: { ...DEFAULT_ROLES.dept_staff, actions: { ...DEFAULT_ROLES.dept_staff.actions, machines: { accept: true } } } };
  assert.deepEqual(loginAbilities("dept_staff", roles, ["Trial"]).lines, ["See Trial machines", "Accept", "Report issue"]);
  const head = loginAbilities("Production", DEFAULT_ROLES, ["Assembly", "Mechanical"]);
  assert.equal(head.lines[0], "See Assembly and Mechanical machines");
  assert.ok(head.lines.includes("Issue BOM"));
  const ph = loginAbilities("Production Head", DEFAULT_ROLES, []);
  assert.ok(ph.lines.includes("See machines of every department") && ph.lines.includes("Send off rack") && ph.lines.includes("Open Dashboard"));
  // 2027-01-01 (owner 18:39, migration 124): the Production Head can act for every department — the summary says so
  assert.ok(ph.lines.includes("Accept") && ph.lines.includes("Finish & Transfer"), `Production Head can accept + finish (role definition): ${ph.lines.join(" | ")}`);
  const pur = loginAbilities("Purchase Manager", DEFAULT_ROLES, []);
  assert.ok(pur.lines.includes("Open Order Pipeline") && pur.lines.includes("Create order"));
  assert.ok(!pur.lines.some((l) => /machines/.test(l)));
});

test("summary: Admin is full access; unknown or empty role says nothing", () => {
  assert.equal(loginAbilities("Admin", DEFAULT_ROLES, []).full, true);
  assert.deepEqual(loginAbilities("", DEFAULT_ROLES, []).lines, []);
  assert.deepEqual(loginAbilities("nope", DEFAULT_ROLES, []).lines, []);
  const text = JOBS.map((j) => j.label + j.help).join(" ") + loginAbilities("Admin", DEFAULT_ROLES).lines.join(" ");
  assert.ok(!/[\u0900-\u097F]/.test(text), "English only");
});

test("owner 11:01: every saved role is a card — custom roles too, department-wise when they work on the floor", () => {
  const QC = { label: "Quality Inspector", description: "Checks machines.", pages: ["machines"], actions: { machines: { accept: true } } };
  const ACC = { label: "Accounts", pages: ["dashboard", "history"], actions: {} };
  const BOSS = { label: "Director", badge: "Full Access", pages: ["dashboard"], actions: {} };
  const roles = { ...DEFAULT_ROLES, qc: QC, acc: ACC, boss: BOSS, super_admin: { label: "Super Admin" } };
  const ids = jobChoices(roles, { isSuperAdmin: true }).map((j) => j.id);
  assert.deepEqual(ids, ["worker", "head", "store", "purchase", "prodhead", "admin", "role:qc", "role:acc", "role:boss"]);
  assert.ok(!jobChoices(roles, { isSuperAdmin: false }).some((j) => j.id === "role:boss" || j.id === "admin"), "full access only for a Super Admin");
  const built = new Set(Object.keys(DEFAULT_ROLES));
  for (const k of Object.keys(roles)) if (k !== "super_admin") assert.ok(jobChoices(roles, { isSuperAdmin: true }).some((j) => j.role === k), `role ${k} has a card`);
  assert.ok(built.size > 0);
  const qc = formForJob("role:qc", { departments: ["Trial", "Electrical"] }, roles);
  assert.equal(qc.role, "qc"); assert.deepEqual(qc.departments, ["Trial", "Electrical"]);
  assert.deepEqual(formForJob("role:acc", { departments: ["Trial"] }, roles).departments, []);
  assert.equal(jobFormError({ job: "role:qc", departments: [] }, roles).field, "department");
  assert.equal(jobFormError({ job: "role:acc", departments: [] }, roles), null);
  assert.equal(jobFormError({ job: "role:gone" }, roles).field, "job");
  assert.deepEqual(loginAbilities("qc", roles, ["Trial"]).lines, ["See Trial machines", "Accept", "Report issue"]);
  assert.deepEqual(toggleJobDepartment("role:qc", ["Trial"], "Mechanical", roles), ["Trial", "Mechanical"]);
});

test("review-council: one full-access rule for cards and summary; full-access jobs are Super Admin only everywhere", () => {
  const ALL = ROLE_PAGE_ROWS.map((r) => r.page);
  const everyPage = { label: "Everything", pages: [...ALL], actions: {} };              // no badge, every page
  const everyAction = { label: "All switches", pages: ["dashboard"], actions: { inventory: { add: true, edit: true }, users: { view: true, create: true }, roles: { view: true, edit: true } } };
  const almost = { label: "Almost", pages: ["dashboard"], actions: { users: { view: true, create: false }, roles: { edit: true } } };
  assert.equal(isFullAccessRole(DEFAULT_ROLES.Admin, ALL), true);
  for (const k of ["Purchase Manager", "Store Manager", "Production", "dept_staff", "Production Head"]) assert.equal(isFullAccessRole(DEFAULT_ROLES[k], ALL), false, k);
  assert.equal(isFullAccessRole(everyPage, ALL), true);
  assert.equal(isFullAccessRole(everyAction, ALL), true);
  assert.equal(isFullAccessRole(almost, ALL), false);
  const roles = { ...DEFAULT_ROLES, ep: everyPage, ea: everyAction, al: almost };
  const opts = (sa) => ({ isSuperAdmin: sa, allPages: ALL });
  // cards
  const saIds = jobChoices(roles, opts(true)).map((j) => j.id), adIds = jobChoices(roles, opts(false)).map((j) => j.id);
  assert.ok(saIds.includes("role:ep") && saIds.includes("role:ea") && saIds.includes("role:al"));
  assert.ok(!adIds.includes("role:ep") && !adIds.includes("role:ea") && !adIds.includes("admin") && adIds.includes("role:al"));
  assert.equal(jobById("role:ep", roles, opts(true)).fullAccess, true, "red warning on the card");
  // summary uses the same rule
  assert.equal(loginAbilities("ep", roles).full, true);
  assert.equal(loginAbilities("ea", roles).full, true);
  assert.equal(loginAbilities("al", roles).full, false);
  // jobById / formForJob / jobFormError refuse a Super-Admin-only job for anyone else
  for (const id of ["admin", "role:ep", "role:ea"]) {
    assert.equal(jobById(id, roles, opts(false)), null, id);
    assert.equal(formForJob(id, { role: "x" }, roles, opts(false)).role, "", id);
    assert.equal(jobFormError({ job: id, departments: [] }, roles, opts(false)).field, "job", id);
    assert.ok(jobById(id, roles, opts(true)), id);
  }
  assert.equal(jobById("admin", roles), null, "no opts = not a Super Admin");
});
