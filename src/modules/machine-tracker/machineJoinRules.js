// src/modules/machine-tracker/machineJoinRules.js — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST):
// "बाद में जाके एक ही मशीन बनते, TM और TR" / "एडिट BOM में अगर मैंने ज्वाइन किया है तो ऑप्शन नहीं होना चाहिए।
// अगर नहीं ज्वाइन किए हुए ना तो वो मैं एक्टिव बिल्ड वाला कोई भी मशीन ज्वाइन कर सकता हूँ".
// Three rules on top of the Trial join (trialGroupRules.js, migration 104 — unchanged):
// 1. PAIRED BOM (BOM edit → "Always joins with BOM", utils/bomJoinPair.js): a machine of a paired
//    BOM joins the partner BOM's machine with the SAME serial automatically (at issue, or as soon as
//    the second one exists). No "Join machine" / "Unjoin" button on these cards — the BOM decides.
// 2. UNPAIRED BOM: "Join machine" (on a machine accepted in Trial, or already joined) lists every Active
//    Builds machine (any department) whose BOM is not paired and which is not joined yet. Max TRIAL_GROUP_MAX
//    per group, Unjoin kept (any department, until one is sent to Ready).
// 3. A joined group still shares ONE Trial Certificate and goes to Ready together, so Trial → Ready
//    of a group WAITS until every machine of the group is accepted in Trial (joinedGroupWaitMessage).
//    Finish / Accept in every other department and for a single machine are unchanged.
// Pure helpers only (no React, no store) — tests/mtBomJoin115.test.mjs. Same rules as migration 115.
// The screen side (Join button / list, wait text, "now in", merged card rows) is in machineJoinView.js.
import { sameId } from "../../utils/sameId.js";
import { bomJoinPartnerKey } from "../../utils/bomJoinPair.js";
import { trialGroupMembers, trialGroupSentToReady } from "./trialGroupRules.js";
import { isDispatched } from "./dispatch.js";

const deptOf = (m) => (m && (m.currentDepartment || m.stage)) || "";
const normSerial = (s) => String(s || "").trim().toUpperCase();
const isDone = (m) => !m || m.status === "completed" || m.stage === "Ready" || deptOf(m) === "Ready" || isDispatched(m);

/** The machine's join group id when it really is joined (2+ machines of the list carry it), else "" — a group of ONE
 *  (its partner was deleted / taken off the rack) is not joined (watcher #717; same as machine_join_eff_group). */
export function effGroupOf(machineLog, m) {
  const g = m && m.trialGroupId ? m.trialGroupId : "";
  return g && (machineLog || []).filter((x) => x && sameId(x.trialGroupId, g)).length > 1 ? g : "";
}

/** Is this machine's BOM paired with another BOM ("Always joins with BOM")? */
export const isPairedMachine = (bomDefs, m) => !!(m && bomJoinPartnerKey(bomDefs, m.bomKey));

/**
 * An Active Builds machine that may be joined by hand: started (not parked as BOM Issued on the
 * rack), not Ready / completed / dispatched, and not already sent on from Trial to Ready.
 */
export function isActiveBuildForJoin(m) {
  return !!m && m.stage !== "BOM Issued" && !isDone(m) && !trialGroupSentToReady(m);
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
  // Never a machine already sent on from Trial to Ready: joined then, its Ready accept would wait for the partner (watcher #717).
  const log = (machineLog || []).filter((x) => x && !effGroupOf(machineLog, x) && !isDone(x) && !trialGroupSentToReady(x) && normSerial(x.serialNo));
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

