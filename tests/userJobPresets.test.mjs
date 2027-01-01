// Guided Add user (owner 2027-01-01 09:59 / 10:34: "यूज़र रोल में अच्छे से क्रिएट कर पाऊँ").
// Pins: job → existing role + departments (no new permission logic), the role never
// starts as Admin, Admin only for a Super Admin, and the "This login will be able to:"
// summary read from the role's saved switches.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_ROLES } from "../src/auth/authStore.js";
import { JOBS, jobChoices, formForJob, toggleJobDepartment, jobFormError, GUIDED_KIND } from "../src/modules/users-roles/jobPresets.js";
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
  assert.equal(w.role, "dept_staff"); assert.deepEqual(w.departments, ["Mechanical"]); assert.equal(w.username, "ramu");
  assert.equal(departmentRuleError(w.role, w.departments, WORK), null, "worker = exactly one department (server rule)");
  const h = formForJob("head", { departments: ["Assembly", "Mechanical"] });
  assert.equal(h.role, "Production"); assert.deepEqual(h.departments, ["Assembly", "Mechanical"]);
  assert.deepEqual(formForJob("store", { departments: ["Trial"] }).departments, []);
  assert.deepEqual(formForJob("bogus", { role: "Admin" }), { role: "", job: "", departments: [] });
});

test("department chips: worker keeps exactly one, head toggles many, office jobs none", () => {
  assert.deepEqual(toggleJobDepartment("worker", ["Assembly"], "Mechanical"), ["Mechanical"]);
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
  assert.ok(!ph.lines.includes("Accept"), "Production Head cannot accept (role definition)");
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
