// src/modules/machine-tracker/machineJoinRules.js — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST):
// "बाद में जाके एक ही मशीन बनते, TM और TR" / "एडिट BOM में अगर मैंने ज्वाइन किया है तो ऑप्शन नहीं होना चाहिए।
// अगर नहीं ज्वाइन किए हुए ना तो वो मैं एक्टिव बिल्ड वाला कोई भी मशीन ज्वाइन कर सकता हूँ".
// Three rules on top of the Trial join (trialGroupRules.js, migration 104 — unchanged):
// 1. PAIRED BOM (BOM edit → "Always joins with BOM", utils/bomJoinPair.js): a machine of a paired
//    BOM joins the partner BOM's machine with the SAME serial automatically (at issue, or as soon as
//    the second one exists). No "Join machine" / "Unjoin" button on these cards — the BOM decides.
// 2. UNPAIRED BOM: "Join machine" lists every Active Builds machine (any department) whose BOM is not
//    paired and which is not joined yet. Max TRIAL_GROUP_MAX per group, Unjoin kept.
// 3. A joined group still shares ONE Trial Certificate and goes to Ready together, so Trial → Ready
//    of a group WAITS until every machine of the group is accepted in Trial (joinedGroupWaitMessage).
//    Finish / Accept in every other department and for a single machine are unchanged.
// Pure helpers only (no React, no store) — tests/mtBomJoin115.test.mjs. Same rules as migration 115.
import { sameId } from "../../utils/sameId.js";
import { bomJoinPartnerKey } from "../../utils/bomJoinPair.js";
import { inTrialAccepted, trialGroupMembers, trialGroupSentToReady, TRIAL_GROUP_MAX } from "./trialGroupRules.js";
import { isDispatched } from "./dispatch.js";

const deptOf = (m) => (m && (m.currentDepartment || m.stage)) || "";
const normSerial = (s) => String(s || "").trim().toUpperCase();
const isDone = (m) => !m || m.status === "completed" || m.stage === "Ready" || deptOf(m) === "Ready" || isDispatched(m);

/** Is this machine's BOM paired with another BOM ("Always joins with BOM")? */
export const isPairedMachine = (bomDefs, m) => !!(m && bomJoinPartnerKey(bomDefs, m.bomKey));

/**
 * An Active Builds machine that may be joined by hand: started (not parked as BOM Issued on the
 * rack), not Ready / completed / dispatched, and not already sent on from Trial to Ready.
 */
export function isActiveBuildForJoin(m) {
  return !!m && m.stage !== "BOM Issued" && !isDone(m) && !trialGroupSentToReady(m);
}

/** Machines in m's group (m included). */
const groupSizeOf = (log, m) => (m && m.trialGroupId ? (log || []).filter((x) => x && sameId(x.trialGroupId, m.trialGroupId)).length : 1);

/**
 * "Join machine" may show on m: m is an Active Builds machine of an UNPAIRED BOM, not on hold,
 * and its group still has room. Who may press it is canJoinTrialGroup (unchanged).
 */
export function canShowJoinMachine(machineLog, m, bomDefs) {
  if (!isActiveBuildForJoin(m) || m.holdActive || isPairedMachine(bomDefs, m)) return false;
  if (m.trialGroupId && trialGroupMembers(machineLog, m).some((x) => trialGroupSentToReady(x) || isDone(x))) return false;
  return groupSizeOf(machineLog, m) < TRIAL_GROUP_MAX;
}

/**
 * Rows of the "Join machine" list for m: every OTHER Active Builds machine, any department, whose
 * BOM is not paired and which is not joined yet; nothing when m's group is full. Sorted like the
 * Trial list: matching serial ending first, then the same size number (M10 ↔ R10), then serial.
 * Each row: { machine, dept, match, suggested }.
 */
export function machineJoinCandidates(machineLog, m, bomDefs, { endingMatch = () => 0, suggestMin = 4 } = {}) {
  if (!canShowJoinMachine(machineLog, m, bomDefs)) return [];
  const log = machineLog || [];
  const sizeOf = (x) => { const r = String(x.bomKey || "").match(/(\d+)/); return r ? r[1] : ""; };
  return log
    .filter((x) => x && !sameId(x.id, m.id) && !x.trialGroupId && isActiveBuildForJoin(x) && !isPairedMachine(bomDefs, x))
    .map((x) => {
      const match = endingMatch(m.serialNo, x.serialNo);
      return { machine: x, dept: deptOf(x), match, sameSize: !!sizeOf(m) && sizeOf(m) === sizeOf(x), suggested: match >= suggestMin };
    })
    .sort((a, b) => (b.suggested - a.suggested) || (b.match - a.match) || (b.sameSize - a.sameSize)
      || String(a.machine.serialNo || "").localeCompare(String(b.machine.serialNo || "")));
}

/**
 * Unjoin of a group that is not all in Trial (the Trial-only rule canLeaveTrialGroup stays as it
 * was): allowed while no machine of the group has been sent on to Ready, is Ready or dispatched.
 * Never on a paired-BOM machine (the BOM decides; remove the pairing in BOM edit first).
 */
export function canLeaveMachineGroup(machineLog, m, bomDefs) {
  if (!m || !m.trialGroupId || isPairedMachine(bomDefs, m)) return false;
  return trialGroupMembers(machineLog, m).every((x) => !isDone(x) && !trialGroupSentToReady(x));
}

/**
 * Paired machines to join now: for each machine of a paired BOM that is not joined and not
 * done, the partner BOM's machine with the SAME serial (lowest id, not joined, not done). Each
 * machine is used once. Returns [{ a, b }] with a.id < b.id. Same rule as auto_join_paired_machine().
 */
export function pairedAutoJoinPlan(machineLog, bomDefs) {
  const log = (machineLog || []).filter((x) => x && !x.trialGroupId && !isDone(x) && normSerial(x.serialNo));
  const sorted = log.slice().sort((a, b) => Number(a.id) - Number(b.id));
  const used = new Set();
  const out = [];
  for (const m of sorted) {
    if (used.has(String(m.id))) continue;
    const pk = bomJoinPartnerKey(bomDefs, m.bomKey);
    if (!pk) continue;
    const x = sorted.find((y) => !used.has(String(y.id)) && !sameId(y.id, m.id) && y.bomKey === pk && normSerial(y.serialNo) === normSerial(m.serialNo));
    if (!x) continue;
    used.add(String(m.id)); used.add(String(x.id));
    out.push(Number(m.id) < Number(x.id) ? { a: m, b: x } : { a: x, b: m });
  }
  return out;
}

/** "TM15 · THEPLA MAKING MACHINE (SZTM6000625)" — model key, model name and serial of a machine. */
export function machineJoinLabel(m, bomDefs) {
  if (!m) return "";
  const name = String(m.bomLabel || (bomDefs && bomDefs[m.bomKey] && bomDefs[m.bomKey].label) || "").trim();
  const key = String(m.bomKey || "Machine");
  const head = name && name.toUpperCase() !== key.toUpperCase() ? `${key} · ${name}` : key;
  const serial = String(m.serialNo || "").trim();
  return `${head} (${serial || `#${m.id}`})`;
}

/**
 * Trial → Ready of a joined group waits until every machine of the group is accepted in Trial.
 * Returns the reason to show (names the machine and where it is), or "" when the group may go.
 * Machines an earlier group send already moved on to Ready are skipped (existing retry rule).
 */
export function joinedGroupWaitMessage(machineLog, m, bomDefs) {
  if (!m || !m.trialGroupId) return "";
  for (const x of trialGroupMembers(machineLog, m).slice(1)) {
    if (inTrialAccepted(x) || trialGroupSentToReady(x)) continue;
    const dept = deptOf(x) || "another department";
    const where = x.pendingHandoverId ? `being handed over from ${dept} (not accepted yet)` : `in ${dept}`;
    return `${machineJoinLabel(x, bomDefs)} is still ${where}. Joined machines get one Trial Certificate and go to Ready together — finish it and accept it in Trial first.`;
  }
  return "";
}
