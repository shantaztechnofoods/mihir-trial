// Guided "Add new user" (owner 2027-01-01 09:59 / 10:34): the Super Admin answers ONE
// question — "What is this person's job?" — and the role + departments fill in from the
// EXISTING role definitions. DISPLAY / FORM-FILL ONLY: no permission is defined here.
// What a login may do is still the role saved in Role Management (roles table) and
// the database (RLS, has_permission, users_update_guard). Pure: no React, no Supabase.

import { ROLE_PAGE_ROWS, pageSummary } from "../../utils/roleEditor.js";
import { actionLabel, orderedActions } from "../../auth/permissionCatalog.js";

export const GUIDED_KIND = "job";

// One card per job. `role` is an existing role key; `depts` says whether the job asks
// for one department ("one", the Department Staff rule), several ("many") or none.
export const JOBS = Object.freeze([
  { id: "worker",   label: "Department worker", help: "Works on the machines of one department.",          role: "dept_staff",       depts: "one" },
  { id: "head",     label: "Department head",   help: "Leads a department: accepts and sends machines on.", role: "Production",       depts: "many" },
  { id: "store",    label: "Store",             help: "Keeps items, stock in and stock out.",               role: "Store Manager",    depts: "none" },
  { id: "purchase", label: "Purchase",          help: "Makes purchase orders and receives goods.",          role: "Purchase Manager", depts: "none" },
  { id: "prodhead", label: "Production Head",   help: "Sees every department and runs the line.",           role: "Production Head",  depts: "none" },
  { id: "admin",    label: "Admin",             help: "Every page and every action.",                       role: "Admin",            depts: "none", superAdminOnly: true, fullAccess: true },
]);

const JOB_MAP = Object.fromEntries(JOBS.map((j) => [j.id, j]));
const COVERED_ROLES = new Set(JOBS.map((j) => j.role));
export const CUSTOM_JOB_PREFIX = "role:";

// A role "works on the floor" when it can Accept or Finish & Transfer a machine: the same
// test the Other role form uses to show the department chips (roleWorksOnFloor).
export const roleUsesDepartments = (role) => !!(role?.actions?.machines && (role.actions.machines.accept || role.actions.machines.finishTransfer));

/**
 * Owner 2027-01-01 11:01 ("sabkeme jo bhi role k banana chahu id vo id me aasani se bana sakta hu"):
 * every OTHER role saved in Role Management (a custom role, or a built-in one not on a card)
 * becomes a card too — its own name, its own description, departments when it works on the floor.
 * Super Admin stays on the Other role tab (and the server's own checks).
 */
function customJob(key, role) {
  if (!role || key === "super_admin" || COVERED_ROLES.has(key)) return null;
  const full = role.badge === "Full Access";
  return {
    id: CUSTOM_JOB_PREFIX + key, label: role.label || key, custom: true,
    help: role.description || (full ? "Every page and every action." : "Role made in Role Management."),
    role: key, depts: key === "dept_staff" ? "one" : roleUsesDepartments(role) ? "many" : "none",
    superAdminOnly: full, fullAccess: full,
  };
}

/** The job for a card id (a built-in card, or "role:<key>" for any other saved role). */
export function jobById(id, roles) {
  const sid = String(id || "");
  if (Object.prototype.hasOwnProperty.call(JOB_MAP, sid)) return JOB_MAP[sid];
  if (!sid.startsWith(CUSTOM_JOB_PREFIX)) return null;
  const key = sid.slice(CUSTOM_JOB_PREFIX.length);
  return customJob(key, roles?.[key]);
}

/**
 * The job cards this Super Admin / admin may pick: the built-in jobs whose role exists, then one
 * card per other saved role. Full-access cards (Admin, a custom full-access role) only for a Super Admin.
 */
export function jobChoices(roles, { isSuperAdmin = false } = {}) {
  const base = JOBS.filter((j) => !!roles?.[j.role]);
  const extra = Object.entries(roles || {}).map(([k, r]) => customJob(k, r)).filter(Boolean);
  return [...base, ...extra].filter((j) => !j.superAdminOnly || isSuperAdmin);
}

/**
 * The form fields a picked job fills: role + departments. Never Admin unless the Admin
 * card itself was picked. A department job keeps the departments already chosen
 * (one for a worker); any other job has none.
 */
export function formForJob(jobId, form = {}, roles) {
  const job = jobById(jobId, roles);
  if (!job) return { ...form, job: "", role: "", departments: [] };
  const cur = Array.isArray(form.departments) ? form.departments : [];
  const departments = job.depts === "one" ? cur.slice(0, 1) : job.depts === "many" ? [...cur] : [];
  return { ...form, job: job.id, role: job.role, departments };
}

/** Toggle a department chip the way this job allows (worker: exactly one; head: any number). */
export function toggleJobDepartment(jobId, departments, dept, roles) {
  const job = jobById(jobId, roles);
  const cur = Array.isArray(departments) ? departments : [];
  if (!job || job.depts === "none") return [];
  if (job.depts === "one") return [dept];
  return cur.includes(dept) ? cur.filter((d) => d !== dept) : [...cur, dept];
}

/** What is still missing before Create (null = ready). Shown in plain words. */
export function jobFormError(form, roles) {
  const job = jobById(form?.job, roles);
  if (!job) return { field: "job", text: "Pick what this person does" };
  const n = Array.isArray(form.departments) ? form.departments.length : 0;
  if (job.depts === "one" && n !== 1) return { field: "department", text: "Pick the department" };
  if (job.depts === "many" && n < 1) return { field: "department", text: "Pick at least one department" };
  return null;
}

const joinAnd = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

// Machine Tracker words the floor knows (the same names the buttons use).
const MACHINE_WORDS = {
  accept: ["Accept", "Report issue"],
  finishTransfer: ["Finish & Transfer", "Hold"],
  acceptReady: ["Accept into Ready"],
  release: ["Send off rack"],
  dispatch: ["Dispatch"],
  updateStage: ["Change stage"],
  configDept: ["Department setup"],
};

/**
 * "This login will be able to:" — read straight from the role's saved pages + actions
 * (the same fields resolveCanView / resolveCanDo read), in plain words.
 * @returns {{ full: boolean, lines: string[], pagesText: string }}
 */
export function loginAbilities(roleKey, roles, departments = []) {
  if (!roleKey) return { full: false, lines: [], pagesText: "" };
  if (roleKey === "super_admin") return { full: true, lines: ["Everything, including logins and roles"], pagesText: `Sees ${ROLE_PAGE_ROWS.length} of ${ROLE_PAGE_ROWS.length} pages` };
  const role = roles?.[roleKey];
  if (!role) return { full: false, lines: [], pagesText: "" };
  const pages = Array.isArray(role.pages) ? role.pages : [];
  const acts = role.actions || {};
  const depts = (Array.isArray(departments) ? departments : []).filter(Boolean);
  const lines = [];
  for (const row of ROLE_PAGE_ROWS) {
    if (!pages.includes(row.page)) continue;
    if (row.page === "machines") {
      lines.push(depts.length ? `See ${joinAnd(depts)} machines` : "See machines of every department");
      const m = acts.machines || {};
      for (const a of orderedActions("machines")) if (m[a]) lines.push(...(MACHINE_WORDS[a] || [actionLabel("machines", a)]));
      if (acts.outward?.bom && !pages.includes("outward")) lines.push("Issue BOM");
      continue;
    }
    lines.push(`Open ${row.label}`);
    if (!row.module || row.module === "users" || row.module === "roles") continue;
    const m = acts[row.module] || {};
    for (const a of orderedActions(row.module)) if (m[a]) lines.push(actionLabel(row.module, a));
  }
  const uniq = [...new Set(lines)];
  const full = role.badge === "Full Access" || ROLE_PAGE_ROWS.every((r) => pages.includes(r.page));
  return { full, lines: uniq, pagesText: pageSummary(role).text };
}
