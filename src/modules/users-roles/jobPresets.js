// Guided "Add new user" (owner 2027-01-01 09:59 / 10:34): the Super Admin answers ONE
// question — "What is this person's job?" — and the role + departments fill in from the
// EXISTING role definitions. DISPLAY / FORM-FILL ONLY: no permission is defined here.
// What a login may do is still the role saved in Role Management (roles table) and
// the database (RLS, has_permission, users_update_guard). Pure: no React, no Supabase.

export const GUIDED_KIND = "job";

// One card per job. `role` is an existing role key; `depts` says whether the job asks
// for one department ("one", the Department Staff rule), several ("many") or none.
export const JOBS = Object.freeze([
  { id: "worker",   label: "Department worker", help: "Works on the machines of one department (or more).", role: "dept_staff",       depts: "many" },   // owner 2027-01-01 12:15: 2+ departments allowed
  { id: "head",     label: "Department head",   help: "Leads a department: accepts and sends machines on.", role: "Production",       depts: "many" },
  { id: "store",    label: "Store",             help: "Keeps items, stock in and stock out.",               role: "Store Manager",    depts: "none" },
  { id: "purchase", label: "Purchase",          help: "Makes purchase orders and receives goods.",          role: "Purchase Manager", depts: "none" },
  { id: "prodhead", label: "Production Head",   help: "Sees every department and can do any department's Machine Tracker work.", role: "Production Head",  depts: "none" },
  { id: "admin",    label: "Admin",             help: "Every page and every action.",                       role: "Admin",            depts: "none", superAdminOnly: true, fullAccess: true },
]);

const JOB_MAP = Object.fromEntries(JOBS.map((j) => [j.id, j]));
const COVERED_ROLES = new Set(JOBS.map((j) => j.role));
export const CUSTOM_JOB_PREFIX = "role:";

// A role "works on the floor" when it can Accept or Finish & Transfer a machine: the same
// test the Other role form uses to show the department chips (roleWorksOnFloor).
export const roleUsesDepartments = (role) => !!(role?.actions?.machines && (role.actions.machines.accept || role.actions.machines.finishTransfer));

/**
 * One rule for "full access" (review-council 2027-01-01): the Full Access badge, OR every page
 * (`allPages` = every page the role editor shows), OR every action switch on (with logins and
 * roles among them). A full-access role is Super Admin only and shows the red warning, in the
 * cards (jobChoices / jobById) and in the summary (loginAbilities) alike.
 */
export function isFullAccessRole(role, allPages = []) {
  if (!role) return false;
  if (role.badge === "Full Access") return true;
  const pages = Array.isArray(role.pages) ? role.pages : [];
  if (allPages.length && allPages.every((pg) => pages.includes(pg))) return true;
  const mods = Object.entries(role.actions || {});
  const flags = mods.flatMap(([, m]) => Object.values(m || {}));
  const keys = mods.map(([k]) => k);
  return keys.includes("users") && keys.includes("roles") && flags.length > 0 && flags.every((v) => v === true);
}

/**
 * Owner 2027-01-01 11:01 ("sabkeme jo bhi role k banana chahu id vo id me aasani se bana sakta hu"):
 * every OTHER role saved in Role Management (a custom role, or a built-in one not on a card)
 * becomes a card too — its own name, its own description, departments when it works on the floor.
 * Super Admin stays on the Other role tab (and the server's own checks).
 */
function customJob(key, role, allPages) {
  if (!role || key === "super_admin" || COVERED_ROLES.has(key)) return null;
  const full = isFullAccessRole(role, allPages);
  return {
    id: CUSTOM_JOB_PREFIX + key, label: role.label || key, custom: true,
    help: role.description || (full ? "Every page and every action." : "Role made in Role Management."),
    role: key, depts: roleUsesDepartments(role) || key === "dept_staff" ? "many" : "none",
    superAdminOnly: full, fullAccess: full,
  };
}

/**
 * The job for a card id (a built-in card, or "role:<key>" for any other saved role).
 * A Super-Admin-only job (Admin, any full-access role) is null for everyone else, so it can
 * never be picked or saved through the guided form by a non-Super-Admin.
 * opts: { isSuperAdmin, allPages }.
 */
export function jobById(id, roles, { isSuperAdmin = false, allPages = [] } = {}) {
  const sid = String(id || "");
  let job = null;
  if (Object.prototype.hasOwnProperty.call(JOB_MAP, sid)) job = JOB_MAP[sid];
  else if (sid.startsWith(CUSTOM_JOB_PREFIX)) { const key = sid.slice(CUSTOM_JOB_PREFIX.length); job = customJob(key, roles?.[key], allPages); }
  if (!job || (job.superAdminOnly && !isSuperAdmin)) return null;
  return job;
}

/**
 * The job cards this Super Admin / admin may pick: the built-in jobs whose role exists, then one
 * card per other saved role. Full-access cards (Admin, a custom full-access role) only for a Super Admin.
 */
export function jobChoices(roles, { isSuperAdmin = false, allPages = [] } = {}) {
  const base = JOBS.filter((j) => !!roles?.[j.role]);
  const extra = Object.entries(roles || {}).map(([k, r]) => customJob(k, r, allPages)).filter(Boolean);
  return [...base, ...extra].filter((j) => !j.superAdminOnly || isSuperAdmin);
}

/**
 * The form fields a picked job fills: role + departments. Never Admin unless the Admin
 * card itself was picked. A department job keeps the departments already chosen
 * (one for a worker); any other job has none.
 */
export function formForJob(jobId, form = {}, roles, opts) {
  const job = jobById(jobId, roles, opts);
  if (!job) return { ...form, job: "", role: "", departments: [] };
  const cur = Array.isArray(form.departments) ? form.departments : [];
  const departments = job.depts === "one" ? cur.slice(0, 1) : job.depts === "many" ? [...cur] : [];
  return { ...form, job: job.id, role: job.role, departments };
}

/** Toggle a department chip the way this job allows ("one": exactly one; worker and head: any number). */
export function toggleJobDepartment(jobId, departments, dept, roles, opts) {
  const job = jobById(jobId, roles, opts);
  const cur = Array.isArray(departments) ? departments : [];
  if (!job || job.depts === "none") return [];
  if (job.depts === "one") return [dept];
  return cur.includes(dept) ? cur.filter((d) => d !== dept) : [...cur, dept];
}

/** What is still missing before Create (null = ready). Shown in plain words. */
export function jobFormError(form, roles, opts) {
  const job = jobById(form?.job, roles, opts);
  if (!job) return { field: "job", text: "Pick what this person does" };
  const n = Array.isArray(form.departments) ? form.departments.length : 0;
  if (job.depts === "one" && n !== 1) return { field: "department", text: "Pick the department" };
  if (job.depts === "many" && n < 1) return { field: "department", text: "Pick at least one department" };
  return null;
}
