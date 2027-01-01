// "This login will be able to:" for the guided Add user (owner 2027-01-01 09:59 / 11:01).
// DISPLAY ONLY: reads the role's SAVED pages + actions (the fields resolveCanView /
// resolveCanDo read) and says them in plain words. Lives in the on-demand guided chunk
// (GuidedJobFields.jsx) so the User Management page chunk stays inside its size budget.
// The catalog (ROLE_PAGE_ROWS, pageSummary, actionLabel, orderedActions) is PASSED IN by the
// page: importing roleEditor / permissionCatalog here would make Rollup split them out of the
// page chunk (it would lose its name and its budget). jobPresets.js is lazy-only too.
// Pure: no React, no Supabase.
import { isFullAccessRole } from "./jobPresets.js";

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
export function loginAbilities(roleKey, roles, departments = [], catalog) {
  const { ROLE_PAGE_ROWS, pageSummary, actionLabel, orderedActions } = catalog;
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
  const full = isFullAccessRole(role, ROLE_PAGE_ROWS.map((r) => r.page));   // same rule as the cards
  return { full, lines: uniq, pagesText: pageSummary(role).text };
}
