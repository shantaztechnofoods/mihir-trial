// src/utils/directIssue.js — 2026-12-31 (owner 16:56 IST, migration 118): the hand-over a Direct Production issue
// opens — from the store's issue ("BOM Issued") into Assembly, no rack release. Pure helpers shared by Outward
// (sending it) and Machine Tracker (accepting / showing it). Tested in tests/directIssueHandover.test.mjs.

/** True for the hand-over a Direct Production issue opens. */
export const isDirectIssueHandover = (h) => !!h && h.fromDepartment === "BOM Issued" && h.toDepartment === "Assembly" && !h.releaseRequired;

/** Accept of that hand-over: the machine already sits in Assembly (it was created there), with no rack slot.
 *  The stale-department guard of Accept compares the sending department with the machine's department; for this
 *  one hand-over the machine is expected in Assembly, not in "BOM Issued". */
export const isDirectIssueAccept = (h, m) => isDirectIssueHandover(h) && !!m && !m.rackSlot && (m.currentDepartment || m.stage) === "Assembly";
