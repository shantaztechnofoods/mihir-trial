// 2026-12-18 (owner 11:04) — staff "Your machines" top card: the SAME secondary
// actions the full "In your department" card shows for that machine, so a
// phone worker no longer scrolls ~1,000 px down to Report / Hold / Finish /
// Mark jobs done. Pure: it only decides WHICH buttons show, from the same
// gates MachinePage passes in (the full card's own expressions). Every tap
// calls the full card's own opener (same sheet, same handler). Display only.
//
// Mirrors MachinePage "In your department" card (data-staff-actions):
//   finish    next && canFinish && !held && step is not "finish"
//   checklist during && step is not "checklist"      (disabled while held)
//   issue     canReport                              (disabled while held)
//   cert      trialCertificate && canFinish && canCert (disabled while held)
//   hold      !held && canHold(m)                    ("Put on hold")
//   jobs      open jobs > 0                          ("Mark jobs done · N")
// The primary next step (Accept / Checklist / Finish / Release hold) is the
// card's existing NextStepButton and is not repeated here.

export const TOP_ACTION_ORDER = ["finish", "checklist", "issue", "jobs", "cert", "hold"];

export function topActionsFor({ m, step, toAccept = false, ctx }) {
  if (!m || !ctx || toAccept) return [];
  const held = !!m.holdActive;
  const kind = step ? step.kind : null;
  const block = ctx.blockMsg ? ctx.blockMsg(m) : null;
  const next = ctx.next ? ctx.next(m) : null;
  const out = [];
  if (next && ctx.canFinish && !held && kind !== "finish") out.push({ key: "finish", label: `Finish → ${next}`, ...(ctx.readyBlock && ctx.readyBlock(m) ? { blocked: ctx.readyBlock(m) } : {}) });   // 2026-12-23 (MT audit C4): disabled while an open job blocks Trial → Ready
  if (ctx.during && ctx.during(m) && kind !== "checklist") out.push({ key: "checklist", label: ctx.checklistLabel ? ctx.checklistLabel(m) : "Checklist", blocked: block });
  if (ctx.canReport) out.push({ key: "issue", label: "Report Issue", blocked: block, bad: true });
  const jobs = ctx.jobsOf ? ctx.jobsOf(m).length : 0;
  if (jobs > 0) out.push({ key: "jobs", label: `Mark jobs done · ${jobs}` });
  if (m.trialCertificate && ctx.canFinish && ctx.canCert) out.push({ key: "cert", label: "Certificate", blocked: block });
  if (!held && ctx.canHold && ctx.canHold(m)) out.push({ key: "hold", label: "Put on hold" });
  return out;
}
