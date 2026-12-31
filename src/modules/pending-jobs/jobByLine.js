// src/modules/pending-jobs/jobByLine.js — who put a pending job, from where, when, on which machine, and whose
// work it is (owner 2026-12-31 17:04 / 17:21 / 17:23: "ये किसका काम है, उसका ट्रैकिंग भी अच्छे से रखो ... किसने ये
// पेंडिंग डाला है उसके डिपार्टमेंट को, वो अच्छे से देखना चाहिए"; "पतरा है नहीं, स्टोर के पास ही जाना चाहिए").
//
// ONE line for every place that shows a pending job (bell, department job cards, Work to complete, store list):
//   "From Mechanical · Ravi · 31 Dec 16:40 · S/N 1234"
// plus the assignee choices with Stores, the "part missing" hint, the per-login Work to complete split and a
// display-level de-duplication (same machine + same text + same department within a short window). The assignee
// choices and the Work to complete split live in jobWork.js (kept out of the app shell chunk: size budget).
// Pure — no React, no DOM, no database. The database (RLS on pending_handover_items) stays the real gate.
export const STORES = "Stores";
export const STORES_LABEL = "Stores (part needed)";
const s = (v) => String(v == null ? "" : v).trim();
const sid = (a, b) => a != null && b != null && String(a) === String(b);

// "Part missing" / "not in store" typed or picked: the job belongs with Stores.
const PART_RE = /\b(part|parts|item|material|sheet)s?\s+(is\s+|are\s+)?(missing|short|not\s+(here|available|in\s+store|there|given|issued))\b|\bmissing\s+(part|item|material)|\bnot\s+in\s+store\b|\bno\s+stock\b|\bpatra\b/i;
export const looksLikePartMissing = (text) => PART_RE.test(s(text));

// IST "31 Dec 16:40" (the working calendar is IST whatever the phone says — owner rule 30).
export function istStamp(at) {
  const t = at ? new Date(at) : null;
  if (!t || !Number.isFinite(t.getTime())) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.hour}:${p.minute}`;
}

export const userNameOf = (users, id) => {
  if (id == null) return "";
  const u = (Array.isArray(users) ? users : []).find((x) => x && sid(x.id, id));
  return s(u && (u.fullName || u.full_name || u.username));
};

// "From Mechanical · Ravi · 31 Dec 16:40 · S/N 1234" — parts that are unknown are left out, never invented.
export function jobByLine(job, { users = [], machines = [], withMachine = true } = {}) {
  if (!job) return "";
  const from = s(job.raisedInDepartment);
  const by = s(job.raisedByName) || userNameOf(users, job.raisedBy);
  const m = withMachine ? (Array.isArray(machines) ? machines : []).find((x) => x && sid(x.id, job.machineId)) : null;
  const sn = m ? (s(m.serialNo) ? `S/N ${s(m.serialNo)}` : s(m.bomKey)) : "";
  return [from ? `From ${from}` : "", by, istStamp(job.raisedAt), sn].filter(Boolean).join(" · ");
}

// "For Stores" / "For Assembly" — whose work it is.
export const jobForText = (job) => (s(job && job.assignedDepartment) ? `For ${s(job.assignedDepartment)}` : "");

// Same complaint twice (Report Issue + a checklist point, a double tap): same machine, same text (case / spaces
// ignored), same department, raised within `windowMs`. Keeps the first; display only — nothing is deleted.
export function dedupeJobs(list, windowMs = 15 * 60 * 1000) {
  const out = [];
  const key = (p) => `${s(p.machineId)}|${s(p.assignedDepartment)}|${s(p.description).toLowerCase().replace(/\s+/g, " ")}`;
  const at = (p) => { const x = new Date(p.raisedAt || 0).getTime(); return Number.isFinite(x) ? x : 0; };
  for (const p of Array.isArray(list) ? list : []) {
    if (!p) continue;
    const dup = out.find((q) => key(q) === key(p) && Math.abs(at(q) - at(p)) <= windowMs);
    if (!dup) out.push(p);
  }
  return out;
}

// Bell audience for one open job: the department it is assigned to, the person who raised it, Stores (when it is
// a Stores job or reads "part missing"), and Admin / Super Admin. A department's own self-owed points (raised and
// assigned in the same department — checklist points, BOM Outward parts already on the store's To give list) are
// not called out again.
export function bellSeesJob(job, { user = null, departments = [], isAdmin = false, isStore = false } = {}) {
  if (!job || !user || !s(job.assignedDepartment)) return false;
  const to = s(job.assignedDepartment);
  if (job.kind === "owed" && to === s(job.raisedInDepartment)) return false;
  if (job.source === "not_issued" || job.source === "bom_outward" || /^Part not issued at BOM Outward/.test(s(job.description))) return false;
  if (isAdmin) return true;
  if ((Array.isArray(departments) ? departments : []).includes(to)) return true;
  if (sid(job.raisedBy, user.id)) return true;
  return !!isStore && (to === STORES || looksLikePartMissing(job.description));
}
