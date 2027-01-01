// src/modules/machine-tracker/storeDeptBoard.js — pure helpers of the store desk department dashboard and the
// store's Work to complete (owner 2027-01-01 09:54: "उसको हर डिपार्टमेंट का उसके डैशबोर्ड को होना चाहिए, डिपार्टमेंट में
// कौन सा है ... वो मशीन कहाँ पे है ... कौन से सेल पे क्या हो रहा है ... सीरियल्स का ऑप्शन देंगे, ऐड पेंडिंग और जो काम बाकी
// वो दिखेंगे, और पार्ट पेंडिंग"). Display only — no React, no DOM, no database. Where a machine is counted follows the
// same owner rule as every other count (ownerDeptResolver, owner rule 53); "late" is the page's own late rule
// (isLate = MachinePage todayLate), so the store sees the same late machines as everyone else.
import { ownerDeptResolver, pendingHandoverOf, isParkedOnRack, isSentAhead, OWNER_DEPTS } from "../../utils/ownerDept.js";
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { storeDeskDept } from "./storeDeskRows.js";
import { formatDuration } from "../../utils/handoverLogic.js";

// The tiles, in the order a machine moves: the rack, the four working departments, Ready.
export const STORE_BOARD_DEPTS = Object.freeze(["Rack", ...OWNER_DEPTS, "Ready"]);

const sid = (a, b) => a != null && b != null && String(a) === String(b);
const s = (v) => String(v == null ? "" : v).trim();

// Machines per tile. A machine still on the rack (stage "BOM Issued", BOM issued but not started) is on the Rack
// tile; every other active machine sits with the department that owns it now; Ready = finished, not dispatched.
export function storeBoardGroups({ machines = [], handovers = [] } = {}) {
  const ownerOf = ownerDeptResolver(handovers);
  const by = Object.fromEntries(STORE_BOARD_DEPTS.map((d) => [d, []]));
  for (const m of Array.isArray(machines) ? machines : []) {
    if (!m) continue;
    if (m.stage === "Ready" || m.status === "completed") { if (m.status !== "dispatched") by.Ready.push(m); continue; }
    if (m.status && m.status !== "active") continue;
    if (m.stage === "BOM Issued") { by.Rack.push(m); continue; }
    const d = storeDeskDept(ownerOf(m));
    if (by[d]) by[d].push(m);
  }
  return by;
}

// An open pending job that is about a part (owed, or names a part): the "parts pending" of a machine.
export const isPartJob = (p) => !!p && pendingItemIsOpen(p) && (p.kind === "owed" || !!s(p.itemCode) || !!s(p.itemName));
export const openJobsOf = (m, jobs) => (Array.isArray(jobs) ? jobs : []).filter((p) => p && m && sid(p.machineId, m.id) && pendingItemIsOpen(p));

// Counts on one tile: working · to accept · on hold · late · parts pending (open part jobs on its machines).
//   to accept — a hand-over into this department waits for its accept (not parked on the rack);
//   on hold   — a manual ON HOLD (holdActive); a held machine is not counted late (same rule as lateMachines.js);
//   late      — the page's late rule (accept deadline passed, else over the department target);
//   working   — the rest.
export function storeTileCounts({ list = [], handovers = [], jobs = [], isLate = () => false } = {}) {
  const c = { total: 0, working: 0, toAccept: 0, onHold: 0, late: 0, parts: 0 };
  for (const m of Array.isArray(list) ? list : []) {
    if (!m) continue;
    c.total += 1;
    const h = pendingHandoverOf(m, handovers);
    if (m.holdActive) c.onHold += 1;
    else if (isSentAhead(h)) c.toAccept += 1;
    else c.working += 1;
    if (!m.holdActive && m.stage !== "BOM Issued" && m.status !== "completed" && isLate(m)) c.late += 1;
    c.parts += openJobsOf(m, jobs).filter(isPartJob).length;
  }
  return c;
}

// "2h 10m" · "1 day 2 h" · "25m" from working minutes — the one duration formatter (formatDuration).
export const minutesText = (min) => formatDuration(min);

// Where the machine is and what is happening to it, in plain words, for one machine row.
//   where  — "On the rack · slot M-10-1#1" · "In Mechanical" · "Sent from Assembly to Mechanical" ·
//            "In Assembly · back on its rack" · "Ready" (the waiting word — storeDeskWaitLabel — shows beside it)
//   doing  — "Mechanical · 2h 10m" (working time in this department, hold time paused)
//   hold   — the ON HOLD reason (or "" when not held) · late — "Late by 1h 5m" / "Late" / ""
export function storeMachineState({ m, tile = "", handovers = [], isLate = () => false, timerOf = null } = {}) {
  if (!m) return { where: "", doing: "", held: false, hold: "", late: "" };
  const h = pendingHandoverOf(m, handovers);
  const here = s(m.currentDepartment || m.stage);
  let where;
  if (tile === "Ready") where = "Ready";
  else if (m.stage === "BOM Issued") where = `On the rack${s(m.rackSlot) ? ` · slot ${s(m.rackSlot)}` : ""}`;
  else if (isSentAhead(h)) where = `Sent from ${here} to ${s(h.toDepartment)}`;
  else where = `In ${here}${h && isParkedOnRack(h) ? " · back on its rack" : ""}`;
  let doing = "";
  let lateBy = 0;
  if (isSentAhead(h)) {
    const at = new Date(h.sentAt || 0).getTime();
    doing = `Waiting for ${s(h.toDepartment)} to accept${at > 0 ? ` · sent ${minutesText((Date.now() - at) / 60000)} ago` : ""}`;
  } else if (tile !== "Ready" && m.stage !== "BOM Issued" && typeof timerOf === "function") {
    let t = null;
    try { t = timerOf(m); } catch { t = null; }
    const tt = t && t.t;
    if (tt && Number.isFinite(Number(tt.actualMinutes))) doing = `${here} · ${minutesText(tt.actualMinutes)}`;
    if (tt && tt.isOverrun) lateBy = Number(tt.overrunMinutes) || 0;
  }
  if (!doing && tile !== "Ready") doing = m.stage === "BOM Issued" ? "BOM issued — waiting to start" : here;
  const held = !!m.holdActive;
  const late = !held && tile !== "Ready" && m.stage !== "BOM Issued" && isLate(m) ? (lateBy > 0 ? `Late by ${minutesText(lateBy)}` : "Late") : "";
  return { where, doing, held, hold: held ? (s(m.holdReason) || "No reason given") : "", late };
}

// May this login add a pending job on this machine from the store desk? Mirrors the database insert policies
// (pending_handover_items_insert: machines.accept + machine in scope; _insert_outward, migration 077: outward.bom +
// unscoped caller or machine in my departments). A store-desk login has no department and no accept, so only an
// unscoped one (machines updateStage / configDept / release — dbUnscopedBy) passes those policies. 2027-01-01: a
// Stores-side login (isStorePartSerialEditor) also passes through store_raise_pending_item (migration 121) once the
// database answers yes (allowed is worked out by StoreDeskMore). A held machine refuses it in the handler (refuseIfHeld)
// and in that function. Returns { ok, reason } — the reason is shown instead of the button.
export function storeAddPendingState({ machine = null, allowed = false, hasHandler = false, offReason = "" } = {}) {
  if (!hasHandler || !allowed) return { ok: false, reason: offReason || "Add pending is off for this login — ask an admin." };
  if (!machine || machine.status === "completed" || machine.stage === "Ready") return { ok: false, reason: "" };
  if (machine.holdActive) return { ok: false, reason: "On hold — no new job until the hold is released." };
  return { ok: true, reason: "" };
}

// The store's Work to complete, with the action each row offers (the EXISTING buttons of To give):
//   issue — an owed part in stock: Issue now (To give's confirm step) · give — a Stores job with no item code and a
//   part name: Give / Close (Part received) · wait — an owed part not in stock yet: "Waiting for stock".
export function storeWorkAction(p, { readyIds = new Set(), waitIds = new Set(), canIssue = false, canGive = false } = {}) {
  if (!p) return "";
  if (readyIds.has(String(p.id))) return canIssue ? "issue" : "";
  if (waitIds.has(String(p.id))) return "wait";
  const free = p.assignedDepartment === "Stores" && !s(p.itemCode) && !p.receivedAt;
  if (free && s(p.itemName) && !p.critical) return canGive ? "give" : "";
  return "";
}
