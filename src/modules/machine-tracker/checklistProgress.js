// src/modules/machine-tracker/checklistProgress.js — "Checklist 6/8" on the machine card (owner
// 2026-12-18 11:14, finder item 10). Read only: how many points of the current department's
// During-Work checklist were ticked in the latest response saved since the machine arrived there.
// No response yet → null (the button already says "Fill checklist (8 left)").
// Same response rule as checklistLeftFor() in mtUx.js. Pure: no React, no DOM, no database.
import { sameId } from "../../utils/sameId.js";

export function checklistProgressFor(template, responses, machine) {
  if (!template || !machine) return null;
  const total = Array.isArray(template.items) ? template.items.length : 0;
  if (!total) return null;
  const dept = machine.currentDepartment || machine.stage;
  const since = machine.departmentEnteredAt ? Date.parse(machine.departmentEnteredAt) : 0;
  const mine = (responses || []).filter((r) => r && sameId(r.machineId, machine.id)
    && r.department === dept && (r.stage || "during_work") === "during_work"
    && (!since || !r.submittedAt || Date.parse(r.submittedAt) >= since));
  if (!mine.length) return null;
  const at = (r) => { const t = r.submittedAt ? Date.parse(r.submittedAt) : 0; return Number.isFinite(t) ? t : 0; };
  const latest = mine.reduce((a, b) => (at(b) >= at(a) ? b : a));
  const done = Math.min(total, (Array.isArray(latest.answers) ? latest.answers : []).filter((a) => a && a.checked).length);
  return { done, total };
}

export function checklistProgressText(p) {
  return p ? `Checklist ${p.done}/${p.total}` : "";
}
