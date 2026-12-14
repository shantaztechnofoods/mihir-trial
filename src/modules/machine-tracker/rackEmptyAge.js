// src/modules/machine-tracker/rackEmptyAge.js — "Not filled for N days" on an empty rack unit.
//
// Owner 2026-12-14 17:56 / 17:58 IST: a rack unit that shows "Fill Rack" for more than 2 days
// must turn red with "Not filled for N days". 2 days = 48 hours of clock time (not working days),
// so the answer is the same on every phone whatever its time zone; the "since" text is IST.
//
// When a unit was emptied (newest wins):
//   * machine_log.rack_left_slot / rack_left_at (migration 106, stamped by the database when a
//     machine leaves its unit: slot cleared or moved, stage past Assembly, completed);
//   * a machine that still names the unit in rack_slot but has left it (the rack view treats it
//     as gone — utils/rackSlots.js rackViewLog) and whose rack hand-over was released: releasedAt.
// No evidence at all → null: the unit is never shown red on a guess.
// Display only. Pure — no React, no DOM, no database.
import { istDisplayDate, IST_OFFSET_MS } from "../../stores/localDate.js";

export const RACK_EMPTY_RED_MS = 48 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const ms = (v) => { if (v == null || v === "") return null; const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; };

const offRack = (m, released) => !!m && (
  (released && m.stage === "Assembly")
  || (m.stage !== "BOM Issued" && m.stage !== "Assembly")
  || m.status === "completed");

// Epoch ms when `slotId` was last emptied, or null when nothing says so.
export function rackEmptySince(slotId, machineLog = [], handovers = []) {
  if (!slotId) return null;
  const list = Array.isArray(machineLog) ? machineLog : [];
  const hos = Array.isArray(handovers) ? handovers : [];
  let best = null;
  const take = (t) => { if (t != null && (best == null || t > best)) best = t; };
  for (const m of list) {
    if (!m) continue;
    if (m.rackLeftSlot === slotId) take(ms(m.rackLeftAt));
    if (m.rackSlot === slotId) {
      const rel = hos.filter((h) => h && h.releaseRequired && h.releasedAt && h.status !== "cancelled" && sameId(h.machineId, m.id))
        .map((h) => ms(h.releasedAt)).filter((t) => t != null);
      if (rel.length && offRack(m, true)) take(Math.max(...rel));
    }
  }
  return best;
}

// "14 Dec 2026, 05:58 pm" in IST, whatever the phone's time zone.
export function istStamp(t) {
  const d = new Date(t + IST_OFFSET_MS);
  const h = d.getUTCHours(), mi = d.getUTCMinutes();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${istDisplayDate(t)}, ${String(h12).padStart(2, "0")}:${String(mi).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

// { red, days, since, sinceText } — red only when empty for MORE than 48 hours.
export function rackEmptyAge(sinceMs, nowMs = Date.now()) {
  if (sinceMs == null || !Number.isFinite(sinceMs) || !Number.isFinite(nowMs)) return null;
  const age = Math.max(0, nowMs - sinceMs);
  return { red: age > RACK_EMPTY_RED_MS, days: Math.floor(age / DAY_MS), since: sinceMs, sinceText: istStamp(sinceMs) };
}
