// src/modules/pending-jobs/calledForMachine.js — one machine's "Called" items.
//
// Owner 2026-12-18 10:59: "पर्टिकुलर वही मशीन के पेंडिंग जॉब्स होंगे ना, वो ऊपर जो कॉल वाला है वो,
// तो वो अच्छे से काम कर लो" — the items counted by the Machine Tracker "Called" button
// must also show on that machine's card sheet (View pending).
//
// ONE selector for both places, so the counts can never drift:
//   * calledScopeDepartments — the `departments` the page passes to calledJobsFor:
//       admin (Called button):  scopeMine ? myDepartments : null   (null = every department;
//                               calledJobsFor always gives an Admin / Super Admin everything)
//       staff (no Called button; "Pending jobs for your department"): assigned + headed departments
//   * calledJobsForMachine — calledJobsFor (same open/closed rule: pendingItemIsOpen) narrowed to
//       one machine with a type-safe id compare (bigint from Supabase, string from a data
//       attribute, number locally all match; null never matches).
// Pure — no React, no DOM, no database. Display only: RLS stays the real gate.
import { calledJobsFor } from "./calledJobs.js";
import { sameId } from "../../utils/sameId.js";

export function calledScopeDepartments({ staffMode = false, scopeMine = false, myDepartments = [], headDepartments = [] } = {}) {
  const mine = Array.isArray(myDepartments) ? myDepartments : [];
  if (staffMode) return [...mine, ...(Array.isArray(headDepartments) ? headDepartments : [])];
  return scopeMine ? mine : null;
}

export function calledJobsForMachine({ items, user, departments = [], machineId } = {}) {
  if (machineId == null || machineId === "") return [];
  return calledJobsFor({ items, user, departments }).filter((p) => sameId(p.machineId, machineId));
}
