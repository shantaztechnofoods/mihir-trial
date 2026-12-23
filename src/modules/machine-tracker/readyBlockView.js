// src/modules/machine-tracker/readyBlockView.js — 2026-12-23 (owner 11:26, MT audit C4). DISPLAY ONLY.
// A Trial machine with an open pending job cannot go to Ready (readyRules.trialToReadyBlock, owner 2026-12-09
// 12:14 — unchanged here). Before: the card still offered a green "Finish → Ready", and the tap only showed a toast
// that named another department's job with no way to it. Now the card asks this file whether Ready is blocked and,
// if so, shows the finish button disabled with this short reason and a "Show job" button (the existing Pending
// jobs sheet). It never closes a job. Pure: no React, no DOM, no store call.
import { trialToReadyBlock, openJobsBlockingReady } from "./readyRules.js";

const what = (p) => `${String(p.itemName || p.itemCode || p.description || "Pending job").trim()}${p.qty != null && p.qty !== "" ? ` × ${p.qty}` : ""}`;

// null when the machine's next move is not Trial → Ready, or nothing blocks it; else
// { text: "Waiting for Mechanical: Belt guard rattles", n } — the first open job, "+N more" for the rest.
export function readyBlockNote({ machine, nextDept, pendingItems }) {
  if (!machine) return null;
  const from = machine.currentDepartment || machine.stage;
  if (!trialToReadyBlock({ fromDepartment: from, toDepartment: nextDept, pendingItems, machineId: machine.id })) return null;
  const open = openJobsBlockingReady(pendingItems, machine.id);
  if (!open.length) return null;
  const first = open[0];
  const more = open.length > 1 ? ` (+${open.length - 1} more)` : "";
  const text = first.assignedDepartment ? `Waiting for ${first.assignedDepartment}: ${what(first)}${more}` : `Open job: ${what(first)}${more}`;
  return { text, n: open.length };
}
