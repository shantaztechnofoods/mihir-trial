// src/modules/machine-tracker/trialGroupRules.js — 2026-12-14 (owner 13:48 / 13:54 / 13:57 IST):
// machines come as M + R pairs (M10 makes khakhra, R10 roasts). They are built separately
// but trialled together, so in Trial they are JOINED and ONE Trial Certificate covers them.
// A GROUP, not a strict pair: a 3rd machine (dough-ball cutting) may join later. The data
// model (machine_log.trial_group_id, migration 104), the certificate (list of machines) and
// the Ready transfer work for N machines; the screen allows up to TRIAL_GROUP_MAX.
// Pure helpers only (no React, no store) — tests/mtTrialGroup104.test.mjs.

import { isAdminUser } from "../../utils/stockEntryUndo.js";
import { sameId } from "../../utils/sameId.js";

export const TRIAL_GROUP_MAX = 3;

const deptOf = (m) => (m && (m.currentDepartment || m.stage)) || "";

/** A machine accepted in Trial: in the Trial department, no hand-over waiting, not Ready. */
export function inTrialAccepted(m) {
  return !!m && deptOf(m) === "Trial" && !m.pendingHandoverId && m.status !== "completed" && m.stage !== "Ready";
}

/** Every machine of m's Trial group (m first, then by id). [m] when m is not joined. */
export function trialGroupMembers(machineLog, m) {
  if (!m) return [];
  if (!m.trialGroupId) return [m];
  const others = (machineLog || []).filter((x) => x && sameId(x.trialGroupId, m.trialGroupId) && !sameId(x.id, m.id))
    .sort((a, b) => Number(a.id) - Number(b.id));
  return [m, ...others];
}

/** The other machines of m's group. */
export function trialGroupPartners(machineLog, m) {
  return trialGroupMembers(machineLog, m).slice(1);
}

/** Label of a machine for the "Joined with" line: its serial, else model + id. */
export function machineShortLabel(m) {
  if (!m) return "";
  return String(m.serialNo || "").trim() || `${m.bomKey || "Machine"} #${m.id}`;
}

/** Length of the common ending of two serials (SZKM101026159 / SZKR101126159 → 5). */
export function serialEndingMatch(a, b) {
  const x = String(a || "").trim().toUpperCase(), y = String(b || "").trim().toUpperCase();
  let n = 0;
  while (n < x.length && n < y.length && x[x.length - 1 - n] === y[y.length - 1 - n]) n++;
  return n;
}

/** Endings of 4+ matching characters are the M + R of one set: suggested first. */
export const SERIAL_MATCH_MIN = 4;

/**
 * Machines m may join: any OTHER machine accepted in Trial, not already in m's group and not in
 * a different group when m itself is joined (two groups are never merged). A machine whose group
 * is full is left out. Sorted: matching serial ending first (longest), then same size number
 * (M10 ↔ R10), then serial. Each row: { machine, match, suggested }.
 */
export function trialJoinCandidates(machineLog, m) {
  if (!inTrialAccepted(m)) return [];
  const log = machineLog || [];
  const sizeOf = (x) => { const r = String(x.bomKey || "").match(/(\d+)/); return r ? r[1] : ""; };
  const groupSize = (gid) => log.filter((x) => x && sameId(x.trialGroupId, gid)).length;
  const myGroupSize = m.trialGroupId ? groupSize(m.trialGroupId) : 1;
  return log
    .filter((x) => x && !sameId(x.id, m.id) && inTrialAccepted(x))
    .filter((x) => !(m.trialGroupId && sameId(x.trialGroupId, m.trialGroupId)))
    .filter((x) => !(m.trialGroupId && x.trialGroupId))
    .filter((x) => (x.trialGroupId ? groupSize(x.trialGroupId) : 1) + myGroupSize <= TRIAL_GROUP_MAX)
    .map((x) => {
      const match = serialEndingMatch(m.serialNo, x.serialNo);
      return { machine: x, match, sameSize: !!sizeOf(m) && sizeOf(m) === sizeOf(x), suggested: match >= SERIAL_MATCH_MIN };
    })
    .sort((a, b) => (b.suggested - a.suggested) || (b.match - a.match) || (b.sameSize - a.sameSize)
      || String(a.machine.serialNo || "").localeCompare(String(b.machine.serialNo || "")));
}

/** Same as the database's dept_unscoped() for a non-admin: may act in every department. */
export const trialGroupUnscoped = (canDo) => typeof canDo === "function" && ["updateStage", "configDept", "release"].some((a) => !!canDo("machines", a));

/** Who may join / unjoin: Admin, Super Admin, or Finish & Transfer in Trial (DB: trial_group_caller). */
export function canJoinTrialGroup({ currentUser, canDo, myDepartments = [], unscoped = false } = {}) {
  if (isAdminUser(currentUser)) return true;
  const ft = typeof canDo === "function" && !!canDo("machines", "finishTransfer");
  return ft && (unscoped || (Array.isArray(myDepartments) && myDepartments.includes("Trial")));
}

/** Unjoin is allowed while every machine of the group is still accepted in Trial. */
export function canLeaveTrialGroup(machineLog, m) {
  if (!m || !m.trialGroupId) return false;
  return trialGroupMembers(machineLog, m).every(inTrialAccepted);
}

/** The group block stored inside the Trial Certificate (same on every machine of the group). */
export function trialGroupCertBlock(members) {
  const list = (members || []).filter(Boolean);
  if (list.length < 2) return null;
  return {
    id: list[0].trialGroupId || null,
    machines: list.map((x) => ({ id: x.id, bomKey: x.bomKey || "", bomLabel: x.bomLabel || "", serialNo: x.serialNo || "" })),
  };
}

/** The certificate as saved on a grouped machine: same data + the group block. Single machine: unchanged. */
export function groupCertificate(cert, members) {
  const block = trialGroupCertBlock(members);
  if (!cert || !block) return cert;
  return { ...cert, trialGroup: block };
}

/**
 * Before a joined group is sent to Ready (one action), every machine must be able to go:
 * still accepted in Trial, not on hold, and no open job that blocks Ready. Returns the
 * first problem as text, or "" when all can go. `readyBlock(machine)` is the existing
 * per-machine Trial → Ready rule (readyRules.trialToReadyBlock), passed in.
 */
export function trialGroupReadyProblem(members, readyBlock = () => "") {
  for (const x of members || []) {
    const label = `${x.bomKey || "Machine"}${x.serialNo ? ` · S/N ${x.serialNo}` : ""}`;
    if (x.holdActive) return `${label} is ON HOLD — release the hold first.`;
    if (!inTrialAccepted(x)) return `${label} is not waiting in Trial any more — refresh the page.`;
    const b = readyBlock(x);
    if (b) return `${label}: ${b}`;
  }
  return "";
}

/**
 * 2026-12-15 (daily sweep, #617): a machine of a joined group that an earlier group send already
 * moved on to Ready — its Trial → Ready hand-over is waiting, or Ready accepted it. A retry of
 * Finish skips it (only the machines still waiting in Trial are sent).
 */
export function trialGroupSentToReady(m) {
  if (!m) return false;
  return (!!m.pendingHandoverId && deptOf(m) === "Trial") || m.status === "completed" || m.stage === "Ready" || deptOf(m) === "Ready";
}

/**
 * 2026-12-15: a group send stopped half-way (one machine already sent to Ready, this one still
 * accepted in Trial). Admin / Super Admin may still Unjoin this machine so it is never stuck.
 * Same as the database (migration 109 leave_trial_group). Only this machine leaves the group.
 */
export function canLeavePartlySentTrialGroup(machineLog, m, currentUser) {
  if (!m || !m.trialGroupId || !isAdminUser(currentUser) || !inTrialAccepted(m)) return false;
  const others = trialGroupMembers(machineLog, m).slice(1);
  return others.some(trialGroupSentToReady) && others.every((x) => inTrialAccepted(x) || trialGroupSentToReady(x));
}
