// src/modules/machine-tracker/holdPartArrived.js — "Part has arrived — you can release the hold".
//
// 2026-12-17 (owner 16:26, MT premium item 2). A machine put ON HOLD because material / a part had
// not arrived gets a green line on its hold banner once the part(s) it is owed are here: either
//   (a) every part still owed to it is now in stock (the same "Part arrived" rule as the bell —
//       pending-jobs/partArrived.js, stock shared out oldest first), or
//   (b) nothing is owed any more and a part job of this machine was received after the hold began.
// Display only. It never releases anything: the button opens the existing Release ON HOLD sheet,
// which still needs a written reason. Pure — no React, no DOM, no database.
import { owedPartLines, arrivedPartLines } from "../pending-jobs/index.js";
import { sameId } from "../../utils/sameId.js";
import { HOLD_REASON_CHIPS, HOLD_OTHER } from "./mtUx.js";

// Hold reasons that mean "waiting for material / a part". The saved text is "<chip> — <typed note>"
// (composeHoldReason). Only the chip "Material not arrived", or a free-typed reason with NO chip in
// front (the "Other" chip saves the note alone), may count. Any other chip — "Part defective",
// "Waiting for QC", "No power", … — never counts, whatever its note says (watcher on PR #700:
// "Part defective — replacement part not arrived yet" must not offer a release).
const NOT_ARRIVED = /\b(material|materials|part|parts|item|items|stock|component|components|spare|spares)\b[^.;]*?\bnot\s+(yet\s+)?(arrived|received|come|available|in\s+stock)\b/i;
const WAITING_FOR = /\b(waiting|awaiting|wait)\s+(for\s+)?(the\s+)?(material|materials|part|parts|spare|spares|component|components)\b/i;
export const MATERIAL_CHIP = "Material not arrived";
// "<chip>" alone, or followed by anything that is not a letter / digit (" — note", ", note", ": note").
const startsWithChip = (r, chip) => { const l = r.toLowerCase(), c = chip.toLowerCase(); return l.startsWith(c) && !/[a-z0-9]/.test(l.charAt(c.length)); };
export function isPartNotArrivedReason(reason) {
  const r = String(reason == null ? "" : reason).replace(/\s+/g, " ").trim();
  if (!r) return false;
  if (startsWithChip(r, MATERIAL_CHIP)) return true;
  if (HOLD_REASON_CHIPS.some((c) => c !== MATERIAL_CHIP && c !== HOLD_OTHER && startsWithChip(r, c))) return false;
  return NOT_ARRIVED.test(r) || WAITING_FOR.test(r);
}

const ts = (v) => { const x = v ? Date.parse(v) : NaN; return Number.isFinite(x) ? x : NaN; };

// Latest receipt time of a pending job (receipts list, else receivedAt).
function lastReceivedAt(p) {
  let best = NaN;
  for (const r of Array.isArray(p && p.receipts) ? p.receipts : []) { const t = ts(r && r.receivedAt); if (Number.isFinite(t) && !(best >= t)) best = t; }
  if (!Number.isFinite(best)) best = ts(p && p.receivedAt);
  return best;
}

// { show, reason: "in_stock" | "received" | "", parts: [names] } for one machine.
// items = pending handover items (jobs), pendingLog = Pending Materials, machines = all machines,
// stockItems = flat Item Master list.
export function holdPartArrived({ machine, items = [], pendingLog = [], machines = [], stockItems = [] } = {}) {
  const none = { show: false, reason: "", parts: [] };
  if (!machine || !machine.holdActive || !isPartNotArrivedReason(machine.holdReason)) return none;
  if (machine.status === "completed" || machine.stage === "Ready") return none;
  const all = Array.isArray(machines) && machines.some((m) => m && sameId(m.id, machine.id)) ? machines : [...(machines || []), machine];
  const owed = owedPartLines({ items, pendingLog, machines: all }).filter((l) => sameId(l.machine.id, machine.id));
  if (owed.length) {
    const here = new Set(arrivedPartLines({ items, pendingLog, machines: all, stockItems })
      .filter((l) => sameId(l.machine.id, machine.id)).map((l) => l.key));
    if (!owed.every((l) => here.has(l.key))) return none;
    return { show: true, reason: "in_stock", parts: owed.map((l) => l.name || (l.code || "")).filter(Boolean) };
  }
  const since = ts(machine.holdAt);
  const got = (Array.isArray(items) ? items : []).filter((p) => p && sameId(p.machineId, machine.id) && String(p.itemCode || "").trim()
    && Number.isFinite(lastReceivedAt(p)) && (!Number.isFinite(since) || lastReceivedAt(p) >= since));
  if (!got.length) return none;
  return { show: true, reason: "received", parts: got.map((p) => p.itemName || p.itemCode).filter(Boolean) };
}
