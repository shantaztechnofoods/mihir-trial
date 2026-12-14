// src/modules/machine-tracker/machineJobsView.js — pure helpers for the
// machine's "Pending jobs" sheet, the ON HOLD banner, the checklist remarks that
// travel with a machine, and the Part received rules (owner 2026-12-14 11:54 /
// 11:57). Display only: no store, no write, no React. Tested by
// tests/machineJobsView.test.mjs.
import { pendingItemIsPart, pendingItemIsOpen, pendingItemRemaining } from "../../stores/pendingItemsStore.js";

const s = (v) => String(v == null ? "" : v).trim();
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

// Production order, so the department overview reads like the line.
export const DEPT_ORDER = ["Stores", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"];
const deptRank = (d) => { const i = DEPT_ORDER.indexOf(d); return i < 0 ? DEPT_ORDER.length : i; };

// A Before Transfer / After Acceptance checklist point that was left unticked
// becomes an owed job "Checklist not completed (<stage>): <label>[ · Must do]"
// whose reason is the remark the worker wrote (utils/checklistLogic.js).
const CHECKLIST_RE = /^Checklist not completed(?: \(([^)]*)\))?:\s*/;
export const isChecklistJob = (p) => !!p && CHECKLIST_RE.test(s(p.description));
export const checklistJobLabel = (p) => s(p && p.description).replace(CHECKLIST_RE, "").replace(/\s*·\s*Must do$/, "") || "item";
const checklistJobStage = (p) => { const m = CHECKLIST_RE.exec(s(p && p.description)); return (m && m[1]) || ""; };

// Where a PART job is: owed → partly received → received · fitted (owner rule
// 11: a received part is fitted to the machine). A part job closed without any
// receipt reads "Closed".
export function partStatus(p) {
  if (!p) return { key: "owed", label: "Owed" };
  const got = Number(p.receivedQty) || 0;
  if (p.receivedAt) return { key: "fitted", label: "Received · fitted" };
  if (p.status === "resolved") return got > 0 ? { key: "fitted", label: "Received · fitted" } : { key: "closed", label: "Closed" };
  if (got > 0) {
    const left = pendingItemRemaining(p);
    return { key: "partial", label: p.qty != null ? `Partly received · ${got} of ${p.qty}` : `Partly received · ${got}`, left };
  }
  return { key: "owed", label: "Owed" };
}

const userName = (users, id) => {
  if (!id) return "";
  const u = (users || []).find((x) => x && sameId(x.id, id));
  return u ? s(u.fullName || u.username || u.name) : "";
};

// The manual ON HOLD of a machine, with the department that holds it (the
// machine's current department — only that department or an admin can hold
// it, so it is where the hold was put), the reason, who and since when.
export function holdInfo(machine, users = []) {
  if (!machine || !machine.holdActive) return null;
  const department = s(machine.currentDepartment) || (machine.stage === "BOM Issued" ? "Assembly" : s(machine.stage)) || "—";
  let byName = userName(users, machine.holdBy);
  if (!byName) {
    const line = [...(machine.history || [])].reverse().find((h) => h && h.kind === "hold");
    const m = line && /^Put ON HOLD by (.+?):/.exec(s(line.note));
    if (m) byName = m[1];
  }
  return { department, reason: s(machine.holdReason), byName, at: machine.holdAt || null };
}

// "ON HOLD · Mechanical · motor noise · by Ravi" (no time: callers add it).
export function holdText(info) {
  if (!info) return "";
  return ["ON HOLD", info.department, info.reason || "no reason recorded", info.byName ? `by ${info.byName}` : ""].filter(Boolean).join(" · ");
}

// Checklist remarks that travel with the machine, newest hand-over first.
// From the jobs (an unticked point → owed job with the remark as its reason)
// and from the saved Before Transfer checklist answers (checklist_responses),
// so the receiving department sees them even when it cannot read the sender's
// jobs yet. `handoverId` narrows to one hand-over (the Accept screen).
export function machineRemarks({ machine, items = [], checklistResponses = [], handoverId = null } = {}) {
  if (!machine) return [];
  const out = [];
  const seen = new Set();
  const key = (dept, label) => `${s(dept).toLowerCase()}|${s(label).toLowerCase()}`;
  for (const p of items || []) {
    if (!p || !sameId(p.machineId, machine.id) || !isChecklistJob(p)) continue;
    if (handoverId != null && !sameId(p.raisedInHandoverId, handoverId)) continue;
    const label = checklistJobLabel(p);
    const dept = s(p.raisedInDepartment) || s(p.assignedDepartment);
    seen.add(key(dept, label));
    out.push({ key: `job-${p.id}`, department: dept, label, remark: s(p.reason), stage: checklistJobStage(p), at: p.raisedAt || null, open: pendingItemIsOpen(p), jobId: p.id, mustDo: /·\s*Must do$/.test(s(p.description)) });
  }
  for (const r of checklistResponses || []) {
    if (!r || !sameId(r.machineId, machine.id)) continue;
    if (r.stage && r.stage !== "before_dispatch") continue;
    if (handoverId != null && !sameId(r.handoverId, handoverId)) continue;
    for (const a of Array.isArray(r.answers) ? r.answers : []) {
      if (!a || a.checked) continue;
      const label = s(a.label) || "item";
      const dept = s(r.department);
      if (seen.has(key(dept, label))) continue;
      seen.add(key(dept, label));
      out.push({ key: `chk-${r.id || r.handoverId}-${label}`, department: dept, label, remark: s(a.remark), stage: "Before Transfer", at: r.submittedAt || null, open: true, jobId: null, mustDo: !!a.required });
    }
  }
  return out.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}

// Everything the machine's "Pending jobs" sheet shows. LEFT = parts (BOM short
// parts, Add Pending Item, parts owed at a hand-over) with their status; RIGHT =
// one group per department: checklist remarks it sent, Report Issue calls it
// received, work it owes, and the current hold on the department holding it.
export function machineJobsView({ machine, items = [], checklistResponses = [], users = [] } = {}) {
  const empty = { parts: [], departments: [], hold: null, openCount: 0, openParts: 0, openOther: 0, remarksOpen: 0 };
  if (!machine) return empty;
  const mine = (items || []).filter((p) => p && sameId(p.machineId, machine.id));
  const byOpenThenTime = (a, b) => (pendingItemIsOpen(b) - pendingItemIsOpen(a)) || String(b.raisedAt || "").localeCompare(String(a.raisedAt || ""));
  const parts = mine.filter(pendingItemIsPart).sort(byOpenThenTime).map((p) => ({ job: p, status: partStatus(p), open: pendingItemIsOpen(p) }));
  const groups = new Map();
  const group = (d) => {
    const dept = s(d) || "Unassigned";
    if (!groups.has(dept)) groups.set(dept, { department: dept, remarks: [], issues: [], owed: [], hold: null });
    return groups.get(dept);
  };
  const remarks = machineRemarks({ machine, items: mine, checklistResponses });
  for (const r of remarks) group(r.department).remarks.push(r);
  for (const p of mine.slice().sort(byOpenThenTime)) {
    if (pendingItemIsPart(p) || isChecklistJob(p)) continue;
    const row = { job: p, open: pendingItemIsOpen(p) };
    if (p.kind === "fault") group(p.assignedDepartment).issues.push(row);
    else group(p.assignedDepartment || p.raisedInDepartment).owed.push(row);
  }
  const hold = holdInfo(machine, users);
  if (hold) group(hold.department).hold = hold;
  const departments = [...groups.values()].sort((a, b) => (deptRank(a.department) - deptRank(b.department)) || a.department.localeCompare(b.department));
  const openParts = parts.filter((x) => x.open).length;
  const openAll = mine.filter(pendingItemIsOpen).length;
  return { parts, departments, hold, openCount: openAll, openParts, openOther: openAll - openParts, remarksOpen: remarks.filter((r) => r.open).length };
}

// Part received (owner 2026-12-14 11:57): a CRITICAL item is received with its
// serial number (one per unit), whatever the Item Master input type; a normal
// item with a simple OK. Every receipt names who received it and carries a
// signature.
export function receiveRequirement({ inv = null, job = null } = {}) {
  const critical = !!(inv && inv.isCritical) || !!(job && job.critical);
  return { critical, needsSerial: critical, needsOk: !critical, needsReceiver: true, needsSignature: true };
}

// The first thing still missing on the Part received form, or "".
export function receiveMissing({ req, qtyOk = true, serialsFilled = 0, serialsNeeded = 0, okTicked = false, receiverName = "", signatureSvg = "" } = {}) {
  if (!req) return "";
  if (!qtyOk) return "qty";
  if (req.needsSerial && serialsFilled < serialsNeeded) return "serial";
  if (req.needsOk && !okTicked) return "ok";
  if (req.needsReceiver && !s(receiverName)) return "receiver";
  if (req.needsSignature && !s(signatureSvg)) return "signature";
  return "";
}

export const RECEIVE_MISSING_TEXT = {
  qty: "Enter the quantity that was actually received.",
  serial: "Enter the serial number of every unit of this critical item.",
  ok: "Tap OK to confirm the part was received.",
  receiver: "Write who received the part.",
  signature: "The person who received the part signs here.",
};
