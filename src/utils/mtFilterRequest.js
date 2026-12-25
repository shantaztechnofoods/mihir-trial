// src/utils/mtFilterRequest.js — 2026-12-24 (owner 15:40, MT bugs B fix 2).
// A Dashboard / Ready-popup tap opens Machine Tracker on one list ({ filter, n }).
// The request is one-shot: once the user leaves Machine Tracker it is dropped, so a
// later sidebar visit opens the normal page instead of replaying the old list.
// Display / navigation only — no count or rule changes.
export function keepMtFilterRequest(activePage, req) {
  return activePage === "machines" ? req : null;
}
