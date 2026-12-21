// src/modules/pending-stock/toastTone.js — 2026-12-21 (owner 17:53, sweep fix 3).
// Pending Stock's page toast knew one bad type, "error"; every other type drew the green ✅ success look.
// "Parts arrived for machines" reports a failed issue with type "urgent" (the Machine Tracker word), so
// "Could not issue" showed as a green success. Every failure / warning type now draws the red ⚠️ error look;
// only a real success (the default "success", or "info") stays green. Pure, no React.
const BAD = new Set(["error", "urgent", "warning", "warn", "fail", "failed", "danger"]);
export const toastIsBad = (type) => BAD.has(String(type || "").toLowerCase());
