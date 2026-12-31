// src/modules/machine-tracker/adminPreview.js — "What to do now" for Admin / Super Admin / Production Head
// (owner 2026-12-31 15:08: "थोड़ा एडमिन के लिए भी थोड़ा अच्छा कर दो। अगर कोई होल्ड में है तो ... कहाँ पे मुझे कौन सी मशीन पे एक्शन
// लेना है, क्या करना है, थोड़ा मुझे अच्छे से प्रीव्यू मिल जाए"). DISPLAY ONLY: no store, no write, no rule.
//
// Pure helpers (no React): one list per box — On hold · Accept late · On rack · Problems · Parts missing · Late —
// built ONLY from the lists Machine Tracker already draws (the same `onHold`, `lateNow`, `onRackMachines`,
// `active` and open pending jobs the Needs action rows, the Factory line and the Today line read), so a box's
// number always equals the machines its tap lists, and no counting rule lives here:
//   * On hold + Accept late = the page's On HOLD list split in two (rule 33: an accept past its window shows ON HOLD,
//     and its row keeps the "ON HOLD · not accepted in time by …" wording; rule 53: it is the receiver's).
//   * On rack = the machines parked on the rack waiting for "Send to <department>" (same list as the On rack station).
//   * Late = the page's one late list minus ON HOLD (same as the "N late" in the Factory line summary).
//   * Problems / Parts missing = open pending jobs (pendingItemIsOpen) on the machines this page lists.
// Each row says WHAT it is, WHO / WHERE / SINCE WHEN, and in plain words WHAT TO DO, plus which existing
// sheet its one button opens (act). Tested by tests/adminPreview.test.mjs.
import { pendingItemIsOpen, pendingItemIsPart, pendingItemRemaining } from "../../stores/pendingItemsStore.js";
import { formatDuration } from "../../utils/handoverLogic.js";

export const ADP_KEYS = Object.freeze(["hold", "accept", "rack", "problem", "parts", "late"]);
export const ADP_WORD = Object.freeze({ hold: "On hold", accept: "Accept late", rack: "On rack", problem: "Problems", parts: "Parts missing", late: "Late" });
export const ADP_TONE = Object.freeze({ hold: "bad", accept: "bad", rack: "rack", problem: "bad", parts: "wait", late: "bad" });
export const ADP_EMPTY = Object.freeze({
  hold: "No machine is on hold.",
  accept: "Every machine sent on was accepted in time.",
  rack: "No machine is waiting on the rack.",
  problem: "No open problem or work owed.",
  parts: "No part is missing on any machine.",
  late: "No machine is over its department time.",
});
const NEXT = { Assembly: "Mechanical", Mechanical: "Electrical", Electrical: "Trial", Trial: "Ready" };

const sid = (x) => (x == null ? "" : String(x));
const tsOf = (x) => { const t = x ? new Date(x).getTime() : NaN; return Number.isNaN(t) ? Infinity : t; };
const byOldest = (a, b) => (tsOf(a.since) - tsOf(b.since)) || (a.i - b.i);
const nameOf = (users, id) => { if (id == null) return ""; const u = (users || []).find((x) => x && sid(x.id) === sid(id)); return (u && (u.fullName || u.username)) || ""; };
const deptFallback = (m) => sid(m && (m.currentDepartment || (m.stage === "BOM Issued" ? "Assembly" : m.stage)));

/** "Machine name · serial" the way the Needs action rows name a machine. */
export function machineName(m) {
  if (!m) return "";
  return `${m.bomKey || m.label || `Machine ${m.id}`}${m.serialNo ? ` · ${m.serialNo}` : ""}`;
}

/** Who put it on hold: the saved user, else the "Put ON HOLD by <name>:" history line (same reading as the card's hold line). */
export function holdByName(m, users = []) {
  if (!m) return "";
  const byName = nameOf(users, m.holdBy);
  if (byName) return byName;
  const line = [...(m.history || [])].reverse().find((h) => h && h.kind === "hold");
  const hit = line && /^Put ON HOLD by (.+?):/.exec(sid(line.note));
  return hit ? hit[1] : "";
}

/** "2h 10m" since x, in the house duration format (formatDuration, owner rule 31); "" without a time. */
export function sinceText(x, now = Date.now()) {
  const t = tsOf(x);
  if (!Number.isFinite(t)) return "";
  return formatDuration(Math.max(0, (now - t) / 60000));
}

/** "31 Dec 2026, 3:40 pm" in IST (owner rule 30; house date format "24 Dec 2026"); "" without a time. */
export function whenText(x) {
  const t = tsOf(x);
  if (!Number.isFinite(t)) return "";
  try {
    const d = new Date(t);
    const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
    const tm = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();
    return `${day}, ${tm}`;
  } catch { return ""; }
}

/** "since 31 Dec 2026, 3:40 pm · 2h 10m" — or "". */
export function sinceLine(x, now = Date.now()) {
  const w = whenText(x); const s = sinceText(x, now);
  return w ? `since ${w}${s ? ` · ${s}` : ""}` : "";
}

/**
 * The six lists. Inputs are the page's own lists and helpers:
 *   active, onHold, lateNow, onRackMachines — Machine Tracker's lists (already scoped for a head)
 *   pendingItems — every pending job row; machineHandover(m) — the machine's pending hand-over
 *   deptOf(m) — the OWNER department (utils/ownerDept.js, rule 53); users — for names
 * Row: { key, kind, m, name, dept, what, who, since, todo, act, handover, more }
 *   act: "release" (Release ON HOLD sheet) · "accept" (Accept sheet) · "rack" (scroll to the rack's Send button) ·
 *        "jobs" (the machine's Pending jobs sheet) · "finish" (Finish & Transfer sheet)
 */
export function adminPreviewLists({ active = [], onHold = [], lateNow = [], onRackMachines = [], pendingItems = [], machineHandover = () => null, deptOf = null, users = [] } = {}) {
  const dOf = (m) => (typeof deptOf === "function" && deptOf(m)) || deptFallback(m);
  const out = { hold: [], accept: [], rack: [], problem: [], parts: [], late: [] };
  let i = 0;
  const holdIds = new Set();
  for (const m of onHold || []) {
    if (!m) continue;
    holdIds.add(sid(m.id));
    if (m.holdActive) {
      const dept = dOf(m); const by = holdByName(m, users);
      out.hold.push({ key: `hold-${m.id}`, kind: "hold", m, name: machineName(m), dept, i: i++,
        what: `On hold: ${m.holdReason || "no reason written"}`,
        who: [by ? `by ${by}` : "", dept ? `in ${dept}` : ""].filter(Boolean).join(" · "),
        since: m.holdAt || null, todo: "Sort out the hold reason, then release the hold so work can go on.", act: "release" });
      continue;
    }
    const h = machineHandover(m);
    if (!h) continue;
    const to = sid(h.toDepartment); const from = sid(h.fromDepartment);
    const by = nameOf(users, h.sentBy);
    out.accept.push({ key: `accept-${m.id}`, kind: "accept", m, name: machineName(m), dept: to, i: i++, handover: h,
      what: `ON HOLD · not accepted in time by ${to}`,
      who: [from ? `sent from ${from}` : "", by ? `by ${by}` : ""].filter(Boolean).join(" · "),
      since: h.releasedAt || h.sentAt || null, todo: `Ask ${to} to accept it now, or accept it yourself.`, act: "accept" });
  }
  for (const m of onRackMachines || []) {
    if (!m) continue;
    const h = machineHandover(m);
    const to = sid(h && h.toDepartment) || "the next department";
    out.rack.push({ key: `rack-${m.id}`, kind: "rack", m, name: machineName(m), dept: "Rack", i: i++, handover: h || null,
      what: `Assembled on the rack · waiting to go to ${to}`,
      who: h && h.fromDepartment ? `finished by ${h.fromDepartment}` : "",
      since: (h && h.sentAt) || null,
      todo: m.holdActive ? "Release the hold first, then send it off the rack." : `Send it off the rack to ${to} when ${to} can start.`, act: "rack" });
  }
  for (const m of lateNow || []) {
    if (!m || holdIds.has(sid(m.id))) continue;
    const dept = dOf(m); const next = NEXT[dept] || "";
    out.late.push({ key: `late-${m.id}`, kind: "late", m, name: machineName(m), dept, i: i++,
      what: `Late in ${dept} · over its department time`,
      who: dept ? `in ${dept}` : "",
      since: m.departmentEnteredAt || null,
      todo: next ? `Ask ${dept} to finish it and send it to ${next}.` : `Ask ${dept} to finish it.`, act: "finish" });
  }
  // jobs: only on the machines this page lists (a head's page is already scoped to his departments)
  const shown = new Map();
  for (const m of [...(active || []), ...(onHold || []), ...(onRackMachines || [])]) if (m && m.status !== "completed") shown.set(sid(m.id), m);
  const byMachine = new Map();
  for (const p of pendingItems || []) {
    if (!pendingItemIsOpen(p)) continue;
    const m = shown.get(sid(p.machineId));
    if (!m) continue;
    const k = `${pendingItemIsPart(p) ? "parts" : "problem"}:${sid(m.id)}`;
    if (!byMachine.has(k)) byMachine.set(k, { m, jobs: [] });
    byMachine.get(k).jobs.push(p);
  }
  for (const [k, { m, jobs }] of byMachine) {
    const isPart = k.startsWith("parts:");
    jobs.sort((a, b) => tsOf(a.raisedAt) - tsOf(b.raisedAt));
    const j = jobs[0]; const more = jobs.length - 1;
    const forDept = sid(j.assignedDepartment);
    const by = j.raisedByName || nameOf(users, j.raisedBy);
    const from = sid(j.raisedInDepartment);
    if (isPart) {
      const left = pendingItemRemaining(j);
      const owner = forDept || "Stores";
      out.parts.push({ key: `parts-${m.id}`, kind: "parts", m, name: machineName(m), dept: dOf(m), i: i++, more,
        what: `Part missing: ${j.itemName || j.itemCode}${left != null ? ` × ${left}` : ""}${more > 0 ? ` (+${more} more)` : ""}`,
        who: [`owed by ${owner}`, by ? `raised by ${by}` : ""].filter(Boolean).join(" · "),
        since: j.raisedAt || null, todo: `Ask ${owner} to give the part${more > 0 ? "s" : ""} for this machine.`, act: "jobs" });
    } else {
      const fault = j.kind === "fault";
      const owner = forDept || from || dOf(m);
      out.problem.push({ key: `problem-${m.id}`, kind: "problem", m, name: machineName(m), dept: dOf(m), i: i++, more,
        what: `${fault ? "Problem" : "Work owed"}: ${sid(j.description) || "—"}${j.reason ? ` — ${j.reason}` : ""}${more > 0 ? ` (+${more} more)` : ""}`,
        who: [by ? `raised by ${by}` : "", from ? `from ${from}` : "", forDept && forDept !== from ? `for ${forDept}` : ""].filter(Boolean).join(" · "),
        since: j.raisedAt || null, todo: `${owner} must ${fault ? "fix it" : "do it"}, then mark it Work completed.`, act: "jobs" });
    }
  }
  for (const k of ADP_KEYS) out[k].sort(byOldest);
  return out;
}

/** Machines needing action, each counted once (the header number). */
export function adminPreviewTotal(lists) {
  const ids = new Set();
  for (const k of ADP_KEYS) for (const r of (lists && lists[k]) || []) ids.add(sid(r.m && r.m.id));
  return ids.size;
}
