// src/modules/machine-tracker/machineJoinView.js — 2026-12-21 (owner 2026-12-18 19:08, 2026-12-21 11:38 / 13:36 / 13:42).
// The SCREEN side of the join rules (machineJoinRules.js has the data side the app shell needs): where "Join machine"
// shows and what its list holds, the group Trial → Ready wait text, "now in <department>", and the merged Active
// Builds card rows. Kept apart so the app shell's chunk does not carry screen-only code (size budget).
// Pure helpers only — tests/mtBomJoin115.test.mjs.
import { sameId } from "../../utils/sameId.js";
import { inTrialAccepted, trialGroupMembers, trialGroupSentToReady, TRIAL_GROUP_MAX } from "./trialGroupRules.js";
import { isDispatched } from "./dispatch.js";
import { isActiveBuildForJoin, isPairedMachine, machineJoinLabel, effGroupOf } from "./machineJoinRules.js";

const deptOf = (m) => (m && (m.currentDepartment || m.stage)) || "";
const isDone = (m) => !m || m.status === "completed" || m.stage === "Ready" || deptOf(m) === "Ready" || isDispatched(m);
/** Every OTHER Active Builds machine of an unpaired BOM that is not joined (the raw Join list). */
const joinPool = (machineLog, m, bomDefs) => (machineLog || [])
  .filter((x) => x && !sameId(x.id, m.id) && !effGroupOf(machineLog, x) && isActiveBuildForJoin(x) && !isPairedMachine(bomDefs, x));
/** Machines in m's group (m included). */
const groupSizeOf = (log, m) => (m && m.trialGroupId ? (log || []).filter((x) => x && sameId(x.trialGroupId, m.trialGroupId)).length : 1);

/**
 * "Join machine" may show on m: an Active Builds machine of an UNPAIRED BOM, not on hold, whose group
 * still has room, and which is accepted in Trial (where the shared certificate is filled — the same
 * card as before) or already joined (to add one more from any department). The LIST it opens covers
 * every department (machineJoinCandidates). Not on every card: a busy phone card would grow a row
 * (owner's compact-card guard, tests/e2e/mt-card-guards-3.mjs). Who may press it: canJoinTrialGroup.
 */
export function canShowJoinMachine(machineLog, m, bomDefs) {
  if (!isActiveBuildForJoin(m) || m.holdActive || isPairedMachine(bomDefs, m)) return false;
  if (!inTrialAccepted(m) && !m.trialGroupId) return false;
  // 2026-12-21 13:42 (owner): a joined card shows Join only while the group has room AND a machine can be joined.
  if (m.trialGroupId && groupSizeOf(machineLog, m) < TRIAL_GROUP_MAX && !joinPool(machineLog, m, bomDefs).length) return false;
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
  const sizeOf = (x) => { const r = String(x.bomKey || "").match(/(\d+)/); return r ? r[1] : ""; };
  return joinPool(machineLog, m, bomDefs)
    .map((x) => {
      const match = endingMatch(m.serialNo, x.serialNo);
      return { machine: x, dept: deptOf(x), match, sameSize: !!sizeOf(m) && sizeOf(m) === sizeOf(x), suggested: match >= suggestMin };
    })
    .sort((a, b) => (b.suggested - a.suggested) || (b.match - a.match) || (b.sameSize - a.sameSize)
      || String(a.machine.serialNo || "").localeCompare(String(b.machine.serialNo || "")));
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

/**
 * Where a joined partner is now, for "Joined with: … — now in Electrical" (owner 2026-12-21 13:36):
 * "in Electrical", "in Mechanical (handing over)", "in Ready", "dispatched".
 */
export function joinedWhere(m) {
  if (!m) return "";
  if (isDispatched(m)) return "dispatched";
  if (m.status === "completed" || m.stage === "Ready") return "in Ready";
  if (m.stage === "BOM Issued") return "on the rack";
  const d = deptOf(m) || "production";
  return m.pendingHandoverId ? `in ${d} (handing over)` : `in ${d}`;
}

/**
 * The card rows of the Active Builds list (owner 2026-12-21 13:42: one card per join group): every machine as before,
 * except that two or more machines of one join group that are in `list` become one row { groupId, members } at the
 * place of the first of them (members in issue order). A group with one member in the list stays a normal card.
 */
export function joinedCardRows(list) {
  const rows = [];
  const byGroup = new Map();
  for (const m of list || []) {
    if (!m) continue;
    const g = m.trialGroupId ? String(m.trialGroupId) : "";
    if (!g) { rows.push({ machine: m }); continue; }
    if (!byGroup.has(g)) { const row = { groupId: g, members: [] }; byGroup.set(g, row); rows.push(row); }
    byGroup.get(g).members.push(m);
  }
  return rows.map((r) => (r.groupId && r.members.length < 2 ? { machine: r.members[0] }
    : r.groupId ? { ...r, members: r.members.slice().sort((x, y) => Number(x.id) - Number(y.id)) } : r));   // members in issue order (stable title)
}

/** Inside a group card the member's own Finish → Ready is not drawn (the group card has one). */
export const memberHidesReadyFinish = (member, next) => !!member && next === "Ready";

/** The join group id when m is drawn inside a merged card of `list` (2+ members of its group in the list), else null. */
export function mergedGroupOf(list, m) {
  if (!m || !m.trialGroupId) return null;
  const n = (list || []).filter((x) => x && sameId(x.trialGroupId, m.trialGroupId)).length;
  return n > 1 ? { groupId: String(m.trialGroupId) } : null;
}

/**
 * 2027-01-01 (owner 13:13 "जब हम जॉइन करते हैं मशीन ... उसका एक ही कार्ड बना दो ... रेडी में भी वैसे ही कर दो"): the
 * "To accept" list of a department login shows a joined set as ONE card too. Returns the machines of `handovers` in the
 * SAME order (one entry per hand-over, null when its machine is not found), ready for joinedCardReducer: machines of one
 * join group handed to the SAME department (2+ in the list) carry a display-only group key "<group>><department>", so
 * they merge; a joined machine alone in the list, or going to another department, stays its own card. DISPLAY ONLY —
 * returns copies, never changes a machine, a hand-over or a group. Pure — tests/mtJoinedOneCard.test.mjs.
 */
export function joinedAcceptList(handovers, machineOf) {
  const list = (handovers || []).map((h) => ({ h, m: h && typeof machineOf === "function" ? machineOf(h) || null : null }));
  const keyOf = ({ h, m }) => (m && m.trialGroupId ? `${m.trialGroupId}>${(h && h.toDepartment) || ""}` : "");
  const count = new Map();
  for (const x of list) { const k = keyOf(x); if (k) count.set(k, (count.get(k) || 0) + 1); }
  return list.map((x) => {
    const k = keyOf(x);
    if (!x.m) return null;
    if (k && count.get(k) > 1) return { ...x.m, trialGroupId: k };
    return x.m.trialGroupId ? { ...x.m, trialGroupId: null } : x.m;
  });
}

/**
 * 2027-01-02 (owner 10:57 "उसके फोटो होंगे, उसके बाजू बाजू में ऐसे रख देना"): how many photos stand side by side at the top of a
 * joined card — every member in one row (2 → 2, 3 → 3), never more than TRIAL_GROUP_MAX, never less than 1. Pure.
 */
export function joinedPhotoCols(n) {
  const k = Math.floor(Number(n) || 0);
  return Math.max(1, Math.min(k, TRIAL_GROUP_MAX));
}

/**
 * 2027-01-02 (owner 14:35 "वो थोड़ा सॉर्ट करके एक ही बॉक्स के अंदर ... नीचे उसका डिटेल बटन वो सब अच्छे से ऑर्गेनाइज्ड हो"): the small
 * status chip on a joined card's member row. { tone, text }: on hold → "On hold"; dispatched / Ready; late / near the limit
 * from the department timer (ring = deptTimerOf(m), optional); otherwise the department. Pure.
 */
export function joinedMemberChip(m, ring = null) {
  if (!m) return { tone: "plain", text: "" };
  if (m.holdActive) return { tone: "hold", text: "On hold" };
  if (isDispatched(m)) return { tone: "done", text: "Dispatched" };
  if (isDone(m)) return { tone: "done", text: "Ready" };
  const d = deptOf(m) || "Production";
  if (m.pendingHandoverId) return { tone: "plain", text: `To ${d}` };
  if (ring && ring.level >= 100) return { tone: "late", text: `Late · ${d}` };
  if (ring && ring.level >= 80) return { tone: "near", text: `Near limit · ${d}` };
  return { tone: "plain", text: d };
}

/**
 * 2027-01-02 (review low on #778): the joined card's "Finish → Ready" wait line said "Waits for M-10 (Mechanical) to be
 * accepted in Trial" for a member still in another department, and "(on hold) to be accepted" for a held member that IS
 * in Trial. Now each member says what it really waits for. `waitFor` = the members not yet ready. Pure.
 */
export function joinedWaitText(waitFor) {
  const parts = (waitFor || []).filter(Boolean).map((m) => {
    const key = m.bomKey || "Machine";
    if (m.holdActive) return `${key} (on hold — take it off hold)`;
    if (deptOf(m) === "Trial" && !trialGroupSentToReady(m)) return `${key} (to be accepted in Trial)`;
    return `${key} (now in ${joinedWhere(m).replace(/^in /, "")} — must reach Trial)`;
  });
  return parts.length ? `One Trial Certificate for all. Waits for ${parts.join(", ")}.` : "";
}
