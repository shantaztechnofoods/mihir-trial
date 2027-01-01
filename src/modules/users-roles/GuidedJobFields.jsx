// Guided Add user — the on-demand part (owner 2027-01-01 09:59 / 10:34 / 11:01).
// "What is this person's job?" cards, the department chips of a department job, and the
// read-only "This login will be able to:" box. Loaded with React.lazy (warmed up when User
// Management opens) so the page chunk stays inside its size budget (speed guard).
// No data, no permissions, no writes: the page passes values and callbacks in.
import React from "react";
import { Wrench, HardHat, Package, ShoppingCart, Factory, ShieldAlert, ListChecks, UserCog } from "lucide-react";
import { loginAbilities } from "./loginAbilities.js";
import { jobChoices, jobById, formForJob, toggleJobDepartment, jobFormError, isFullAccessRole } from "./jobPresets.js";

// The page reads the job logic from here once this chunk has loaded (keeps it out of the page chunk).
export const api = Object.freeze({ jobChoices, jobById, formForJob, toggleJobDepartment, jobFormError, isFullAccessRole });

// ── Guided Add user (owner 2027-01-01 09:59): "What is this person's job?" ──────
// Big cards; the page fills role + departments from the existing role (jobPresets.js).
const JOB_ICONS = { worker: Wrench, head: HardHat, store: Package, purchase: ShoppingCart, prodhead: Factory, admin: ShieldAlert };
function JobPicker({ jobs, value, onPick, invalid = false }) {
  return (
    <div className={`um-field${invalid ? " is-bad" : ""}`} data-job-picker>
      <span className="um-label" id="um-job-label">What is this person's job? *</span>
      <div className="um-jobs" role="radiogroup" aria-labelledby="um-job-label" aria-invalid={invalid || undefined}>
        {jobs.map((j) => {
          const Icon = JOB_ICONS[j.id] || (j.fullAccess ? ShieldAlert : UserCog);
          const on = value === j.id;
          return (
            <button key={j.id} type="button" role="radio" aria-checked={on} data-job={j.id} data-job-role={j.role}
              className={`um-job${j.fullAccess ? " is-danger" : ""}`} onClick={() => onPick(j.id)}>
              <Icon size={20} aria-hidden="true" />
              <span className="um-job-text"><b>{j.label}</b><span>{j.help}</span></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── "This login will be able to:" — read-only, from the role's saved switches.
function AbilitiesSummary({ abilities, roleLabel, fullAccess = false }) {
  if (!abilities || (!abilities.lines.length && !fullAccess)) return null;
  return (
    <section className={`um-can${fullAccess ? " is-danger" : ""}`} data-login-can aria-label="This login will be able to">
      {fullAccess && (
        <p className="um-can-warn" role="note" data-full-access><ShieldAlert size={16} aria-hidden="true" /> <b>Full access.</b> This person can open every page and change anything. Give it to very few people.</p>
      )}
      <div className="um-can-head">
        <ListChecks size={16} aria-hidden="true" />
        <b>This login will be able to:</b>
        {roleLabel && <span className="um-can-role">{roleLabel} · {abilities.pagesText}</span>}
      </div>
      <p className="um-can-list">{abilities.lines.join(" · ")}</p>
      <p className="um-help">Change what a role can do in Role Management.</p>
    </section>
  );
}

export default function GuidedJobFields({ jobs, job, form, errors, roles, roleLabel, workDepartments, deptHelp, onPick, onToggleDept, catalog }) {
  const abilities = job ? loginAbilities(job.role, roles, form.departments, catalog) : null;
  const depts = form.departments || [];
  return (
    <>
      <JobPicker jobs={jobs} value={form.job} onPick={onPick} invalid={!!errors.job} />
      {errors.job && <div role="alert" className="um-err">{errors.job}</div>}
      {job && job.depts !== "none" && (
        <div className="um-field" data-job-depts>
          <span className="um-label" id="um-jdept-label">{job.depts === "one" ? "Which department? *" : "Which departments? *"}</span>
          <div className="um-chips" role={job.depts === "one" ? "radiogroup" : "group"} aria-labelledby="um-jdept-label">
            {workDepartments.map((d) => {
              const on = depts.includes(d);
              return (
                <button key={d} type="button" className="um-chip" data-job-dept={d}
                  {...(job.depts === "one" ? { role: "radio", "aria-checked": on } : { "aria-pressed": on })}
                  onClick={() => onToggleDept(d)}>
                  {d}
                </button>
              );
            })}
          </div>
          <p className="um-help">{(job.depts === "one" || (job.role === "dept_staff" && depts.length === 1))
            ? (depts[0] ? `${deptHelp[depts[0]] || ""} This login opens on ${depts[0]} work only.`.trim() : "Choose the one department this person works in.")
            : (depts.length ? `This login opens on ${depts.join(" and ")} work.` : "Choose the department(s) this person works in or leads.")}
            {job.role === "dept_staff" && depts.length > 1 && <span data-multi-dept-help> They pick one department at a time in the left menu.</span>}</p>
          {errors.department && <div role="alert" className="um-err">{errors.department}</div>}
        </div>
      )}
      {job && <AbilitiesSummary abilities={abilities} fullAccess={!!job.fullAccess || !!abilities?.full} roleLabel={roleLabel} />}
    </>
  );
}
